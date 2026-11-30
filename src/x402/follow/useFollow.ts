import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Hex } from "viem";
import { readFolder } from "./folder";
import { pollMs } from "./model";
import { readFollow } from "./read";

/**
 * One payment, read again while it moves and no longer once final. A failed read keeps the last good one on screen
 * (react-query keeps `data` and sets `error`); viem already retries each call, so one retry is enough here.
 */
export function useFollow(hash: Hex | null) {
  return useQuery({
    queryKey: ["x402-follow", hash?.toLowerCase()],
    queryFn: () => readFollow(hash!),
    enabled: hash !== null,
    retry: 1,
    refetchOnWindowFocus: false,
    refetchInterval: (query) => {
      const data = query.state.data;
      return data ? (pollMs(data.status) ?? false) : false;
    },
  });
}

/** The agreement folder, read once: what is pinned does not change. */
export function useFolder(uri: string | undefined, salt: bigint | undefined) {
  return useQuery({
    queryKey: ["x402-folder", uri, salt?.toString()],
    queryFn: () => readFolder(uri!, salt!),
    enabled: !!uri && salt !== undefined,
    staleTime: Infinity,
    retry: 0,
    refetchOnWindowFocus: false,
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
