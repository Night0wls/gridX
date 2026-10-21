import React, { useState, useEffect } from 'react';
import { Header } from './components/layout/Header';
import { Navigation, ActiveTab } from './components/layout/Navigation';
import { GisCockpit } from './components/modules/gis/GisCockpit';
import { OutageAnalyticsConsole } from './components/modules/analytics/OutageAnalyticsConsole';
import { PlanningSandbox } from './components/modules/planning/PlanningSandbox';
import { FieldSurveyHub } from './components/modules/survey/FieldSurveyHub';
import { AdminGovernancePortal } from './components/modules/admin/AdminGovernancePortal';
import { UserRole } from './types';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('gis');
  const [isDraftMode, setIsDraftMode] = useState<boolean>(false);
  const [isBackendConnected, setIsBackendConnected] = useState<boolean>(false);

  const [currentUser, setCurrentUser] = useState<{
    username: string;
    role: UserRole;
  }>({
    username: 'kavindu_engineer',
    role: 'AREA_ENGINEER'
  });

  // Check FastAPI backend health on load
  useEffect(() => {
    fetch('/api/v1/status')
      .then(res => {
        if (res.ok) setIsBackendConnected(true);
      })
      .catch(() => {
        setIsBackendConnected(false);
      });
  }, []);

  const handleRoleChange = (role: UserRole) => {
    let username = 'kavindu_engineer';
    if (role === 'SUPER_ADMIN') username = 'hasindu_admin';
    if (role === 'FIELD_SURVEYOR') username = 'gimhana_surveyor';
    setCurrentUser({ username, role });
  };

  const handleTriggerOutage = (originId: string) => {
    setActiveTab('analytics');
  };

  return (
    <div className="min-h-screen bg-[#090e15] flex flex-col selection:bg-[#00e5ff] selection:text-[#090e15]">
      {/* 1. Global Utility Header */}
      <Header
        currentUser={currentUser}
        onRoleChange={handleRoleChange}
        isBackendConnected={isBackendConnected}
      />

      {/* 2. 5-Module Navigation Bar */}
      <Navigation
        activeTab={activeTab}
        onTabChange={setActiveTab}
        isDraftMode={isDraftMode}
      />

      {/* 3. Main Workspace Area */}
      <main className="flex-1">
        {activeTab === 'gis' && (
          <GisCockpit
            onTriggerOutage={handleTriggerOutage}
            isDraftMode={isDraftMode}
          />
        )}

        {activeTab === 'analytics' && (
          <OutageAnalyticsConsole />
        )}

        {activeTab === 'planning' && (
          <PlanningSandbox
            isDraftMode={isDraftMode}
            onToggleDraftMode={setIsDraftMode}
          />
        )}

        {activeTab === 'survey' && (
          <FieldSurveyHub />
        )}

        {activeTab === 'admin' && (
          <AdminGovernancePortal />
        )}
      </main>
    </div>
  );
};

export default App;
