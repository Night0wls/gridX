import type { UserRole } from '../types';
import { apiFetch, ApiHttpError, SESSION_STORAGE_KEY } from './http';

export interface AuthSession {
  access_token: string;
  token_type: string;
  role: UserRole;
  username: string;
  user_id: string;
  expires_at: string;
}

function isAuthSession(value: unknown): value is AuthSession {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const data = value as Record<string, unknown>;

  const validRole =
    data.role === 'SUPER_ADMIN' ||
    data.role === 'AREA_ENGINEER' ||
    data.role === 'FIELD_SURVEYOR';

  return (
    typeof data.access_token === 'string' &&
    data.access_token.length > 0 &&
    data.token_type === 'bearer' &&
    validRole &&
    typeof data.username === 'string' &&
    typeof data.user_id === 'string' &&
    typeof data.expires_at === 'string' &&
    Date.parse(data.expires_at) > Date.now()
  );
}

export async function login(
  email: string,
  password: string,
  selectedRole?: UserRole
): Promise<AuthSession> {
  let data: unknown;

  try {
    data = await apiFetch<unknown>('/auth/login', {
      method: 'POST',
      body: {
        email: email.trim(),
        password,
      },
      token: null,
      skipUnauthorizedRedirect: true,
      timeoutMs: 8000,
    });
  } catch (err) {
    if (err instanceof ApiHttpError) {
      if (err.status === 401) {
        throw new Error(err.detail || 'Invalid email or password.', {
          cause: err,
        });
      }
      if (err.status === 403) {
        throw new Error(
          err.detail || 'This account is disabled or not permitted.',
          { cause: err }
        );
      }
      throw new Error(err.detail || 'Sign in failed. Please try again.', {
        cause: err,
      });
    }

    throw new Error(
      'Unable to reach the GridX backend server. Please verify the server is running.',
      { cause: err }
    );
  }

  if (!isAuthSession(data)) {
    throw new Error('The server returned invalid session details.');
  }

  // The server supplies the role; the selector cannot grant access.
  if (selectedRole && data.role !== selectedRole) {
    throw new Error(
      'This account does not match the selected role. Choose your assigned role.'
    );
  }

  return data;
}

export function clearSession(): void {
  try {
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Storage may be blocked by browser settings.
  }
}

export function saveSession(session: AuthSession): void {
  try {
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Login can still work in memory if storage is unavailable.
  }
}

export function loadSession(): AuthSession | null {
  try {
    const stored = sessionStorage.getItem(SESSION_STORAGE_KEY);

    if (!stored) return null;

    const data: unknown = JSON.parse(stored);

    // Reuse the existing response and expiry checks.
    if (isAuthSession(data)) {
      return data;
    }
  } catch {
    // Invalid JSON or unavailable storage means no restored session.
  }

  clearSession();
  return null;
}
