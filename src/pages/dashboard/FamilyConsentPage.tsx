import React, { useEffect, useState } from 'react';
import { HeartHandshake, ShieldOff } from 'lucide-react';
import type { FamilyMemberItem } from '../../types/medvault';
import { apiFetch } from '../../utils/api';

export function FamilyConsentPage() {
  const [members, setMembers] = useState<FamilyMemberItem[]>([]);
  const [consents, setConsents] = useState<Array<{ id: number; purpose: string; scope: string; status: string; granted_at: string; expires_at: string }>>([]);

  const [name, setName] = useState('');
  const [relation, setRelation] = useState('Spouse');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [viewAppt, setViewAppt] = useState(true);
  const [viewRx, setViewRx] = useState(false);
  const [viewDiag, setViewDiag] = useState(false);
  const [viewEmerg, setViewEmerg] = useState(true);
  const [days, setDays] = useState(90);
  const [notice, setNotice] = useState('');

  async function load() {
    const data = await apiFetch<{ members: FamilyMemberItem[]; consents: any[] }>('/api/family-consent');
    setMembers(data.members);
    setConsents(data.consents);
  }

  useEffect(() => {
    load().catch(() => {});
  }, []);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setNotice('');
    await apiFetch('/api/family-consent', {
      method: 'POST',
      body: JSON.stringify({
        member_name: name,
        relation,
        email,
        phone,
        can_view_appointments: viewAppt,
        can_view_prescriptions: viewRx,
        can_view_diagnostics: viewDiag,
        can_emergency_access: viewEmerg,
        duration_days: days,
      }),
    });
    setName('');
    setEmail('');
    setPhone('');
    setNotice('Granular family consent granted and logged.');
    await load();
  }

  async function handleRevoke(id: number) {
    await apiFetch(`/api/family-consent/${id}/revoke`, { method: 'POST' });
    setNotice('Family access revoked immediately.');
    await load();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="space-y-6 lg:col-span-7">
        <div className="space-y-3">
          <h2 className="font-display text-sm font-semibold text-slate-900">Authorized Family & Caregivers</h2>
          {members.map((m) => (
            <div key={m.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {m.member_name} ({m.relation})
                  </p>
                  <p className="text-xs text-slate-500">
                    {m.email} · {m.phone} · Expires {m.expires_at.slice(0, 10)}
                  </p>
                  <p className="mt-2 text-xs text-slate-700">
                    Permissions:{' '}
                    {[
                      m.can_view_appointments ? 'Appointments' : null,
                      m.can_view_prescriptions ? 'Prescriptions' : null,
                      m.can_view_diagnostics ? 'Diagnostics' : null,
                      m.can_emergency_access ? 'Emergency Min' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'None'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-xs font-semibold capitalize ${m.status === 'active' ? 'text-teal-700' : 'text-rose-700'}`}>
                    {m.status}
                  </span>
                  {m.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => handleRevoke(m.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      <ShieldOff className="h-3.5 w-3.5" />
                      <span>Revoke</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="font-display text-sm font-semibold text-slate-900">Consent History Ledger</h3>
          <div className="mt-3 divide-y divide-slate-100 text-xs">
            {consents.map((c) => (
              <div key={c.id} className="flex items-center justify-between py-2">
                <div>
                  <p className="font-medium text-slate-900">{c.purpose}</p>
                  <p className="text-[11px] text-slate-500">Scope: {c.scope}</p>
                </div>
                <span className="font-mono text-[11px] text-slate-600 capitalize">{c.status}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <form onSubmit={handleAdd} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5 h-fit">
        <div className="flex items-center gap-2">
          <HeartHandshake className="h-4 w-4 text-teal-700" />
          <h3 className="font-display text-sm font-semibold text-slate-900">Add Family Member / Caregiver</h3>
        </div>
        {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs text-teal-800">{notice}</div>}
        <div>
          <label htmlFor="fam-name" className="block text-xs font-medium text-slate-700">Full Name</label>
          <input id="fam-name" type="text" required value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="fam-rel" className="block text-xs font-medium text-slate-700">Relation</label>
            <select id="fam-rel" value={relation} onChange={(e) => setRelation(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs">
              <option value="Spouse">Spouse</option>
              <option value="Parent">Parent</option>
              <option value="Child">Adult Child</option>
              <option value="Caregiver">Caregiver</option>
            </select>
          </div>
          <div>
            <label htmlFor="fam-days" className="block text-xs font-medium text-slate-700">Duration (Days)</label>
            <input id="fam-days" type="number" min={1} max={365} value={days} onChange={(e) => setDays(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
          </div>
        </div>
        <div>
          <label htmlFor="fam-email" className="block text-xs font-medium text-slate-700">Email</label>
          <input id="fam-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
        </div>
        <div>
          <label htmlFor="fam-phone" className="block text-xs font-medium text-slate-700">Phone</label>
          <input id="fam-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
        </div>
        <div className="space-y-2 border-t border-slate-100 pt-3 text-xs text-slate-700">
          <p className="font-semibold text-slate-900">Granular Access Scopes</p>
          <label className="flex items-center gap-2"><input type="checkbox" checked={viewAppt} onChange={(e) => setViewAppt(e.target.checked)} /> View Appointments</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={viewRx} onChange={(e) => setViewRx(e.target.checked)} /> View Prescriptions</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={viewDiag} onChange={(e) => setViewDiag(e.target.checked)} /> View Diagnostic Reports</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={viewEmerg} onChange={(e) => setViewEmerg(e.target.checked)} /> Emergency Minimum Access</label>
        </div>
        <button type="submit" className="w-full rounded-lg bg-teal-700 py-2.5 text-xs font-semibold text-white hover:bg-teal-800">
          Grant Consent
        </button>
      </form>
    </div>
  );
}
