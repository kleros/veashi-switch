// Reads one payment for the payment page, in two queries so the answer shows before the links:
// - The stage (`readStatus`): the SDK reader's `status`, which alone decides every state the page shows, and while a
//   case is open, its period on Kleros Court.
// - The links (`readLinks`): the transactions behind each step, read best-effort from the same chains once the stage
//   is on screen. A failed link read keeps the links read before and says so; it never changes the stage.
// Reads start near the payment (its authorization block on Arc, the matching time on Arbitrum), not at the deploy
// blocks, and keyed log pagers make every poll after the first read only the new blocks. Calls go one after another
// on each chain: the public RPCs are shared with the other pages and rate-limit bursts.
import { formatLog, isAddressEqual, parseEventLogs, toHex, zeroAddress, type Address, type Hex, type Log } from "viem";
import { logPager, type KlerosX402PaymentStatus } from "kleros-x402-sdk";
import { plainError } from "../../components/errors";
import { reporterAbi } from "../../data/abi";
import { arcClient, homeClient, x402Reader } from "../clients";
import { X402 } from "../config";
import {
  arcGatewayEventsAbi,
  caseIncomingAbi,
  foreignGatewayReadAbi,
  homeEventsAbi,
  homeGatewayArbitratorAbi,
  klerosCoreReadAbi,
  operatorEventsAbi,
  topicsOf,
} from "./abi";
import { blockAtOrBefore, chunks, type BlockInfo, type BlockSource } from "./blocks";
import { storedBy, unnamedDefault, type GatewayBridges } from "./bridges";
import { noTxs, type CourtRead, type DisputeTxs, type PaymentTxs, type TxRef } from "./model";

/** rpc.testnet.arc.io answers eth_getLogs over fewer than 10,000 blocks. */
const ARC_RANGE = 9_999n;
/** arbitrum-sepolia-rpc.publicnode.com refuses more than 50,000 blocks ("exceed maximum block range: 50000"). */
const HOME_RANGE = 49_999n;
/** The authorization is searched from this long before the payment's preApprovalExpiry (x402 gives 300 s). */
const AUTH_LOOKBACK = 1_800n;
/** The Arbitrum reads start this long before the authorization. */
const HOME_MARGIN = 600n;

const arcLogs = logPager(arcClient, { maxRange: ARC_RANGE });
const homeLogs = logPager(homeClient, { maxRange: HOME_RANGE });
const { foreignGateway, homeGateway, homeFromBlock: HOME_DEPLOY_BLOCK } = x402Reader.deployment;

const OPERATOR_TOPICS = topicsOf(operatorEventsAbi);
const AUTHORIZED_TOPIC = topicsOf(operatorEventsAbi.filter((e) => e.name === "PaymentAuthorized"))[0];
const ARC_GATEWAY_TOPICS = topicsOf(arcGatewayEventsAbi);
const HOME_TOPICS = [...topicsOf(homeEventsAbi), ...topicsOf(caseIncomingAbi)];

type Topics = (Hex | Hex[] | null)[];
interface RpcClient {
  request(args: { method: "eth_getLogs"; params: [{ address: Address | Address[]; topics: Topics; fromBlock: Hex; toBlock: Hex }] }): Promise<unknown>;
}

/** One eth_getLogs with topic filters, the logs formatted for viem's decoders. */
async function getLogs(client: RpcClient, address: Address | Address[], topics: Topics, from: bigint, to: bigint): Promise<Log[]> {
  const raw = (await client.request({
    method: "eth_getLogs",
    params: [{ address, topics, fromBlock: toHex(from), toBlock: toHex(to) }],
  })) as Parameters<typeof formatLog>[0][];
  return raw.map((log) => formatLog(log));
}

const arcRpc = arcClient as unknown as RpcClient;
const homeRpc = homeClient as unknown as RpcClient;
const arcBlocks = arcClient as unknown as BlockSource;
const homeBlocks = homeClient as unknown as BlockSource;

