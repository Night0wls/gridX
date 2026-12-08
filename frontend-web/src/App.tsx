import { useState } from 'react';
import { SidebarNav, NavModuleId, TopHeaderBar } from './components/layout';
import { GisCockpit, GisMap } from './components/modules/gis';
import {
  DEFAULT_PLANNING_LAYERS,
  PlanningSandbox,
  type PlannedGridItem,
  type PlanningLayerToggles,
} from './components/modules/planning';

const MAP_ENABLED_MODULES: ReadonlySet<NavModuleId> = new Set([
  'gis',
  'analytics',
  'planning',
]);

function App() {
  const [activeModule, setActiveModule] = useState<NavModuleId>('gis');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCount, setFilterCount] = useState(2);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [livePromotedItems, setLivePromotedItems] = useState<PlannedGridItem[]>(
    []
  );

  const [layers] = useState<PlanningLayerToggles>({
    substations: true,
    feeders: true,
    poles: true,
    conductors: true,
    transformers: true,
    switches: true,
    meters: true,
  });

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

  const contentLeftOffset = isSidebarCollapsed ? '0px' : '240px';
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
        <main
          style={{
            padding:
              activeModule === 'planning' || activeModule === 'gis'
                ? '0px'
                : '20px',
          }}
        >
          {activeModule === 'gis' && showMap && (
            <GisCockpit
              onSelectAsset={(assetId) => setSelectedAssetId(assetId)}
              searchQuery={searchQuery}
              resizeKey={String(isSidebarCollapsed)}
            />
          )}

          {activeModule === 'planning' && showMap && (
            <PlanningSandbox
              selectedAssetId={selectedAssetId}
              layers={planningLayers}
              onLayersChange={setPlanningLayers}
              isCollapsed={isSidebarCollapsed}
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
                />
              </div>
            </PlanningSandbox>
          )}

          {activeModule !== 'planning' && activeModule !== 'gis' && showMap && (
            <div
              style={{
                width: '100%',
                height: 'calc(100vh - 104px)',
                minHeight: '480px',
              }}
            >
              <GisMap
                layers={layers}
                onSelectAsset={(assetId) => setSelectedAssetId(assetId)}
                focusAssetId={selectedAssetId}
                resizeKey={String(isSidebarCollapsed)}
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

          {selectedAssetId &&
            showMap &&
            activeModule !== 'planning' &&
            activeModule !== 'gis' && (
              <div style={{ marginTop: '12px', fontSize: '12px' }}>
                Selected asset: <strong>{selectedAssetId}</strong>
              </div>
            )}

          {livePromotedItems.length > 0 &&
            activeModule !== 'planning' &&
            activeModule !== 'gis' && (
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