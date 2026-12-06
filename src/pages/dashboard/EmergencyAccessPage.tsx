import React, { useEffect, useState } from 'react';
import { PhoneCall, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import type { EmergencyAccessItem } from '../../types/medvault';
import { apiFetch } from '../../utils/api';

export function EmergencyAccessPage({ onOpenEmergencyGeoCare }: { onOpenEmergencyGeoCare?: () => void }) {
  const { user } = useAuth();
  const [records, setRecords] = useState<EmergencyAccessItem[]>([]);
  const [sosType, setSosType] = useState('Cardiac / Chest Distress');
  const [sosNotes, setSosNotes] = useState('');
  const [sosStatus, setSosStatus] = useState('');

  // Break-glass form for emergency_caller
  const [patientEmail, setPatientEmail] = useState('aarav.sharma@medvault.in');
  const [emergType, setEmergType] = useState('Trauma / Acute Care');
  const [justification, setJustification] = useState('');
  const [durationMins, setDurationMins] = useState(30);
  const [minProfile, setMinProfile] = useState<{
    patient_id: number;
    name: string;
    blood_group: string;
    allergies: string;
    existing_conditions: string;
    emergency_contact: string;
    phone: string;
  } | null>(null);
  const [error, setError] = useState('');

  async function load() {
    try {
      const data = await apiFetch<{ records: EmergencyAccessItem[] }>('/api/emergency/list');
      setRecords(data.records);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleTriggerSos(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSosStatus('');
    try {
      const res = await apiFetch<{ sos_uid: string; notified_contact: string }>('/api/emergency/sos', {
        method: 'POST',
        body: JSON.stringify({ emergency_type: sosType, notes: sosNotes }),
      });
      setSosStatus(`SOS Alert ${res.sos_uid} dispatched. Emergency contact: ${res.notified_contact}`);
      setSosNotes('');
    } catch (err: any) {
      setError(err?.message || 'Failed to trigger SOS');
    }
  }

  async function handleBreakGlass(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const res = await apiFetch<{
        request_uid: string;
        expires_at: string;
        minimum_emergency_profile: typeof minProfile;
      }>('/api/emergency/break-glass', {
        method: 'POST',
        body: JSON.stringify({
          patient_email: patientEmail,
          emergency_type: emergType,
          justification,
          duration_minutes: durationMins,
        }),
      });
      setMinProfile(res.minimum_emergency_profile);
      setJustification('');
      await load();
    } catch (err: any) {
      setError(err?.message || 'Break-glass request denied');
    }
  }

  async function handleReview(id: number) {
    await apiFetch(`/api/emergency/${id}/review`, {
      method: 'POST',
      body: JSON.stringify({ review_notes: `Reviewed and confirmed legitimate by ${user?.name}` }),
    });
    await load();
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900">
        <strong>Emergency Protocol:</strong> Break-glass access exposes only minimum-necessary emergency fields (Blood Group, Allergies, Critical Conditions, Emergency Contact) for a strictly limited time window and triggers mandatory post-access administrator review.
      </div>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">{error}</div>}
      {sosStatus && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-800">{sosStatus}</div>}

      <div className="grid gap-6 lg:grid-cols-12">
        {user?.role === 'patient' && (
          <form onSubmit={handleTriggerSos} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5">
            <div className="flex items-center gap-2 text-rose-700">
              <PhoneCall className="h-5 w-5" />
              <h2 className="font-display text-base font-bold text-slate-900">Patient Emergency SOS</h2>
            </div>
            <p className="text-xs text-slate-600">
              India National Emergency Helplines: <strong className="font-mono">112</strong> / <strong className="font-mono">108</strong>
            </p>
            <div>
              <label htmlFor="sos-type" className="block text-xs font-medium text-slate-700">Emergency Category</label>
              <select
                id="sos-type"
                value={sosType}
                onChange={(e) => setSosType(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="Cardiac / Chest Distress">Cardiac / Chest Distress</option>
                <option value="Accident / Trauma">Accident / Trauma</option>
                <option value="Severe Allergic Reaction">Severe Allergic Reaction</option>
                <option value="Acute Neurological Symptom">Acute Neurological Symptom</option>
              </select>
            </div>
            <div>
              <label htmlFor="sos-notes" className="block text-xs font-medium text-slate-700">Location / Condition Notes</label>
              <textarea
                id="sos-notes"
                rows={3}
                value={sosNotes}
                onChange={(e) => setSosNotes(e.target.value)}
                placeholder="Describe current location or urgent symptom..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="submit" className="flex-1 rounded-lg bg-rose-700 py-2.5 text-xs font-semibold text-white hover:bg-rose-800">
                Trigger SOS Alert
              </button>
              {onOpenEmergencyGeoCare && (
                <button
                  type="button"
                  onClick={onOpenEmergencyGeoCare}
                  className="rounded-lg border border-slate-300 px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Find Emergency Hospital
                </button>
              )}
            </div>
          </form>
        )}

        {user?.role === 'emergency_caller' && (
          <div className="space-y-4 lg:col-span-5">
            <form onSubmit={handleBreakGlass} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center gap-2 text-rose-700">
                <ShieldAlert className="h-5 w-5" />
                <h2 className="font-display text-base font-bold text-slate-900">Break-Glass Emergency Identification</h2>
              </div>
              <div>
                <label htmlFor="bg-email" className="block text-xs font-medium text-slate-700">Patient Email</label>
                <input
                  id="bg-email"
                  type="email"
                  required
                  value={patientEmail}
                  onChange={(e) => setPatientEmail(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="bg-type" className="block text-xs font-medium text-slate-700">Emergency Type</label>
                  <input
                    id="bg-type"
                    type="text"
                    required
                    value={emergType}
                    onChange={(e) => setEmergType(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="bg-mins" className="block text-xs font-medium text-slate-700">Access Limit (min)</label>
                  <input
                    id="bg-mins"
                    type="number"
                    min={5}
                    max={60}
                    value={durationMins}
                    onChange={(e) => setDurationMins(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="bg-just" className="block text-xs font-medium text-slate-700">Mandatory Justification</label>
                <textarea
                  id="bg-just"
                  required
                  minLength={8}
                  rows={2}
                  value={justification}
                  onChange={(e) => setJustification(e.target.value)}
                  placeholder="Enter ambulance / ER case reason (min 8 chars)..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <button type="submit" className="w-full rounded-lg bg-rose-700 py-2.5 text-xs font-semibold text-white hover:bg-rose-800">
                Request Minimum Emergency Info
              </button>
            </form>

            {minProfile && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs">
                <h3 className="font-display text-sm font-bold text-slate-900">Minimum Necessary Emergency Profile</h3>
                <div className="mt-2 space-y-1 text-slate-800">
                  <p><strong>Name:</strong> {minProfile.name}</p>
                  <p><strong>Blood Group:</strong> {minProfile.blood_group}</p>
                  <p><strong>Allergies:</strong> {minProfile.allergies}</p>
                  <p><strong>Conditions:</strong> {minProfile.existing_conditions}</p>
                  <p><strong>Emergency Contact:</strong> {minProfile.emergency_contact}</p>
                </div>
              </div>
            )}
          </div>
        )}

        <div className={`${user?.role === 'patient' || user?.role === 'emergency_caller' ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-3`}>
          <h2 className="font-display text-sm font-semibold text-slate-900">Break-Glass Audit & Post-Access Review</h2>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Request UID</th>
                  <th className="px-4 py-3 font-semibold">Caller</th>
                  <th className="px-4 py-3 font-semibold">Patient</th>
                  <th className="px-4 py-3 font-semibold">Justification</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  {(user?.role === 'super_admin' || user?.role === 'hospital_admin') && <th className="px-4 py-3 text-right font-semibold">Review</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-slate-500">No emergency break-glass events logged.</td>
                  </tr>
                ) : (
                  records.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-3 font-mono font-semibold text-slate-900">{r.request_uid}</td>
                      <td className="px-4 py-3">{r.caller_name}</td>
                      <td className="px-4 py-3">{r.patient_name}</td>
                      <td className="px-4 py-3 text-slate-600">{r.justification}</td>
                      <td className="px-4 py-3 capitalize font-medium">{r.status}</td>
                      {(user?.role === 'super_admin' || user?.role === 'hospital_admin') && (
                        <td className="px-4 py-3 text-right">
                          {r.status !== 'reviewed' && (
                            <button
                              type="button"
                              onClick={() => handleReview(r.id)}
                              className="rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              Complete Review
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
