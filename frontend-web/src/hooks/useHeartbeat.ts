import { useEffect } from 'react';

export function useHeartbeat(accessToken: string | undefined) {
  useEffect(() => {
    if (!accessToken) return;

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
        const response = await fetch('/api/v1/auth/heartbeat', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`
          },
          signal: requestController.signal
        });

        // Stop sending this token if the backend rejects the session.
        if (response.status === 401 || response.status === 403) {
          stopped = true;
        }
      } catch {
        // A network failure should not interrupt the user's work.
        // The next scheduled heartbeat will retry.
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

    document.addEventListener(
      'visibilitychange',
      handleVisibilityChange
    );

    window.addEventListener('online', sendHeartbeat);

    return () => {
      stopped = true;
      window.clearInterval(interval);
      controller?.abort();

      document.removeEventListener(
        'visibilitychange',
        handleVisibilityChange
      );

      window.removeEventListener('online', sendHeartbeat);
    };
  }, [accessToken]);
}