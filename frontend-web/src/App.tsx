import { useState } from 'react';
import { SidebarNav, NavModuleId } from './components/layout/Sidebar';
import './components/layout/Sidebar.css';
import { TopHeaderBar } from './components/layout/TopNavbar';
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

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#EFF6FF' }}>
      <SidebarNav
        activeModule={activeModule}
        onSelectModule={(moduleId) => setActiveModule(moduleId)}
      />

      <div style={{ marginLeft: '220px' }}>
        <TopHeaderBar
          title={moduleTitleMap[activeModule]}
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