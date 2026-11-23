import { useState } from 'react';
import { SidebarNav, NavModuleId } from './components/layout/Sidebar';
import './components/layout/Sidebar.css';
import { TopHeaderBar, HeaderStatusTone } from './components/layout/TopNavbar';
import './components/layout/TopNavbar.css';

function App() {
  const [activeModule, setActiveModule] = useState<NavModuleId>('planning');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCount, setFilterCount] = useState(2);

  const moduleTitleMap: Record<NavModuleId, string> = {
    gis: 'Live GIS Dashboard',
    analytics: 'Impact Analysis',
    planning: 'Planning Mode',
    reports: 'Maintenance Reports',
    admin: 'Super Admin Panel',
  };

  const moduleStatusTextMap: Record<NavModuleId, string> = {
    planning: 'Sandbox isolated from production',
    analytics: 'Active outage trace',
    gis: 'Network operational',
    reports: 'Network operational',
    admin: 'Network operational',
  };

  const moduleStatusToneMap: Record<NavModuleId, HeaderStatusTone> = {
    planning: 'emerald',
    analytics: 'red',
    gis: 'emerald',
    reports: 'emerald',
    admin: 'emerald',
  };

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#EFF6FF' }}>
      <SidebarNav
        activeModule={activeModule}
        onSelectModule={(moduleId) => setActiveModule(moduleId)}
      />

      <div style={{ marginLeft: '220px' }}>
        <TopHeaderBar
          title={moduleTitleMap[activeModule]}
          statusText={moduleStatusTextMap[activeModule]}
          statusTone={moduleStatusToneMap[activeModule]}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onLocateMe={() => console.log('Locate me clicked')}
          activeFilterCount={filterCount}
          onToggleFilters={() => setFilterCount((prev) => prev)}
          onNotificationsClick={() => console.log('Notifications clicked')}
        />

        <main style={{ padding: '20px' }}>
          {/* Your active module content goes here */}
        </main>
      </div>
    </div>
  );
}

export default App;