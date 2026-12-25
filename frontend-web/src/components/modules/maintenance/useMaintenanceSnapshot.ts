import { useEffect, useRef, useState } from 'react';
import { UNAUTHORIZED_EVENT } from '../../../services/http';
import {
  loadMaintenanceSnapshot,
  maintenanceError,
  type MaintenanceSnapshot,
} from '../../../services/maintenanceSnapshot';

type State = { snapshot: MaintenanceSnapshot | null; error: string };
const pending: State = { snapshot: null, error: '' };

export function useMaintenanceSnapshot() {
  const active = useRef<AbortController | null>(null);
  const [generation, setGeneration] = useState(0);
  const [state, setState] = useState<State>(pending);
  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    const invalidate = () => {
      controller.abort();
      setState({ snapshot: null, error: 'Session unavailable. Sign in again.' });
    };
    window.addEventListener(UNAUTHORIZED_EVENT, invalidate);
    void loadMaintenanceSnapshot(signal).then(
      snapshot => {
        if (!signal.aborted) setState({ snapshot, error: '' });
      },
      error => {
        if (!signal.aborted) setState({ snapshot: null, error: maintenanceError(error) });
      }
    );
    return () => {
      window.removeEventListener(UNAUTHORIZED_EVENT, invalidate);
      controller.abort();
    };
  }, [generation]);

  function denyAccess() {
    active.current?.abort();
    setState({
      snapshot: null,
      error: 'Access denied. You do not have permission to view these reports.',
    });
  }

  function refresh() {
    active.current?.abort();
    setState(pending);
    setGeneration(previous => previous + 1);
  }
  const invalid = state.snapshot && !state.snapshot.current();
  return {
    snapshot: invalid ? null : state.snapshot,
    error: invalid ? 'Session changed. Reload maintenance reports.' : state.error,
    refresh,
    denyAccess,
  };
}
