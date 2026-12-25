import { useEffect, useMemo, useState } from 'react';
import {
  clearSession,
  loadSession,
  saveSession,
  type AuthSession,
} from '../../services/authService';
import { UNAUTHORIZED_EVENT } from '../../services/http';
import { InvalidSession, isDenied, verifySession } from './sessionValidation';

type State =
  | { status: 'authenticated'; session: AuthSession }
  | { status: 'checking'; session: null }
  | { status: 'unavailable'; session: null }
  | { status: 'signedOut'; session: null; message?: string };

const expired = 'Your session expired. Please sign in again.';

export function createSessionLifecycle(publish: (state: State) => void) {
  let controller: AbortController | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let pending: AuthSession | null = null;
  let expectedToken: string | undefined;

  function cancel() {
    controller?.abort();
    controller = undefined;
    clearTimeout(expiry);
    pending = null;
    expectedToken = undefined;
  }

  function signOut(message?: string) {
    cancel();
    clearSession();
    publish({ status: 'signedOut', session: null, message });
  }

  function checkExpiry() {
    if (!pending) return;
    clearTimeout(expiry);
    const remaining = Date.parse(pending.expires_at) - Date.now();
    if (remaining > 0) {
      expiry = setTimeout(checkExpiry, Math.min(remaining, 2147483647));
    } else {
      const stored = loadSession();
      if (stored && stored.access_token !== expectedToken)
        void validate(stored);
      else signOut(expired);
    }
  }

  async function validate(candidate: AuthSession | null) {
    cancel();
    if (!candidate) return signOut();
    if (!(Date.parse(candidate.expires_at) > Date.now()))
      return signOut(expired);
    pending = candidate;
    const request = new AbortController();
    controller = request;
    expectedToken = loadSession()?.access_token;

    function stillCurrent() {
      if (controller !== request) return false;
      if (loadSession()?.access_token === expectedToken) return true;
      // Storage changed independently. Neither overwrite it nor remain stuck checking.
      cancel();
      publish({
        status: 'signedOut',
        session: null,
        message: 'Session changed. Reload or sign in again.',
      });
      return false;
    }

    publish({ status: 'checking', session: null });
    const timeout = setTimeout(() => request.abort(), 8000);
    request.signal.addEventListener('abort', () => clearTimeout(timeout), {
      once: true,
    });
    checkExpiry();
    try {
      const verified = await verifySession(candidate, request.signal);
      if (!stillCurrent()) return;
      saveSession(verified);
      const saved = loadSession();
      if (
        !saved ||
        saved.access_token !== verified.access_token ||
        saved.role !== verified.role ||
        saved.username !== verified.username ||
        saved.user_id !== verified.user_id ||
        saved.expires_at !== verified.expires_at
      ) {
        publish({ status: 'unavailable', session: null });
        return;
      }
      expectedToken = verified.access_token;
      pending = verified;
      publish({ status: 'authenticated', session: verified });
    } catch (error) {
      if (!stillCurrent()) return;
      if (
        isDenied(error) &&
        error.status === 403 &&
        error.error_code === 'RBAC_PERMISSION_DENIED'
      ) {
        publish({ status: 'unavailable', session: null });
      } else if (
        isDenied(error) ||
        error instanceof InvalidSession ||
        error instanceof SyntaxError
      ) {
        signOut('Could not verify an active account. Please sign in again.');
      } else publish({ status: 'unavailable', session: null });
    } finally {
      clearTimeout(timeout);
    }
  }

  async function retry() {
    if (!pending) return;
    const stored = loadSession();
    await validate(stored?.access_token === expectedToken ? pending : stored);
  }

  return {
    validate,
    retry,
    logout: () => signOut(),
    unauthorized: () =>
      signOut('Session no longer valid. Please sign in again.'),
    cancel,
    checkExpiry,
  };
}

export function useSessionLifecycle() {
  const [state, setState] = useState<State>({
    status: 'checking',
    session: null,
  });
  const lifecycle = useMemo(() => createSessionLifecycle(setState), []);
  useEffect(() => {
    window.addEventListener(UNAUTHORIZED_EVENT, lifecycle.unauthorized);
    window.addEventListener('pageshow', lifecycle.checkExpiry);
    document.addEventListener('visibilitychange', lifecycle.checkExpiry);
    void lifecycle.validate(loadSession());
    return () => {
      window.removeEventListener(UNAUTHORIZED_EVENT, lifecycle.unauthorized);
      window.removeEventListener('pageshow', lifecycle.checkExpiry);
      document.removeEventListener('visibilitychange', lifecycle.checkExpiry);
      lifecycle.cancel();
    };
  }, [lifecycle]);
  return {
    ...state,
    login: lifecycle.validate,
    retry: lifecycle.retry,
    logout: lifecycle.logout,
  };
}
