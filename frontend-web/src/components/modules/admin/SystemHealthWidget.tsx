import { useEffect, useState } from 'react';
import { apiFetch, ApiHttpError } from '../../../services/http';
import {
  Activity,
  CheckCircle2,
  Clock3,
  Database,
  RefreshCw,
  Server,
  AlertTriangle,
} from 'lucide-react';

interface HealthResponse {
  status: string;
  mode: string;
  database?: {
    status: string;
    message: string;
  };
}

function isHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== 'object' || value === null) return false;

  const data = value as Record<string, unknown>;

  return (
    typeof data.status === 'string' &&
    typeof data.mode === 'string' &&
    (
      data.database === undefined ||
      (
        typeof data.database === 'object' &&
        data.database !== null &&
        typeof (data.database as Record<string, unknown>).status === 'string' &&
        typeof (data.database as Record<string, unknown>).message === 'string'
      )
    )
  );
}

export async function requestSystemHealth(signal: AbortSignal): Promise<HealthResponse> {
  // This public probe must not send credentials or invalidate an admin session.
  const data = await apiFetch<unknown>('/status', {
    signal,
    cache: 'no-store',
    token: null,
    skipUnauthorizedRedirect: true,
  });

  if (!isHealthResponse(data)) {
    throw new Error('The API returned an unexpected status response.');
  }

  return data;
}

