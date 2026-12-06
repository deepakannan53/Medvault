import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft } from 'lucide-react';
import { GeminiChatbot } from './components/chatbot/GeminiChatbot';
import { DashboardLayout } from './components/layout/DashboardLayout';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { LanguageProvider, useLanguage } from './contexts/LanguageContext';
import { LandingPage } from './pages/LandingPage';
import {
  AdminBroadcastSystemPage,
  AdminHospitalsPage,
  AdminPoliciesPage,
  AdminUsersPage,
  HealthcareVerificationPage,
  ProfilePrivacyPage,
} from './pages/dashboard/AdminGovernancePages';
import { AppointmentsPage } from './pages/dashboard/AppointmentsPage';
import { AuditReportsPage } from './pages/dashboard/AuditReportsPage';
import { BlockchainAdminPage } from './pages/dashboard/BlockchainAdminPage';
import { BulkImportActivationPage } from './pages/dashboard/BulkImportActivationPage';
import { ChatAndRequestsPage } from './pages/dashboard/ChatAndRequestsPage';
import { EmergencyAccessPage } from './pages/dashboard/EmergencyAccessPage';
import { FamilyConsentPage } from './pages/dashboard/FamilyConsentPage';
import { GeoCarePage } from './pages/dashboard/GeoCarePage';
import { InsuranceGrievancePage } from './pages/dashboard/InsuranceGrievancePage';
import { MedicalRecordsPage } from './pages/dashboard/MedicalRecordsPage';
import { OverviewPage } from './pages/dashboard/OverviewPage';
import { PriorityQueuePage } from './pages/dashboard/PriorityQueuePage';
import type { DashboardTabId } from './types/medvault';
import { isTabAllowedForRole } from './utils/navigationRegistry';

