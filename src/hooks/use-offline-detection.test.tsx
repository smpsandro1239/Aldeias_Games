import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { useOfflineDetection } from './use-offline-detection';

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

function setOnlineStatus(isOnline: boolean) {
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    value: isOnline,
  });
  window.dispatchEvent(new Event(isOnline ? 'online' : 'offline'));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  setOnlineStatus(true);
});

describe('useOfflineDetection', () => {
  it('reflects connectivity changes and drains queued requests after reconnection', async () => {
    setOnlineStatus(true);
    const response = { ok: true, status: 200 } as Response;
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetchMock);

    let hookResult: ReturnType<typeof useOfflineDetection> | undefined;
    function HookHarness() {
      hookResult = useOfflineDetection();
      return null;
    }

    const container = document.createElement('div');
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(createElement(HookHarness));
      });

      expect(hookResult?.isOnline).toBe(true);

      await act(async () => {
        setOnlineStatus(false);
      });

      expect(hookResult?.isOnline).toBe(false);

      let queuedRequest!: Promise<Response>;
      await act(async () => {
        queuedRequest = hookResult!.fetchWithRetry('/api/test', {
          method: 'POST',
        });
      });

      expect(fetchMock).not.toHaveBeenCalled();
      expect(toast.info).toHaveBeenCalledTimes(1);

      await act(async () => {
        setOnlineStatus(true);
      });

      await expect(queuedRequest).resolves.toBe(response);
      expect(hookResult?.isOnline).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith('/api/test', { method: 'POST' });
      expect(toast.success).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => {
        root.unmount();
      });
    }
  });
});
