"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { toast } from "sonner";

interface PendingSale {
  id: string;
  jogoId: string;
  quantidade: number;
  metodoPagamento: string;
  numeros?: number[];
  dadosCliente?: { nome: string; telefone?: string; email?: string };
  idempotencyKey: string;
  timestamp: number;
}

const OFFLINE_SALES_KEY = "aldeias_offline_sales";

export function useOfflineSales(onSell: (data: any, idempotencyKey?: string) => Promise<any>) {
  const [isOnline, setIsOnline] = useState(false);
  const syncInProgressRef = useRef(false);
  const [pendingSales, setPendingSales] = useState<PendingSale[]>([]);

  useEffect(() => {
    let active = true;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    void Promise.resolve().then(() => {
      if (!active) return;
      setIsOnline(navigator.onLine);
      try {
        const saved = localStorage.getItem(OFFLINE_SALES_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            const validSales = parsed.filter((sale) =>
              sale && typeof sale.id === "string" &&
              typeof sale.jogoId === "string" &&
              Number.isInteger(sale.quantidade) &&
              typeof sale.metodoPagamento === "string" &&
              (sale.numeros === undefined || (Array.isArray(sale.numeros) && sale.numeros.every(Number.isInteger))) &&
              typeof sale.timestamp === "number",
            ).map((sale) => ({
              ...sale,
              idempotencyKey: typeof sale.idempotencyKey === "string" ? sale.idempotencyKey : sale.id,
            })) as PendingSale[];
            setPendingSales(validSales);
            localStorage.setItem(OFFLINE_SALES_KEY, JSON.stringify(validSales));
          }
        }
      } catch {
        console.error("Erro ao carregar vendas offline");
      }
    });

    return () => {
      active = false;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  const saveOfflineSale = useCallback((sale: PendingSale) => {
    setPendingSales(prev => {
      const updated = [...prev, sale];
      localStorage.setItem(OFFLINE_SALES_KEY, JSON.stringify(updated));
      return updated;
    });
  }, []);

  const syncOfflineSales = useCallback(async () => {
    if (!navigator.onLine || pendingSales.length === 0 || syncInProgressRef.current) return;
    syncInProgressRef.current = true;

    try {
      const failedSales: PendingSale[] = [];

      for (const sale of pendingSales) {
        try {
          const result = await onSell({
            jogoId: sale.jogoId,
            quantidade: sale.quantidade,
            metodoPagamento: sale.metodoPagamento,
            numeros: sale.numeros,
            dadosCliente: sale.dadosCliente,
          }, sale.idempotencyKey);
          if (result?.success !== true) failedSales.push(sale);
        } catch (error) {
          console.error("Erro ao sincronizar venda:", error);
          failedSales.push(sale);
        }
      }

      setPendingSales(failedSales);
      if (failedSales.length > 0) {
        localStorage.setItem(OFFLINE_SALES_KEY, JSON.stringify(failedSales));
        const sincronizadas = pendingSales.length - failedSales.length;
        if (sincronizadas > 0) {
          toast.warning(`${sincronizadas} venda(s) sincronizada(s); ${failedSales.length} continuam pendentes`);
        } else {
          toast.error(`${failedSales.length} venda(s) continuam pendentes e não foram removidas`);
        }
      } else {
        localStorage.removeItem(OFFLINE_SALES_KEY);
        toast.success(`${pendingSales.length} venda(s) sincronizada(s)`);
      }
    } finally {
      syncInProgressRef.current = false;
    }
  }, [pendingSales, onSell]);

  // Auto-sync after the initial queue load or when connectivity returns.
  useEffect(() => {
    if (isOnline && pendingSales.length > 0) {
      void Promise.resolve().then(syncOfflineSales);
    }
  }, [isOnline]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    isOnline,
    pendingSales,
    saveOfflineSale,
    syncOfflineSales,
  };
}
