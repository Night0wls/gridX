import type { UserRole } from '../../../types';
import { ApiHttpError } from '../../../services/http';
import { sessionRequest } from '../../auth/sessionValidation';
import {
  isRole,
  isUserResponse,
  type UserResponse,
} from '../../auth/userResponse';

export interface CreateUserRequest {
  username: string;
  email: string;
  password: string;
  role: UserRole;
  assigned_area?: string | null;
  is_active?: boolean;
}

export function validateCreation(data: CreateUserRequest) {
  if (!/^[a-z0-9_]{3,50}$/.test(data.username))
    return 'Use 3–50 lowercase letters, numbers or underscores for the username.';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(data.email) || data.email.length > 100)
    return 'Enter a valid email address up to 100 characters.';
  if (
    Array.from(data.password).length < 8 ||
    new TextEncoder().encode(data.password).length > 72
  )
    return 'Use at least 8 characters and at most 72 UTF-8 bytes for the password.';
  if (!isRole(data.role)) return 'Choose a valid role.';
  if (Array.from(data.assigned_area ?? '').length > 100)
    return 'Assigned area must be at most 100 characters.';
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
    timeoutMs: 10000,
  });
  if (
    !isUserResponse(result) ||
    result.username !== body.username ||
    result.email.toLowerCase() !== body.email.toLowerCase() ||
    result.role !== body.role ||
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
  role: UserRole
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
      timeoutMs: 10000,
    }
  );
  if (!isUserResponse(result) || result.id !== id || result.role !== role)
    throw new Error(
      'Unexpected role response. Refresh the directory to confirm the change.'
    );
  return result;
}

export function adminError(error: unknown) {
  if (error instanceof ApiHttpError) {
    if (error.status === 401) return 'Your session has expired. Sign in again.';
    if (error.status === 403)
      return 'You do not have permission to manage users.';
    if (error.status === 404)
      return 'User no longer exists. Refresh the directory.';
    if (error.error_code === 'INVALID_STATE_TRANSITION')
      return 'You cannot change your own role or remove the last active Super Admin.';
    if (error.error_code === 'ENTITY_CONFLICT')
      return 'That username or email address is already in use.';
    return error.detail;
  }
  if (
    error instanceof TypeError ||
    error instanceof SyntaxError ||
    (error instanceof Error &&
      ['TimeoutError', 'AbortError'].includes(error.name))
  )
    return 'Could not confirm the request. Refresh the directory before retrying.';
  return error instanceof Error
    ? error.message
    : 'Unable to complete the request.';
}

export const roleLabels: Record<UserRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  AREA_ENGINEER: 'Area Engineer',
  FIELD_SURVEYOR: 'Field Surveyor',
};