export function SystemHealthWidget() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState('');
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [refreshCount, setRefreshCount] = useState(0);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    let controller: AbortController | null = null;
    let timeout: number | undefined;

    async function checkHealth() {
      if (!active || inFlight) return;

      inFlight = true;
      setChecking(true);

      const requestController = new AbortController();
      controller = requestController;

      timeout = window.setTimeout(
        () => requestController.abort(),
        8000
      );

      try {
        const data = await requestSystemHealth(requestController.signal);

        if (active) {
          setHealth(data);
          setError('');
        }
      } catch (err) {
        if (active) {
          // Never show stale health as operational.
          setHealth(null);

          setError(
            requestController.signal.aborted
              ? 'Health check timed out.'
              : err instanceof ApiHttpError
                ? `Health check failed (HTTP ${err.status}).`
                : err instanceof Error
                  ? err.message
                  : 'Unable to reach the API.'
          );
        }
      } finally {
        window.clearTimeout(timeout);
        inFlight = false;

        if (active) {
          setChecking(false);
          setLastChecked(new Date());
        }
      }
    }

    void checkHealth();

    const interval = window.setInterval(() => {
      void checkHealth();
    }, 15000);

    return () => {
      active = false;
      window.clearInterval(interval);
      window.clearTimeout(timeout);
      controller?.abort();
    };
  }, [refreshCount]);

  const operational = health?.status === 'operational';

  const zeroDatabaseMode =
    health?.mode.toLowerCase().includes('zero db required') ?? false;

  const apiLabel = error
    ? 'Connection Failed'
    : health
      ? operational
        ? 'Operational'
        : health.status
      : 'Checking…';

  const databaseLabel = health?.database
    ? health.database.status === 'not_configured'
      ? 'Not Configured'
      : health.database.status
    : zeroDatabaseMode
      ? 'Not Configured'
      : 'Not Reported';

  const databaseConfigured =
    health?.database !== undefined &&
    health.database.status !== 'not_configured';

  const apiHealthy = !error && operational;

  return (
    <section
      aria-labelledby="health-heading"
      className="rounded-2xl border border-[#E2EAF5] bg-white p-5 shadow-sm sm:p-6"
    >
      {/* Heading */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Activity
              className="h-5 w-5 text-[#1155CC]"
              aria-hidden="true"
            />

            <h2
              id="health-heading"
              className="text-lg font-bold text-[#17243C]"
            >
              System Health
            </h2>
          </div>

          <p className="mt-2 text-xs text-[#8492A8]">
            Backend connectivity and environment status.
            Automatically checked every 15 seconds.
          </p>
        </div>

        <button
          type="button"
          disabled={checking}
          onClick={() =>
            setRefreshCount((count) => count + 1)
          }
          className="inline-flex items-center gap-2 rounded-xl border border-[#DDE6F2] bg-white px-4 py-2.5 text-xs font-semibold text-[#52647F] transition hover:border-[#1155CC] hover:bg-[#EAF1FF] hover:text-[#1155CC] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1155CC] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RefreshCw
            className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`}
          />
          {checking ? 'Checking…' : 'Refresh Health'}
        </button>
      </div>

      {/* Health cards */}
      <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">

        {/* Backend API */}
        <div className="rounded-xl border border-[#EAF0F7] bg-[#F8FAFD] p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#EAF1FF] text-[#1155CC]">
              <Server className="h-5 w-5" />
            </div>

            {apiHealthy ? (
              <CheckCircle2 className="h-5 w-5 text-[#22A06B]" />
            ) : (
              <AlertTriangle className="h-5 w-5 text-[#D69A34]" />
            )}
          </div>

          <p className="mt-4 text-xs font-semibold text-[#8492A8]">
            Backend API
          </p>

          <p
            className={`mt-2 text-lg font-bold ${
              error
                ? 'text-[#C24141]'
                : apiHealthy
                  ? 'text-[#18794E]'
                  : 'text-[#A66A13]'
            }`}
          >
            {apiLabel}
          </p>

          <p className="mt-2 text-xs text-[#8492A8]">
            FastAPI service connectivity
          </p>
        </div>

        {/* Database */}
        <div className="rounded-xl border border-[#EAF0F7] bg-[#F8FAFD] p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#EAF1FF] text-[#1155CC]">
              <Database className="h-5 w-5" />
            </div>

            {databaseConfigured && !error ? (
              <CheckCircle2 className="h-5 w-5 text-[#22A06B]" />
            ) : (
              <AlertTriangle className="h-5 w-5 text-[#D69A34]" />
            )}
          </div>

          <p className="mt-4 text-xs font-semibold text-[#8492A8]">
            Database
          </p>

          <p
            className={`mt-2 text-lg font-bold ${
              databaseConfigured && !error
                ? 'text-[#18794E]'
                : 'text-[#A66A13]'
            }`}
          >
            {databaseLabel}
          </p>

          <p className="mt-2 text-xs text-[#8492A8]">
            {health?.database?.message ??
              'Database connectivity is not verified in this mode.'}
          </p>
        </div>
      </div>

      {/* Environment details */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EAF0F7] bg-white px-4 py-3">
        <div className="flex items-center gap-2">
          <ShieldStatusIcon healthy={apiHealthy} />

          <span className="text-xs font-semibold text-[#52647F]">
            Environment
          </span>

          <span className="text-xs text-[#8492A8]">
            {health?.mode ?? 'Unavailable'}
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs text-[#8492A8]">
          <Clock3 className="h-4 w-4" />

          <span>
            Last checked:{' '}
            {lastChecked
              ? lastChecked.toLocaleTimeString()
              : 'Not yet checked'}
          </span>
        </div>
      </div>

      {/* Error message */}
      {error && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700"
        >
          {error} Check that the backend is running.
        </div>
      )}

      {/* Development mode explanation */}
      {health && (
        <p className="mt-4 text-xs leading-5 text-[#8492A8]">
          Backend operational status does not necessarily indicate
          that a production database is connected. Database status
          is displayed according to the information returned by
          the backend.
        </p>
      )}
    </section>
  );
}

function ShieldStatusIcon({
  healthy,
}: {
  healthy: boolean;
}) {
  return healthy ? (
    <CheckCircle2 className="h-4 w-4 text-[#22A06B]" />
  ) : (
    <AlertTriangle className="h-4 w-4 text-[#D69A34]" />
  );
}
