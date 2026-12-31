import React, { useEffect, useRef, useState } from 'react';
import { MapPin, Plus, UserPlus, X } from 'lucide-react';
import { isDenied } from '../../auth/sessionValidation';
import { readStoredAccessToken } from '../../../services/http';
import { AssignedAreaSelect } from './AssignedAreaSelect';
import {
  AREA_LIMITS,
  AREA_NAME_LIMIT,
  ADMIN_REQUEST_MS,
  declareArea,
  useOperationalAreas,
} from './operationalAreas';
import { ACCOUNT_LIMITS, adminError, createUser } from './adminUsersApi';
import type { UserRole } from '../../../types';

interface CreateUserAndAreaModalProps {
  accessToken: string;
  isOpen: boolean;
  onClose: () => void;
  onUserCreated: () => void;
  onDenied: () => void;
}

const inputStyle =
  'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-[#0B57D0] focus:bg-white focus:ring-2 focus:ring-[#0B57D0]/10';

export const CreateUserAndAreaModal: React.FC<CreateUserAndAreaModalProps> = ({
  accessToken,
  isOpen,
  onClose,
  onUserCreated,
  onDenied,
}) => {
  const [mode, setMode] = useState<'user' | 'area'>('area');
  const options = useOperationalAreas(isOpen ? accessToken : '');
  const request = useRef<AbortController | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // User form fields
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('AREA_ENGINEER');
  const [assignedArea, setAssignedArea] = useState('');

  // Operational Area form fields
  const [areaCode, setAreaCode] = useState('');
  const [areaName, setAreaName] = useState('');
  const [areaProvince, setAreaProvince] = useState('');
  const [areaDesc, setAreaDesc] = useState('');

  useEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
    },
    [accessToken, isOpen]
  );

  if (!isOpen) return null;

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (request.current || !options.valid(role, assignedArea)) return;
    const controller = new AbortController();
    request.current = controller;
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      await createUser(
        accessToken,
        {
          username: username.trim().toLowerCase(),
          email: email.trim().toLowerCase(),
          password,
          role,
          assigned_area: assignedArea || null,
          is_active: true,
        },
        AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(ADMIN_REQUEST_MS),
        ])
      );
      if (controller.signal.aborted) return;

      setUsername('');
      setEmail('');
      onUserCreated();
      onClose();
    } catch (err) {
      if (controller.signal.aborted || readStoredAccessToken() !== accessToken)
        return;
      if (isDenied(err)) onDenied();
      else setError(adminError(err));
    } finally {
      if (request.current === controller) {
        setPassword('');
        request.current = null;
        setSubmitting(false);
      }
    }
  };

  const handleCreateArea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      const created = await declareArea(
        accessToken,
        {
          code: areaCode,
          name: areaName,
          province: areaProvince,
          description: areaDesc.trim() || null,
        },
        controller.signal
      );
      if (controller.signal.aborted) return;
      options.retry();
      setAssignedArea(created.name);
      setAreaCode('');
      setAreaName('');
      setAreaDesc('');
      setSuccess(
        `Declared "${created.name}" (${created.code}). Ready to assign to an engineer.`
      );
      setMode('user');
    } catch (err) {
      if (controller.signal.aborted || readStoredAccessToken() !== accessToken)
        return;
      if (isDenied(err)) onDenied();
      else
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to declare operational area.'
        );
    } finally {
      if (request.current === controller) {
        request.current = null;
        setSubmitting(false);
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div className="flex items-center gap-2">
            {mode === 'user' ? (
              <UserPlus className="h-5 w-5 text-[#0B57D0]" />
            ) : (
              <MapPin className="h-5 w-5 text-[#0B57D0]" />
            )}
            <h3 className="text-base font-bold text-slate-900">
              {mode === 'user'
                ? 'Add User & Assign Operational Area'
                : 'Declare New Operational Area'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex gap-2 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setMode('user');
              setError(null);
            }}
            className={`flex-1 rounded-lg py-2 transition ${
              mode === 'user'
                ? 'bg-white text-[#0B57D0] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            1. Add User Account
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('area');
              setError(null);
            }}
            className={`flex-1 rounded-lg py-2 transition ${
              mode === 'area'
                ? 'bg-white text-[#0B57D0] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            2. Declare Operational Area
          </button>
        </div>

        {error && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}
        {success && (
          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
            {success}
          </div>
        )}

        {mode === 'user' ? (
          <form onSubmit={handleCreateUser} className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Username
                </label>
                <input
                  required
                  minLength={ACCOUNT_LIMITS.usernameMin}
                  maxLength={ACCOUNT_LIMITS.usernameMax}
                  pattern="[a-z0-9_]+"
                  placeholder="nimal_engineer"
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  className={inputStyle}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Role
                </label>
                <select
                  value={role}
                  onChange={e => setRole(e.target.value as UserRole)}
                  className={inputStyle}
                >
                  <option value="AREA_ENGINEER">Area Engineer</option>
                  <option value="FIELD_SURVEYOR">Field Surveyor</option>
                  <option value="SUPER_ADMIN">Super Admin</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Email Address
              </label>
              <input
                required
                type="email"
                maxLength={ACCOUNT_LIMITS.emailMax}
                placeholder="nimal@gridx.ceb.lk"
                value={email}
                onChange={e => setEmail(e.target.value)}
                className={inputStyle}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Temporary Password (min {ACCOUNT_LIMITS.passwordMin} chars)
              </label>
              <input
                required
                type="password"
                minLength={ACCOUNT_LIMITS.passwordMin}
                placeholder="••••••••"
                value={password}
                onChange={e => setPassword(e.target.value)}
                className={inputStyle}
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setMode('area')}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B57D0] hover:underline"
                >
                  <Plus className="h-3 w-3" /> Declare New Area
                </button>
              </div>
              <AssignedAreaSelect
                options={options}
                role={role}
                value={assignedArea}
                onChange={setAssignedArea}
                className={inputStyle}
                disabled={submitting}
              />
            </div>

            <div className="flex justify-end gap-2 pt-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !options.valid(role, assignedArea)}
                className="rounded-xl bg-[#0B57D0] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0842A0] disabled:opacity-50"
              >
                {submitting ? 'Creating...' : 'Create User'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleCreateArea} className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Area Code
                </label>
                <input
                  required
                  minLength={AREA_LIMITS.codeMin}
                  maxLength={AREA_LIMITS.codeMax}
                  title="Use letters, numbers and hyphens only"
                  placeholder="Area code"
                  value={areaCode}
                  onChange={e => setAreaCode(e.target.value.toUpperCase())}
                  className={inputStyle}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Distribution Province (optional)
                </label>
                <input
                  placeholder="Leave blank for default"
                  maxLength={AREA_LIMITS.provinceMax}
                  value={areaProvince}
                  onChange={e => setAreaProvince(e.target.value)}
                  className={inputStyle}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Operational Area Name
              </label>
              <input
                required
                minLength={AREA_LIMITS.nameMin}
                maxLength={AREA_NAME_LIMIT}
                placeholder="Area name"
                value={areaName}
                onChange={e => setAreaName(e.target.value)}
                className={inputStyle}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Description / Feeders Covered (optional)
              </label>
              <textarea
                rows={2}
                placeholder="Substations and 11kV/400V feeders under this Area Engineer."
                maxLength={AREA_LIMITS.descriptionMax}
                value={areaDesc}
                onChange={e => setAreaDesc(e.target.value)}
                className={inputStyle}
              />
            </div>

            <div className="flex justify-end gap-2 pt-3">
              <button
                type="button"
                onClick={() => setMode('user')}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-[#0B57D0] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0842A0] disabled:opacity-50"
              >
                {submitting ? 'Declaring...' : 'Declare Area'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
