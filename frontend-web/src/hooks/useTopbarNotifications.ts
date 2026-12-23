import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AuthSession } from '../services/authService';
import { apiFetch } from '../services/http';
import type { TopbarNotification } from '../components/layout';

interface OverloadTransformer {
  id?: string;
  code: string;
  utilization_pct: number;
  load_status: 'NORMAL' | 'HIGH_LOAD' | 'OVERLOADED';
}

interface OverloadResponse {
  transformers?: OverloadTransformer[];
}

interface ConflictsResponse {
  conflicts?: Array<{
    conflict_id: string;
    conflict_code?: string;
    asset_code: string;
    discrepancy_meters: number;
  }>;
}

interface DraftSummary {
  id: string;
  draft_code?: string;
  draft_name: string;
  author?: string;
}

export function useTopbarNotifications(session: AuthSession | null) {
  const [notifications, setNotifications] = useState<TopbarNotification[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set());
  const [isLoading, setIsLoading] = useState(false);

  const fetchNotifications = useCallback(
    async (activeSession: AuthSession): Promise<TopbarNotification[]> => {
      const isEngineerOrAdmin =
        activeSession.role === 'SUPER_ADMIN' ||
        activeSession.role === 'AREA_ENGINEER';

      const [overloadRes, conflictsRes, draftsRes] = await Promise.allSettled([
        apiFetch<OverloadResponse>('/analytics/transformers/overload'),
        isEngineerOrAdmin
          ? apiFetch<ConflictsResponse>(
              '/sync/conflicts?status=PENDING_RESOLUTION'
            )
          : Promise.resolve({ conflicts: [] }),
        isEngineerOrAdmin
          ? apiFetch<DraftSummary[]>(
              '/planning/drafts?status=PENDING_APPROVAL'
            )
          : Promise.resolve([]),
      ]);

      const next: TopbarNotification[] = [];

      if (overloadRes.status === 'fulfilled') {
        const transformers = overloadRes.value?.transformers ?? [];
        for (const tx of transformers) {
          if (
            tx.load_status === 'OVERLOADED' ||
            tx.load_status === 'HIGH_LOAD'
          ) {
            const isOver = tx.load_status === 'OVERLOADED';
            next.push({
              id: `tx-${tx.code}-${tx.load_status}`,
              severity: isOver ? 'critical' : 'warning',
              title: isOver
                ? `Transformer ${tx.code} Overloaded`
                : `Transformer ${tx.code} High Load`,
              message: `Dynamic ADMD utilization at ${tx.utilization_pct.toFixed(1)}% of rated capacity.`,
              targetModule: isEngineerOrAdmin ? 'analytics' : 'gis',
            });
          }
        }
      }

      if (conflictsRes.status === 'fulfilled') {
        const conflicts = conflictsRes.value?.conflicts ?? [];
        for (const conflict of conflicts) {
          next.push({
            id: `conflict-${conflict.conflict_id}`,
            severity: 'warning',
            title: `Spatial Conflict on ${conflict.asset_code}`,
            message: `Field survey offset of ${Number(conflict.discrepancy_meters).toFixed(1)} m awaits review.`,
            targetModule: 'survey',
          });
        }
      }

      if (draftsRes.status === 'fulfilled' && Array.isArray(draftsRes.value)) {
        for (const draft of draftsRes.value) {
          next.push({
            id: `draft-${draft.id}`,
            severity: 'info',
            title: `Draft ${draft.draft_code ?? draft.draft_name} Pending Approval`,
            message: draft.author
              ? `Submitted by ${draft.author} for review.`
              : 'Awaiting chief engineer review.',
            targetModule: 'planning',
          });
        }
      }

      return next;
    },
    []
  );

  const refresh = useCallback(async () => {
    if (!session) {
      setNotifications([]);
      return;
    }
    setIsLoading(true);
    const next = await fetchNotifications(session);
    setNotifications(next);
    setIsLoading(false);
  }, [session, fetchNotifications]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    void fetchNotifications(session).then((next) => {
      if (active) setNotifications(next);
    });
    return () => {
      active = false;
    };
  }, [session, fetchNotifications]);

  const activeNotifications = useMemo(
    () => (session ? notifications : []),
    [session, notifications]
  );

  const unreadIds = new Set(
    activeNotifications.filter((n) => !readIds.has(n.id)).map((n) => n.id)
  );

  const markAllRead = useCallback(() => {
    setReadIds(new Set(activeNotifications.map((n) => n.id)));
  }, [activeNotifications]);

  const markOneRead = useCallback((id: string) => {
    setReadIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  return {
    notifications: activeNotifications,
    unreadIds,
    hasUnread: unreadIds.size > 0,
    isLoading,
    refresh,
    markAllRead,
    markOneRead,
  };
}
