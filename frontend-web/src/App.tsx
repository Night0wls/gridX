import { usePlanningInbox } from './components/modules/planning/PlanningInbox';
import { useMemo, useState } from 'react';
import {
  SidebarNav,
  NavModuleId,
  SidebarUserProfile,
  TopHeaderBar,
  DEFAULT_GLOBAL_FILTERS,
  countActiveGlobalFilters,
  type GlobalFiltersState,
  type TopbarSearchResult,
} from './components/layout';
import { LoginPage } from './components/auth/LoginPage';
import type { AuthSession } from './services/authService';
import { useSessionLifecycle } from './components/auth/useSessionLifecycle';
import {
  INITIAL_CONDUCTORS,
  INITIAL_FEEDERS,
  INITIAL_METERS,
  INITIAL_POLES,
  INITIAL_SUBSTATIONS,
  INITIAL_SWITCHES,
  INITIAL_TRANSFORMERS,
} from './services/mockData';
import { useHeartbeat } from './hooks/useHeartbeat';
import { useTopbarNotifications } from './hooks/useTopbarNotifications';
import { GisCockpit, GisMap } from './components/modules/gis';
import type { GisMapViewport } from './components/modules/gis/GisMap';
import { OutageAnalyticsConsole } from './components/modules/analytics';
import {
  DEFAULT_PLANNING_LAYERS,
  PlanningSandbox,
  type PlannedGridItem,
  type PlanningLayerToggles,
} from './components/modules/planning';
import { FieldSurveyHub } from './components/modules/survey/FieldSurveyHub';
import { AdminGovernancePortal } from './components/modules/admin/AdminGovernancePortal';
import { MaintenanceReports } from './components/modules/maintenance/MaintenanceReports';
import type { UserRole } from './types';

const ROLE_LABELS: Record<UserRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  AREA_ENGINEER: 'Area Engineer',
  FIELD_SURVEYOR: 'Field Surveyor',
};

const KATUBEDDA_CENTER: [number, number] = [79.9004, 6.7975];

export interface MapFocusTarget {
  coordinates: [number, number];
  zoom?: number;
  isUserLocation?: boolean;
  seq: number;
}

function App() {
  return <SessionView auth={useSessionLifecycle()} />;
}

export function SessionView({ auth }: { auth: ReturnType<typeof useSessionLifecycle> }) {
  if (auth.status === 'checking' || auth.status === 'unavailable') {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-50 text-slate-800">
        {auth.status === 'checking' ? (
          <p role="status">Verifying your session…</p>
        ) : (
          <div className="space-y-4 rounded-xl bg-white p-6 shadow">
            <p role="alert">Unable to verify or save your session. Check your connection and browser storage.</p>
            <button className="rounded-lg bg-blue-700 px-4 py-2 text-white" onClick={auth.retry}>Retry</button>
            <button className="ml-4 underline" onClick={auth.logout}>Sign out</button>
          </div>
        )}
      </main>
    );
  }
  if (auth.status === 'signedOut') {
    return (
      <>
        {auth.message && <p role="alert" className="bg-red-50 p-3 text-center text-red-800">{auth.message}</p>}
        <LoginPage onLogin={auth.login} />
      </>
    );
  }
  return <Workspace session={auth.session} handleLogout={auth.logout} />;
}

