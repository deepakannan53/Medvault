import React, { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowRight } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import type { DashboardTabId } from '../../types/medvault';
import { apiFetch } from '../../utils/api';
import { ROLE_TABS } from '../../utils/navigationRegistry';

interface OverviewPageProps {
  onSelectTab: (tab: DashboardTabId) => void;
}

export function OverviewPage({ onSelectTab }: OverviewPageProps) {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [data, setData] = useState<{
    stats: Record<string, any>;
    deptStats: Array<{ name: string; appointments: number }>;
    auditTrend: Array<{ action: string; count: number }>;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch('/api/admin/overview')
      .then((d) => setData(d))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (!user) return null;

  const quickTabs = ROLE_TABS[user.role].filter((item) => item.id !== 'overview' && item.id !== 'profile').slice(0, 6);

  const kpis =
    user.role === 'super_admin'
      ? [
          { label: 'Hospitals', value: data?.stats.hospitals ?? 0, tab: 'hospitals' as DashboardTabId },
          { label: 'Doctors', value: data?.stats.doctors ?? 0, tab: 'users' as DashboardTabId },
          { label: 'Patients', value: data?.stats.patients ?? 0, tab: 'users' as DashboardTabId },
          { label: 'Denied Access Alerts', value: data?.stats.deniedAttempts ?? 0, tab: 'audit' as DashboardTabId },
        ]
      : user.role === 'hospital_admin'
        ? [
            { label: 'Hospital Doctors', value: data?.stats.doctors ?? 0, tab: 'hospitals' as DashboardTabId },
            { label: 'Registered Patients', value: data?.stats.patients ?? 0, tab: 'bulk_import' as DashboardTabId },
            { label: 'Appointments', value: data?.stats.appointments ?? 0, tab: 'appointments' as DashboardTabId },
            { label: 'Pending Doc Requests', value: data?.stats.pendingRequests ?? 0, tab: 'doc_requests' as DashboardTabId },
          ]
        : user.role === 'patient'
          ? [
              { label: 'Appointments', value: data?.stats.appointments ?? 0, tab: 'appointments' as DashboardTabId },
              { label: 'Clinical Documents', value: data?.stats.documents ?? 0, tab: 'records' as DashboardTabId },
              { label: 'Pending Doc Requests', value: data?.stats.pendingRequests ?? 0, tab: 'chat' as DashboardTabId },
              { label: 'Insurance Claims', value: data?.stats.claims ?? 0, tab: 'insurance' as DashboardTabId },
            ]
          : [
              { label: 'Active Patients', value: data?.stats.patients ?? 0, tab: quickTabs[0]?.id ?? 'overview' },
              { label: 'Appointments', value: data?.stats.appointments ?? 0, tab: quickTabs[1]?.id ?? 'overview' },
              { label: 'Clinical Documents', value: data?.stats.documents ?? 0, tab: quickTabs[0]?.id ?? 'overview' },
              { label: 'Pending Requests', value: data?.stats.pendingRequests ?? 0, tab: quickTabs[2]?.id ?? 'overview' },
            ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            {user.name}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            {t(`role.${user.role}`)} · {t('hero.fictionalNote')}
          </p>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={() => onSelectTab(kpi.tab)}
            className="rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-teal-600"
          >
            <p className="text-xs font-medium text-slate-500">{kpi.label}</p>
            <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {loading ? '—' : kpi.value}
            </p>
            <span className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-teal-700">
              <span>Open {t(`tab.${kpi.tab}`)}</span>
              <ArrowRight className="h-3 w-3" />
            </span>
          </button>
        ))}
      </div>

      {/* Charts + Quick Workspace Navigation */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7">
          <h3 className="font-display text-sm font-semibold text-slate-900">Department Activity Overview</h3>
          <p className="mt-0.5 text-xs text-slate-500">Scheduled consultations across active clinical departments</p>
          <div className="mt-4 h-64 w-full">
            {data?.deptStats && data.deptStats.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.deptStats} margin={{ top: 10, right: 10, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip />
                  <Bar dataKey="appointments" fill="#0f766e" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-slate-400">
                {loading ? t('common.loading') : t('common.noData')}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5">
          <h3 className="font-display text-sm font-semibold text-slate-900">Dedicated Workspace Tabs</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Each workflow opens in its own dedicated module for clarity and role isolation.
          </p>
          <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
            {quickTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 hover:border-teal-600 hover:bg-teal-50"
              >
                <span>{t(tab.labelKey)}</span>
                <ArrowRight className="h-3.5 w-3.5 text-teal-700" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
