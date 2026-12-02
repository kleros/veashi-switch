import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { Hex } from "viem";
import type { KlerosX402PaymentStatus } from "kleros-x402-sdk";
import { readFolder } from "./folder";
import { noTxs, pollMs, type FollowRead } from "./model";
import { readCaseLinks, readCourt, readLinks, readStatus } from "./read";

/** How long a payment the escrow does not know is read again for: a payment just made shows within seconds. */
export const NOT_FOUND_MS = 5 * 60_000;
/** After a failed read with nothing on screen yet, the next try comes this much later. */
const AFTER_ERROR_MS = 20_000;

/**
 * One payment, in two queries: the stage first, so the answer shows as soon as the chains give it, then the transaction
 * links. The stage is read again while it moves and no longer once final; a payment not found is read again for a few
 * minutes. A failed read keeps the last good one on screen (react-query keeps `data` and sets `error`) and is retried
 * with a growing wait; with nothing on screen yet, the page keeps trying every 20 s.
 */
export function useFollow(hash: Hex | null) {
  const [startedAt] = useState(() => Date.now());
  const stage = useQuery({
    queryKey: ["x402-follow", hash?.toLowerCase()],
    queryFn: () => readStatus(hash!),
    enabled: hash !== null,
    retry: 2,
    retryDelay: (attempt) => Math.min(20_000, 3_000 * 2 ** attempt),
    refetchOnWindowFocus: false,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return query.state.status === "error" ? AFTER_ERROR_MS : false;
      if (data.status.stage === "not-found" && Date.now() - startedAt > NOT_FOUND_MS) return false;
      return pollMs(data.status) ?? false;
    },
  });
  const links = useQuery({
    queryKey: ["x402-follow-links", hash?.toLowerCase(), stage.data?.readAt],
    queryFn: () => readLinks(hash!, stage.data!.status),
    enabled: !!stage.data && stage.data.status.stage !== "not-found",
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    retry: 0,
    refetchOnWindowFocus: false,
  });
  const s = stage.data;
  const read: FollowRead | undefined = s && {
    status: s.status,
    readAt: s.readAt,
    ...(s.court && { court: s.court }),
    txs: links.data?.txs ?? { ...noTxs(), ...(s.authorized && { authorized: s.authorized }) },
    ...(links.data?.linksError && { linksError: links.data.linksError }),
  };
  const notFoundPolling = s?.status.stage === "not-found" && Date.now() - startedAt <= NOT_FOUND_MS;
  return { query: stage, read, linksLoading: links.isFetching && !links.data, notFoundPolling };
}

/**
 * The payment page's read for a status another page polls itself (the buy page while its case is in court), again each
 * time that page read the status (`readAt`); Arc's RPC rate-limits bursts, so the status is not read a second time.
 * An open case's period is read on its own, from Arbitrum alone, so the jurors' node does not wait for the links' log
 * scans, as readStatus reads it beside the status for the payment page. The links start where that page's reads do
 * (`start`). Undefined while off or before the first status.
 */
export function useCaseRead(
  hash: Hex,
  status: KlerosX402PaymentStatus | undefined,
  readAt: number,
  on: boolean,
  start?: { fromBlock?: bigint; homeFromBlock?: bigint },
): FollowRead | undefined {
  const caseNumber = status?.dispute?.step === "case-open" ? status.dispute.caseNumber : undefined;
  const court = useQuery({
    queryKey: ["x402-case-court", hash.toLowerCase(), readAt],
    // react-query takes no undefined: a court that did not answer is null
    queryFn: async () => (await readCourt(caseNumber!)) ?? null,
    enabled: on && caseNumber !== undefined,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    retry: 0,
    refetchOnWindowFocus: false,
  });
  const links = useQuery({
    queryKey: ["x402-case-links", hash.toLowerCase(), readAt],
    queryFn: () => readCaseLinks(hash, status!, start),
    enabled: on && !!status?.dispute,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    retry: 0,
    refetchOnWindowFocus: false,
  });
  if (!on || !status) return undefined;
  const data = links.data;
  return {
    status,
    readAt,
    txs: data?.txs ?? noTxs(),
    ...(caseNumber !== undefined && court.data && { court: court.data }),
    ...(data?.linksError && { linksError: data.linksError }),
  };
}

/**
 * The agreement folder: what is pinned does not change, so a full read is kept. A read the gateway did not fully
 * answer is tried again twice, 10 then 20 s later; the panel also offers Try again.
 */
export function useFolder(uri: string | undefined, salt: bigint | undefined) {
  return useQuery({
    queryKey: ["x402-folder", uri, salt?.toString()],
    queryFn: () => readFolder(uri!, salt!),
    enabled: !!uri && salt !== undefined,
    staleTime: Infinity,
    retry: 0,
    refetchOnWindowFocus: false,
    refetchInterval: (query) => (query.state.data?.failed && query.state.dataUpdateCount < 3 ? 10_000 * query.state.dataUpdateCount : false),
  });
}

/** The local clock, ticking every `ms` while `on`. */
export function useClock(on: boolean, ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [on, ms]);
  return now;
}
