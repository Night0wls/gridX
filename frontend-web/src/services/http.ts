// Shared HTTP client for GridX Web Frontend
// Attaches Bearer tokens, parses { detail, error_code, violations }, and handles 401 redirects.

const API_PREFIX = '/api/v1';

/** Set VITE_API_BASE_URL (including /api/v1) when the API is on another host. */
export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL?.trim() || API_PREFIX
).replace(/\/+$/, '');
export const SESSION_STORAGE_KEY = 'gridx.session';
export const UNAUTHORIZED_EVENT = 'gridx:unauthorized';

export interface ApiErrorViolation {
  rule_code?: string;
  severity?: string;
  element_code?: string;
  message?: string;
  [key: string]: unknown;
}

export interface ApiErrorPayload {
  detail?: unknown;
  error_code?: string;
  violations?: ApiErrorViolation[];
}

export class ApiHttpError extends Error {
  readonly status: number;
  readonly detail: string;
  readonly error_code?: string;
  readonly violations?: ApiErrorViolation[];

  constructor(
    status: number,
    detail: string,
    errorCode?: string,
    violations?: ApiErrorViolation[]
  ) {
    super(detail);
    this.name = 'ApiHttpError';
    this.status = status;
    this.detail = detail;
    this.error_code = errorCode;
    this.violations = violations;
  }
}

export interface ApiFetchOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** Optional explicit Bearer token override (defaults to active session token). */
  token?: string | null;
  /** Skip clearing session & redirecting to login on 401 (e.g. on /auth/login). */
  skipUnauthorizedRedirect?: boolean;
  /** Optional request timeout in milliseconds. */
  timeoutMs?: number;
}

function getStorage(): Storage | null {
  try {
    return typeof globalThis !== 'undefined' && 'sessionStorage' in globalThis
      ? globalThis.sessionStorage
      : null;
  } catch {
    return null;
  }
}

export function readStoredAccessToken(): string | null {
  const storage = getStorage();
  if (!storage) return null;

  try {
    const raw = storage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      typeof parsed?.access_token === 'string' &&
      parsed.access_token.length > 0
    ) {
      if (
        typeof parsed.expires_at === 'string' &&
        Date.parse(parsed.expires_at) <= Date.now()
      ) {
        return null;
      }
      return parsed.access_token;
    }
  } catch {
    // Corrupted session entry is ignored.
  }

  return null;
}

export function notifyUnauthorized(): void {
  const storage = getStorage();
  try {
    storage?.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage access errors.
  }

  if (typeof globalThis !== 'undefined' && typeof globalThis.dispatchEvent === 'function') {
    const EventCtor = typeof CustomEvent === 'function' ? CustomEvent : Event;
    globalThis.dispatchEvent(new EventCtor(UNAUTHORIZED_EVENT));
  }
}

function formatErrorDetail(detail: unknown, fallback: string): string {
  if (typeof detail === 'string' && detail.trim().length > 0) {
    return detail.trim();
  }

  if (Array.isArray(detail) && detail.length > 0) {
    const parts = detail
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          const record = item as Record<string, unknown>;
          const msg = typeof record.msg === 'string' ? record.msg : '';
          const loc = Array.isArray(record.loc)
            ? record.loc.map(String).join('.')
            : '';
          if (loc && msg) return `${loc}: ${msg}`;
          if (msg) return msg;
        }
        return '';
      })
      .filter(Boolean);

    if (parts.length > 0) {
      return parts.join('; ');
    }
  }

  return fallback;
}

async function parseErrorResponse(response: Response): Promise<ApiHttpError> {
  const fallback = response.statusText
    ? `Request failed (${response.status} ${response.statusText})`
    : `Request failed with status ${response.status}`;

  let payload: ApiErrorPayload | null = null;
  try {
    const text = await response.text();
    if (text) {
      const parsed = JSON.parse(text) as unknown;
      if (parsed && typeof parsed === 'object') {
        payload = parsed as ApiErrorPayload;
      }
    }
  } catch {
    // Response body is not valid JSON.
  }

  const detail = formatErrorDetail(payload?.detail, fallback);
  const errorCode =
    typeof payload?.error_code === 'string' ? payload.error_code : undefined;
  const violations = Array.isArray(payload?.violations)
    ? payload.violations
    : undefined;

  return new ApiHttpError(response.status, detail, errorCode, violations);
}

function buildUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  if (path === API_PREFIX || path.startsWith(`${API_PREFIX}/`)) {
    return `${API_BASE_URL}${path.slice(API_PREFIX.length)}`;
  }
  if (path.startsWith('/')) {
    return `${API_BASE_URL}${path}`;
  }
  return `${API_BASE_URL}/${path}`;
}

export async function apiFetch<T = unknown>(
  path: string,
  options: ApiFetchOptions = {}
): Promise<T> {
  const {
    body,
    headers: rawHeaders,
    token,
    skipUnauthorizedRedirect = false,
    timeoutMs,
    signal,
    ...rest
  } = options;

  const headers = new Headers(rawHeaders);
  const bearerToken = token !== undefined ? token : readStoredAccessToken();

  if (bearerToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${bearerToken}`);
  }

  let serializedBody: BodyInit | undefined;
  if (body !== undefined && body !== null) {
    if (
      typeof body === 'string' ||
      body instanceof FormData ||
      body instanceof Blob ||
      body instanceof URLSearchParams ||
      body instanceof ArrayBuffer
    ) {
      serializedBody = body;
    } else {
      if (!headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      serializedBody = JSON.stringify(body);
    }
  }

  let effectiveSignal = signal;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  if (timeoutMs && timeoutMs > 0 && !signal) {
    const controller = new AbortController();
    effectiveSignal = controller.signal;
    timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  }

  let response: Response;
  try {
    response = await fetch(buildUrl(path), {
      ...rest,
      headers,
      body: serializedBody,
      signal: effectiveSignal,
    });
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }

  if (!response.ok) {
    const error = await parseErrorResponse(response);
    if (response.status === 401 && !skipUnauthorizedRedirect) {
      notifyUnauthorized();
    }
    throw error;
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  if (!text) {
    return undefined as T;
  }

  return JSON.parse(text) as T;
}
