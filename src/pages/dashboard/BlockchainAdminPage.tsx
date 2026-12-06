import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Link2, RefreshCw, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import type { BlockchainBlockItem } from '../../types/medvault';
import { apiDownloadFile, apiFetch } from '../../utils/api';

interface LedgerPayload {
  totalBlocks: number;
  latestBlock: BlockchainBlockItem | null;
  transactionCount: number;
  verification: {
    valid: boolean;
    totalBlocks: number;
    verifiedBlocks: number;
    brokenAtBlock: number | null;
    errors: string[];
  };
  failedVerificationAttempts: number;
  settings: Record<string, string>;
  blocks: BlockchainBlockItem[];
}

export function BlockchainAdminPage() {
  const { user } = useAuth();
  const [ledger, setLedger] = useState<LedgerPayload | null>(null);
  const [mode, setMode] = useState('local_sha256_fabric_sim');
  const [channel, setChannel] = useState('medvault-ehr-channel');
  const [chaincode, setChaincode] = useState('medvault_integrity_v1');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function loadLedger() {
    setError('');
    try {
      const data = await apiFetch<LedgerPayload>('/api/blockchain/ledger');
      setLedger(data);
      if (data.settings.blockchain_mode) setMode(data.settings.blockchain_mode);
      if (data.settings.blockchain_channel) setChannel(data.settings.blockchain_channel);
      if (data.settings.blockchain_chaincode) setChaincode(data.settings.blockchain_chaincode);
    } catch (err: any) {
      setError(err?.message || 'Access denied');
    }
  }

  useEffect(() => {
    if (user?.role === 'super_admin') {
      loadLedger();
    }
  }, [user?.role]);

  // Extra defense-in-depth UI guard (backend also strictly enforces super_admin)
  if (user?.role !== 'super_admin') {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        Only Super Administrators are authorized to access blockchain settings and technical ledger hashes.
      </div>
    );
  }

  async function handleVerify() {
    setNotice('');
    const res = await apiFetch<{ verification: LedgerPayload['verification'] }>('/api/blockchain/verify', { method: 'POST' });
    setNotice(res.verification.valid ? 'Full SHA-256 chain integrity verified.' : `Integrity error detected at block #${res.verification.brokenAtBlock}`);
    await loadLedger();
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setNotice('');
    await apiFetch('/api/blockchain/settings', {
      method: 'PUT',
      body: JSON.stringify({
        blockchain_mode: mode,
        blockchain_channel: channel,
        blockchain_chaincode: chaincode,
      }),
    });
    setNotice('Blockchain network configuration saved.');
    await loadLedger();
  }

  async function handleSimulateTamper() {
    setNotice('');
    const res = await apiFetch<{ verification: LedgerPayload['verification'] }>('/api/blockchain/simulate-tamper', {
      method: 'POST',
    });
    setNotice(`Tamper simulation executed: ${res.verification.errors[0] || 'Mismatch detected'}`);
    await loadLedger();
  }

  async function handleRepairDemo() {
    setNotice('');
    await apiFetch('/api/blockchain/repair-tamper-demo', { method: 'POST' });
    setNotice('Demo ledger hashes recalculated and restored.');
    await loadLedger();
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-teal-800">
              <Link2 className="h-5 w-5" />
              <h2 className="font-display text-base font-bold text-slate-900">
                Super Admin Blockchain Ledger & Settings
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Local append-only SHA-256 hash-chain development ledger modeled for Hyperledger Fabric migration. Raw patient records are never stored on-chain; only integrity hashes and metadata references are anchored.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleVerify}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>Verify Entire Chain</span>
            </button>
            <button
              type="button"
              onClick={() => apiDownloadFile('/api/audit/blockchain/export?format=xlsx', 'medvault_blockchain_audit.xlsx')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Audit Report (Excel)</span>
            </button>
            <button
              type="button"
              onClick={() => apiDownloadFile('/api/audit/blockchain/export?format=csv', 'medvault_blockchain_audit.csv')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Audit Report (CSV)</span>
            </button>
            <button
              type="button"
              onClick={handleSimulateTamper}
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              Test Tamper Detection
            </button>
            {!ledger?.verification.valid && (
              <button
                type="button"
                onClick={handleRepairDemo}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Restore Demo Chain</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">{error}</div>}
      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-800">{notice}</div>}

      {/* Ledger Summary KPIs */}
      {ledger && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Total Blocks</p>
            <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">{ledger.totalBlocks}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Anchored Transactions</p>
            <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">{ledger.transactionCount}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Chain Integrity Status</p>
            <p className={`mt-1 flex items-center gap-1.5 text-sm font-bold ${ledger.verification.valid ? 'text-teal-700' : 'text-rose-700'}`}>
              {ledger.verification.valid ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
              <span>{ledger.verification.valid ? 'Verified & Intact' : `Tamper at #${ledger.verification.brokenAtBlock}`}</span>
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Failed Verification Alerts</p>
            <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {ledger.failedVerificationAttempts}
            </p>
          </div>
        </div>
      )}

      {/* Blockchain Settings Form + Latest Block */}
      <div className="grid gap-6 lg:grid-cols-12">
        <form onSubmit={handleSaveSettings} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5">
          <h3 className="font-display text-sm font-semibold text-slate-900">Blockchain Network Settings</h3>
          <div>
            <label htmlFor="bc-mode" className="block text-xs font-medium text-slate-700">Ledger Implementation</label>
            <select
              id="bc-mode"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="local_sha256_fabric_sim">Local SHA-256 Hash Chain (Fabric Migration Ready)</option>
              <option value="hyperledger_fabric_gateway">Hyperledger Fabric Gateway (External Peer)</option>
            </select>
          </div>
          <div>
            <label htmlFor="bc-channel" className="block text-xs font-medium text-slate-700">Fabric Channel Name</label>
            <input
              id="bc-channel"
              type="text"
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label htmlFor="bc-cc" className="block text-xs font-medium text-slate-700">Chaincode ID</label>
            <input
              id="bc-cc"
              type="text"
              value={chaincode}
              onChange={(e) => setChaincode(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
            />
          </div>
          <button type="submit" className="w-full rounded-lg bg-slate-900 py-2.5 text-xs font-semibold text-white hover:bg-slate-800">
            Save Blockchain Settings
          </button>
        </form>

        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7">
          <h3 className="font-display text-sm font-semibold text-slate-900">Latest Anchored Block</h3>
          {ledger?.latestBlock ? (
            <div className="mt-3 space-y-2 font-mono text-xs text-slate-700">
              <p><strong>Index:</strong> #{ledger.latestBlock.block_index} · <strong>Type:</strong> {ledger.latestBlock.tx_type}</p>
              <p><strong>Record Ref:</strong> {ledger.latestBlock.record_id} · <strong>Actor:</strong> {ledger.latestBlock.actor_ref}</p>
              <p className="break-all"><strong>Current Hash:</strong> {ledger.latestBlock.current_hash}</p>
              <p className="break-all"><strong>Previous Hash:</strong> {ledger.latestBlock.previous_hash}</p>
              <p className="break-all"><strong>Document SHA-256:</strong> {ledger.latestBlock.document_hash}</p>
            </div>
          ) : (
            <p className="mt-3 text-xs text-slate-500">No blocks found.</p>
          )}
        </div>
      </div>

      {/* Technical Block History Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h3 className="font-display text-sm font-semibold text-slate-900">Permissioned Block History & Technical Hashes</h3>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-3 font-semibold">#</th>
              <th className="px-4 py-3 font-semibold">Transaction Type</th>
              <th className="px-4 py-3 font-semibold">Record ID</th>
              <th className="px-4 py-3 font-semibold">Document SHA-256</th>
              <th className="px-4 py-3 font-semibold">Block Hash</th>
              <th className="px-4 py-3 font-semibold">Timestamp</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(ledger?.blocks || []).map((b) => (
              <tr key={b.block_index}>
                <td className="px-4 py-2.5 font-mono font-bold text-slate-900 tabular-nums">{b.block_index}</td>
                <td className="px-4 py-2.5 font-mono text-[11px] font-semibold text-teal-800">{b.tx_type}</td>
                <td className="px-4 py-2.5 font-mono text-[11px]">{b.record_id}</td>
                <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">{b.document_hash.slice(0, 20)}...</td>
                <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">{b.current_hash.slice(0, 20)}...</td>
                <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 tabular-nums">{b.timestamp.slice(0, 19)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
