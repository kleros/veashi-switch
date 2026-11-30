// The x402 home's live data: the feed (polled), the demo's costs and window, the wallet on Arc and its balance.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAccount, useConfig, useConnect, useSwitchChain } from "wagmi";
import type { Address } from "viem";
import { arcClient } from "../clients";
import { X402 } from "../config";
import { foreignGatewayCostAbi, operatorParamsAbi } from "./abi";
import { arcFeedDeps, feedConfig } from "./arcFeed";
import { readErrorText, walletErrorText } from "./errorText";
import { courtSettings, rowState, type FeedRow, type RowRead, type RowState } from "./feedModel";
import { loadFeed, loadOlder, refreshFeed, rowsOf, type FeedConfig, type FeedData, type FeedDeps } from "./feedSource";

const POLL_MS = 30_000;


export interface FeedItem {
  row: FeedRow;
  read?: RowRead;
  state: RowState;
  payer?: Address;
  amount?: bigint;
  time?: number; // its latest event's block time
}

export interface Feed {
  data: FeedData | null;
  items: FeedItem[];
  /** The first load failed (the head could not be read): nothing to show but the error. */
  error: string | null;
  /** The latest poll failed: what is shown may be out of date. */
  stale: boolean;
  olderBusy: boolean;
  olderError: string | null;
  retry(): void;
  older(): void;
}

