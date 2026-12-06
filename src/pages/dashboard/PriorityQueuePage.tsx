import React, { useEffect, useState } from 'react';
import { Activity, Sliders } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import type { Hospital, PriorityQueueItem } from '../../types/medvault';
import { apiFetch } from '../../utils/api';

export function PriorityQueuePage({ configMode = false }: { configMode?: boolean }) {
  const { user } = useAuth();
  const [queue, setQueue] = useState<PriorityQueueItem[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [weights, setWeights] = useState({ urgencyWeight: 20, waitTimeWeight: 0.5, emergencyBonus: 35, resourceWeight: 5 });
  const [patients, setPatients] = useState<Array<{ patient_id: number; name: string }>>([]);

  const [patientId, setPatientId] = useState<number>(1);
  const [hospitalId, setHospitalId] = useState<number>(1);
  const [departmentId, setDepartmentId] = useState<number>(1);
  const [urgency, setUrgency] = useState<'Routine' | 'Moderate' | 'High' | 'Emergency'>('Moderate');
  const [waitMinutes, setWaitMinutes] = useState(15);
  const [emergencyFlag, setEmergencyFlag] = useState(false);
  const [notes, setNotes] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function loadQueue() {
    try {
      const [qRes, hRes] = await Promise.all([
        apiFetch<{ queue: PriorityQueueItem[]; weights: typeof weights }>('/api/priority'),
        apiFetch<{ hospitals: Hospital[] }>('/api/geocare/hospitals'),
      ]);
      setQueue(qRes.queue);
      setWeights(qRes.weights);
      setHospitals(hRes.hospitals);
      if (hRes.hospitals[0]) {
        setHospitalId(hRes.hospitals[0].id);
        setDepartmentId(hRes.hospitals[0].departments?.[0]?.id || 1);
      }
      if (user?.role === 'super_admin' || user?.role === 'hospital_admin') {
        const pRes = await apiFetch<{ patients: Array<{ patient_id: number; name: string }> }>('/api/hospitals/patients-directory');
        setPatients(pRes.patients);
        if (pRes.patients[0]) setPatientId(pRes.patients[0].patient_id);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load priority queue');
    }
  }

  useEffect(() => {
    loadQueue();
  }, []);

  async function handleAddQueue(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/priority', {
        method: 'POST',
        body: JSON.stringify({
          patient_id: patientId,
          hospital_id: hospitalId,
          department_id: departmentId,
          urgency_category: urgency,
          wait_minutes: waitMinutes,
          emergency_flag: emergencyFlag,
          resource_level: emergencyFlag ? 3 : 1,
          notes,
        }),
      });
      setNotes('');
      setNotice('Patient added to administrative priority queue.');
      await loadQueue();
    } catch (err: any) {
      setError(err?.message || 'Failed to queue patient');
    }
  }

  async function handleSaveWeights(e: React.FormEvent) {
    e.preventDefault();
    setNotice('');
    try {
      await apiFetch('/api/priority/config', {
        method: 'PUT',
        body: JSON.stringify(weights),
      });
      setNotice('Administrative priority formula weights updated.');
    } catch (err: any) {
      setError(err?.message || 'Failed to update weights');
    }
  }

  async function updateEntryStatus(id: number, status: string) {
    await apiFetch(`/api/priority/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadQueue();
  }

  const activeHospital = hospitals.find((h) => h.id === hospitalId);

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
        <strong>Administrative Prioritization Notice:</strong> This BCGeo-inspired queue calculates administrative scheduling priority using configurable operational weights. It is strictly distinct from clinical diagnosis or medical triage; final clinical decisions remain solely with qualified doctors.
      </div>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">{error}</div>}
      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-800">{notice}</div>}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          <h2 className="font-display text-sm font-semibold text-slate-900">Live Department Priority Queue</h2>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Patient</th>
                  <th className="px-4 py-3 font-semibold">Department</th>
                  <th className="px-4 py-3 font-semibold">Urgency</th>
                  <th className="px-4 py-3 font-semibold">Wait</th>
                  <th className="px-4 py-3 font-semibold">Priority Score</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {queue.map((q) => (
                  <tr key={q.id}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{q.patient_name}</td>
                    <td className="px-4 py-3 text-slate-600">{q.department_name}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`font-semibold ${
                          q.urgency_category === 'Emergency'
                            ? 'text-rose-700'
                            : q.urgency_category === 'High'
                              ? 'text-amber-700'
                              : 'text-slate-700'
                        }`}
                      >
                        {q.urgency_category}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums">{q.wait_minutes} min</td>
                    <td className="px-4 py-3 font-mono font-bold text-teal-700 tabular-nums">{q.priority_score}</td>
                    <td className="px-4 py-3 capitalize">{q.status.replace('_', ' ')}</td>
                    <td className="px-4 py-3 text-right">
                      {q.status === 'waiting' && (
                        <button
                          type="button"
                          onClick={() => updateEntryStatus(q.id, 'in_consultation')}
                          className="rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          Call Next
                        </button>
                      )}
                      {q.status === 'in_consultation' && (
                        <button
                          type="button"
                          onClick={() => updateEntryStatus(q.id, 'completed')}
                          className="rounded-md border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                        >
                          Complete
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-6 lg:col-span-4">
          {(configMode || user?.role === 'super_admin' || user?.role === 'hospital_admin') && (
            <form onSubmit={handleSaveWeights} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-teal-700" />
                <h3 className="font-display text-sm font-semibold text-slate-900">Priority Formula Weights</h3>
              </div>
              <p className="font-mono text-[11px] text-slate-500">
                Score = (Urgency × W_u) + (WaitMin × W_w) + EmergencyBonus + (Resource × W_r)
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="w-urg" className="block text-[11px] font-medium text-slate-700">Urgency Weight</label>
                  <input
                    id="w-urg"
                    type="number"
                    step="0.5"
                    value={weights.urgencyWeight}
                    onChange={(e) => setWeights({ ...weights, urgencyWeight: Number(e.target.value) })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="w-wait" className="block text-[11px] font-medium text-slate-700">Wait Time Weight</label>
                  <input
                    id="w-wait"
                    type="number"
                    step="0.1"
                    value={weights.waitTimeWeight}
                    onChange={(e) => setWeights({ ...weights, waitTimeWeight: Number(e.target.value) })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="w-emerg" className="block text-[11px] font-medium text-slate-700">Emergency Bonus</label>
                  <input
                    id="w-emerg"
                    type="number"
                    value={weights.emergencyBonus}
                    onChange={(e) => setWeights({ ...weights, emergencyBonus: Number(e.target.value) })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="w-res" className="block text-[11px] font-medium text-slate-700">Resource Weight</label>
                  <input
                    id="w-res"
                    type="number"
                    value={weights.resourceWeight}
                    onChange={(e) => setWeights({ ...weights, resourceWeight: Number(e.target.value) })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>
              </div>
              <button type="submit" className="w-full rounded-lg bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800">
                Save Formula Config
              </button>
            </form>
          )}

          {!configMode && (
            <form onSubmit={handleAddQueue} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-teal-700" />
                <h3 className="font-display text-sm font-semibold text-slate-900">Enqueue Patient</h3>
              </div>
              <div>
                <label htmlFor="pq-pat" className="block text-xs font-medium text-slate-700">Patient</label>
                <select
                  id="pq-pat"
                  value={patientId}
                  onChange={(e) => setPatientId(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  {patients.length > 0 ? (
                    patients.map((p) => (
                      <option key={p.patient_id} value={p.patient_id}>
                        {p.name}
                      </option>
                    ))
                  ) : (
                    <option value={1}>Demo Patient #1</option>
                  )}
                </select>
              </div>
              <div>
                <label htmlFor="pq-dept" className="block text-xs font-medium text-slate-700">Department</label>
                <select
                  id="pq-dept"
                  value={departmentId}
                  onChange={(e) => setDepartmentId(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  {(activeHospital?.departments || []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="pq-urg" className="block text-xs font-medium text-slate-700">Urgency</label>
                  <select
                    id="pq-urg"
                    value={urgency}
                    onChange={(e) => setUrgency(e.target.value as any)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  >
                    <option value="Routine">Routine</option>
                    <option value="Moderate">Moderate</option>
                    <option value="High">High</option>
                    <option value="Emergency">Emergency</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="pq-wait" className="block text-xs font-medium text-slate-700">Wait (min)</label>
                  <input
                    id="pq-wait"
                    type="number"
                    min={0}
                    value={waitMinutes}
                    onChange={(e) => setWaitMinutes(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input type="checkbox" checked={emergencyFlag} onChange={(e) => setEmergencyFlag(e.target.checked)} />
                <span>Emergency priority flag</span>
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Queue notes..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <button type="submit" className="w-full rounded-lg bg-teal-700 py-2 text-xs font-semibold text-white hover:bg-teal-800">
                Add to Queue
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