async function blockInfo(client: BlockSource, blockNumber?: bigint): Promise<BlockInfo> {
  const b = await client.getBlock(blockNumber === undefined ? undefined : { blockNumber });
  if (b.number === null) throw new Error("The RPC gave a block without a number");
  return { number: b.number, timestamp: b.timestamp };
}

/** A promise kept once it resolves; a failure is not kept, so the next call tries again. */
function once<T>(f: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | null = null;
  return () =>
    (p ??= f().catch((e) => {
      p = null;
      throw e;
    }));
}
const arcFloor = once(() => blockInfo(arcBlocks, X402.operatorFromBlock));
const homeFloor = once(() => blockInfo(homeBlocks, HOME_DEPLOY_BLOCK));

/** Block times never change: each is read once. */
const blockTimes = new Map<string, Promise<number>>();
function blockTime(chain: "arc" | "home", block: bigint): Promise<number> {
  const key = `${chain} ${block}`;
  let p = blockTimes.get(key);
  if (!p) {
    p = blockInfo(chain === "arc" ? arcBlocks : homeBlocks, block).then((b) => Number(b.timestamp));
    p.catch(() => blockTimes.delete(key));
    blockTimes.set(key, p);
  }
  return p;
}

const ref = (log: { transactionHash: Hex | null; blockNumber: bigint | null }): TxRef | undefined =>
  log.transactionHash && log.blockNumber !== null ? { hash: log.transactionHash, block: log.blockNumber } : undefined;

// ---------------------------------------------------------------------------------------------------------------
// Where a payment's reads start

interface Anchor {
  /** The authorization block, or the operator's deploy block if it was not found. */
  fromBlock: bigint;
  /** On Arbitrum: a block from before the authorization. */
  homeFromBlock: bigint;
  authorized?: TxRef;
}
const anchors = new Map<string, Anchor>();

/**
 * Finds the payment's PaymentAuthorized. The escrow takes an authorization only before the payment's
 * preApprovalExpiry, which x402 sets a few minutes after signing, so one read over the blocks before it nearly always
 * finds it; else every block since the deploy is read, newest first.
 */
async function anchorOf(hash: Hex, preApprovalExpiry: bigint): Promise<Anchor> {
  const known = anchors.get(hash.toLowerCase());
  if (known) return known;
  const floor = await arcFloor();
  const head = await blockInfo(arcBlocks);
  const start = await blockAtOrBefore(arcBlocks, preApprovalExpiry - AUTH_LOOKBACK, { floor, head });
  const find = async (from: bigint, to: bigint) => (await getLogs(arcRpc, X402.operator, [AUTHORIZED_TOPIC, hash], from, to))[0];
  const end = start + ARC_RANGE - 1n < head.number ? start + ARC_RANGE - 1n : head.number;
  let log = await find(start, end);
  if (!log) {
    const older = chunks(floor.number, start - 1n, ARC_RANGE).reverse();
    const newer = chunks(end + 1n, head.number, ARC_RANGE);
    for (const [from, to] of [...older, ...newer]) {
      log = await find(from, to);
      if (log) break;
    }
  }
  const authorized = log && ref(log);
  const anchor: Anchor = authorized
    ? {
        fromBlock: authorized.block,
        homeFromBlock: await blockAtOrBefore(homeBlocks, (await blockInfo(arcBlocks, authorized.block)).timestamp - HOME_MARGIN, {
          floor: await homeFloor(),
        }),
        authorized,
      }
    : { fromBlock: floor.number, homeFromBlock: HOME_DEPLOY_BLOCK };
  anchors.set(hash.toLowerCase(), anchor);
  return anchor;
}

/**
 * Where a payment's reads start on Arc (its authorization) and on Arbitrum (a block from before it): for a payment
 * whose events are older than what a page has loaded, so its court lookup does not scan from the deploy blocks.
 */
export async function paymentAnchor(hash: Hex): Promise<{ fromBlock: bigint; homeFromBlock: bigint }> {
  const known = anchors.get(hash.toLowerCase());
  const { fromBlock, homeFromBlock } =
    known ?? (await anchorOf(hash, BigInt((await x402Reader.payment(hash)).paymentInfo.preApprovalExpiry)));
  return { fromBlock, homeFromBlock };
}

