import { useEffect } from 'react';

import { isDenied, sessionRequest } from '../components/auth/sessionValidation';

export function startHeartbeat(accessToken: string) {
  let stopped = false;
  let inFlight = false;
  let controller: AbortController | null = null;

  async function sendHeartbeat() {
    if (stopped || inFlight) return;

    inFlight = true;

    const requestController = new AbortController();
    controller = requestController;

    const timeout = window.setTimeout(() => {
      requestController.abort();
    }, 8000);

    try {
      await sessionRequest<void>(accessToken, '/auth/heartbeat', {
        method: 'POST',
        signal: requestController.signal,
      });
    } catch (error) {
      if (isDenied(error)) stop();
    } finally {
      window.clearTimeout(timeout);
      inFlight = false;

      if (controller === requestController) {
        controller = null;
      }
    }
  }

  function handleVisibilityChange() {
    if (document.visibilityState === 'visible') {
      void sendHeartbeat();
    }
  }

  // Send immediately after sign-in or session restoration.
  void sendHeartbeat();

  const interval = window.setInterval(() => {
    void sendHeartbeat();
  }, 30000);

  document.addEventListener('visibilitychange', handleVisibilityChange);

  window.addEventListener('online', sendHeartbeat);

  function stop() {
    stopped = true;
    window.clearInterval(interval);
    controller?.abort();

    document.removeEventListener('visibilitychange', handleVisibilityChange);

    window.removeEventListener('online', sendHeartbeat);
  }
  return stop;
}

export function useHeartbeat(accessToken: string | undefined) {
  useEffect(
    () => (accessToken ? startHeartbeat(accessToken) : undefined),
    [accessToken]
  );
}
