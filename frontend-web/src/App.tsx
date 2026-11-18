
import React, { useEffect, useState } from 'react';

import { Header } from './components/layout/Header';
import { Navigation } from './components/layout/Navigation';
import type { ActiveTab } from './components/layout/Navigation';

import { LoginPage } from './components/auth/LoginPage';
import type { AuthSession } from './services/authService';

import { GisCockpit } from './components/modules/gis/GisCockpit';
import { OutageAnalyticsConsole } from './components/modules/analytics/OutageAnalyticsConsole';
import { PlanningSandbox } from './components/modules/planning/PlanningSandbox';
import { FieldSurveyHub } from './components/modules/survey/FieldSurveyHub';
import { AdminGovernancePortal } from './components/modules/admin/AdminGovernancePortal';

import {
  loadSession,
  saveSession,
  clearSession
} from './services/authService';

import { useHeartbeat } from './hooks/useHeartbeat';

export const App: React.FC = () => {
  const [session, setSession] = useState<AuthSession | null>(
    () => loadSession()
  );

  useHeartbeat(session?.access_token);

  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    if (session?.role === 'SUPER_ADMIN') return 'admin';
    if (session?.role === 'FIELD_SURVEYOR') return 'survey';
    return 'gis';
  });

  const [isDraftMode, setIsDraftMode] = useState(false);
  const [isBackendConnected, setIsBackendConnected] = useState(false);

  // Check backend connectivity when the signed-in user changes.
  useEffect(() => {
    if (!session) {
      setIsBackendConnected(false);
      return;
    }

    const controller = new AbortController();

    async function checkBackend() {
      try {
        const response = await fetch('/api/v1/status', {
          signal: controller.signal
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

    return () => controller.abort();
  }, [session]);

  // End the session when its expiry time is reached.
  useEffect(() => {
    if (!session) return;

    const expiresAt = Date.parse(session.expires_at);

    function checkExpiry() {
      if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        clearSession();
        setSession(null);
        setIsDraftMode(false);
        setIsBackendConnected(false);
        setActiveTab('gis');
      }
    }

    checkExpiry();

    const timer = window.setInterval(checkExpiry, 1000);

    return () => window.clearInterval(timer);
  }, [session]);

  function handleLogin(newSession: AuthSession) {
    setIsDraftMode(false);

    if (newSession.role === 'SUPER_ADMIN') {
      setActiveTab('admin');
    } else if (newSession.role === 'FIELD_SURVEYOR') {
      setActiveTab('survey');
    } else {
      setActiveTab('gis');
    }

    saveSession(newSession);
    setSession(newSession);
  }

  function handleLogout() {
    clearSession();
    setSession(null);
    setIsDraftMode(false);
    setIsBackendConnected(false);
    setActiveTab('gis');
  }

  function handleTriggerOutage(_originId: string) {
    setActiveTab('analytics');
  }

  // All hooks are above this conditional return.
  if (!session) {
    return <LoginPage onLogin={handleLogin} />;
  }

  const canAccessAdmin = session.role === 'SUPER_ADMIN';

  return (
    <div className="min-h-screen bg-[#F5F8FD] text-[#17243C] selection:bg-[#DCE9FF] selection:text-[#1155CC]">

      {/* Sidebar + workspace layout */}
      <div className="flex min-h-screen flex-col lg:flex-row">

        {/* Left sidebar */}
        <Navigation
          activeTab={activeTab}
          onTabChange={setActiveTab}
          isDraftMode={isDraftMode}
          role={session.role}
        />

        {/* Right workspace */}
        <div className="flex min-w-0 flex-1 flex-col">

          {/* Top header */}
          <Header
            currentUser={{
              username: session.username,
              role: session.role
            }}
            onLogout={handleLogout}
            isBackendConnected={isBackendConnected}
          />

          {/* Main page content */}
          <main className="min-w-0 flex-1">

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
                      setActiveTab(
                        session.role === 'FIELD_SURVEYOR'
                          ? 'survey'
                          : 'gis'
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
    </div>
  );
};

export default App;
