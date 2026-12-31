import { useEffect, useRef, useState, type FormEvent } from 'react';
import { isDenied } from '../../auth/sessionValidation';
import type { UserResponse } from '../../auth/userResponse';
import { readStoredAccessToken } from '../../../services/http';
import type { UserRole } from '../../../types';
import { AssignedAreaSelect } from './AssignedAreaSelect';
import { ADMIN_REQUEST_MS, useOperationalAreas } from './operationalAreas';
import {
  adminError,
  updateUserProfile,
  updateUserRole,
  type ProfileUpdate,
} from './adminUsersApi';

interface Props {
  user: UserResponse;
  currentUserId: string;
  token: string;
  onClose: () => void;
  onDenied: () => void;
  onSaved: (updated: UserResponse) => void;
}

const field = 'mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2';

export function EditUserDialog({
  user,
  currentUserId,
  token,
  onClose,
  onDenied,
  onSaved,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [role, setRole] = useState(user.role);
  const [area, setArea] = useState(user.assigned_area ?? '');
  const [active, setActive] = useState(user.is_active);
  const options = useOperationalAreas(token);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => {
      request.current?.abort();
      node.close();
    };
  }, []);

  // Omission preserves the current field. An explicit null clears the assignment.
  const changes: ProfileUpdate = {};
  if (role !== user.role) changes.role = role;
  if (area !== (user.assigned_area ?? '')) changes.assigned_area = area || null;
  if (active !== user.is_active) changes.is_active = active;
  // A status-only update leaves even a missing or legacy assignment untouched.
  const statusOnly =
    changes.is_active !== undefined && Object.keys(changes).length === 1;
  const valid =
    currentUserId &&
    user.id !== currentUserId &&
    (statusOnly || options.valid(role, area)) &&
    Object.keys(changes).length > 0;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || request.current) return;
    if (
      changes.is_active === false &&
      !window.confirm(`Deactivate the account for ${user.username}?`)
    )
      return;
    const controller = new AbortController();
    request.current = controller;
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(ADMIN_REQUEST_MS),
    ]);
    setBusy(true);
    setError('');
    try {
      const updated =
        changes.role && Object.keys(changes).length === 1
          ? await updateUserRole(
              token,
              currentUserId,
              user.id,
              changes.role,
              signal
            )
          : await updateUserProfile(
              token,
              currentUserId,
              user.id,
              changes,
              signal
            );
      if (!controller.signal.aborted) onSaved(updated);
    } catch (err) {
      if (controller.signal.aborted || readStoredAccessToken() !== token)
        return;
      if (isDenied(err)) onDenied();
      else setError(adminError(err));
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="edit-user-title"
      className="m-auto w-full max-w-md rounded-2xl p-6 text-sm text-slate-800 shadow-xl backdrop:bg-slate-900/40"
      onCancel={event => {
        event.preventDefault();
        if (!request.current) onClose();
      }}
    >
      <h2 id="edit-user-title" className="mb-4 text-lg font-bold">
        Edit user · {user.username}
      </h2>
      <form onSubmit={submit} aria-busy={busy} noValidate={statusOnly}>
        <fieldset disabled={busy} className="grid gap-3">
          <label>
            Role
            <select
              className={field}
              value={role}
              onChange={event => setRole(event.target.value as UserRole)}
            >
              <option value="FIELD_SURVEYOR">Field Surveyor</option>
              <option value="AREA_ENGINEER">Area Engineer</option>
              <option value="SUPER_ADMIN">Super Admin</option>
            </select>
          </label>
          <AssignedAreaSelect
            role={role}
            options={options}
            value={area}
            onChange={setArea}
            className={field}
          />
          <label>
            <input
              type="checkbox"
              checked={active}
              onChange={event => setActive(event.target.checked)}
            />{' '}
            Active account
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
              disabled={!valid}
              className="rounded-lg bg-[#1155CC] px-4 py-2 font-semibold text-white disabled:opacity-50"
            >
              {busy ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
