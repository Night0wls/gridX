
import React, { useEffect, useState } from 'react';

import {
  Map,
  Activity,
  Layers,
  Compass,
  Sliders,
  FileChartColumnIncreasing,
} from 'lucide-react';

import { SidebarNav } from './components/layout/Sidebar';

import type {
  NavModuleId,
  NavItemConfig,
} from './components/layout/Sidebar';

import { TopHeaderBar } from './components/layout/TopNavbar';

import { LoginPage } from './components/auth/LoginPage';

import type { AuthSession } from './services/authService';

import { GisCockpit } from './components/modules/gis/GisCockpit';

import { OutageAnalyticsConsole } from './components/modules/analytics/OutageAnalyticsConsole';

import { PlanningSandbox } from './components/modules/planning/PlanningSandbox';

import { FieldSurveyHub } from './components/modules/survey/FieldSurveyHub';

import { AdminGovernancePortal } from './components/modules/admin/AdminGovernancePortal';
import { MaintenanceReports } from './components/modules/maintenance';

import {
  loadSession,
  saveSession,
  clearSession,
} from './services/authService';

import { useHeartbeat } from './hooks/useHeartbeat';

const NAV_ITEMS: NavItemConfig[] = [
  {
    id: 'gis',
    label: 'Live GIS Dashboard',
    badge: 'OP',
    icon: Map,
  },
  {
    id: 'analytics',
    label: 'Impact Analysis',
    badge: 'OP',
    icon: Activity,
  },
  {
    id: 'planning',
    label: 'Planning Mode',
    badge: 'EN',
    icon: Layers,
  },
  {
    id: 'reports',
    label: 'Maintenance Reports',
    badge: 'EN',
    icon: FileChartColumnIncreasing,
  },
  {
    id: 'survey',
    label: 'Field Survey & Sync',
    badge: 'FS',
    icon: Compass,
  },
  {
    id: 'admin',
    label: 'Super Admin Panel',
    badge: 'SA',
    icon: Sliders,
  },
];

const MODULE_TITLES: Record<NavModuleId, string> = {
  gis: 'Live GIS Dashboard',
  analytics: 'Impact Analysis',
  planning: 'Planning Mode',
  reports: 'Maintenance Reports',
  survey: 'Field Survey & Sync',
  admin: 'Super Admin Panel',
};

function getDefaultModule(
  role?: AuthSession['role']
): NavModuleId {
  if (role === 'SUPER_ADMIN') return 'admin';
  if (role === 'FIELD_SURVEYOR') return 'survey';

  return 'gis';
}

