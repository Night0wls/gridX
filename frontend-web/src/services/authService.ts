import type { UserRole } from '../types';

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

function inferMockRole(email: string): UserRole {
  const lower = email.toLowerCase();
  if (lower.includes('admin')) return 'SUPER_ADMIN';
  if (lower.includes('survey')) return 'FIELD_SURVEYOR';
  return 'AREA_ENGINEER';
}

function buildMockSession(email: string, selectedRole: UserRole): AuthSession {
  const username = email.trim().split('@')[0] || 'demo_user';
  return {
    access_token: `mock-jwt-token-${username}`,
    token_type: 'bearer',
    role: selectedRole,
    username,
    user_id: `mock-${selectedRole.toLowerCase()}`,
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  };
}

export async function login(
  email: string,
  password: string,
  selectedRole?: UserRole
): Promise<AuthSession> {
  const fallbackRole = selectedRole ?? inferMockRole(email);
  let response: Response;

  try {
    response = await fetch('/api/v1/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        email: email.trim(),
        password
      }),
      signal: AbortSignal.timeout(3000)
    });
  } catch {
    // Offline/frontend-only mode: fall back to a mock session when no backend is running.
    return buildMockSession(email, fallbackRole);
  }

  if (response.status === 401) {
    throw new Error('Invalid email or password.');
  }

  if (response.status === 404 || response.status >= 500) {
    return buildMockSession(email, fallbackRole);
  }

  if (!response.ok) {
    throw new Error('Sign in failed. Please try again.');
  }

  let data: unknown;

  try {
    data = await response.json();
  } catch {
    return buildMockSession(email, fallbackRole);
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
const SESSION_KEY = 'gridx.mock-session';

export function clearSession(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Storage may be blocked by browser settings.
  }
}

export function saveSession(session: AuthSession): void {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Login can still work in memory if storage is unavailable.
  }
}

export function loadSession(): AuthSession | null {
  try {
    const stored = sessionStorage.getItem(SESSION_KEY);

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