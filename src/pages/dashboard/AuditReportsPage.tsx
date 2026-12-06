import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, Download, Link2, Printer } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import type { AuditLogItem, BlockchainAuditResponse } from '../../types/medvault';
import { apiDownloadFile, apiFetch } from '../../utils/api';

export function AuditReportsPage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [blockchainReport, setBlockchainReport] = useState<BlockchainAuditResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [txTypeFilter, setTxTypeFilter] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [selectedPatientId, setSelectedPatientId] = useState<number>(1);
  const [viewMode, setViewMode] = useState<'general' | 'patient' | 'blockchain'>('general');

  const isAdmin = user?.role === 'super_admin' || user?.role === 'hospital_admin';

  async function loadLogs() {
    if (!isAdmin) {
      setLogs([]);
      setBlockchainReport(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      if (viewMode === 'patient') {
        const data = await apiFetch<{ logs: AuditLogItem[] }>(`/api/audit/patient/${selectedPatientId}`);
        setLogs(data.logs);
      } else if (viewMode === 'blockchain') {
        const params = new URLSearchParams();
        if (txTypeFilter) params.set('tx_type', txTypeFilter);
        if (statusFilter) params.set('status', statusFilter);
        if (searchQ.trim()) params.set('q', searchQ.trim());
        const data = await apiFetch<BlockchainAuditResponse>(`/api/audit/blockchain?${params.toString()}`);
        setBlockchainReport(data);
      } else {
        const params = new URLSearchParams();
        if (roleFilter) params.set('role', roleFilter);
        if (statusFilter) params.set('status', statusFilter);
        if (searchQ.trim()) params.set('q', searchQ.trim());
        const data = await apiFetch<{ logs: AuditLogItem[] }>(`/api/audit/general?${params.toString()}`);
        setLogs(data.logs);
      }
    } catch {
      setLogs([]);
      setBlockchainReport(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadLogs();
  }, [isAdmin, viewMode, roleFilter, statusFilter, txTypeFilter, selectedPatientId]);

  if (!isAdmin) {
    return null;
  }

  function buildBlockchainExportUrl(format: 'xlsx' | 'csv') {
    const params = new URLSearchParams({ format });
    if (txTypeFilter) params.set('tx_type', txTypeFilter);
    if (statusFilter) params.set('status', statusFilter);
    if (searchQ.trim()) params.set('q', searchQ.trim());
    return `/api/audit/blockchain/export?${params.toString()}`;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setViewMode('general')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              viewMode === 'general' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            General Platform Audit
          </button>
          <button
            type="button"
            onClick={() => setViewMode('patient')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              viewMode === 'patient' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Individual Patient Audit
          </button>
          <button
            type="button"
            onClick={() => setViewMode('blockchain')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
              viewMode === 'blockchain' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <Link2 className="h-3.5 w-3.5 text-teal-700" />
            <span>Blockchain Audit</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          {viewMode === 'patient' ? (
            <>
              <button
                type="button"
                onClick={() =>
                  apiDownloadFile(
                    `/api/audit/patient/${selectedPatientId}/export`,
                    `medvault_patient_${selectedPatientId}_audit.xlsx`
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t('common.exportExcel')}</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>{t('common.printPdf')}</span>
              </button>
            </>
          ) : viewMode === 'blockchain' ? (
            <>
              <button
                type="button"
                onClick={() => apiDownloadFile(buildBlockchainExportUrl('xlsx'), 'medvault_blockchain_audit.xlsx')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t('common.exportExcel')}</span>
              </button>
              <button
                type="button"
                onClick={() => apiDownloadFile(buildBlockchainExportUrl('csv'), 'medvault_blockchain_audit.csv')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t('common.exportCsv')}</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>{t('common.printPdf')}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => apiDownloadFile('/api/audit/general/export?format=xlsx', 'medvault_general_audit.xlsx')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t('common.exportExcel')}</span>
              </button>
              <button
                type="button"
                onClick={() => apiDownloadFile('/api/audit/general/export?format=csv', 'medvault_general_audit.csv')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t('common.exportCsv')}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 no-print">
        {viewMode === 'patient' ? (
          <div className="flex items-center gap-2">
            <label htmlFor="aud-pid" className="text-xs font-medium text-slate-700">Patient ID</label>
            <input
              id="aud-pid"
              type="number"
              min={1}
              value={selectedPatientId}
              onChange={(e) => setSelectedPatientId(Number(e.target.value))}
              className="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
            />
          </div>
        ) : viewMode === 'blockchain' ? (
          <>
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Search block hash, tx type, record ID, actor..."
              className="w-64 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <select
              value={txTypeFilter}
              onChange={(e) => setTxTypeFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            >
              <option value="">All Blockchain Events</option>
              <option value="GENESIS">GENESIS (Chain Created)</option>
              <option value="RECORD_REGISTER">RECORD_REGISTER</option>
              <option value="DOCUMENT_REGISTER">DOCUMENT_REGISTER</option>
              <option value="ACCESS_GRANT">ACCESS_GRANT</option>
              <option value="CONSENT_GRANT">CONSENT_GRANT</option>
              <option value="DOCUMENT_INTEGRITY_CHECK">DOCUMENT_INTEGRITY_CHECK</option>
              <option value="BLOCKCHAIN_CHAIN_VERIFIED">BLOCKCHAIN_CHAIN_VERIFIED</option>
              <option value="BLOCKCHAIN_SETTINGS_UPDATED">BLOCKCHAIN_SETTINGS_UPDATED</option>
              <option value="BLOCKCHAIN_TAMPER_DETECTED_TEST">BLOCKCHAIN_TAMPER_DETECTED_TEST</option>
              <option value="BLOCKCHAIN_AUDIT_EXPORTED">BLOCKCHAIN_AUDIT_EXPORTED</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            >
              <option value="">All Statuses</option>
              <option value="verified">Verified / Success</option>
              <option value="warning">Warning / Tamper Alert</option>
              <option value="denied">Denied</option>
            </select>
            <button
              type="button"
              onClick={loadLogs}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
            >
              {t('common.filter')}
            </button>
          </>
        ) : (
          <>
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Search actor, action, or details..."
              className="w-60 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            >
              <option value="">All Roles</option>
              <option value="patient">Patient</option>
              <option value="doctor">Doctor</option>
              <option value="hospital_admin">Hospital Admin</option>
              <option value="super_admin">Super Admin</option>
              <option value="insurance_personnel">Insurance</option>
              <option value="emergency_caller">Emergency Caller</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            >
              <option value="">All Statuses</option>
              <option value="success">Success</option>
              <option value="denied">Denied (Suspicious)</option>
              <option value="warning">Warning / Break-Glass</option>
            </select>
            <button
              type="button"
              onClick={loadLogs}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
            >
              {t('common.filter')}
            </button>
          </>
        )}
      </div>

      {viewMode === 'blockchain' ? (
        <div className="space-y-5">
          {blockchainReport && (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Blocks Created</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {blockchainReport.summary.totalBlocks}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Anchored Data Transactions</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {blockchainReport.summary.totalTransactions}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Operations Logged</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {blockchainReport.summary.totalOperations}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Chain Integrity</p>
                  <p
                    className={`mt-1 flex items-center gap-1.5 text-sm font-bold ${
                      blockchainReport.verification.valid ? 'text-teal-700' : 'text-rose-700'
                    }`}
                  >
                    {blockchainReport.verification.valid ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      <AlertTriangle className="h-4 w-4" />
                    )}
                    <span>
                      {blockchainReport.verification.valid
                        ? 'Verified & Intact'
                        : `Broken at #${blockchainReport.verification.brokenAtBlock}`}
                    </span>
                  </p>
                </div>
              </div>

              {blockchainReport.summary.latestBlockHash && (
                <div className="rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-teal-800">
                    Latest Blockchain Hash (Chain Head)
                  </p>
                  <p className="mt-1 break-all font-mono text-xs font-semibold text-slate-900">
                    {blockchainReport.summary.latestBlockHash}
                  </p>
                </div>
              )}
            </>
          )}

          {/* Table 1: All Blockchain Blocks Created */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-4 py-3">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Blockchain Blocks Created & Anchored Data
              </h3>
              <p className="text-[11px] text-slate-500">
                Complete ledger creation history showing full SHA-256 block hashes, previous block links, and anchored record hashes.
              </p>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">#</th>
                  <th className="px-4 py-3 font-semibold">TX UID / Timestamp</th>
                  <th className="px-4 py-3 font-semibold">Operation / Data Ref</th>
                  <th className="px-4 py-3 font-semibold">Actor</th>
                  <th className="px-4 py-3 font-semibold">Blockchain Hash (SHA-256)</th>
                  <th className="px-4 py-3 font-semibold">Previous Hash</th>
                  <th className="px-4 py-3 font-semibold">Data SHA-256</th>
                  <th className="px-4 py-3 font-semibold">Integrity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-6 text-center text-slate-500">{t('common.loading')}</td>
                  </tr>
                ) : !blockchainReport || blockchainReport.blocks.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-6 text-center text-slate-500">{t('common.noData')}</td>
                  </tr>
                ) : (
                  blockchainReport.blocks.map((b) => (
                    <tr key={b.block_index} className="align-top hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono font-bold text-slate-900 tabular-nums">{b.block_index}</td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <div className="font-mono text-[11px] font-semibold text-slate-800">{b.tx_uid}</div>
                        <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                          {b.timestamp.replace('T', ' ').slice(0, 19)}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-mono text-[11px] font-semibold text-teal-800">{b.tx_type}</div>
                        <div className="font-mono text-[11px] text-slate-600">{b.record_id}</div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">{b.actor_name}</td>
                      <td className="max-w-[230px] break-all px-4 py-2.5 font-mono text-[11px] font-medium text-slate-900">
                        {b.current_hash}
                      </td>
                      <td className="max-w-[200px] break-all px-4 py-2.5 font-mono text-[10px] text-slate-500">
                        {b.previous_hash}
                      </td>
                      <td className="max-w-[200px] break-all px-4 py-2.5 font-mono text-[10px] text-slate-600">
                        {b.document_hash}
                      </td>
                      <td className="px-4 py-2.5 font-semibold whitespace-nowrap">
                        <span className={b.integrity_status === 'Verified' ? 'text-teal-700' : 'text-rose-700'}>
                          {b.integrity_status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Table 2: Operations Performed on Blockchain & Anchored Data */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-4 py-3">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Blockchain & Data Integrity Operations Trail
              </h3>
              <p className="text-[11px] text-slate-500">
                Every verification run, document integrity check, tamper detection event, settings change, data upload, and export with its linked blockchain hash.
              </p>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Timestamp</th>
                  <th className="px-4 py-3 font-semibold">Actor</th>
                  <th className="px-4 py-3 font-semibold">Operation</th>
                  <th className="px-4 py-3 font-semibold">Resource</th>
                  <th className="px-4 py-3 font-semibold">Blockchain Hash</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-500">{t('common.loading')}</td>
                  </tr>
                ) : !blockchainReport || blockchainReport.operations.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-500">{t('common.noData')}</td>
                  </tr>
                ) : (
                  blockchainReport.operations.map((op) => (
                    <tr key={op.id} className="align-top hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                        {op.created_at.replace('T', ' ').slice(0, 19)}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900">{op.actor_name}</div>
                        <div className="text-[11px] text-slate-500">{op.actor_role}</div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] font-semibold text-slate-800">{op.action}</td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">{op.resource_id}</td>
                      <td className="max-w-[220px] break-all px-4 py-2.5 font-mono text-[10px] text-slate-700">
                        {op.blockchain_hash || '—'}
                      </td>
                      <td className="px-4 py-2.5 capitalize font-semibold whitespace-nowrap">
                        <span
                          className={
                            op.status === 'denied'
                              ? 'text-rose-700'
                              : op.status === 'warning'
                                ? 'text-amber-700'
                                : 'text-teal-700'
                          }
                        >
                          {op.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{op.details}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* General / Patient Audit Table */
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Timestamp</th>
                <th className="px-4 py-3 font-semibold">Actor</th>
                <th className="px-4 py-3 font-semibold">Action</th>
                <th className="px-4 py-3 font-semibold">Resource</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">{t('common.loading')}</td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">{t('common.noData')}</td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                      {log.created_at.replace('T', ' ').slice(0, 19)}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-900">{log.actor_name}</div>
                      <div className="text-[11px] text-slate-500">{log.actor_role}</div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] font-semibold text-slate-800">{log.action}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">{log.resource_id}</td>
                    <td className="px-4 py-2.5 capitalize font-semibold">
                      <span
                        className={
                          log.status === 'denied'
                            ? 'text-rose-700'
                            : log.status === 'warning'
                              ? 'text-amber-700'
                              : 'text-teal-700'
                        }
                      >
                        {log.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{log.details}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

