import React, { useEffect, useState } from 'react';
import { FilePlus2, Scale } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import type { GrievanceItem, Hospital, InsuranceClaimItem } from '../../types/medvault';
import { apiFetch } from '../../utils/api';

export function InsuranceGrievancePage({ mode }: { mode: 'insurance' | 'grievances' }) {
  const { user } = useAuth();
  const [providers, setProviders] = useState<Array<{ id: number; name: string }>>([]);
  const [policies, setPolicies] = useState<Array<{ id: number; policy_number: string; plan_name: string; provider_name: string; coverage_amount: number; valid_until: string }>>([]);
  const [claims, setClaims] = useState<InsuranceClaimItem[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [grievances, setGrievances] = useState<GrievanceItem[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // New Claim Form
  const [policyId, setPolicyId] = useState<number>(1);
  const [hospitalId, setHospitalId] = useState<number>(1);
  const [diagSummary, setDiagSummary] = useState('');
  const [claimAmount, setClaimAmount] = useState('12000');

  // New Grievance Form
  const [grvCat, setGrvCat] = useState('Billing & Insurance');
  const [grvDesc, setGrvDesc] = useState('');

  // Insurance Officer Request Document Modal
  const [reqClaim, setReqClaim] = useState<InsuranceClaimItem | null>(null);
  const [reqDocDesc, setReqDocDesc] = useState('');
  const [reqDocReason, setReqDocReason] = useState('Supporting clinical summary required for claim verification');

  async function loadAll() {
    try {
      if (mode === 'insurance') {
        const [prRes, polRes, clRes, hRes] = await Promise.all([
          apiFetch<{ providers: any[] }>('/api/insurance/providers'),
          apiFetch<{ policies: any[] }>('/api/insurance/policies'),
          apiFetch<{ claims: InsuranceClaimItem[] }>('/api/insurance/claims'),
          apiFetch<{ hospitals: Hospital[] }>('/api/geocare/hospitals'),
        ]);
        setProviders(prRes.providers);
        setPolicies(polRes.policies);
        setClaims(clRes.claims);
        setHospitals(hRes.hospitals);
        if (polRes.policies[0]) setPolicyId(polRes.policies[0].id);
        if (hRes.hospitals[0]) setHospitalId(hRes.hospitals[0].id);
      } else {
        const gRes = await apiFetch<{ grievances: GrievanceItem[] }>('/api/grievances');
        setGrievances(gRes.grievances);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load records');
    }
  }

  useEffect(() => {
    loadAll();
  }, [mode]);

  async function handleSubmitClaim(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/insurance/claims', {
        method: 'POST',
        body: JSON.stringify({
          policy_id: policyId,
          hospital_id: hospitalId,
          diagnosis_summary: diagSummary,
          claim_amount: Number(claimAmount),
        }),
      });
      setDiagSummary('');
      setNotice('Insurance claim submitted.');
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Claim submission failed');
    }
  }

  async function handleUpdateClaim(id: number, status: string) {
    await apiFetch(`/api/insurance/claims/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, reviewer_notes: `Marked ${status} by ${user?.name}` }),
    });
    await loadAll();
  }

  async function handleClaimDocRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!reqClaim) return;
    await apiFetch('/api/documents/requests', {
      method: 'POST',
      body: JSON.stringify({
        patient_id: reqClaim.patient_id,
        claim_id: reqClaim.id,
        category: 'Insurance Claim',
        description: reqDocDesc || `Supporting report for ${reqClaim.claim_uid}`,
        reason: reqDocReason,
        priority: 'High',
      }),
    });
    setReqClaim(null);
    setReqDocDesc('');
    setNotice('Claim-scoped document request sent to patient.');
    await loadAll();
  }

  async function handleSubmitGrievance(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/grievances', {
        method: 'POST',
        body: JSON.stringify({ category: grvCat, description: grvDesc }),
      });
      setGrvDesc('');
      setNotice('Grievance submitted and assigned to administration.');
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Submission failed');
    }
  }

  async function handleResolveGrievance(id: number, status: string) {
    await apiFetch(`/api/grievances/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, resolution_notes: `Updated to ${status} by ${user?.name}` }),
    });
    await loadAll();
  }

  return (
    <div className="space-y-6">
      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">{error}</div>}
      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-800">{notice}</div>}

      {mode === 'insurance' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className={`${user?.role === 'patient' ? 'lg:col-span-8' : 'lg:col-span-12'} space-y-6`}>
            {policies.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="font-display text-sm font-semibold text-slate-900">Active Insurance Policies</h2>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {policies.map((pol) => (
                    <div key={pol.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
                      <p className="font-mono font-semibold text-teal-800">{pol.policy_number}</p>
                      <p className="mt-1 font-semibold text-slate-900">{pol.plan_name}</p>
                      <p className="text-slate-600">{pol.provider_name}</p>
                      <p className="mt-1 font-mono text-slate-700 tabular-nums">
                        Coverage: INR {pol.coverage_amount.toLocaleString('en-IN')} · Valid until {pol.valid_until}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-5 py-3.5">
                <h2 className="font-display text-sm font-semibold text-slate-900">Insurance Claims</h2>
                {user?.role === 'insurance_personnel' && (
                  <p className="text-xs text-slate-500">
                    TBAC enforced: Insurance officers can only inspect claim-approved documents, never full EHR history.
                  </p>
                )}
              </div>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Claim ID</th>
                    <th className="px-4 py-3 font-semibold">Patient & Policy</th>
                    <th className="px-4 py-3 font-semibold">Summary</th>
                    <th className="px-4 py-3 font-semibold">Amount</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    {user?.role === 'insurance_personnel' && <th className="px-4 py-3 text-right font-semibold">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {claims.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-3 font-mono font-semibold text-slate-900">{c.claim_uid}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{c.patient_name}</div>
                        <div className="font-mono text-[11px] text-slate-500">{c.policy_number}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{c.diagnosis_summary}</td>
                      <td className="px-4 py-3 font-mono tabular-nums">INR {c.claim_amount.toLocaleString('en-IN')}</td>
                      <td className="px-4 py-3 capitalize font-medium text-teal-800">{c.status.replace('_', ' ')}</td>
                      {user?.role === 'insurance_personnel' && (
                        <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setReqClaim(c)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700"
                          >
                            <FilePlus2 className="h-3 w-3" /> Request Doc
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateClaim(c.id, 'approved')}
                            className="rounded-md bg-teal-700 px-2 py-1 text-[11px] font-semibold text-white"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateClaim(c.id, 'rejected')}
                            className="rounded-md border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700"
                          >
                            Reject
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {user?.role === 'patient' && (
            <form onSubmit={handleSubmitClaim} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-4 h-fit">
              <div className="flex items-center gap-2">
                <Scale className="h-4 w-4 text-teal-700" />
                <h3 className="font-display text-sm font-semibold text-slate-900">Submit Insurance Claim</h3>
              </div>
              <div>
                <label htmlFor="clm-pol" className="block text-xs font-medium text-slate-700">Policy</label>
                <select
                  id="clm-pol"
                  value={policyId}
                  onChange={(e) => setPolicyId(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  {policies.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.policy_number} — {p.plan_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="clm-hosp" className="block text-xs font-medium text-slate-700">Hospital</label>
                <select
                  id="clm-hosp"
                  value={hospitalId}
                  onChange={(e) => setHospitalId(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  {hospitals.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="clm-sum" className="block text-xs font-medium text-slate-700">Treatment / Diagnosis Summary</label>
                <textarea
                  id="clm-sum"
                  required
                  rows={2}
                  value={diagSummary}
                  onChange={(e) => setDiagSummary(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="clm-amt" className="block text-xs font-medium text-slate-700">Claim Amount (INR)</label>
                <input
                  id="clm-amt"
                  type="number"
                  required
                  value={claimAmount}
                  onChange={(e) => setClaimAmount(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </div>
              <button type="submit" className="w-full rounded-lg bg-teal-700 py-2.5 text-xs font-semibold text-white hover:bg-teal-800">
                Submit Claim
              </button>
            </form>
          )}
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className={`${user?.role === 'patient' ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-3`}>
            <h2 className="font-display text-sm font-semibold text-slate-900">Grievance Tracking</h2>
            {grievances.map((g) => (
              <div key={g.id} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-slate-900">
                    {g.grievance_uid} · {g.category}
                  </span>
                  <span className="text-xs font-semibold capitalize text-teal-800">{g.status.replace('_', ' ')}</span>
                </div>
                <p className="mt-2 text-xs text-slate-700">{g.description}</p>
                {g.resolution_notes && (
                  <p className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-500">
                    Resolution: {g.resolution_notes}
                  </p>
                )}
                {(user?.role === 'hospital_admin' || user?.role === 'super_admin') && g.status !== 'resolved' && (
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleResolveGrievance(g.id, 'resolved')}
                      className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Mark Resolved
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          {user?.role === 'patient' && (
            <form onSubmit={handleSubmitGrievance} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5 h-fit">
              <h3 className="font-display text-sm font-semibold text-slate-900">Submit Grievance</h3>
              <div>
                <label htmlFor="grv-cat" className="block text-xs font-medium text-slate-700">Category</label>
                <select
                  id="grv-cat"
                  value={grvCat}
                  onChange={(e) => setGrvCat(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="Billing & Insurance">Billing & Insurance</option>
                  <option value="Appointment Delay">Appointment Delay</option>
                  <option value="Data Access / Privacy">Data Access / Privacy</option>
                  <option value="Clinical Care Feedback">Clinical Care Feedback</option>
                </select>
              </div>
              <div>
                <label htmlFor="grv-desc" className="block text-xs font-medium text-slate-700">Description</label>
                <textarea
                  id="grv-desc"
                  required
                  rows={4}
                  value={grvDesc}
                  onChange={(e) => setGrvDesc(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <button type="submit" className="w-full rounded-lg bg-teal-700 py-2.5 text-xs font-semibold text-white hover:bg-teal-800">
                Submit Grievance
              </button>
            </form>
          )}
        </div>
      )}

      {reqClaim && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleClaimDocRequest} className="w-full max-w-md space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xl">
            <h3 className="font-display text-sm font-bold text-slate-900">Request Claim Document ({reqClaim.claim_uid})</h3>
            <div>
              <label htmlFor="req-clm-desc" className="block text-xs font-medium text-slate-700">Document Needed</label>
              <input
                id="req-clm-desc"
                type="text"
                required
                value={reqDocDesc}
                onChange={(e) => setReqDocDesc(e.target.value)}
                placeholder="e.g., Itemized hospital invoice or discharge note"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="req-clm-reason" className="block text-xs font-medium text-slate-700">Purpose</label>
              <input
                id="req-clm-reason"
                type="text"
                required
                value={reqDocReason}
                onChange={(e) => setReqDocReason(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReqClaim(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
                Cancel
              </button>
              <button type="submit" className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white">
                Send Request
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
