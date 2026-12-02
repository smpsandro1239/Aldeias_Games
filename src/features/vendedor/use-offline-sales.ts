"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { toast } from "sonner";

interface PendingSale {
  id: string;
  operatorId: string;
  jogoId: string;
  quantidade: number;
  metodoPagamento: string;
  numeros?: number[];
  dadosCliente?: { nome: string; telefone?: string; email?: string };
  idempotencyKey: string;
  timestamp: number;
}

export function selectOfflineSalesForOperator<T extends { operatorId?: string }>(sales: T[], operatorId: string): T[] {
  return sales.filter((sale) => sale.operatorId === operatorId);
}

export function preserveConcurrentOfflineSales<T extends { operatorId?: string; idempotencyKey?: string }>(
  latest: T[],
  syncing: T[],
): T[] {
  const syncingKeys = new Set(syncing.map((sale) => `${sale.operatorId || "legacy"}:${sale.idempotencyKey || ""}`));
  return latest.filter((sale) => !syncingKeys.has(`${sale.operatorId || "legacy"}:${sale.idempotencyKey || ""}`));
}

const OFFLINE_SALES_KEY = "aldeias_offline_sales";

export function useOfflineSales(onSell: (data: any, idempotencyKey?: string) => Promise<any>, operatorId: string) {
  const [isOnline, setIsOnline] = useState(false);
  const syncInProgressRef = useRef(false);
  const [pendingSales, setPendingSales] = useState<PendingSale[]>([]);
  const [unassignedSalesCount, setUnassignedSalesCount] = useState(0);

  useEffect(() => {
    let active = true;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    void Promise.resolve().then(() => {
      if (!active) return;
      setIsOnline(navigator.onLine);
      setPendingSales([]);
      setUnassignedSalesCount(0);
      if (!operatorId) return;
      try {
        const saved = localStorage.getItem(OFFLINE_SALES_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            const validSales = parsed.filter((sale) =>
              sale && typeof sale.id === "string" &&
              (sale.operatorId === undefined || typeof sale.operatorId === "string") &&
              typeof sale.jogoId === "string" &&
              Number.isInteger(sale.quantidade) &&
              typeof sale.metodoPagamento === "string" &&
              (sale.numeros === undefined || (Array.isArray(sale.numeros) && sale.numeros.every(Number.isInteger))) &&
              typeof sale.timestamp === "number",
            ).map((sale) => ({
              ...sale,
              idempotencyKey: typeof sale.idempotencyKey === "string" ? sale.idempotencyKey : sale.id,
            })) as PendingSale[];
            setPendingSales(selectOfflineSalesForOperator(validSales, operatorId));
            setUnassignedSalesCount(validSales.filter((sale) => !sale.operatorId).length);
            // Vendas anteriores à associação por operador ficam preservadas, mas
            // nunca são sincronizadas automaticamente para uma conta diferente.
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
  }, [operatorId]);

  const saveOfflineSale = useCallback((sale: Omit<PendingSale, "operatorId">): boolean => {
    if (!operatorId) {
      toast.error("Não foi possível identificar a sessão do vendedor. A venda não foi guardada offline.");
      return false;
    }
    try {
      const stored = localStorage.getItem(OFFLINE_SALES_KEY);
      const current = stored ? JSON.parse(stored) as PendingSale[] : [];
      const queue = Array.isArray(current) ? current : [];
      const saleWithOperator: PendingSale = { ...sale, operatorId };
      if (queue.some((item) => item.idempotencyKey === saleWithOperator.idempotencyKey && item.operatorId === operatorId)) {
        setPendingSales(selectOfflineSalesForOperator(queue, operatorId));
        return true;
      }
      const updated = [...queue, saleWithOperator];
      localStorage.setItem(OFFLINE_SALES_KEY, JSON.stringify(updated));
      setPendingSales(selectOfflineSalesForOperator(updated, operatorId));
      return true;
    } catch (error) {
      console.error("Não foi possível guardar a venda offline:", error);
      toast.error("Não foi possível guardar a venda neste dispositivo. Não feche esta página e tente novamente.");
      return false;
    }
  }, [operatorId]);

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

      const failedKeys = new Set(failedSales.map((sale) =>
        `${sale.operatorId || "legacy"}:${sale.idempotencyKey}`
      ));
      const storedAfterSync = localStorage.getItem(OFFLINE_SALES_KEY);
      const latestQueue = storedAfterSync ? JSON.parse(storedAfterSync) as PendingSale[] : [];
      const concurrentSales = Array.isArray(latestQueue)
        ? preserveConcurrentOfflineSales(latestQueue, pendingSales)
        : [];
      const remainingSales = [
        ...failedSales,
        ...concurrentSales.filter((sale) =>
          !failedKeys.has(`${sale.operatorId || "legacy"}:${sale.idempotencyKey || ""}`)
        ),
      ];
      if (remainingSales.length > 0) {
        localStorage.setItem(OFFLINE_SALES_KEY, JSON.stringify(remainingSales));
      } else {
        localStorage.removeItem(OFFLINE_SALES_KEY);
      }
      setPendingSales(selectOfflineSalesForOperator(remainingSales, operatorId));

      const sincronizadas = pendingSales.length - failedSales.length;
      if (failedSales.length > 0 && sincronizadas > 0) {
        toast.warning(sincronizadas + " venda(s) sincronizada(s); " + failedSales.length + " continuam pendentes");
      } else if (failedSales.length > 0) {
        toast.error(failedSales.length + " venda(s) continuam pendentes e não foram removidas");
      } else {
        toast.success(sincronizadas + " venda(s) sincronizada(s)");
      }
    } finally {
      syncInProgressRef.current = false;
    }
  }, [pendingSales, onSell, operatorId]);

  // Auto-sync after the initial queue load or when connectivity returns.
  useEffect(() => {
    if (isOnline && pendingSales.length > 0) {
      void Promise.resolve().then(syncOfflineSales);
    }
  }, [isOnline]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    isOnline,
    pendingSales,
    unassignedSalesCount,
    saveOfflineSale,
    syncOfflineSales,
  };
}