export const App: React.FC = () => {

  // Authentication session
  const [session, setSession] =
    useState<AuthSession | null>(() => loadSession());

  useHeartbeat(session?.access_token);

  // Navigation
  const [activeModule, setActiveModule] =
    useState<NavModuleId>(() =>
      getDefaultModule(session?.role)
    );

  const [isSidebarCollapsed, setIsSidebarCollapsed] =
    useState(false);

  const [isDraftMode, setIsDraftMode] =
    useState(false);

  const [isBackendConnected, setIsBackendConnected] =
    useState(false);

  // Backend connectivity
  useEffect(() => {
    if (!session) {
      setIsBackendConnected(false);
      return;
    }

    const controller = new AbortController();

    async function checkBackend() {
      try {
        const response = await fetch('/api/v1/status', {
          signal: controller.signal,
        });

        if (!controller.signal.aborted) {
          setIsBackendConnected(response.ok);
        }
      } catch {
        if (!controller.signal.aborted) {
          setIsBackendConnected(false);
        }
      }
    }

    void checkBackend();

    const timer = window.setInterval(() => {
      void checkBackend();
    }, 10000);

    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [session]);

  // Automatic session expiry
  useEffect(() => {
    if (!session) return;

    const expiresAt = Date.parse(session.expires_at);

    function checkExpiry() {
      if (
        !Number.isFinite(expiresAt) ||
        expiresAt <= Date.now()
      ) {
        clearSession();
        setSession(null);
        setIsDraftMode(false);
        setIsBackendConnected(false);
        setIsSidebarCollapsed(false);
        setActiveModule('gis');
      }
    }

    checkExpiry();

    const timer = window.setInterval(checkExpiry, 1000);

    return () => window.clearInterval(timer);
  }, [session]);

  // Login
  function handleLogin(newSession: AuthSession) {
    setIsDraftMode(false);
    setIsSidebarCollapsed(false);

    setActiveModule(
      getDefaultModule(newSession.role)
    );

    saveSession(newSession);
    setSession(newSession);
  }

  // Logout
  function handleLogout() {
    clearSession();
    setSession(null);
    setIsDraftMode(false);
    setIsBackendConnected(false);
    setIsSidebarCollapsed(false);
    setActiveModule('gis');
  }

  // Protected navigation
   // Protected navigation
  function handleSelectModule(moduleId: NavModuleId) {
    if (!session) return;

    // Super Admin access restriction
    if (
      moduleId === 'admin' &&
      session.role !== 'SUPER_ADMIN'
    ) {
      return;
    }

    // Maintenance Reports access restriction
    if (
      moduleId === 'reports' &&
      session.role === 'FIELD_SURVEYOR'
    ) {
      return;
    }

    setActiveModule(moduleId);
  }

  // Navigate from GIS to Impact Analysis
  function handleTriggerOutage(_originId: string) {
    handleSelectModule('analytics');
  }

  // Display login when unauthenticated
  if (!session) {
    return <LoginPage onLogin={handleLogin} />;
  }

  const canAccessAdmin =
    session.role === 'SUPER_ADMIN';

  const roleLabel =
    session.role === 'SUPER_ADMIN'
      ? 'Super Admin'
      : session.role === 'AREA_ENGINEER'
        ? 'Area Engineer'
        : 'Field Surveyor';

  const roleBadge =
    session.role === 'SUPER_ADMIN'
      ? 'SA'
      : session.role === 'AREA_ENGINEER'
        ? 'AE'
        : 'FS';

  const initials =
    session.username
      .trim()
      .split(/[\s._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) =>
        part.charAt(0).toUpperCase()
      )
      .join('') || 'GX';

  // Preserve existing role-based visibility
  const visibleItems = NAV_ITEMS.filter((item) => {
    if (item.id === 'admin') {
      return canAccessAdmin;
    }

    if (item.id === 'reports') {
      return (
        session.role === 'SUPER_ADMIN' ||
        session.role === 'AREA_ENGINEER'
      );
    }

    return true;
  });
  const contentLeftOffset =
    isSidebarCollapsed ? '0px' : '230px';

  return (
    <div
      style={{
        minHeight: '100vh',
        backgroundColor: '#EFF6FF',
        color: '#17243C',
      }}
    >

      {/* Shared sidebar */}
      <SidebarNav
        activeModule={activeModule}
        onSelectModule={handleSelectModule}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={setIsSidebarCollapsed}
        workspaceName="GridX Platform"
        workspaceSubtitle={roleLabel}
        workspaceBadge={roleBadge}
        items={visibleItems}
        user={{
          initials,
          name: session.username,
          roleLabel,
        }}
      />

      {/* Shared top navigation */}
      <TopHeaderBar
        title={MODULE_TITLES[activeModule]}
        searchQuery=""
        isSidebarCollapsed={isSidebarCollapsed}
        isBackendConnected={isBackendConnected}
        onLogout={handleLogout}
      />

      {/* Main application workspace */}
      <div
        style={{
          marginLeft: contentLeftOffset,
          paddingTop: '64px',
          minWidth: 0,
          minHeight: '100vh',
          transition: 'margin-left 180ms ease',
        }}
      >
        <main
          style={{
            minWidth: 0,
          }}
        >

          {/* GIS */}
          {activeModule === 'gis' && (
            <GisCockpit
              onTriggerOutage={handleTriggerOutage}
              isDraftMode={isDraftMode}
            />
          )}

          {/* Analytics */}
          {activeModule === 'analytics' && (
            <OutageAnalyticsConsole />
          )}

          {/* Planning */}
          {activeModule === 'planning' && (
            <PlanningSandbox
              isDraftMode={isDraftMode}
              onToggleDraftMode={setIsDraftMode}
            />
          )}
          {/* Maintenance Reports & Asset Analysis */}
          {activeModule === 'reports' &&
            session.role !== 'FIELD_SURVEYOR' && (
              <MaintenanceReports />
            )} {/* Maintenance Reports */}
          {/* Field Survey */}
          {activeModule === 'survey' && (
            <FieldSurveyHub />
          )}

          {/* Super Admin */}
          {activeModule === 'admin' && (
            canAccessAdmin ? (
              <AdminGovernancePortal
                accessToken={session.access_token}
              />
            ) : (
              <section className="mx-auto max-w-lg p-8 text-center">

                <h1 className="text-xl font-semibold text-[#17243C]">
                  Access denied
                </h1>

                <p className="mt-3 text-[#64748B]">
                  The administration panel requires a
                  Super Admin account.
                </p>

                <button
                  type="button"
                  onClick={() =>
                    setActiveModule(
                      getDefaultModule(session.role)
                    )
                  }
                  className="mt-5 rounded-xl bg-[#1155CC] px-4 py-2 font-semibold text-white transition hover:bg-[#0D47B2]"
                >
                  Return to workspace
                </button>

              </section>
            )
          )}

        </main>
      </div>
    </div>
  );
};

export default App;