// ---------------------------------------------------------------------------------------------------------------
// What each dispute's transaction says once: its message, its fee, its oracles and their reporters and adapters

interface DisputeOnce {
  disputeHash?: Hex;
  messageId?: bigint;
  fee?: bigint;
  /** The dispute's oracles (getDisputeOracles), and for each one, by index: its reporter on Arc. */
  oracleIds: number[];
  reporters: Address[];
  /** The adapters that report the case's message on Arbitrum, and the ruling's on Arc, by index; reports needed. */
  homeAdapters: Address[];
  arcAdapters: Address[];
  threshold: number;
}
const disputesOnce = new Map<string, DisputeOnce>();
const oracleWires = new Map<string, Promise<{ reporter: Address; home: Address; arc: Address }>>();

function oracleWire(id: bigint) {
  const key = String(id);
  let p = oracleWires.get(key);
  if (!p) {
    p = arcClient
      .readContract({ address: foreignGateway, abi: foreignGatewayReadAbi, functionName: "oracles", args: [id] })
      .then(([outboundReporter, outboundAdapter, inboundAdapter]) => ({ reporter: outboundReporter, home: outboundAdapter, arc: inboundAdapter }));
    p.catch(() => oracleWires.delete(key));
    oracleWires.set(key, p);
  }
  return p;
}

async function disputeOnce(disputeID: bigint, opened: TxRef): Promise<DisputeOnce> {
  const key = String(disputeID);
  const known = disputesOnce.get(key);
  if (known) return known;
  const receipt = await arcClient.getTransactionReceipt({ hash: opened.hash });
  const relayed = parseEventLogs({
    abi: foreignGatewayReadAbi,
    eventName: "DisputeRelayed",
    logs: receipt.logs.filter((l) => isAddressEqual(l.address, foreignGateway)),
  })[0];
  const out: DisputeOnce = { oracleIds: [], reporters: [], homeAdapters: [], arcAdapters: [], threshold: 1 };
  if (relayed) {
    const disputeHash = relayed.args._disputeHash;
    out.disputeHash = disputeHash;
    out.messageId = relayed.args._messageId;
    const data = await arcClient.readContract({
      address: foreignGateway,
      abi: foreignGatewayReadAbi,
      functionName: "disputeHashtoDisputeData",
      args: [disputeHash],
    });
    out.fee = data[5] + data[6];
    const chosen = await arcClient.readContract({
      address: foreignGateway,
      abi: foreignGatewayReadAbi,
      functionName: "getDisputeOracles",
      args: [disputeHash],
    });
    out.threshold = Math.max(1, Number(chosen.threshold));
    for (const id of chosen.oracleIDs) {
      const wire = await oracleWire(id);
      out.oracleIds.push(Number(id));
      out.reporters.push(wire.reporter);
      out.homeAdapters.push(wire.home);
      out.arcAdapters.push(wire.arc);
    }
  }
  disputesOnce.set(key, out);
  return out;
}

/** The report that met the threshold, from one adapter each. */
function thresholdReport(logs: { address: Address; ref?: TxRef }[], adapters: Address[], threshold: number): TxRef | undefined {
  const seen = new Set<string>();
  for (const log of logs) {
    const at = log.address.toLowerCase();
    if (!log.ref || seen.has(at) || !adapters.some((a) => isAddressEqual(a, log.address))) continue;
    seen.add(at);
    if (seen.size >= threshold) return log.ref;
  }
  return undefined;
}

/**
 * What a reporter calls its bridge, from the reporter as the lightbulb pages read it (src/data/chain.ts): `PROVIDER()`
 * first here, which every Veashi SDK reporter has (Axelar's has no `name()`: one call fewer on rate-limited RPCs), else
 * `name()`. Kept once read; "" when neither answers, and the page then names it by its oracle ID. Never throws.
 */
