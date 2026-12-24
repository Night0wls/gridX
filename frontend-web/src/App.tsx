import { useEffect, useMemo, useState } from 'react';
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
import {
  AuthSession,
  clearSession,
  loadSession,
  saveSession,
} from './services/authService';
import { UNAUTHORIZED_EVENT } from './services/http';
import { api } from './services/api';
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
  const [session, setSession] = useState<AuthSession | null>(() => loadSession());
  useHeartbeat(session?.access_token);

  const [activeModule, setActiveModule] = useState<NavModuleId>(() =>
    session?.role === 'SUPER_ADMIN' ? 'admin' : 'gis'
  );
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
  const [searchableAssets, setSearchableAssets] = useState<TopbarSearchResult[]>([]);

  useEffect(() => {
    if (!session) {
      setSearchableAssets([]);
      return;
    }
    let active = true;
    api
      .getGisLayers()
      .then((res) => {
        if (!active) return;
        const typeLabel: Record<string, string> = {
          SUBSTATION: 'Substation',
          FEEDER: 'Feeder',
          POLE: 'Pole',
          CONDUCTOR: 'Conductor',
          TRANSFORMER: 'Transformer',
          SWITCH: 'Switch',
          METER: 'Meter',
        };
        const items: TopbarSearchResult[] = (res.features ?? []).map((f) => {
          const p = f.properties;
          const rawType = String(p.asset_type ?? '').toUpperCase();
          const code = String(p.code ?? p.meter_no ?? f.id);
          const coords: [number, number] | undefined =
            f.geometry?.type === 'Point'
              ? (f.geometry.coordinates as [number, number])
              : f.geometry?.type === 'LineString' &&
                  f.geometry.coordinates.length > 0
                ? (f.geometry.coordinates[0] as [number, number])
                : undefined;
          let name = code;
          if (rawType === 'SUBSTATION') name = String(p.name ?? code);
          else if (rawType === 'POLE') name = `${code} (${p.feeder_code ?? ''})`;
          else if (rawType === 'CONDUCTOR')
            name = `${p.start_pole_code ?? ''} → ${p.end_pole_code ?? ''}`;
          else if (rawType === 'TRANSFORMER')
            name = `${code} (${p.rated_kva ?? ''} kVA)`;
          else if (rawType === 'SWITCH')
            name = `${code} (${p.current_state ?? ''})`;
          else if (rawType === 'METER') name = String(p.customer_name ?? code);
          return {
            id: f.id,
            code,
            name,
            type: typeLabel[rawType] ?? rawType,
            coordinates: coords,
          };
        });
        setSearchableAssets(items);
      })
      .catch(() => {
        if (!active) return;
        setSearchableAssets([]);
      });
    return () => {
      active = false;
    };
  }, [session]);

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

  const handleLogin = (nextSession: AuthSession) => {
    saveSession(nextSession);
    setSession(nextSession);
    setActiveModule(nextSession.role === 'SUPER_ADMIN' ? 'admin' : 'gis');
  };

  const handleLogout = () => {
    clearSession();
    setSession(null);
  };

  useEffect(() => {
    const onUnauthorized = () => {
      clearSession();
      setSession(null);
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => {
      window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    };
  }, []);

  if (!session) {
    return <LoginPage onLogin={handleLogin} />;
  }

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
        hasUnreadNotifications={notif.hasUnread}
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
            <AdminGovernancePortal accessToken={session.access_token} />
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
