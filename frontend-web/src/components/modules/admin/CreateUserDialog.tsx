import { AssignedAreaSelect } from './AssignedAreaSelect';
import { ADMIN_REQUEST_MS, useOperationalAreas } from './operationalAreas';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { UserResponse } from '../../auth/userResponse';
import type { UserRole } from '../../../types';
import {
  ACCOUNT_LIMITS,
  adminError,
  createUser,
  validateCreation,
} from './adminUsersApi';
import { readStoredAccessToken } from '../../../services/http';
import { isDenied } from '../../auth/sessionValidation';

interface Props {
  token: string;
  onClose: () => void;
  onCreated: (user: UserResponse) => void;
  onDenied: (error: unknown) => void;
}

const field = 'mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2';
export function CreateUserDialog({ token, onClose, onCreated, onDenied }: Props) {
  const options = useOperationalAreas(token);
  const [role, setRole] = useState<UserRole>('FIELD_SURVEYOR');
  const [area, setArea] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const node = dialog.current!;
    const form = node.querySelector('form')!;
    node.showModal();
    return () => {
      request.current?.abort();
      request.current = null;
      form.reset();
      node.close();
    };
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current || !options.valid(role, area)) return;
    const form = event.currentTarget;
    const password = form.elements.namedItem('password') as HTMLInputElement;
    const data = new FormData(form);
    const body = {
      username: String(data.get('username')).trim(),
      email: String(data.get('email')).trim().toLowerCase(),
      password: String(data.get('password')),
      assigned_area: area || null,
      role,
      is_active: data.has('active'),
    };
    const issue = validateCreation(body);
    if (issue) {
      setError(issue);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    const timeout = setTimeout(() => controller.abort(), ADMIN_REQUEST_MS);
    try {
      const user = await createUser(token, body, controller.signal);
      if (request.current === controller) onCreated(user);
    } catch (err) {
      if (request.current !== controller || readStoredAccessToken() !== token) return;
      if (isDenied(err)) onDenied(err);
      else setError(adminError(err));
    } finally {
      clearTimeout(timeout);
      password.value = '';
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby="new-user-title"
      className="m-auto w-full max-w-md rounded-2xl p-6 text-sm text-slate-800 shadow-xl backdrop:bg-slate-900/40"
      onCancel={event => {
        event.preventDefault();
        if (!request.current) onClose();
      }}
    >
      <h2 id="new-user-title" className="mb-4 text-lg font-bold">
        Create User
      </h2>
      <form onSubmit={submit} aria-busy={busy}>
        <fieldset disabled={busy} className="grid gap-3">
          <label>
            Username
            <input
              name="username"
              required
              maxLength={ACCOUNT_LIMITS.usernameMax}
              autoComplete="off"
              className={field}
            />
          </label>
          <label>
            Email
            <input
              name="email"
              required
              type="email"
              maxLength={ACCOUNT_LIMITS.emailMax}
              className={field}
            />
          </label>
          <label>
            Password
            <input
              name="password"
              required
              type="password"
              autoComplete="new-password"
              className={field}
            />
          </label>
          <label>
            Role
            <select
              name="role"
              value={role}
              onChange={event => setRole(event.target.value as UserRole)}
              className={field}
            >
              <option value="FIELD_SURVEYOR">Field Surveyor</option>
              <option value="AREA_ENGINEER">Area Engineer</option>
              <option value="SUPER_ADMIN">Super Admin</option>
            </select>
          </label>
          <AssignedAreaSelect
            options={options}
            role={role}
            value={area}
            onChange={setArea}
            className={field}
          />
          <label>
            <input name="active" type="checkbox" defaultChecked /> Active account
          </label>
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-3">
            <button type="button" onClick={onClose}>
              Cancel
            </button>
            <button
              disabled={!options.valid(role, area)}
              className="disabled:opacity-50 rounded-lg bg-[#1155CC] px-4 py-2 font-semibold text-white"
            >
              {busy ? 'Creating…' : 'Create User'}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
