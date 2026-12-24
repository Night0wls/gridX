import React, { useCallback, useEffect, useState } from 'react';
import { History, RefreshCw } from 'lucide-react';

interface AuditLogEntry {
  id: string;
  user_id: string | null;
  username: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
}

interface AuditLogViewerProps {
  accessToken: string;
}

export const AuditLogViewer: React.FC<AuditLogViewerProps> = ({
  accessToken,
}) => {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState('');

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = actionFilter
        ? `?limit=100&action=${encodeURIComponent(actionFilter)}`
        : '?limit=100';
      const res = await fetch(`/api/v1/auth/audit-logs${qs}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: 'no-store',
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(
          typeof body?.detail === 'string'
            ? body.detail
            : `Failed to load audit logs (HTTP ${res.status})`
        );
      }
      const data = (await res.json()) as AuditLogEntry[];
      setLogs(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load audit logs.');
    } finally {
      setLoading(false);
    }
  }, [accessToken, actionFilter]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-2.5">
          <History className="h-5 w-5 text-[#0B57D0]" />
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Immutable Audit Trail
            </h2>
            <p className="text-xs text-slate-500">
              Every user, area, rule, sync, and planning governance action.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={actionFilter}
            onChange={e => setActionFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
          >
            <option value="">All Actions</option>
            <option value="CREATE_USER">CREATE_USER</option>
            <option value="UPDATE_USER">UPDATE_USER</option>
            <option value="UPDATE_USER_ROLE">UPDATE_USER_ROLE</option>
            <option value="CREATE_OPERATIONAL_AREA">CREATE_OPERATIONAL_AREA</option>
            <option value="CREATE_RULE">CREATE_RULE</option>
            <option value="UPDATE_RULE">UPDATE_RULE</option>
            <option value="SYNC_BATCH">SYNC_BATCH</option>
            <option value="RESOLVE_CONFLICT">RESOLVE_CONFLICT</option>
            <option value="PROMOTE_PLAN">PROMOTE_PLAN</option>
          </select>
          <button
            type="button"
            onClick={() => void loadLogs()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[#0B57D0] hover:text-[#0B57D0] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase text-slate-500">
              <th className="py-2.5 pr-4">Timestamp (UTC)</th>
              <th className="py-2.5 pr-4">Actor</th>
              <th className="py-2.5 pr-4">Action</th>
              <th className="py-2.5 pr-4">Entity</th>
              <th className="py-2.5">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {logs.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-slate-500">
                  {loading ? 'Loading audit trail...' : 'No audit entries found.'}
                </td>
              </tr>
            ) : (
              logs.map(entry => (
                <tr key={entry.id} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap py-2.5 pr-4 font-mono text-[11px] text-slate-600">
                    {new Date(entry.created_at).toISOString().replace('T', ' ').slice(0, 19)}Z
                  </td>
                  <td className="whitespace-nowrap py-2.5 pr-4 font-semibold text-slate-900">
                    {entry.username ?? 'system'}
                  </td>
                  <td className="whitespace-nowrap py-2.5 pr-4">
                    <span className="rounded-full bg-blue-50 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#0B57D0]">
                      {entry.action}
                    </span>
                  </td>
                  <td className="whitespace-nowrap py-2.5 pr-4 font-mono text-[11px] text-slate-600">
                    {entry.entity_type ?? '—'}
                  </td>
                  <td className="max-w-md truncate py-2.5 font-mono text-[11px] text-slate-500">
                    {entry.details ? JSON.stringify(entry.details) : '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
