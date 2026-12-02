"use client";

import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react";

interface WalletContextValue {
  saldo: number;
  loading: boolean;
  refreshBalance: () => Promise<void>;
}

const WalletContext = createContext<WalletContextValue>({
  saldo: 0,
  loading: true,
  refreshBalance: async () => {},
});

export function useWallet() {
  return useContext(WalletContext);
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [saldo, setSaldo] = useState(0);
  const [loading, setLoading] = useState(true);

  const refreshBalance = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch("/api/wallet", { signal });
      if (signal?.aborted) return;
      if (res.ok) {
        const data = await res.json();
        if (!signal?.aborted && data.saldo !== undefined) {
          setSaldo(data.saldo);
        }
      }
    } catch {
      // Silently ignore aborted or transient balance refreshes.
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => refreshBalance(controller.signal));
    return () => controller.abort();
  }, [refreshBalance]);

  return (
    <WalletContext.Provider value={{ saldo, loading, refreshBalance }}>
      {children}
    </WalletContext.Provider>
  );
}