function Workspace({ session, handleLogout }: { session: AuthSession; handleLogout: () => void }) {
  useHeartbeat(session.access_token);

  const [activeModule, setActiveModule] = useState<NavModuleId>(() =>
    session.role === 'SUPER_ADMIN' ? 'admin' : 'gis'
  );
  const inbox = usePlanningInbox(session, () => setActiveModule('planning'));
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [globalFilters, setGlobalFilters] = useState<GlobalFiltersState>(
    DEFAULT_GLOBAL_FILTERS
  );
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<MapFocusTarget | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [locateFeedback, setLocateFeedback] = useState<string | null>(null);
  const [livePromotedItems, setLivePromotedItems] = useState<PlannedGridItem[]>(
    []
  );
  const [mapViewport, setMapViewport] = useState<GisMapViewport | null>(null);

  const [planningLayers, setPlanningLayers] = useState<PlanningLayerToggles>(
    DEFAULT_PLANNING_LAYERS
  );

  const notif = useTopbarNotifications(session);

  const searchableAssets = useMemo<TopbarSearchResult[]>(
    () => [
      ...INITIAL_SUBSTATIONS.map((a) => ({
        id: a.id,
        code: a.code,
        name: a.name,
        type: 'Substation',
        coordinates: a.coordinates,
      })),
      ...INITIAL_FEEDERS.map((a) => ({
        id: a.id,
        code: a.code,
        name: a.code,
        type: 'Feeder',
      })),
      ...INITIAL_POLES.map((a) => ({
        id: a.id,
        code: a.code,
        name: `${a.code} (${a.feeder_code})`,
        type: 'Pole',
        coordinates: a.coordinates,
      })),
      ...INITIAL_CONDUCTORS.map((a) => ({
        id: a.id,
        code: a.code,
        name: `${a.start_pole_code} → ${a.end_pole_code}`,
        type: 'Conductor',
        coordinates: a.coordinates[0],
      })),
      ...INITIAL_TRANSFORMERS.map((a) => ({
        id: a.id,
        code: a.code,
        name: `${a.code} (${a.rated_kva} kVA)`,
        type: 'Transformer',
        coordinates: a.coordinates,
      })),
      ...INITIAL_SWITCHES.map((a) => ({
        id: a.id,
        code: a.code,
        name: `${a.code} (${a.current_state})`,
        type: 'Switch',
        coordinates: a.coordinates,
      })),
      ...INITIAL_METERS.map((a) => ({
        id: a.id,
        code: a.meter_no,
        name: a.customer_name,
        type: 'Meter',
        coordinates: a.coordinates,
      })),
    ],
    []
  );

  const topbarSearchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return searchableAssets
      .filter(
        (item) =>
          item.code.toLowerCase().includes(q) ||
          item.name.toLowerCase().includes(q) ||
          item.type.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [searchableAssets, searchQuery]);

  const showLocateToast = (msg: string) => {
    setLocateFeedback(msg);
    window.setTimeout(() => {
      setLocateFeedback((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const sidebarUser: SidebarUserProfile = {
    initials: session.username.slice(0, 2).toUpperCase() || 'GX',
    name: session.username,
    roleLabel: ROLE_LABELS[session.role],
  };

  const moduleTitleMap: Record<NavModuleId, string> = {
    gis: 'Live GIS Dashboard',
    analytics: 'Impact Analysis',
    planning: 'Planning Mode',
    survey: 'Field Survey & Sync',
    reports: 'Maintenance Reports',
    admin: 'Super Admin Panel',
  };

  const canAccessModule = (moduleId: NavModuleId, role: UserRole): boolean => {
    if (moduleId === 'admin') return role === 'SUPER_ADMIN';
    if (
      moduleId === 'analytics' ||
      moduleId === 'planning' ||
      moduleId === 'reports'
    ) {
      return role === 'SUPER_ADMIN' || role === 'AREA_ENGINEER';
    }
    return true;
  };

  const effectiveModule: NavModuleId = canAccessModule(
    activeModule,
    session.role
  )
    ? activeModule
    : 'gis';

  const ensureMapModule = () => {
    if (
      effectiveModule !== 'gis' &&
      effectiveModule !== 'analytics' &&
      effectiveModule !== 'planning'
    ) {
      setActiveModule('gis');
    }
  };

  const handleLocateMe = () => {
    ensureMapModule();

    if (!navigator.geolocation) {
      setFocusTarget({
        coordinates: KATUBEDDA_CENTER,
        zoom: 16.5,
        isUserLocation: false,
        seq: Date.now(),
      });
      showLocateToast('Geolocation unavailable — centered on Katubedda Grid');
      return;
    }

    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocating(false);
        const coords: [number, number] = [
          pos.coords.longitude,
          pos.coords.latitude,
        ];
        setFocusTarget({
          coordinates: coords,
          zoom: 16.5,
          isUserLocation: true,
          seq: Date.now(),
        });
        showLocateToast(
          `Located (±${Math.round(pos.coords.accuracy)} m)`
        );
      },
      () => {
        setIsLocating(false);
        setFocusTarget({
          coordinates: KATUBEDDA_CENTER,
          zoom: 16.5,
          isUserLocation: false,
          seq: Date.now(),
        });
        showLocateToast('Location denied — centered on Katubedda Grid');
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 30_000 }
    );
  };

  const handleSelectSearchResult = (result: TopbarSearchResult) => {
    setSelectedAssetId(result.id);
    if (result.coordinates) {
      setFocusTarget({
        coordinates: result.coordinates,
        zoom: 17.2,
        isUserLocation: false,
        seq: Date.now(),
      });
    }
    if (effectiveModule !== 'gis' && effectiveModule !== 'planning') {
      setActiveModule('gis');
    }
  };

  const handleSearchCoordinates = (coords: [number, number]) => {
    ensureMapModule();
    setFocusTarget({
      coordinates: coords,
      zoom: 17,
      isUserLocation: false,
      seq: Date.now(),
    });
    showLocateToast(
      `Centered on ${coords[1].toFixed(4)}°N, ${coords[0].toFixed(4)}°E`
    );
  };

  const activeFilterCount = countActiveGlobalFilters(globalFilters);
  const contentLeftOffset = isSidebarCollapsed ? '0px' : '240px';
  const isFullBleed =
    effectiveModule === 'planning' ||
    effectiveModule === 'gis' ||
    effectiveModule === 'analytics';

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#EFF6FF' }}>
      <SidebarNav
        activeModule={effectiveModule}
        onSelectModule={(moduleId) => {
          if (canAccessModule(moduleId, session.role)) {
            setActiveModule(moduleId);
          }
        }}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={(nextCollapsed) => setIsSidebarCollapsed(nextCollapsed)}
        workspaceSubtitle={ROLE_LABELS[session.role]}
        workspaceBadge={sidebarUser.initials}
        userRole={session.role}
        user={sidebarUser}
        onMoreClick={handleLogout}
      />

      {inbox.panel}
      <TopHeaderBar
        title={moduleTitleMap[effectiveModule]}
        subtitle={
          effectiveModule === 'analytics' ? (
            <span
              style={{
                color: '#EF4444',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
              }}
            >
              <span
                style={{
                  width: '6px',
                  height: '6px',
                  borderRadius: '9999px',
                  backgroundColor: '#EF4444',
                  display: 'inline-block',
                }}
              />
              Active outage trace
            </span>
          ) : undefined
        }
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchResults={topbarSearchResults}
        onSelectSearchResult={handleSelectSearchResult}
        onSearchCoordinates={handleSearchCoordinates}
        onLocateMe={handleLocateMe}
        isLocating={isLocating}
        locateFeedback={locateFeedback}
        activeFilterCount={activeFilterCount}
        filters={globalFilters}
        onChangeFilters={setGlobalFilters}
        onResetFilters={() => setGlobalFilters(DEFAULT_GLOBAL_FILTERS)}
        hasUnreadNotifications={notif.hasUnread || inbox.unread > 0}
        onNotificationsClick={inbox.open}
        notifications={notif.notifications}
        unreadNotificationIds={notif.unreadIds}
        notificationsLoading={notif.isLoading}
        onRefreshNotifications={() => void notif.refresh()}
        onMarkAllNotificationsRead={notif.markAllRead}
        onSelectNotification={(item) => {
          notif.markOneRead(item.id);
          if (canAccessModule(item.targetModule, session.role)) {
            setActiveModule(item.targetModule);
          }
        }}
        isSidebarCollapsed={isSidebarCollapsed}
      />

      <div
        style={{
          marginLeft: contentLeftOffset,
          paddingTop: '64px',
          transition: 'margin-left 180ms ease',
        }}
      >
        <main style={{ padding: isFullBleed ? '0px' : '20px' }}>
          {effectiveModule === 'gis' && (
            <GisCockpit
              onSelectAsset={(assetId) => setSelectedAssetId(assetId)}
              onTriggerOutage={() => {
                if (canAccessModule('analytics', session.role)) {
                  setActiveModule('analytics');
                }
              }}
              searchQuery={searchQuery}
              selectedExternalAssetId={selectedAssetId}
              focusTarget={focusTarget}
              globalFilters={globalFilters}
              resizeKey={String(isSidebarCollapsed)}
            />
          )}

          {effectiveModule === 'analytics' && (
            <OutageAnalyticsConsole
              searchQuery={searchQuery}
              externalFocusCoordinates={focusTarget}
              resizeKey={String(isSidebarCollapsed)}
            />
          )}

          {effectiveModule === 'planning' && (
            <PlanningSandbox
              reviewTarget={inbox.target} consumeReview={inbox.consume}
              selectedAssetId={selectedAssetId}
              layers={planningLayers}
              onLayersChange={setPlanningLayers}
              isCollapsed={isSidebarCollapsed}
              mapViewport={mapViewport}
              onPromoteToLiveMapData={(approvedItems) => {
                setLivePromotedItems(approvedItems);
              }}
            >
              <div style={{ width: '100%', height: '100%' }}>
                <GisMap
                  layers={planningLayers}
                  onSelectAsset={(assetId) => setSelectedAssetId(assetId)}
                  focusAssetId={selectedAssetId}
                  focusTarget={focusTarget}
                  globalFilters={globalFilters}
                  resizeKey={String(isSidebarCollapsed)}
                  onViewportChange={setMapViewport}
                />
              </div>
            </PlanningSandbox>
          )}

          {effectiveModule === 'survey' && <FieldSurveyHub />}

          {effectiveModule === 'reports' && <MaintenanceReports />}

          {effectiveModule === 'admin' && session.role === 'SUPER_ADMIN' && (
            <AdminGovernancePortal
              accessToken={session.access_token}
              currentUserId={session.user_id}
            />
          )}

          {livePromotedItems.length > 0 &&
            effectiveModule !== 'planning' &&
            effectiveModule !== 'gis' &&
            effectiveModule !== 'analytics' && (
              <div style={{ marginTop: '8px', fontSize: '12px' }}>
                Chief Engineer promoted items:{' '}
                <strong>{livePromotedItems.length}</strong>
              </div>
            )}
        </main>
      </div>
    </div>
  );
}

export default App;
