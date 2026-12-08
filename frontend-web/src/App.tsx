import { useState } from 'react';
import { SidebarNav, NavModuleId } from './components/layout/Sidebar';
import './components/layout/Sidebar.css';
import { TopHeaderBar } from './components/layout/TopNavbar';
import './components/layout/TopNavbar.css';
import { GisMap, GisMapViewport } from './components/modules/gis/GisMap';
import {
  DEFAULT_PLANNING_LAYERS,
  PlanningSandbox,
} from './components/modules/planning/planningSandbox';
import {
  PlannedGridItem,
  PlanningLayerToggles,
} from './components/modules/planning/planning';

const MAP_ENABLED_MODULES: ReadonlySet<NavModuleId> = new Set([
  'gis',
  'analytics',
  'planning',
]);

function App() {
  const [activeModule, setActiveModule] = useState<NavModuleId>('planning');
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

  const moduleTitleMap: Record<NavModuleId, string> = {
    gis: 'Live GIS Dashboard',
    analytics: 'Impact Analysis',
    planning: 'Planning Mode',
    reports: 'Maintenance Reports',
    admin: 'Super Admin Panel',
  };

  const contentLeftOffset = isSidebarCollapsed ? '0px' : '230px';
  const showMap = MAP_ENABLED_MODULES.has(activeModule);

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#EFF6FF' }}>
      <SidebarNav
        activeModule={activeModule}
        onSelectModule={(moduleId) => setActiveModule(moduleId)}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={(nextCollapsed) => setIsSidebarCollapsed(nextCollapsed)}
      />

      <TopHeaderBar
        title={moduleTitleMap[activeModule]}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onLocateMe={() => console.log('Locate me clicked')}
        activeFilterCount={filterCount}
        onToggleFilters={() => setFilterCount((prev) => (prev > 0 ? prev : 2))}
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
        <main style={{ padding: activeModule === 'planning' ? '0px' : '20px' }}>
          {activeModule === 'planning' && showMap && (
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
                  resizeKey={`${activeModule}-${isSidebarCollapsed}`}
                  onViewportChange={setMapViewport}
                />
              </div>
            </PlanningSandbox>
          )}

          {activeModule !== 'planning' && showMap && (
            <div
              style={{
                width: '100%',
                height: 'calc(100vh - 104px)',
                minHeight: '480px',
              }}
            >
              <GisMap
                layers={planningLayers}
                onSelectAsset={(assetId) => setSelectedAssetId(assetId)}
                focusAssetId={selectedAssetId}
                resizeKey={`${activeModule}-${isSidebarCollapsed}`}
              />
            </div>
          )}

          {activeModule === 'reports' && (
            <div
              style={{
                padding: '16px',
                backgroundColor: '#ffffff',
                borderRadius: '12px',
              }}
            >
              Maintenance Reports workspace (no map view).
            </div>
          )}

          {activeModule === 'admin' && (
            <div
              style={{
                padding: '16px',
                backgroundColor: '#ffffff',
                borderRadius: '12px',
              }}
            >
              Super Admin Panel workspace (no map view).
            </div>
          )}

          {selectedAssetId && showMap && activeModule !== 'planning' && (
            <div style={{ marginTop: '12px', fontSize: '12px' }}>
              Selected asset: <strong>{selectedAssetId}</strong>
            </div>
          )}

          {livePromotedItems.length > 0 && activeModule !== 'planning' && (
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