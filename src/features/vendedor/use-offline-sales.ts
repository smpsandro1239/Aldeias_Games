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

export function isSyncableOfflineSale(sale: unknown): boolean {
  if (!sale || typeof sale !== "object") return false;
  const entry = sale as Record<string, unknown>;
  return (
    typeof entry.operatorId === "string" && entry.operatorId.length > 0 &&
    typeof entry.id === "string" && entry.id.length > 0 &&
    typeof entry.jogoId === "string" && entry.jogoId.length > 0 &&
    Number.isInteger(entry.quantidade) && Number(entry.quantidade) > 0 &&
    // Offline é exclusivamente dinheiro. MB WAY/cartão nunca podem ser
    // criados ou retomados pela fila local.
    entry.metodoPagamento === "dinheiro" &&
    typeof entry.timestamp === "number" && Number.isFinite(entry.timestamp) && entry.timestamp > 0 &&
    (entry.numeros === undefined || (
      Array.isArray(entry.numeros) && entry.numeros.every(Number.isInteger)
    ))
  );
}

export function countOfflineSalesRequiringReconciliation(sales: unknown): number {
  // Uma raiz que não seja array (ou JSON ilegível) representa uma fila
  // que requer intervenção; não pode desaparecer do indicador de alerta.
  if (!Array.isArray(sales)) return 1;
  return sales.filter((sale) => !isSyncableOfflineSale(sale)).length;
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

export function mergeOfflineSalesAfterSync<T>(latest: T[], syncing: T[], failed: T[]): T[] {
  const latestKeys = new Set(
    latest.map(offlineSaleIdentity).filter((key): key is string => key !== null),
  );
  // Não reintroduzir uma venda que outro separador já removeu após obter
  // confirmação do servidor. Só reter falhas que continuam na fila partilhada.
  const stillFailed = failed.filter((sale) => {
    const identity = offlineSaleIdentity(sale);
    return identity !== null && latestKeys.has(identity);
  });
  const failedKeys = new Set(
    stillFailed.map(offlineSaleIdentity).filter((key): key is string => key !== null),
  );
  const concurrent = preserveConcurrentOfflineSales(latest, syncing);
  return [
    ...stillFailed,
    ...concurrent.filter((sale) => {
      const identity = offlineSaleIdentity(sale);
      return identity === null || !failedKeys.has(identity);
    }),
  ];
}

const OFFLINE_SALES_KEY = "aldeias_offline_sales";
const OFFLINE_SALES_LOCK = "aldeias_offline_sales:exclusive";

type OfflineLockManager = Pick<LockManager, "request">;

export function withOfflineSalesLock<T>(
  task: () => Promise<T>,
  lockManager: OfflineLockManager | null = typeof navigator !== "undefined" ? navigator.locks : null,
): Promise<T> {
  if (!lockManager) {
    return Promise.reject(new Error("Este navegador não disponibiliza bloqueios seguros entre separadores. A fila offline foi preservada."));
  }
  // A Web Locks API aguarda a Promise devolvida pelo callback; algumas
  // versões de lib.dom tipam o callback como síncrono, pelo que preservamos
  // o contrato assíncrono real através desta conversão de tipo.
  const callback = (() => task()) as unknown as (lock: Lock | null) => T;
  return lockManager.request<T>(OFFLINE_SALES_LOCK, { mode: "exclusive" }, callback);
}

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
            const validSales = parsed.filter(isSyncableOfflineSale).map((sale) => ({
              ...sale,
              // Filas legacy sem chave usam o ID original como identidade
              // estável; uma chave vazia nunca é enviada ao servidor.
              idempotencyKey: typeof sale.idempotencyKey === "string" && sale.idempotencyKey.length > 0
                ? sale.idempotencyKey
                : sale.id,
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

  const saveOfflineSale = useCallback(async (sale: Omit<PendingSale, "operatorId">): Promise<boolean> => {
    if (!operatorId) {
      toast.error("Não foi possível identificar a sessão do vendedor. A venda não foi guardada offline.");
      return false;
    }
    try {
      return await withOfflineSalesLock(async () => {
        const saleWithOperator: PendingSale = { ...sale, operatorId };
        if (!isSyncableOfflineSale(saleWithOperator) ||
            typeof saleWithOperator.idempotencyKey !== "string" ||
            saleWithOperator.idempotencyKey.length === 0) {
          toast.error("Só é possível guardar offline vendas em dinheiro com dados válidos. O registo exige reconciliação.");
          return false;
        }
        const stored = localStorage.getItem(OFFLINE_SALES_KEY);
        const current = stored ? JSON.parse(stored) as PendingSale[] : [];
        if (stored && !Array.isArray(current)) {
          throw new Error("A fila offline não tem um formato reconhecido; não será sobrescrita.");
        }
        const queue = Array.isArray(current) ? current : [];
        if (queue.some((item) => item?.idempotencyKey === saleWithOperator.idempotencyKey && item?.operatorId === operatorId)) {
          setPendingSales(selectOfflineSalesForOperator(queue, operatorId));
          return true;
        }
        const updated = [...queue, saleWithOperator];
        localStorage.setItem(OFFLINE_SALES_KEY, JSON.stringify(updated));
        setPendingSales(selectOfflineSalesForOperator(updated, operatorId));
        return true;
      });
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
        if (!isSyncableOfflineSale(sale) || sale.operatorId !== operatorId) {
          failedSales.push(sale);
          continue;
        }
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

      await withOfflineSalesLock(async () => {
        const storedAfterSync = localStorage.getItem(OFFLINE_SALES_KEY);
        const latestQueue = storedAfterSync ? JSON.parse(storedAfterSync) as unknown : [];
        if (!Array.isArray(latestQueue)) {
          throw new Error("A fila offline foi alterada para um formato não reconhecido; foi preservada.");
        }
        const remainingSales = mergeOfflineSalesAfterSync(latestQueue, pendingSales, failedSales);
        if (remainingSales.length > 0) {
          localStorage.setItem(OFFLINE_SALES_KEY, JSON.stringify(remainingSales));
        } else {
          localStorage.removeItem(OFFLINE_SALES_KEY);
        }
        setPendingSales(selectOfflineSalesForOperator(remainingSales, operatorId));
        setUnassignedSalesCount(countOfflineSalesRequiringReconciliation(remainingSales));
      });

      const sincronizadas = pendingSales.length - failedSales.length;
      if (failedSales.length > 0 && sincronizadas > 0) {
        toast.warning(sincronizadas + " venda(s) sincronizada(s); " + failedSales.length + " continuam pendentes");
      } else if (failedSales.length > 0) {
        toast.error(failedSales.length + " venda(s) continuam pendentes e não foram removidas");
      } else {
        toast.success(sincronizadas + " venda(s) sincronizada(s)");
      }
    } catch (error) {
      // A falha ao adquirir o lock ou a consolidar a fila nunca pode limpar
      // entradas locais. O servidor pode já ter confirmado a venda; o retry
      // reutiliza a mesma chave e obtém a resposta idempotente.
      console.error("Não foi possível consolidar a fila offline:", error);
      toast.error("Não foi possível actualizar a fila offline em segurança. As vendas foram preservadas para nova tentativa.");
    } finally {
      syncInProgressRef.current = false;
    }
  }, [pendingSales, onSell, operatorId]);

  // Retry periódico: recupera falhas transitórias mesmo sem novo evento online.
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      if (navigator.onLine && pendingSales.length > 0) {
        void syncOfflineSales();
      }
    }, 30_000);

    return () => window.clearInterval(intervalId);
  }, [pendingSales.length, syncOfflineSales]);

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