const providers = new Map<string, string>();
async function providerOf(reporter: Address): Promise<string> {
  if (isAddressEqual(reporter, zeroAddress)) return "";
  const key = reporter.toLowerCase();
  const known = providers.get(key);
  if (known !== undefined) return known;
  try {
    const name = await arcClient
      .readContract({ address: reporter, abi: reporterAbi, functionName: "PROVIDER" })
      .catch(() => arcClient.readContract({ address: reporter, abi: reporterAbi, functionName: "name" }));
    providers.set(key, name);
    return name;
  } catch {
    return "";
  }
}

const unique = (addresses: Address[]) => [...new Map(addresses.map((a) => [a.toLowerCase(), a])).values()];

/**
 * The ForeignGateway's bridges for a dispute opened now: its default selection, then every oracle with its enabled flag
 * and its reporter's name, as the lightbulb pages read a route's oracles (src/data/chain.ts). One call after another,
 * all at one block, so a change of the default between two calls cannot mix the old selection with the new flags.
 * A bridge of the default whose name did not come back fails the read (unnamedDefault): the page offers to read again.
 */
export async function readGatewayBridges(): Promise<GatewayBridges> {
  const read = { address: foreignGateway, abi: foreignGatewayReadAbi, blockNumber: await arcClient.getBlockNumber() } as const;
  const defaults = await arcClient.readContract({ ...read, functionName: "getDefaultOracles" });
  const count = Number(await arcClient.readContract({ ...read, functionName: "oracleCount" }));
  const oracles: GatewayBridges["oracles"] = [];
  for (let id = 0; id < count; id++) {
    const [reporter, , , enabled] = await arcClient.readContract({ ...read, functionName: "oracles", args: [BigInt(id)] });
    oracles.push({ id, provider: await providerOf(reporter), enabled });
  }
  const out = { oracles, defaults: { ids: defaults.oracleIDs.map(Number), threshold: Number(defaults.threshold) } };
  const unnamed = unnamedDefault(out);
  if (unnamed !== undefined) throw new Error(`The name of bridge ${unnamed} could not be read.`);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// The links

async function readTxs(hash: Hex, anchor: Anchor, status: KlerosX402PaymentStatus): Promise<PaymentTxs> {
  const txs: PaymentTxs = { ...noTxs(), ...(anchor.authorized && { authorized: anchor.authorized }) };
  const operatorLogs = await arcLogs((from, to) => getLogs(arcRpc, X402.operator, [OPERATOR_TOPICS, hash], from, to), {
    fromBlock: anchor.fromBlock,
    key: `x402 payment ${hash.toLowerCase()}`,
  });
  const byId = new Map<bigint, DisputeTxs>();
  const dispute = (id: bigint) => {
    let d = byId.get(id);
    if (!d) byId.set(id, (d = { disputeID: id }));
    return d;
  };
  // The dispute open at a block: rulings and deferrals name the payment, not the dispute.
  const openAt = (block: bigint) => [...byId.values()].filter((d) => d.opened && d.opened.block <= block).at(-1);
  for (const log of parseEventLogs({ abi: operatorEventsAbi, logs: operatorLogs, strict: true })) {
    const at = ref(log);
    if (!at) continue;
    switch (log.eventName) {
      case "PayerAccepted":
        txs.released = at;
        break;
      case "CapturedUnchallenged":
        txs.captured = at;
        break;
      case "MerchantRefunded":
        txs.refunds.push(at);
        break;
      case "DisputeOpened":
        dispute(log.args._disputeID).opened = at;
        break;
      case "DisputeCreationFailed":
        dispute(log.args._disputeID).applied = at;
        break;
      case "FeeRefundClaimed":
        dispute(log.args._disputeID).refundClaimed = at;
        break;
      case "RulingExecuted": {
        const d = openAt(at.block);
        if (d) d.applied = at;
        break;
      }
      case "SettlementDeferred": {
        const d = openAt(at.block);
        if (d) d.deferred = at;
        break;
      }
    }
  }
  if (status.dispute) dispute(status.dispute.disputeID);
  txs.disputes = [...byId.values()].sort((a, b) => (a.disputeID < b.disputeID ? -1 : 1));
  const opened = txs.disputes.filter((d): d is DisputeTxs & { opened: TxRef } => d.opened !== undefined);
  if (opened.length === 0) return txs;

  // How long the crossing under way has taken: the time the latest dispute left Arc, while its bridges carry it out.
  const latest = opened.find((d) => d.disputeID === status.dispute?.disputeID);
  if (latest && status.dispute?.step === "sent") latest.openedAt = await blockTime("arc", latest.opened.block);

  const once = new Map<bigint, DisputeOnce>();
  for (const d of opened) {
    const o = await disputeOnce(d.disputeID, d.opened);
    once.set(d.disputeID, o);
    if (o.fee !== undefined) d.fee = o.fee;
  }

  // Arbitrum: the delivery, the case, the ruling or the failure sent back, and each bridge's report of the case's message.
  const homeAddresses = unique([homeGateway, ...[...once.values()].flatMap((o) => o.homeAdapters)]);
  const homeRaw = await homeLogs((from, to) => getLogs(homeRpc, homeAddresses, [HOME_TOPICS], from, to), {
    fromBlock: anchor.homeFromBlock,
    key: `x402 home ${homeAddresses.join(",").toLowerCase()}`,
  });
  const homeEvents = parseEventLogs({ abi: homeEventsAbi, logs: homeRaw, strict: true });
  const cases = parseEventLogs({ abi: caseIncomingAbi, logs: homeRaw, strict: true }).filter((l) =>
    isAddressEqual(l.address, homeGateway),
  );
  const returnMessage = new Map<bigint, bigint>();
  for (const d of opened) {
    const o = once.get(d.disputeID)!;
    if (!o.disputeHash) continue;
    const mine = homeEvents.filter(
      (l) => isAddressEqual(l.address, homeGateway) && "_disputeHash" in l.args && l.args._disputeHash === o.disputeHash,
    );
    for (const l of mine) {
      const at = ref(l);
      if (!at) continue;
      if (l.eventName === "DisputeReceived") d.delivered ??= at;
      if (l.eventName === "DisputeCreationFailed") {
        d.creationFailed ??= at;
        returnMessage.set(d.disputeID, l.args._messageId);
      }
      if (l.eventName === "RulingDispatched") {
        d.rulingSent ??= at;
        returnMessage.set(d.disputeID, l.args._messageId);
      }
    }
    const incoming = cases.find(
      (l) =>
        isAddressEqual(l.args._arbitrable, X402.operator) &&
        l.args._arbitrableDisputeID === d.disputeID &&
        l.args._arbitrableChainId === BigInt(X402.arcChainId),
    );
    if (incoming) d.caseOpened = ref(incoming);
    if (o.messageId !== undefined) {
      const reports = homeEvents
        .filter((l) => l.eventName === "HashStored" && l.args.id === o.messageId)
        .map((l) => ({ address: l.address, ref: ref(l) }));
      d.carried = thresholdReport(reports, o.homeAdapters, o.threshold);
      // Each bridge on its own, for the case's circuit: which one delivered the case to Arbitrum.
      if (o.oracleIds.length > 0) {
        const oracles: { id: number; provider: string }[] = [];
        for (let i = 0; i < o.oracleIds.length; i++) oracles.push({ id: o.oracleIds[i], provider: await providerOf(o.reporters[i]) });
        d.bridges = {
          threshold: o.threshold,
          oracles,
          out: storedBy(reports, o.homeAdapters, o.oracleIds),
          back: {},
        };
      }
    }
  }

  // ...and the time the ruling or the failure left Arbitrum, while the bridges carry it back.
  const back = latest && (status.dispute?.step === "ruled" || status.dispute?.step === "creation-failed");
  const sentBack = latest && (latest.rulingSent ?? latest.creationFailed);
  if (back && sentBack) latest.sentBackAt = await blockTime("home", sentBack.block);

  // Arc: the ruling or the failure arriving back, and each bridge's report of its message. Only once one was sent.
  if (returnMessage.size === 0) return txs;
  const arcAddresses = unique([foreignGateway, ...[...once.values()].flatMap((o) => o.arcAdapters)]);
  const firstOpened = opened.reduce((min, d) => (d.opened.block < min ? d.opened.block : min), opened[0].opened.block);
  const arcRaw = await arcLogs((from, to) => getLogs(arcRpc, arcAddresses, [ARC_GATEWAY_TOPICS], from, to), {
    fromBlock: firstOpened,
    key: `x402 arc gateway ${arcAddresses.join(",").toLowerCase()}`,
  });
  const arcEvents = parseEventLogs({ abi: arcGatewayEventsAbi, logs: arcRaw, strict: true });
  for (const d of opened) {
    const o = once.get(d.disputeID)!;
    const arrived = arcEvents.find(
      (l) =>
        isAddressEqual(l.address, foreignGateway) &&
        (l.eventName === "RulingReceived" || l.eventName === "CreationFailureReceived") &&
        l.args._disputeID === d.disputeID,
    );
    if (arrived) d.arrived = ref(arrived);
    const back = returnMessage.get(d.disputeID);
    if (back !== undefined) {
      const reports = arcEvents
        .filter((l) => l.eventName === "HashStored" && l.args.id === back)
        .map((l) => ({ address: l.address, ref: ref(l) }));
      d.carriedBack = thresholdReport(reports, o.arcAdapters, o.threshold);
      const bridges = d.bridges;
      if (bridges) bridges.back = storedBy(reports, o.arcAdapters, o.oracleIds);
    }
  }
  return txs;
}

// ---------------------------------------------------------------------------------------------------------------

// The court

const arbitrator = once(() => homeClient.readContract({ address: homeGateway, abi: homeGatewayArbitratorAbi, functionName: "arbitrator" }));
const periodTimes = new Map<string, Promise<readonly bigint[]>>();

/**
 * Where an open case is on Kleros Court: its period, when that period ends, and the ruling as the votes stand once
 * voting is over. Best effort: undefined when the court does not answer, and the page then says only that it is open.
 */
export async function readCourt(caseNumber: bigint): Promise<CourtRead | undefined> {
  try {
    const core = await arbitrator();
    const [courtID, , period, , lastPeriodChange] = await homeClient.readContract({
      address: core,
      abi: klerosCoreReadAbi,
      functionName: "disputes",
      args: [caseNumber],
    });
    const out: CourtRead = { period };
    if (period <= 2) {
      const key = `${core.toLowerCase()} ${courtID}`;
      let times = periodTimes.get(key);
      if (!times) {
        times = homeClient.readContract({ address: core, abi: klerosCoreReadAbi, functionName: "getTimesPerPeriod", args: [courtID] });
        times.catch(() => periodTimes.delete(key));
        periodTimes.set(key, times);
      }
      out.periodEnd = Number(lastPeriodChange + (await times)[period]);
    } else if (period === 3) {
      const [, end] = await homeClient.readContract({ address: core, abi: klerosCoreReadAbi, functionName: "appealPeriod", args: [caseNumber] });
      if (end > 0n) out.periodEnd = Number(end);
    }
    if (period >= 3) {
      const [ruling, tied] = await homeClient.readContract({ address: core, abi: klerosCoreReadAbi, functionName: "currentRuling", args: [caseNumber] });
      out.ruling = ruling;
      out.tied = tied;
    }
    return out;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------------------------------------------

export interface StatusRead {
  status: KlerosX402PaymentStatus;
  /** Local clock (ms) when `status.now` was read. */
  readAt: number;
  court?: CourtRead;
  /** The authorization, found while anchoring the reads: the first link, known before the others are read. */
  authorized?: TxRef;
}

/** The stage of the payment from the SDK reader, and an open case's period: everything the answer needs. */
export async function readStatus(hash: Hex): Promise<StatusRead> {
  let anchor = anchors.get(hash.toLowerCase());
  if (!anchor) {
    const payment = await x402Reader.payment(hash);
    if (payment.status === "None") return { status: await x402Reader.status(hash), readAt: Date.now() };
    anchor = await anchorOf(hash, BigInt(payment.paymentInfo.preApprovalExpiry));
  }
  let status: KlerosX402PaymentStatus;
  try {
    status = await x402Reader.status(hash, { fromBlock: anchor.fromBlock, homeFromBlock: anchor.homeFromBlock });
  } catch (e) {
    // The case's event lies before the estimated Arbitrum start: read again from the HomeGateway's first block.
    if (!/no CrossChainDisputeIncoming was found/i.test(e instanceof Error ? e.message : String(e))) throw e;
    status = await x402Reader.status(hash, { fromBlock: anchor.fromBlock });
  }
  const readAt = Date.now();
  const caseNumber = status.dispute?.step === "case-open" ? status.dispute.caseNumber : undefined;
  const court = caseNumber !== undefined ? await readCourt(caseNumber) : undefined;
  return { status, readAt, ...(court && { court }), ...(anchor.authorized && { authorized: anchor.authorized }) };
}

const lastTxs = new Map<string, PaymentTxs>();

/** A links read under way, by payment: a page that polls faster than a cold read ends shares it (readCaseLinks). */
const caseLinksRuns = new Map<string, Promise<{ txs: PaymentTxs; linksError?: string }>>();

/**
 * The links for a status a page read itself (the buy page polls the reader on its own): what `readLinks` gives the
 * payment page, without a second status read. The reads start where that page's own start (`start`, its paymentRange)
 * when it found both, else at the payment's authorization (anchorOf). The page's start is not kept as the payment's
 * anchor: it carries no authorization link, which the payment page shows. While a read for the payment is under way,
 * a new call shares it, and so gets the links for the status the earlier call was given; the next call reads again.
 * Never throws: a failure is said in `linksError`, and the links read before are kept.
 */
export function readCaseLinks(
  hash: Hex,
  status: KlerosX402PaymentStatus,
  start?: { fromBlock?: bigint; homeFromBlock?: bigint },
): Promise<{ txs: PaymentTxs; linksError?: string }> {
  const key = hash.toLowerCase();
  const running = caseLinksRuns.get(key);
  if (running) return running;
  const run = (async () => {
    const own = anchors.get(key);
    const anchor: Anchor | undefined =
      own ??
      (start?.fromBlock !== undefined && start.homeFromBlock !== undefined
        ? { fromBlock: start.fromBlock, homeFromBlock: start.homeFromBlock }
        : undefined);
    if (anchor) return linksFrom(hash, anchor, status);
    if (!status.payment) return { txs: noTxs() };
    try {
      return linksFrom(hash, await anchorOf(hash, BigInt(status.payment.paymentInfo.preApprovalExpiry)), status);
    } catch (e) {
      return { txs: lastTxs.get(key) ?? noTxs(), linksError: plainError(e) };
    }
  })().finally(() => caseLinksRuns.delete(key));
  caseLinksRuns.set(key, run);
  return run;
}

/**
 * The transactions behind the steps of a payment `readStatus` found. Never throws: a failure keeps the links read
 * before (transactions never change) and says why.
 */
export async function readLinks(hash: Hex, status: KlerosX402PaymentStatus): Promise<{ txs: PaymentTxs; linksError?: string }> {
  const anchor = anchors.get(hash.toLowerCase());
  if (!anchor) return { txs: noTxs() };
  return linksFrom(hash, anchor, status);
}

async function linksFrom(hash: Hex, anchor: Anchor, status: KlerosX402PaymentStatus): Promise<{ txs: PaymentTxs; linksError?: string }> {
  const key = hash.toLowerCase();
  try {
    const txs = await readTxs(hash, anchor, status);
    lastTxs.set(key, txs);
    return { txs };
  } catch (e) {
    // The links kept may come from the buy page's read (readCaseLinks), which starts without the authorization.
    const kept = { ...(lastTxs.get(key) ?? noTxs()), ...(anchor.authorized && { authorized: anchor.authorized }) };
    return { txs: kept, linksError: plainError(e) };
  }
}
