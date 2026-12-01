import { act, renderHook } from '@testing-library/react';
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

    const { result } = renderHook(() => useOfflineDetection());

    expect(result.current.isOnline).toBe(true);

    act(() => {
      setOnlineStatus(false);
    });

    expect(result.current.isOnline).toBe(false);

    let queuedRequest!: Promise<Response>;
    act(() => {
      queuedRequest = result.current.fetchWithRetry('/api/test', {
        method: 'POST',
      });
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledTimes(1);

    act(() => {
      setOnlineStatus(true);
    });

    await expect(queuedRequest).resolves.toBe(response);
    expect(result.current.isOnline).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/test', { method: 'POST' });
    expect(toast.success).toHaveBeenCalledTimes(1);
  });
});
