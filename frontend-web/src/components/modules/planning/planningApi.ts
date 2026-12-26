import { ApiHttpError, apiFetch as request } from '../../../services/http';
import { loadSession } from '../../../services/authService';

export const mockMode = (import.meta as ImportMeta & { env?: Record<string,string> }).env?.VITE_MOCK_MODE === 'true';
export const root = '/planning/drafts';

export class PlanningError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function apiFetch<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const token = loadSession()?.access_token;
  if (!token || token.startsWith('mock-')) {
    throw new PlanningError(401, 'AUTH_TOKEN_MISSING · Sign in again with the backend running.');
  }
  return request<T>(path, { method, body, token, timeoutMs: 30000 });
}

export function planningErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiHttpError && error.error_code) {
    return error.error_code + ' · ' + error.detail;
  }
  return error instanceof Error ? error.message : fallback;
}
