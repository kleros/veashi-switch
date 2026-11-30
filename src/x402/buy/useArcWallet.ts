// The buy flow's wallet: always on Arc testnet, whatever route the lightbulb pages picked. Connect asks for Arc; every
// prompt first switches the wallet to Arc (wagmi's injected connector adds the chain when the wallet lacks it, 4902),
// then takes wagmi's connector client, which turns viem's retries off so a prompt is never asked twice.
import { useCallback, useState } from "react";
import { useAccount, useConfig, useConnect, useDisconnect } from "wagmi";
import { getAccount, getWalletClient, switchChain } from "wagmi/actions";
import type { Address } from "viem";
import { X402 } from "../config";
import type { ArcWalletClient } from "./signer";
import { firstLine, isUnknownChain, isWalletRefusal } from "./walletErrors";

export interface ArcWallet {
  address: Address | null;
  onArc: boolean;
  connecting: boolean;
  /** Connectors the visitor can pick: the browser wallet, and on a dev build the dev test signer. */
  options: { id: string; label: string }[];
  busy: boolean;
  error: string | null;
  connect(id: string): Promise<void>;
  switchToArc(): Promise<void>;
  disconnect(): void;
  /** The wallet client on Arc, for one prompt: switches first. */
  client(): Promise<ArcWalletClient>;
}

/** A switch or connect error in a sentence. */
export function walletProblem(e: unknown, action: "connect" | "switch"): string {
  if (isWalletRefusal(e))
    return action === "connect"
      ? "The connection was cancelled in your wallet."
      : "The switch to Arc Testnet was cancelled in your wallet.";
  if (isUnknownChain(e))
    return "Your wallet does not know Arc Testnet and did not add it. Add the network in your wallet, then try again.";
  if (/provider not found|no provider/i.test(String(e))) return "No browser wallet found. Install one to buy the picture.";
  return firstLine(e);
}

export function useArcWallet(): ArcWallet {
  const config = useConfig();
  const account = useAccount();
  const { connectors, connectAsync, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const injected = connectors.find((c) => c.type === "injected");
  // lane 4's dev wallet (dev builds only): any other connector the config offers on a dev build
  const dev = import.meta.env.DEV ? connectors.filter((c) => c.type !== "injected") : [];
  const options = [
    ...(injected ? [{ id: injected.uid, label: "Connect wallet" }] : []),
    ...dev.map((c) => ({ id: c.uid, label: `Use ${c.name}` })),
  ];

  const connect = useCallback(
    async (id: string) => {
      const connector = connectors.find((c) => c.uid === id);
      setError(null);
      if (!connector) return setError("No browser wallet found. Install one to buy the picture.");
      setBusy(true);
      try {
        await connectAsync({ connector, chainId: X402.arcChainId });
      } catch (e) {
        setError(walletProblem(e, "connect"));
      } finally {
        setBusy(false);
      }
    },
    [connectors, connectAsync],
  );

  const switchToArc = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      await switchChain(config, { chainId: X402.arcChainId });
    } catch (e) {
      setError(walletProblem(e, "switch"));
    } finally {
      setBusy(false);
    }
  }, [config]);

  const client = useCallback(async (): Promise<ArcWalletClient> => {
    const now = getAccount(config);
    if (now.status !== "connected") throw new Error("Connect a wallet first.");
    if (now.chainId !== X402.arcChainId) await switchChain(config, { chainId: X402.arcChainId });
    return (await getWalletClient(config, { chainId: X402.arcChainId })) as ArcWalletClient;
  }, [config]);

  const connected = account.status === "connected";
  return {
    address: connected ? (account.address ?? null) : null,
    onArc: connected && account.chainId === X402.arcChainId,
    connecting: account.status === "connecting" || account.status === "reconnecting",
    options,
    busy: busy || isPending,
    error,
    connect,
    switchToArc,
    disconnect: () => {
      setError(null);
      disconnect();
    },
    client,
  };
}