function MedVaultRouter() {
  const { user, loading } = useAuth();
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<DashboardTabId>('overview');
  const [publicGeoCare, setPublicGeoCare] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [preselectedFacilityId, setPreselectedFacilityId] = useState<number | null>(null);

  // Reset to overview (or pending GeoCare appointment booking) when user logs in/out
  useEffect(() => {
    if (user) {
      setPublicGeoCare(false);
      setAuthModalOpen(false);
      if (preselectedFacilityId && isTabAllowedForRole(user.role, 'appointments')) {
        setActiveTab('appointments');
      } else {
        setActiveTab('overview');
      }
    } else {
      setActiveTab('overview');
    }
  }, [user?.id]);

  function handleSelectTab(nextTab: DashboardTabId) {
    if (!user) return;
    if (!isTabAllowedForRole(user.role, nextTab)) {
      setActiveTab('overview');
      return;
    }
    setActiveTab(nextTab);
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
        {t('common.loading')}
      </div>
    );
  }

  // Unauthenticated views: Public GeoCare Directory OR Public Landing Page
  if (!user) {
    return (
      <>
        {publicGeoCare ? (
          <div className="min-h-screen bg-slate-50 text-slate-900">
            <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
              <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setPublicGeoCare(false)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Home</span>
                  </button>
                  <span className="font-display text-base font-bold text-slate-900">
                    {t('app.name')} · {t('tab.geocare')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPublicGeoCare(false);
                    setAuthModalOpen(true);
                  }}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  {t('nav.login')}
                </button>
              </div>
            </header>
            <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
              <GeoCarePage
                onBookAppointment={(facility) => {
                  setPreselectedFacilityId(facility.id);
                  setPublicGeoCare(false);
                  setAuthModalOpen(true);
                }}
              />
            </main>
          </div>
        ) : (
          <LandingPage
            onOpenPublicGeoCare={() => setPublicGeoCare(true)}
            authModalOpen={authModalOpen}
            setAuthModalOpen={setAuthModalOpen}
          />
        )}

        <GeminiChatbot
          onNavigateTab={(tab) => {
            if (tab === 'geocare') {
              setPublicGeoCare(true);
            } else {
              setPublicGeoCare(false);
              setAuthModalOpen(true);
            }
          }}
          onRequestAuth={() => {
            setPublicGeoCare(false);
            setAuthModalOpen(true);
          }}
        />
      </>
    );
  }

  // Authenticated Role-Separated Dashboard View
  const safeTab: DashboardTabId = isTabAllowedForRole(user.role, activeTab) ? activeTab : 'overview';

  function renderActiveTabPage() {
    switch (safeTab) {
      case 'overview':
        return <OverviewPage onSelectTab={handleSelectTab} />;
      case 'records':
        return <MedicalRecordsPage />;
      case 'appointments':
        return <AppointmentsPage preselectedHospitalId={preselectedFacilityId} />;
      case 'chat':
        return <ChatAndRequestsPage key="chat-view" initialSubView="chat" />;
      case 'doc_requests':
        return <ChatAndRequestsPage key="doc-req-view" initialSubView="history" />;
      case 'geocare':
        return (
          <GeoCarePage
            onBookAppointment={(facility) => {
              setPreselectedFacilityId(facility.id);
              handleSelectTab('appointments');
            }}
          />
        );
      case 'priority_queue':
        return <PriorityQueuePage key="priority-queue" configMode={false} />;
      case 'priority_config':
        return <PriorityQueuePage key="priority-config" configMode={true} />;
      case 'insurance':
        return <InsuranceGrievancePage key="insurance-view" mode="insurance" />;
      case 'grievances':
        return <InsuranceGrievancePage key="grievance-view" mode="grievances" />;
      case 'family_consent':
        return <FamilyConsentPage />;
      case 'emergency':
        return <EmergencyAccessPage onOpenEmergencyGeoCare={() => handleSelectTab('geocare')} />;
      case 'audit':
        if (user?.role === 'super_admin' || user?.role === 'hospital_admin') {
          return <AuditReportsPage />;
        }
        return <OverviewPage onSelectTab={handleSelectTab} />;
      case 'bulk_import':
        return <BulkImportActivationPage />;
      case 'hospitals':
        return <AdminHospitalsPage />;
      case 'users':
        return <AdminUsersPage />;
      case 'policies':
        return <AdminPoliciesPage />;
      case 'notifications_i18n':
        return <AdminBroadcastSystemPage />;
      case 'verification':
        return <HealthcareVerificationPage />;
      case 'profile':
        return <ProfilePrivacyPage />;
      case 'blockchain':
        // Strict Super Admin isolation — patients and other roles can never render this page
        if (user?.role === 'super_admin') {
          return <BlockchainAdminPage />;
        }
        return <OverviewPage onSelectTab={handleSelectTab} />;
      default:
        return <OverviewPage onSelectTab={handleSelectTab} />;
    }
  }

  return (
    <>
      <DashboardLayout activeTab={safeTab} onSelectTab={handleSelectTab}>
        {renderActiveTabPage()}
      </DashboardLayout>
      <GeminiChatbot onNavigateTab={handleSelectTab} />
    </>
  );
}

export default function App() {
  const [quotaBannerVisible, setQuotaBannerVisible] = useState(false);

  useEffect(() => {
    const onQuota = () => setQuotaBannerVisible(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  return (
    <LanguageProvider>
      <AuthProvider>
        {quotaBannerVisible && (
          <div
            role="alert"
            className="sticky top-0 z-50 flex flex-wrap items-center justify-between gap-3 border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 shadow-sm"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                Google Maps Platform quota or billing limit reached. Directory search remains active; review quota guidance to restore interactive map tiles and routing.
              </span>
            </div>
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-amber-900 underline hover:text-amber-950"
            >
              Quota Troubleshooting Guide
            </a>
          </div>
        )}
        <MedVaultRouter />
      </AuthProvider>
    </LanguageProvider>
  );
}
