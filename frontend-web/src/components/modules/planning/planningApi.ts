import { loadSession } from '../../../services/authService';

export const mockMode = (import.meta as ImportMeta & { env?: Record<string,string> }).env?.VITE_MOCK_MODE === 'true';
export const root = '/planning/drafts';

export class PlanningError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// Keep this local until the shared HTTP client is available in this checkout.
export async function apiFetch<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const token = loadSession()?.access_token;
  if (!token || token.startsWith('mock-')) {
    throw new PlanningError(401, 'AUTH_TOKEN_MISSING · Sign in again with the backend running.');
  }
  const response = await fetch('/api/v1' + path, {
    method, signal: AbortSignal.timeout(30000),
    headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const detail = Array.isArray(data?.detail)
      ? data.detail.map((e: {msg:string}) => e.msg).join(' · ')
      : data?.detail || 'Check the server connection.';
    throw new PlanningError(response.status, (data?.error_code || 'HTTP ' + response.status) +
      ' · ' + detail + (response.status === 401 ? ' Please sign in again.' : ''));
  }
  return data;
}
