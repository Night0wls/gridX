import React, { useEffect, useState } from 'react';
import { MapPin, Plus, UserPlus, X } from 'lucide-react';
import type { UserRole } from '../../../types';

export interface OperationalAreaItem {
  id: string;
  code: string;
  name: string;
  province: string;
  description: string | null;
}

interface CreateUserAndAreaModalProps {
  accessToken: string;
  isOpen: boolean;
  onClose: () => void;
  onUserCreated: () => void;
}

const inputStyle =
  'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-[#0B57D0] focus:bg-white focus:ring-2 focus:ring-[#0B57D0]/10';

export const CreateUserAndAreaModal: React.FC<CreateUserAndAreaModalProps> = ({
  accessToken,
  isOpen,
  onClose,
  onUserCreated,
}) => {
  const [mode, setMode] = useState<'user' | 'area'>('user');
  const [areas, setAreas] = useState<OperationalAreaItem[]>([]);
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
  const [areaProvince, setAreaProvince] = useState('Western Province South II');
  const [areaDesc, setAreaDesc] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSuccess(null);

    fetch('/api/v1/auth/areas', {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
    })
      .then(async res => {
        if (!res.ok) return;
        const data = (await res.json()) as OperationalAreaItem[];
        setAreas(data);
        if (data.length > 0 && !assignedArea) {
          setAssignedArea(data[0].name);
        }
      })
      .catch(() => {
        // Non-fatal: admin can still type an area or declare one
      });
  }, [isOpen, accessToken, assignedArea]);

  if (!isOpen) return null;

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch('/api/v1/auth/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          username: username.trim().toLowerCase(),
          email: email.trim().toLowerCase(),
          password,
          role,
          assigned_area: assignedArea.trim() || null,
          is_active: true,
        }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(
          typeof body?.detail === 'string'
            ? body.detail
            : `Failed to create user (HTTP ${res.status})`
        );
      }

      setUsername('');
      setEmail('');
      setPassword('');
      onUserCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create user.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateArea = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch('/api/v1/auth/areas', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          code: areaCode.trim().toUpperCase(),
          name: areaName.trim(),
          province: areaProvince.trim(),
          description: areaDesc.trim() || null,
        }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(
          typeof body?.detail === 'string'
            ? body.detail
            : `Failed to declare operational area (HTTP ${res.status})`
        );
      }

      const created = (await res.json()) as OperationalAreaItem;
      setAreas(prev => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setAssignedArea(created.name);
      setAreaCode('');
      setAreaName('');
      setAreaDesc('');
      setSuccess(`Declared "${created.name}" (${created.code}). Ready to assign to an engineer.`);
      setMode('user');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to declare operational area.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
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
                ? 'bg-white text-[#0B57D0] shadow-xs'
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
                ? 'bg-white text-[#0B57D0] shadow-xs'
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
                  minLength={3}
                  maxLength={50}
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
                placeholder="nimal@gridx.ceb.lk"
                value={email}
                onChange={e => setEmail(e.target.value)}
                className={inputStyle}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Temporary Password (min 8 chars)
              </label>
              <input
                required
                type="password"
                minLength={8}
                placeholder="••••••••"
                value={password}
                onChange={e => setPassword(e.target.value)}
                className={inputStyle}
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">
                  Managed Operational Area
                </label>
                <button
                  type="button"
                  onClick={() => setMode('area')}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B57D0] hover:underline"
                >
                  <Plus className="h-3 w-3" /> Declare New Area
                </button>
              </div>
              {areas.length > 0 ? (
                <select
                  value={assignedArea}
                  onChange={e => setAssignedArea(e.target.value)}
                  className={inputStyle}
                >
                  {areas.map(a => (
                    <option key={a.id} value={a.name}>
                      {a.name} ({a.code})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  placeholder="Moratuwa / Katubedda Area"
                  value={assignedArea}
                  onChange={e => setAssignedArea(e.target.value)}
                  className={inputStyle}
                />
              )}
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
                disabled={submitting}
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
                  minLength={3}
                  maxLength={30}
                  placeholder="AREA-KALUTARA"
                  value={areaCode}
                  onChange={e => setAreaCode(e.target.value.toUpperCase())}
                  className={inputStyle}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Distribution Province
                </label>
                <input
                  required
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
                minLength={3}
                maxLength={120}
                placeholder="Kalutara Area"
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
