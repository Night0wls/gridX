import { useEffect, useState } from 'react';
import {
  SidebarNav,
  NavModuleId,
  SidebarUserProfile,
  TopHeaderBar,
} from './components/layout';
import { LoginPage } from './components/auth/LoginPage';
import {
  AuthSession,
  clearSession,
  loadSession,
  saveSession,
} from './services/authService';
import { UNAUTHORIZED_EVENT } from './services/http';
import { useHeartbeat } from './hooks/useHeartbeat';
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

function App() {
  const [session, setSession] = useState<AuthSession | null>(() => loadSession());
  useHeartbeat(session?.access_token);

  const [activeModule, setActiveModule] = useState<NavModuleId>(() =>
    session?.role === 'SUPER_ADMIN' ? 'admin' : 'gis'
  );
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCount, setFilterCount] = useState(2);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [livePromotedItems, setLivePromotedItems] = useState<PlannedGridItem[]>(
    []
  );
  const [mapViewport, setMapViewport] = useState<GisMapViewport | null>(null);

  const [planningLayers, setPlanningLayers] = useState<PlanningLayerToggles>(
    DEFAULT_PLANNING_LAYERS
  );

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

  const contentLeftOffset = isSidebarCollapsed ? '0px' : '240px';
  const isFullBleed =
    activeModule === 'planning' ||
    activeModule === 'gis' ||
    activeModule === 'analytics';

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#EFF6FF' }}>
      <SidebarNav
        activeModule={activeModule}
        onSelectModule={(moduleId) => setActiveModule(moduleId)}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={(nextCollapsed) => setIsSidebarCollapsed(nextCollapsed)}
        workspaceSubtitle={ROLE_LABELS[session.role]}
        workspaceBadge={sidebarUser.initials}
        user={sidebarUser}
        onMoreClick={handleLogout}
      />

      <TopHeaderBar
        title={moduleTitleMap[activeModule]}
        subtitle={
          activeModule === 'analytics' ? (
            <span style={{ color: '#EF4444', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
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
        onLocateMe={() => console.log('Locate me clicked')}
        activeFilterCount={filterCount}
        onToggleFilters={() => setFilterCount((prev) => prev)}
        onNotificationsClick={() => console.log('Notifications clicked')}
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
          {activeModule === 'gis' && (
            <GisCockpit
              onSelectAsset={(assetId) => setSelectedAssetId(assetId)}
              onTriggerOutage={() => setActiveModule('analytics')}
              searchQuery={searchQuery}
              resizeKey={String(isSidebarCollapsed)}
            />
          )}

          {activeModule === 'analytics' && (
            <OutageAnalyticsConsole
              searchQuery={searchQuery}
              resizeKey={String(isSidebarCollapsed)}
            />
          )}

          {activeModule === 'planning' && (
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
                  resizeKey={String(isSidebarCollapsed)}
                  onViewportChange={setMapViewport}
                />
              </div>
            </PlanningSandbox>
          )}

          {activeModule === 'survey' && (
            <FieldSurveyHub />
          )}

          {activeModule === 'reports' && (
            <MaintenanceReports />
          )}

          {activeModule === 'admin' && (
            <AdminGovernancePortal accessToken={session.access_token} />
          )}

          {livePromotedItems.length > 0 &&
            activeModule !== 'planning' &&
            activeModule !== 'gis' &&
            activeModule !== 'analytics' && (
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