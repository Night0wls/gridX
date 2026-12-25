import {
  apiFetch,
  ApiHttpError,
  notifyUnauthorized,
  readStoredAccessToken,
  type ApiFetchOptions,
} from '../../services/http';
import type { AuthSession } from '../../services/authService';
import { isUserResponse } from './userResponse';

export function isDenied(error: unknown): error is ApiHttpError {
  return (
    error instanceof ApiHttpError &&
    (error.status === 401 || error.status === 403)
  );
}

// The shared 401 handler is unconditional. Only invalidate the session that sent this request.
export async function sessionRequest<T>(
  token: string,
  path: string,
  options: ApiFetchOptions = {}
) {
  const current = () =>
    !options.signal?.aborted && readStoredAccessToken() === token;
  if (!current()) throw new DOMException('Session changed', 'AbortError');
  try {
    const data = await apiFetch<T>(path, {
      cache: 'no-store',
      ...options,
      token,
      skipUnauthorizedRedirect: true,
    });
    if (!current()) throw new DOMException('Session changed', 'AbortError');
    return data;
  } catch (error) {
    if (
      current() &&
      isDenied(error) &&
      (error.status === 401 || error.error_code === 'AUTH_ACCOUNT_DISABLED')
    ) {
      notifyUnauthorized();
    }
    throw error;
  }
}

export class InvalidSession extends Error {}

export async function verifySession(
  candidate: AuthSession,
  signal?: AbortSignal
): Promise<AuthSession> {
  if (
    candidate.token_type !== 'bearer' ||
    !candidate.access_token?.trim() ||
    !(Date.parse(candidate.expires_at) > Date.now())
  )
    throw new InvalidSession('Session expired.');
  const user = await apiFetch<unknown>('/auth/me', {
    token: candidate.access_token,
    cache: 'no-store',
    skipUnauthorizedRedirect: true,
    signal,
  });
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  if (
    !isUserResponse(user) ||
    user.id !== candidate.user_id ||
    !user.is_active ||
    Date.parse(candidate.expires_at) <= Date.now()
  ) {
    throw new InvalidSession('Invalid or inactive account.');
  }
  return { ...candidate, username: user.username, role: user.role };
}
