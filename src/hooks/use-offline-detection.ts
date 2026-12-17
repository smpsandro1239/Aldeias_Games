'use client';

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { toast } from 'sonner';

function subscribeToOnlineStatus(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);

  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

function getOnlineSnapshot() {
  return navigator.onLine;
}

function getServerOnlineSnapshot() {
  return true;
}

type RetryRequest = {
  url: string;
  options: RequestInit;
  resolve: (response: Response) => void;
  reject: (error: Error) => void;
};

/**
 * Hook que detecta o estado online/offline do browser e mostra notificações.
 * Os pedidos feitos sem ligação ficam em fila e são reenviados quando a ligação regressa.
 */
export function useOfflineDetection() {
  const isOnline = useSyncExternalStore(
    subscribeToOnlineStatus,
    getOnlineSnapshot,
    getServerOnlineSnapshot,
  );
  const wasOfflineRef = useRef(
    typeof navigator !== 'undefined' && !navigator.onLine,
  );
  const retryQueueRef = useRef<RetryRequest[]>([]);

  const processRetryQueue = useCallback(async () => {
    const queue = retryQueueRef.current;
    retryQueueRef.current = [];

    for (const item of queue) {
      try {
        const response = await fetch(item.url, item.options);
        item.resolve(response);
      } catch (error) {
        item.reject(
          error instanceof Error ? error : new Error(String(error)),
        );
      }
    }
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        toast.success('Conexão restaurada!');
        void processRetryQueue();
      }
    };

    const handleOffline = () => {
      wasOfflineRef.current = true;
      toast.error('Sem ligação à internet. As operações serão retidas.', {
        duration: Infinity,
        id: 'offline-toast',
      });
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [processRetryQueue]);

  const fetchWithRetry = useCallback(
    async (url: string, options: RequestInit = {}): Promise<Response> => {
      if (!navigator.onLine) {
        return new Promise((resolve, reject) => {
          retryQueueRef.current.push({ url, options, resolve, reject });
          toast.info(
            'Pedido em fila. Será enviado quando a ligação for restaurada.',
            { id: `queue-${url}` },
          );
        });
      }

      try {
        return await fetch(url, options);
      } catch (error) {
        if (!navigator.onLine) {
          wasOfflineRef.current = true;
          return new Promise((resolve, reject) => {
            retryQueueRef.current.push({ url, options, resolve, reject });
            toast.info('Pedido em fila para retry automático.', {
              id: `retry-${url}`,
            });
          });
        }

        throw error;
      }
    },
    [],
  );

  return { isOnline, fetchWithRetry };
}
