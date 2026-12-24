import type { User, UserRole } from '../../types';

export interface UserResponse extends Omit<User, 'token'> {
  assigned_area: string | null;
  created_at: string;
  last_login: string | null;
  last_seen: string | null;
  presence: 'ONLINE' | 'OFFLINE' | 'UNKNOWN';
}

export function isRole(role: unknown): role is UserRole {
  return (
    role === 'SUPER_ADMIN' ||
    role === 'AREA_ENGINEER' ||
    role === 'FIELD_SURVEYOR'
  );
}

function timestamp(value: unknown) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d\d-\d\dT/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

export function isUserResponse(value: unknown): value is UserResponse {
  if (!value || typeof value !== 'object') return false;
  const user = value as Record<string, unknown>;
  return (
    typeof user.id === 'string' &&
    /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(user.id) &&
    typeof user.username === 'string' &&
    !!user.username.trim() &&
    typeof user.email === 'string' &&
    /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(user.email) &&
    isRole(user.role) &&
    typeof user.is_active === 'boolean' &&
    (user.assigned_area === null || typeof user.assigned_area === 'string') &&
    timestamp(user.created_at) &&
    (user.last_login === null || timestamp(user.last_login)) &&
    (user.last_seen === null || timestamp(user.last_seen)) &&
    (user.presence === 'ONLINE' ||
      user.presence === 'OFFLINE' ||
      user.presence === 'UNKNOWN')
  );
}
