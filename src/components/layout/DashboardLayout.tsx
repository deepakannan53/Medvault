import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Building2,
  Calendar,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Globe,
  HeartHandshake,
  LayoutDashboard,
  Link2,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Scale,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import type { DashboardTabId, LanguageCode } from '../../types/medvault';
import { apiFetch } from '../../utils/api';
import { ROLE_TABS } from '../../utils/navigationRegistry';

const TAB_ICONS: Record<DashboardTabId, React.ComponentType<{ className?: string }>> = {
  overview: LayoutDashboard,
  hospitals: Building2,
  users: Users,
  policies: ShieldCheck,
  blockchain: Link2,
  audit: FileCheck2,
  priority_config: Sliders,
  notifications_i18n: Globe,
  bulk_import: FileSpreadsheet,
  appointments: Calendar,
  priority_queue: Activity,
  doc_requests: FileText,
  records: FileText,
  chat: MessageSquare,
  geocare: MapPin,
  insurance: Scale,
  grievances: MessageSquare,
  family_consent: HeartHandshake,
  emergency: ShieldAlert,
  verification: UserCheck,
  profile: Settings,
};

interface NotificationRow {
  id: number;
  title: string;
  message: string;
  category: string;
  is_read: number;
  target_tab: string;
  created_at: string;
}

interface DashboardLayoutProps {
  activeTab: DashboardTabId;
  onSelectTab: (tab: DashboardTabId) => void;
  children: React.ReactNode;
}

export function DashboardLayout({ activeTab, onSelectTab, children }: DashboardLayoutProps) {
  const { user, logout, refreshUser } = useAuth();
  const { lang, setLang, t } = useLanguage();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);

  useEffect(() => {
    if (!user) return;
    apiFetch<{ notifications: NotificationRow[] }>('/api/notifications')
      .then((d) => setNotifications(d.notifications))
      .catch(() => {});
  }, [user, activeTab]);

  if (!user) return null;

  const tabs = ROLE_TABS[user.role] || [];
  const unreadCount = notifications.filter((n) => n.is_read === 0).length;

  async function handleLanguageChange(next: LanguageCode) {
    setLang(next);
    try {
      await apiFetch('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({ language_pref: next }),
      });
    } catch {
      // keep local language selection even if network fails
    }
  }

  async function markAllRead() {
    await apiFetch('/api/notifications/read-all', { method: 'POST' });
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
    refreshUser();
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 lg:flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Role-Specific Sidebar */}
      <aside
        aria-label="Dashboard navigation"
        className={`fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-slate-200 bg-white transition-transform duration-150 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            {t('app.name')}
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close menu"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="border-b border-slate-100 px-5 py-3.5">
          <p className="truncate text-sm font-semibold text-slate-900">{user.name}</p>
          <p className="truncate text-xs text-slate-500">
            {t(`role.${user.role}`)}
            {user.hospital_name ? ` · ${user.hospital_name}` : ''}
          </p>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Role tabs">
          {tabs.map((item) => {
            const Icon = TAB_ICONS[item.id] || LayoutDashboard;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  setMobileMenuOpen(false);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-teal-50 text-teal-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-teal-700' : 'text-slate-400'}`} />
                <span className="truncate">{t(item.labelKey)}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-3">
          <button
            type="button"
            onClick={logout}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-700"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span>{t('nav.logout')}</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Utility Header */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-slate-500 sm:inline">{t(`role.${user.role}`)}</span>
              <span className="hidden text-slate-300 sm:inline" aria-hidden="true">/</span>
              <h1 className="truncate font-display text-base font-semibold text-slate-900">
                {t(`tab.${activeTab}`)}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <label htmlFor="dashboard-lang-select" className="sr-only">
              Language
            </label>
            <select
              id="dashboard-lang-select"
              value={lang}
              onChange={(e) => handleLanguageChange(e.target.value as LanguageCode)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-teal-600 focus:outline-none"
            >
              <option value="en">English</option>
              <option value="ta">தமிழ் (Tamil)</option>
              <option value="hi">हिन्दी (Hindi)</option>
            </select>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label={`${t('common.notifications')} (${unreadCount})`}
                className="relative rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-teal-700 px-1 text-[10px] font-bold text-white tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
                    <span className="text-xs font-semibold text-slate-900">{t('common.notifications')}</span>
                    <button
                      type="button"
                      onClick={markAllRead}
                      className="text-xs font-medium text-teal-700 hover:underline"
                    >
                      {t('common.markAllRead')}
                    </button>
                  </div>
                  <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="p-4 text-xs text-slate-500">{t('common.noData')}</p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            apiFetch(`/api/notifications/${n.id}/read`, { method: 'PATCH' }).catch(() => {});
                            setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: 1 } : x)));
                            if (n.target_tab) {
                              onSelectTab(n.target_tab as DashboardTabId);
                            }
                            setNotifOpen(false);
                          }}
                          className={`block w-full px-4 py-2.5 text-left hover:bg-slate-50 ${
                            n.is_read === 0 ? 'bg-teal-50/40' : ''
                          }`}
                        >
                          <p className="text-xs font-semibold text-slate-900">{n.title}</p>
                          <p className="mt-0.5 text-xs text-slate-600">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 pb-24 sm:p-6 sm:pb-24 lg:p-8 lg:pb-24">{children}</main>
      </div>
    </div>
  );
}