/** The feed, loaded once and polled every 30 s while the tab is visible. Loads, polls and "older" run one at a time. */
export function useFeed(deps: FeedDeps = arcFeedDeps, cfg: FeedConfig = feedConfig): Feed {
  const [data, setData] = useState<FeedData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [olderBusy, setOlderBusy] = useState(false);
  const [olderError, setOlderError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const current = useRef<FeedData | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const alive = useRef(true);
  /**
   * The first load in flight and who hears its rows. A remount with the same inputs (React's StrictMode does one in
   * development) takes it over instead of queueing a second load behind the first, whose rows nobody would see.
   */
  const inflight = useRef<{ key: unknown[]; load: Promise<FeedData>; onPartial: (d: FeedData) => void } | null>(null);

  const run = useCallback(<T,>(f: () => Promise<T>) => {
    const next = queue.current.then(f, f);
    queue.current = next.catch(() => undefined);
    return next;
  }, []);

  const poll = useCallback(
    () =>
      run(async () => {
        const d = current.current;
        if (!d || !alive.current) return;
        try {
          const next = await refreshFeed(deps, cfg, d);
          if (!alive.current) return;
          current.current = next;
          setData(next);
          setStale(false);
        } catch {
          if (alive.current) setStale(true);
        }
      }),
    [deps, cfg, run],
  );

  useEffect(() => {
    alive.current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let live = true;
    const schedule = () => {
      timer = setTimeout(async () => {
        if (!live) return;
        if (!document.hidden) await poll();
        if (live) schedule();
      }, POLL_MS);
    };
    setError(null);
    // Rows show as soon as the newest page's events are read, then fill in as each one's state is read.
    const onPartial = (partial: FeedData) => {
      if (live) setData(partial);
    };
    const key = [deps, cfg, attempt];
    let entry = inflight.current;
    if (entry && entry.key.every((k, i) => k === key[i])) entry.onPartial = onPartial;
    else {
      const fresh = { key, onPartial, load: undefined as unknown as Promise<FeedData> };
      fresh.load = run(() => loadFeed(deps, cfg, (partial) => fresh.onPartial(partial)));
      inflight.current = entry = fresh;
      const settled = () => {
        if (inflight.current === fresh) inflight.current = null;
      };
      fresh.load.then(settled, settled);
    }
    entry.load.then(
      (d) => {
        if (!live) return;
        current.current = d;
        setData(d);
        schedule();
      },
      (e) => {
        if (live) setError(readErrorText(e));
      },
    );
    return () => {
      live = false;
      alive.current = false;
      clearTimeout(timer);
    };
  }, [deps, cfg, attempt, run, poll]);

  const retry = useCallback(() => {
    if (current.current) void poll();
    else setAttempt((n) => n + 1);
  }, [poll]);

  const older = useCallback(() => {
    setOlderBusy(true);
    setOlderError(null);
    void run(async () => {
      const d = current.current;
      try {
        if (!d) return;
        const next = await loadOlder(deps, cfg, d);
        if (!alive.current) return;
        current.current = next;
        setData(next);
      } catch (e) {
        if (alive.current) setOlderError(readErrorText(e));
      } finally {
        if (alive.current) setOlderBusy(false);
      }
    });
  }, [deps, cfg, run]);

  const items = useMemo<FeedItem[]>(
    () =>
      data
        ? rowsOf(data, cfg).map((row) => {
            const read = data.reads[row.hash];
            return {
              row,
              read,
              state: rowState(row, read, data.head.timestamp),
              payer: row.payer ?? read?.payment?.payer,
              // an amount is shown as USDC only once the read says the payment is in Arc's USDC
              amount: read?.payment?.token && sameAddress(read.payment.token, X402.usdc) ? read.payment.authorizedAmount : undefined,
              time: row.lastTime,
            };
          })
        : [],
    [data, cfg],
  );

  return { data, items, error, stale, olderBusy, olderError, retry, older };
}

export const sameAddress = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export interface DemoParams {
  windowSeconds: number;
  disputeCost: bigint; // native USDC, 18 decimals
  jurors: bigint | null;
}

/** The dispute window and what a dispute costs, read live from the operator and the ForeignGateway on Arc. */
export function useDemoParams() {
  return useQuery({
    queryKey: ["x402-params", X402.operator],
    queryFn: async (): Promise<DemoParams> => {
      const operator = { address: X402.operator, abi: operatorParamsAbi } as const;
      const [windowSeconds, extraData] = await Promise.all([
        arcClient.readContract({ ...operator, functionName: "disputeWindow" }),
        arcClient.readContract({ ...operator, functionName: "arbitratorExtraData" }),
      ]);
      const disputeCost = await arcClient.readContract({
        address: X402.foreignGateway,
        abi: foreignGatewayCostAbi,
        functionName: "arbitrationCost",
        args: [extraData],
      });
      return { windowSeconds: Number(windowSeconds), disputeCost, jurors: courtSettings(extraData)?.jurors ?? null };
    },
    staleTime: 5 * 60_000,
    retry: 2,
  });
}

/** The wallet's USDC on Arc (its gas token, 18 decimals), read every 30 s. */
export function useArcBalance(address?: Address) {
  return useQuery({
    queryKey: ["x402-balance", address],
    queryFn: () => arcClient.getBalance({ address: address! }),
    enabled: !!address,
    refetchInterval: POLL_MS,
    retry: 1,
  });
}

export interface ArcWallet {
  address?: Address;
  connected: boolean;
  connecting: boolean;
  /** wagmi is restoring the last session on load: not a first visit, whatever the first frame says. */
  reconnecting: boolean;
  onArc: boolean;
  busy: boolean;
  error: string | null;
  connect(): void;
  switchToArc(): void;
}

/**
 * The connected wallet as the x402 pages need it: on Arc testnet, whatever the lightbulb demo's route is (the app's
 * `useWallet` asks for the lightbulb route's chain).
 */
export function useArcWallet(): ArcWallet {
  const account = useAccount();
  const config = useConfig();
  const { connectors, connectAsync, isPending } = useConnect();
  const { switchChainAsync, isPending: switching } = useSwitchChain();
  const [error, setError] = useState<string | null>(null);
  const arcKnown = config.chains.some((c) => c.id === X402.arcChainId);
  const injected = connectors.find((c) => c.type === "injected");
  const connected = account.status === "connected";
  return {
    address: account.address,
    connected,
    connecting: account.status === "connecting" || account.status === "reconnecting",
    reconnecting: account.status === "reconnecting",
    onArc: connected && account.chainId === X402.arcChainId,
    busy: isPending || switching,
    error,
    connect: () => {
      setError(null);
      if (!injected) return setError("No browser wallet found. Install one, such as MetaMask, to buy a test picture.");
      connectAsync({ connector: injected, ...(arcKnown && { chainId: X402.arcChainId }) }).catch((e) => setError(walletErrorText(e)));
    },
    switchToArc: () => {
      setError(null);
      switchChainAsync({ chainId: X402.arcChainId }).catch((e) => setError(walletErrorText(e)));
    },
  };
}

/** True once `ms` have passed since the component mounted: a slow load says why it waits. */
export function useAfter(ms: number): boolean {
  const [after, setAfter] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setAfter(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return after;
}

/** The line a panel shows while a first read takes long: the public RPC is shared and rate-limits. */
export const BUSY_TEXT = "Arc's public test network is slow or busy right now; still reading.";

/** The current time in seconds, updated every `ms`, for "12 min ago" and "42 min left". */
export function useNow(ms = POLL_MS): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
