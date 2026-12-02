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

export function countOfflineSalesRequiringReconciliation(sales: unknown): number {
  // Uma raiz que não seja array (ou JSON ilegível) representa uma fila
  // que requer intervenção; não pode desaparecer do indicador de alerta.
  if (!Array.isArray(sales)) return 1;
  return sales.filter((sale) => {
    if (!sale || typeof sale !== "object") return true;
    const entry = sale as Record<string, unknown>;
    return (
      typeof entry.operatorId !== "string" || entry.operatorId.length === 0 ||
      typeof entry.id !== "string" || entry.id.length === 0 ||
      typeof entry.jogoId !== "string" || entry.jogoId.length === 0 ||
      !Number.isInteger(entry.quantidade) ||
      typeof entry.metodoPagamento !== "string" ||
      typeof entry.timestamp !== "number"
    );
  }).length;
}

function offlineSaleIdentity(sale: unknown): string | null {
  if (!sale || typeof sale !== "object") return null;
  const entry = sale as { operatorId?: unknown; idempotencyKey?: unknown; id?: unknown };
  const key = typeof entry.idempotencyKey === "string" && entry.idempotencyKey
    ? entry.idempotencyKey
    : typeof entry.id === "string" && entry.id
      ? entry.id
      : null;
  if (!key) return null;
  const operatorId = typeof entry.operatorId === "string" && entry.operatorId
    ? entry.operatorId
    : "legacy";
  return `${operatorId}:${key}`;
}

export function preserveConcurrentOfflineSales<T>(
  latest: T[],
  syncing: T[],
): T[] {
  const syncingKeys = new Set(
    syncing.map(offlineSaleIdentity).filter((key): key is string => key !== null),
  );
  // Entradas desconhecidas/corruptas são preservadas para recuperação manual;
  // nunca são descartadas como efeito colateral da sincronização.
  return latest.filter((sale) => {
    const identity = offlineSaleIdentity(sale);
    return identity === null || !syncingKeys.has(identity);
  });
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
          if (!Array.isArray(parsed)) {
            setUnassignedSalesCount(countOfflineSalesRequiringReconciliation(parsed));
          } else {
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
            // Contabilizar também entradas malformadas: são preservadas, mas
            // não podem ficar invisíveis nem ser confundidas com vendas atribuídas.
            setUnassignedSalesCount(countOfflineSalesRequiringReconciliation(parsed));
            // Não reescrever a fila durante o carregamento: entradas inválidas
            // ou de versões antigas podem representar vendas por recuperar.
            // A normalização é feita apenas em memória; o armazenamento original
            // permanece intacto até existir uma operação explícita de reconciliação.
          }
        }
      } catch {
        // JSON inválido também fica preservado no armazenamento e exige
        // reconciliação manual; manter o alerta visível ao operador.
        setUnassignedSalesCount(1);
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
      if (stored && !Array.isArray(current)) {
        throw new Error("A fila offline não tem um formato reconhecido; não será sobrescrita.");
      }
      const queue = Array.isArray(current) ? current : [];
      const saleWithOperator: PendingSale = { ...sale, operatorId };
      if (queue.some((item) => item?.idempotencyKey === saleWithOperator.idempotencyKey && item?.operatorId === operatorId)) {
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
      const latestQueue = storedAfterSync ? JSON.parse(storedAfterSync) as unknown : [];
      if (!Array.isArray(latestQueue)) {
        throw new Error("A fila offline foi alterada para um formato não reconhecido; foi preservada.");
      }
      const concurrentSales = preserveConcurrentOfflineSales(latestQueue, pendingSales);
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
