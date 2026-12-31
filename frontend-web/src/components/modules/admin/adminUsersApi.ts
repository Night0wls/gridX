import { ADMIN_REQUEST_MS, AREA_NAME_LIMIT } from './operationalAreas';
import type { UserRole } from '../../../types';
import { ApiHttpError } from '../../../services/http';
import { sessionRequest } from '../../auth/sessionValidation';
import { isRole, isUserResponse, type UserResponse } from '../../auth/userResponse';

export const ACCOUNT_LIMITS = {
  usernameMin: 3,
  usernameMax: 50,
  emailMax: 100,
  passwordMin: 8,
  passwordBytes: 72,
} as const;

export interface CreateUserRequest {
  username: string;
  email: string;
  password: string;
  role: UserRole;
  assigned_area?: string | null;
  is_active?: boolean;
}

export function validateCreation(data: CreateUserRequest) {
  const { usernameMin, usernameMax, emailMax, passwordMin, passwordBytes } =
    ACCOUNT_LIMITS;
  if (
    data.username.length < usernameMin ||
    data.username.length > usernameMax ||
    !/^[a-z0-9_]+$/.test(data.username)
  )
    return `Use ${usernameMin}–${usernameMax} lowercase letters, numbers or underscores for the username.`;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(data.email) || data.email.length > emailMax)
    return `Enter a valid email address up to ${emailMax} characters.`;
  if (
    Array.from(data.password).length < passwordMin ||
    new TextEncoder().encode(data.password).length > passwordBytes
  )
    return `Use at least ${passwordMin} characters and at most ${passwordBytes} UTF-8 bytes for the password.`;
  if (!isRole(data.role)) return 'Choose a valid role.';
  if (data.role === 'AREA_ENGINEER' && !data.assigned_area?.trim())
    return 'Choose an operational area for the Area Engineer.';
  if (Array.from(data.assigned_area ?? '').length > AREA_NAME_LIMIT)
    return 'Assigned area must be at most ' + AREA_NAME_LIMIT + ' characters.';
}

export async function getUsers(
  token: string,
  signal?: AbortSignal
): Promise<UserResponse[]> {
  const data = await sessionRequest<unknown>(token, '/auth/users', { signal });
  if (
    !Array.isArray(data) ||
    !data.every(isUserResponse) ||
    new Set(data.map(u => u.id)).size !== data.length
  )
    throw new Error('Invalid user directory response.');
  return data;
}

export async function createUser(
  token: string,
  body: CreateUserRequest,
  signal?: AbortSignal
) {
  const error = validateCreation(body);
  if (error) throw new Error(error);
  const result = await sessionRequest<unknown>(token, '/auth/users', {
    method: 'POST',
    body,
    signal,
    timeoutMs: ADMIN_REQUEST_MS,
  });
  if (
    !isUserResponse(result) ||
    result.username !== body.username ||
    result.email.toLowerCase() !== body.email.toLowerCase() ||
    result.role !== body.role ||
    (body.assigned_area !== undefined && result.assigned_area !== body.assigned_area) ||
    result.is_active !== (body.is_active ?? true)
  )
    throw new Error(
      'Unexpected account response. Refresh the directory before retrying.'
    );
  return result;
}

export async function updateUserRole(
  token: string,
  currentUserId: string,
  id: string,
  role: UserRole,
  signal?: AbortSignal
) {
  if (!currentUserId || currentUserId === id)
    throw new Error('You cannot change your own role.');
  if (!isRole(role)) throw new Error('Choose a valid role.');
  const result = await sessionRequest<unknown>(
    token,
    '/auth/users/' + encodeURIComponent(id) + '/role',
    {
      method: 'PUT',
      body: { role },
      signal,
      timeoutMs: ADMIN_REQUEST_MS,
    }
  );
  if (!isUserResponse(result) || result.id !== id || result.role !== role)
    throw new Error(
      'Unexpected role response. Refresh the directory to confirm the change.'
    );
  return result;
}

export type ProfileUpdate = Partial<
  Pick<UserResponse, 'role' | 'assigned_area' | 'is_active'>
>;

export async function updateUserProfile(
  token: string,
  currentUserId: string,
  id: string,
  changes: ProfileUpdate,
  signal?: AbortSignal
) {
  if (!currentUserId || !id || currentUserId === id)
    throw new Error('You cannot edit your own account.');
  const keys = Object.keys(changes);
  const area = changes.assigned_area;
  if (
    !keys.length ||
    keys.some(key => !['role', 'assigned_area', 'is_active'].includes(key)) ||
    ('role' in changes && !isRole(changes.role)) ||
    ('is_active' in changes && typeof changes.is_active !== 'boolean') ||
    ('assigned_area' in changes &&
      area !== null &&
      (typeof area !== 'string' ||
        !area.trim() ||
        Array.from(area).length > AREA_NAME_LIMIT)) ||
    (changes.role === 'AREA_ENGINEER' && area === null)
  )
    throw new Error('Invalid profile changes.');
  const result = await sessionRequest<unknown>(
    token,
    '/auth/users/' + encodeURIComponent(id),
    {
      method: 'PUT',
      body: changes,
      signal,
      timeoutMs: ADMIN_REQUEST_MS,
    }
  );
  if (
    !isUserResponse(result) ||
    result.id !== id ||
    Object.entries(changes).some(
      ([key, value]) => result[key as keyof ProfileUpdate] !== value
    )
  )
    throw new Error(
      'Unexpected profile response. Refresh the directory to confirm the change.'
    );
  return result;
}

export function adminError(error: unknown) {
  if (error instanceof ApiHttpError) {
    if (error.status === 401) return 'Your session has expired. Sign in again.';
    if (error.status === 403) return 'You do not have permission to manage users.';
    if (error.status === 404) return 'User no longer exists. Refresh the directory.';
    if (error.error_code === 'INVALID_STATE_TRANSITION')
      return 'You cannot change your own role or remove the last active Super Admin.';
    if (error.error_code === 'ENTITY_CONFLICT')
      return 'That username or email address is already in use.';
    return error.detail;
  }
  if (
    error instanceof TypeError ||
    error instanceof SyntaxError ||
    (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name))
  )
    return 'Could not confirm the request. Refresh the directory before retrying.';
  return error instanceof Error ? error.message : 'Unable to complete the request.';
}

export const roleLabels: Record<UserRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  AREA_ENGINEER: 'Area Engineer',
  FIELD_SURVEYOR: 'Field Surveyor',
};
