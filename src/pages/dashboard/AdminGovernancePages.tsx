import React, { useEffect, useState } from 'react';
import { BedDouble, Building2, CheckCircle2, Database, Globe, ShieldCheck, UserCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import type { Hospital, LanguageCode, MedicalDocument, UserRole } from '../../types/medvault';
import { apiFetch } from '../../utils/api';

// --- HOSPITALS, DEPARTMENTS & DOCTORS MANAGEMENT ---
export function AdminHospitalsPage() {
  const { user, socket } = useAuth();
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // New Hospital (Super Admin)
  const [hCode, setHCode] = useState('');
  const [hName, setHName] = useState('');
  const [hCity, setHCity] = useState('');
  const [hPin, setHPin] = useState('');
  const [hTotalBeds, setHTotalBeds] = useState('100');
  const [hAvailBeds, setHAvailBeds] = useState('45');

  // Real-time bed capacity draft edits keyed by hospital id
  const [capacityDrafts, setCapacityDrafts] = useState<Record<number, { total: string; available: string }>>({});
  const [savingCapacityId, setSavingCapacityId] = useState<number | null>(null);
  const [capacityFilter, setCapacityFilter] = useState<'' | 'available' | 'limited' | 'full'>('');

  // New Doctor
  const [dName, setDName] = useState('');
  const [dEmail, setDEmail] = useState('');
  const [dSpec, setDSpec] = useState('');
  const [dHospId, setDHospId] = useState<number>(1);
  const [dDeptId, setDDeptId] = useState<number>(1);

  async function load() {
    const [hRes, dRes] = await Promise.all([
      apiFetch<{ hospitals: Hospital[] }>('/api/geocare/hospitals'),
      apiFetch<{ doctors: any[] }>('/api/doctors'),
    ]);
    setHospitals(hRes.hospitals);
    setDoctors(dRes.doctors);
    setCapacityDrafts((prev) => {
      const next: Record<number, { total: string; available: string }> = {};
      for (const h of hRes.hospitals) {
        next[h.id] = prev[h.id] ?? {
          total: String(h.total_beds ?? 100),
          available: String(h.available_beds ?? 40),
        };
      }
      return next;
    });
    if (hRes.hospitals[0]) {
      setDHospId(user?.hospital_id || hRes.hospitals[0].id);
      setDDeptId(hRes.hospitals[0].departments?.[0]?.id || 1);
    }
  }

  useEffect(() => {
    load().catch(() => {});
  }, []);

  useEffect(() => {
    if (!socket) return;
    const onCapacityUpdated = (payload: {
      hospitalId: number;
      total_beds: number;
      available_beds: number;
      capacity_status: 'available' | 'limited' | 'full';
      capacity_updated_at: string;
    }) => {
      setHospitals((prev) =>
        prev.map((h) =>
          h.id === payload.hospitalId
            ? {
                ...h,
                total_beds: payload.total_beds,
                available_beds: payload.available_beds,
                capacity_status: payload.capacity_status,
                capacity_updated_at: payload.capacity_updated_at,
              }
            : h
        )
      );
      setCapacityDrafts((prev) => ({
        ...prev,
        [payload.hospitalId]: {
          total: String(payload.total_beds),
          available: String(payload.available_beds),
        },
      }));
    };
    socket.on('hospital:capacity_updated', onCapacityUpdated);
    return () => {
      socket.off('hospital:capacity_updated', onCapacityUpdated);
    };
  }, [socket]);

  async function handleCreateHospital(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/hospitals', {
        method: 'POST',
        body: JSON.stringify({
          code: hCode,
          name: hName,
          city: hCity,
          pin_code: hPin,
          emergency_available: true,
          total_beds: Number(hTotalBeds || 100),
          available_beds: Number(hAvailBeds || 0),
        }),
      });
      setHCode('');
      setHName('');
      setHCity('');
      setHPin('');
      setHTotalBeds('100');
      setHAvailBeds('45');
      setNotice('Hospital registered in MedVault network.');
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed to add hospital');
    }
  }

  async function handleUpdateCapacity(hospitalId: number, totalBedsVal: number, availableBedsVal: number) {
    setError('');
    setNotice('');
    setSavingCapacityId(hospitalId);
    try {
      const res = await apiFetch<{
        ok: boolean;
        hospital: {
          id: number;
          name: string;
          total_beds: number;
          available_beds: number;
          capacity_status: 'available' | 'limited' | 'full';
          capacity_updated_at: string;
        };
      }>(`/api/hospitals/${hospitalId}/capacity`, {
        method: 'PATCH',
        body: JSON.stringify({
          total_beds: totalBedsVal,
          available_beds: availableBedsVal,
        }),
      });
      setHospitals((prev) =>
        prev.map((h) =>
          h.id === hospitalId
            ? {
                ...h,
                total_beds: res.hospital.total_beds,
                available_beds: res.hospital.available_beds,
                capacity_status: res.hospital.capacity_status,
                capacity_updated_at: res.hospital.capacity_updated_at,
              }
            : h
        )
      );
      setCapacityDrafts((prev) => ({
        ...prev,
        [hospitalId]: {
          total: String(res.hospital.total_beds),
          available: String(res.hospital.available_beds),
        },
      }));
      setNotice(
        `Real-time capacity updated for ${res.hospital.name}: ${res.hospital.available_beds} / ${res.hospital.total_beds} beds available.`
      );
    } catch (err: any) {
      setError(err?.message || 'Failed to update bed capacity');
    } finally {
      setSavingCapacityId(null);
    }
  }

  async function handleCreateDoctor(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/doctors', {
        method: 'POST',
        body: JSON.stringify({
          name: dName,
          email: dEmail,
          specialty: dSpec,
          hospital_id: dHospId,
          department_id: dDeptId,
        }),
      });
      setDName('');
      setDEmail('');
      setDSpec('');
      setNotice('Doctor registered and appointment slots initialized.');
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed to register doctor');
    }
  }

  const selectedHosp = hospitals.find((h) => h.id === dHospId);

  const [hospSearch, setHospSearch] = useState('');
  const [hospCategoryFilter, setHospCategoryFilter] = useState<'' | 'hospital' | 'clinic'>('');
  const [hospPageLimit, setHospPageLimit] = useState(25);

  const filteredHospitals = hospitals
    .filter((h) => {
      if (hospCategoryFilter && (h.facility_category || 'hospital') !== hospCategoryFilter) {
        return false;
      }
      if (capacityFilter && (h.capacity_status || 'available') !== capacityFilter) {
        return false;
      }
      const q = hospSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        h.name.toLowerCase().includes(q) ||
        h.pin_code.includes(q) ||
        h.area.toLowerCase().includes(q) ||
        (h.zone || '').toLowerCase().includes(q) ||
        (h.district || h.city).toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (user?.role === 'hospital_admin' && user.hospital_id) {
        if (a.id === user.hospital_id && b.id !== user.hospital_id) return -1;
        if (b.id === user.hospital_id && a.id !== user.hospital_id) return 1;
      }
      return 0;
    });

  const paginatedHospitals = filteredHospitals.slice(0, hospPageLimit);
  const totalNetworkBeds = hospitals.reduce((acc, h) => acc + (h.total_beds ?? 100), 0);
  const totalAvailableBeds = hospitals.reduce((acc, h) => acc + (h.available_beds ?? 0), 0);
  const fullHospitalsCount = hospitals.filter((h) => (h.capacity_status || 'available') === 'full').length;

  return (
    <div className="space-y-6">
      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">{error}</div>}
      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-800">{notice}</div>}

      {/* Real-time Bed Capacity Overview */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Network Total Beds</p>
          <p className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">{totalNetworkBeds.toLocaleString()}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">Across {hospitals.length} registered hospitals &amp; clinics</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Real-Time Available Beds</p>
          <p className="mt-1 font-display text-2xl font-bold text-emerald-700 tabular-nums">{totalAvailableBeds.toLocaleString()}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">Synced live to Google Maps GeoCare pins</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Facilities at Full Capacity</p>
          <p className="mt-1 font-display text-2xl font-bold text-rose-700 tabular-nums">{fullHospitalsCount}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">Marked red on Google Maps (0 beds)</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Hospitals, Clinics, Bed Capacity & Departments ({filteredHospitals.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by facility category"
                value={hospCategoryFilter}
                onChange={(e) => {
                  setHospCategoryFilter(e.target.value as '' | 'hospital' | 'clinic');
                  setHospPageLimit(25);
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700"
              >
                <option value="">All Categories</option>
                <option value="hospital">Hospitals</option>
                <option value="clinic">Clinics</option>
              </select>
              <select
                aria-label="Filter by bed capacity status"
                value={capacityFilter}
                onChange={(e) => {
                  setCapacityFilter(e.target.value as '' | 'available' | 'limited' | 'full');
                  setHospPageLimit(25);
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700"
              >
                <option value="">All Capacities</option>
                <option value="available">Available (Green)</option>
                <option value="limited">Limited (Amber)</option>
                <option value="full">Full (Red)</option>
              </select>
              <input
                type="text"
                value={hospSearch}
                onChange={(e) => {
                  setHospSearch(e.target.value);
                  setHospPageLimit(25);
                }}
                placeholder="Filter by PIN, zone, district, or name..."
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
          </div>
          <div className="max-h-[560px] space-y-3 overflow-y-auto pr-1">
            {paginatedHospitals.map((h) => {
              const total = h.total_beds ?? 100;
              const available = h.available_beds ?? 0;
              const status = h.capacity_status || (available <= 0 ? 'full' : available / total <= 0.15 ? 'limited' : 'available');
              const occupiedPct = total > 0 ? Math.min(100, Math.round(((total - available) / total) * 100)) : 100;
              const canEditCapacity = user?.role === 'super_admin' || (user?.role === 'hospital_admin' && user?.hospital_id === h.id);
              const draft = capacityDrafts[h.id] || { total: String(total), available: String(available) };

              const statusColor =
                status === 'full' ? 'text-rose-700' : status === 'limited' ? 'text-amber-700' : 'text-emerald-700';
              const statusLabel = status === 'full' ? 'Full' : status === 'limited' ? 'Limited' : 'Available';
              const barColor =
                status === 'full' ? 'bg-rose-600' : status === 'limited' ? 'bg-amber-500' : 'bg-emerald-600';

              return (
                <div key={h.id} className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-xs text-teal-700">
                        {h.facility_category === 'clinic' ? 'CLINIC' : 'HOSPITAL'} · {h.code} · {h.facility_type || 'Private'} · {h.zone || h.district || h.city} · PIN {h.pin_code}
                      </p>
                      <h3 className="font-display text-sm font-bold text-slate-900">{h.name}</h3>
                      <p className="mt-1 text-xs text-slate-600">{h.address} · {h.phone}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className={`inline-flex items-center gap-1 text-xs font-semibold tabular-nums ${statusColor}`}>
                        <BedDouble className="h-3.5 w-3.5" />
                        <span>
                          {available} / {total} beds · {statusLabel}
                        </span>
                      </span>
                      <p className="mt-0.5 text-[11px] text-slate-500">{h.branches_count} branch</p>
                    </div>
                  </div>

                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div className={`h-full transition-all ${barColor}`} style={{ width: `${occupiedPct}%` }} />
                  </div>

                  <p className="mt-2 text-xs text-slate-600">
                    Specialties: {h.specialties || h.departments?.map((d) => `${d.name} (${d.floor})`).join(' · ') || 'None'}
                  </p>

                  {canEditCapacity && (
                    <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
                      <div>
                        <label htmlFor={`avail-beds-${h.id}`} className="block text-[11px] font-medium text-slate-600">
                          Available Beds
                        </label>
                        <input
                          id={`avail-beds-${h.id}`}
                          type="number"
                          min={0}
                          max={Number(draft.total) || total}
                          value={draft.available}
                          onChange={(e) =>
                            setCapacityDrafts((prev) => ({
                              ...prev,
                              [h.id]: { ...draft, available: e.target.value },
                            }))
                          }
                          className="mt-0.5 w-24 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label htmlFor={`total-beds-${h.id}`} className="block text-[11px] font-medium text-slate-600">
                          Total Beds
                        </label>
                        <input
                          id={`total-beds-${h.id}`}
                          type="number"
                          min={1}
                          max={20000}
                          value={draft.total}
                          onChange={(e) =>
                            setCapacityDrafts((prev) => ({
                              ...prev,
                              [h.id]: { ...draft, total: e.target.value },
                            }))
                          }
                          className="mt-0.5 w-24 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-mono tabular-nums"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={savingCapacityId === h.id}
                        onClick={() => handleUpdateCapacity(h.id, Number(draft.total), Number(draft.available))}
                        className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                      >
                        {savingCapacityId === h.id ? 'Saving...' : 'Update Capacity'}
                      </button>
                      <button
                        type="button"
                        disabled={savingCapacityId === h.id || available === 0}
                        onClick={() => handleUpdateCapacity(h.id, Number(draft.total) || total, 0)}
                        className="rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                      >
                        Mark Full (0)
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            {filteredHospitals.length > hospPageLimit && (
              <button
                type="button"
                onClick={() => setHospPageLimit((n) => n + 25)}
                className="w-full rounded-xl border border-slate-300 bg-white py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Load more ({filteredHospitals.length - hospPageLimit} remaining)
              </button>
            )}
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-4 py-3">
              <h3 className="font-display text-sm font-semibold text-slate-900">Registered Doctors ({doctors.length})</h3>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Doctor</th>
                  <th className="px-4 py-2.5 font-semibold">Specialty</th>
                  <th className="px-4 py-2.5 font-semibold">Hospital</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {doctors.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{d.name}</td>
                    <td className="px-4 py-2.5 text-slate-600">{d.specialty}</td>
                    <td className="px-4 py-2.5 text-slate-600">{d.hospital_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-6 lg:col-span-5">
          {user?.role === 'super_admin' && (
            <form onSubmit={handleCreateHospital} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-teal-700" />
                <h3 className="font-display text-sm font-semibold text-slate-900">Add Hospital</h3>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input type="text" required placeholder="Code (e.g. MV-MDU-04)" value={hCode} onChange={(e) => setHCode(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                <input type="text" required placeholder="PIN Code" value={hPin} onChange={(e) => setHPin(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              </div>
              <input type="text" required placeholder="Hospital Name" value={hName} onChange={(e) => setHName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              <input type="text" required placeholder="City" value={hCity} onChange={(e) => setHCity(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="new-hosp-total-beds" className="block text-[11px] font-medium text-slate-600">Total Bed Capacity</label>
                  <input
                    id="new-hosp-total-beds"
                    type="number"
                    min={1}
                    max={20000}
                    required
                    value={hTotalBeds}
                    onChange={(e) => setHTotalBeds(e.target.value)}
                    className="mt-0.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="new-hosp-avail-beds" className="block text-[11px] font-medium text-slate-600">Available Beds</label>
                  <input
                    id="new-hosp-avail-beds"
                    type="number"
                    min={0}
                    max={Number(hTotalBeds) || 20000}
                    required
                    value={hAvailBeds}
                    onChange={(e) => setHAvailBeds(e.target.value)}
                    className="mt-0.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono tabular-nums"
                  />
                </div>
              </div>
              <button type="submit" className="w-full rounded-lg bg-teal-700 py-2 text-xs font-semibold text-white">Create Hospital</button>
            </form>
          )}

          <form onSubmit={handleCreateDoctor} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="font-display text-sm font-semibold text-slate-900">Register Doctor</h3>
            <input type="text" required placeholder="Doctor Full Name" value={dName} onChange={(e) => setDName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <input type="email" required placeholder="Email Address" value={dEmail} onChange={(e) => setDEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <input type="text" required placeholder="Specialty (e.g. Pediatrics)" value={dSpec} onChange={(e) => setDSpec(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <select value={dHospId} onChange={(e) => setDHospId(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs">
              {hospitals.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
            <select value={dDeptId} onChange={(e) => setDDeptId(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs">
              {(selectedHosp?.departments || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <button type="submit" className="w-full rounded-lg bg-slate-900 py-2 text-xs font-semibold text-white">Register Doctor</button>
          </form>
        </div>
      </div>
    </div>
  );
}

// --- USERS & ROLES MANAGEMENT (SUPER ADMIN) ---
export function AdminUsersPage() {
  const [users, setUsers] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('hospital_admin');
  const [notice, setNotice] = useState('');

  async function load() {
    const data = await apiFetch<{ users: any[] }>('/api/admin/users');
    setUsers(data.users);
  }

  useEffect(() => {
    load().catch(() => {});
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify({ name, email, role }),
    });
    setName('');
    setEmail('');
    setNotice('User account created.');
    await load();
  }

  async function toggleStatus(id: number, current: string) {
    const next = current === 'active' ? 'suspended' : 'active';
    await apiFetch(`/api/admin/users/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    await load();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white lg:col-span-8">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="font-display text-sm font-semibold text-slate-900">Platform Users & Roles ({users.length})</h2>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-3 font-semibold">User</th>
              <th className="px-4 py-3 font-semibold">Role</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 text-right font-semibold">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="px-4 py-2.5">
                  <div className="font-semibold text-slate-900">{u.name}</div>
                  <div className="text-[11px] text-slate-500">{u.email}</div>
                </td>
                <td className="px-4 py-2.5 font-mono text-[11px]">{u.role}</td>
                <td className="px-4 py-2.5 capitalize font-semibold">{u.status}</td>
                <td className="px-4 py-2.5 text-right">
                  {u.role !== 'super_admin' && (
                    <button
                      type="button"
                      onClick={() => toggleStatus(u.id, u.status)}
                      className="rounded-md border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {u.status === 'active' ? 'Suspend' : 'Activate'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form onSubmit={handleCreate} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-4 h-fit">
        <h3 className="font-display text-sm font-semibold text-slate-900">Create User / Admin</h3>
        {notice && <div className="rounded-lg bg-teal-50 px-3 py-2 text-xs text-teal-800">{notice}</div>}
        <input type="text" required placeholder="Full Name" value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
        <input type="email" required placeholder="Email Address" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
        <select value={role} onChange={(e) => setRole(e.target.value as UserRole)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs">
          <option value="hospital_admin">Hospital Administrator</option>
          <option value="doctor">Doctor</option>
          <option value="patient">Patient</option>
          <option value="insurance_personnel">Insurance Personnel</option>
          <option value="healthcare_personnel">Authorized Healthcare Personnel</option>
          <option value="emergency_caller">Emergency / AR Caller</option>
        </select>
        <button type="submit" className="w-full rounded-lg bg-teal-700 py-2.5 text-xs font-semibold text-white">Create Account</button>
      </form>
    </div>
  );
}

// --- RBAC & TBAC POLICY MATRIX (SUPER ADMIN) ---
export function AdminPoliciesPage() {
  const [policies, setPolicies] = useState<{ roles: any[]; matrix: Record<string, string[]>; settings: any } | null>(null);
  const [backupMsg, setBackupMsg] = useState('');

  useEffect(() => {
    apiFetch('/api/admin/policies').then(setPolicies).catch(() => {});
  }, []);

  async function handleBackup() {
    const res = await apiFetch<{ fileName: string }>('/api/admin/backup', { method: 'POST' });
    setBackupMsg(`Database backup created: ${res.fileName}`);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
        <div>
          <div className="flex items-center gap-2 text-teal-800">
            <ShieldCheck className="h-5 w-5" />
            <h2 className="font-display text-base font-bold text-slate-900">RBAC & TBAC Policy Matrix</h2>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Data Retention: {policies?.settings.data_retention_days || '2555'} days · Gemini Model: {policies?.settings.gemini_model || 'gemini-4-hydrogen'} ({policies?.settings.gemini_configured ? 'Connected' : 'Fallback Ready'})
          </p>
        </div>
        <button
          type="button"
          onClick={handleBackup}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white"
        >
          <Database className="h-4 w-4" />
          <span>Backup medvault.db</span>
        </button>
      </div>

      {backupMsg && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-800">{backupMsg}</div>}

      <div className="grid gap-4 md:grid-cols-2">
        {(policies?.roles || []).map((r) => (
          <div key={r.name} className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="font-display text-sm font-bold text-slate-900">{r.display_name}</h3>
            <p className="mt-1 text-xs text-slate-600">{r.description}</p>
            <p className="mt-3 font-mono text-[11px] leading-relaxed text-teal-800">
              {(policies?.matrix[r.name] || []).join(' · ')}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

// --- GLOBAL NOTIFICATIONS & MULTILINGUAL MANAGEMENT (SUPER ADMIN) ---
export function AdminBroadcastSystemPage() {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [targetRole, setTargetRole] = useState('');
  const [status, setStatus] = useState('');

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiFetch<{ notifiedCount: number }>('/api/admin/broadcast', {
      method: 'POST',
      body: JSON.stringify({ title, message, target_role: targetRole || null }),
    });
    setTitle('');
    setMessage('');
    setStatus(`Broadcast delivered to ${res.notifiedCount} users.`);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <form onSubmit={handleSend} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-teal-700" />
          <h2 className="font-display text-sm font-semibold text-slate-900">Global Platform Notification</h2>
        </div>
        {status && <div className="rounded-lg bg-teal-50 px-3 py-2 text-xs text-teal-800">{status}</div>}
        <input type="text" required placeholder="Notification Title" value={title} onChange={(e) => setTitle(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
        <textarea required rows={3} placeholder="Broadcast message..." value={message} onChange={(e) => setMessage(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
        <select value={targetRole} onChange={(e) => setTargetRole(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs">
          <option value="">All Platform Users</option>
          <option value="doctor">All Doctors</option>
          <option value="patient">All Patients</option>
          <option value="hospital_admin">All Hospital Admins</option>
        </select>
        <button type="submit" className="w-full rounded-lg bg-teal-700 py-2.5 text-xs font-semibold text-white">Send Broadcast</button>
      </form>

      <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6">
        <h3 className="font-display text-sm font-semibold text-slate-900">Active Multilingual Bundles</h3>
        <p className="mt-1 text-xs text-slate-600">
          Centralized locale coverage with automatic English fallback across all dashboards, maps, audit logs, and AI chatbot:
        </p>
        <div className="mt-4 space-y-2 text-xs text-slate-700">
          <p>· <strong>English (en)</strong> — Primary clinical & administrative vocabulary</p>
          <p>· <strong>Tamil (ta / தமிழ்)</strong> — Full Unicode Noto Sans Tamil interface</p>
          <p>· <strong>Hindi (hi / हिन्दी)</strong> — Full Unicode Noto Sans Devanagari interface</p>
        </div>
      </div>
    </div>
  );
}

// --- AUTHORIZED HEALTHCARE PERSONNEL: RECORD VERIFICATION ---
export function HealthcareVerificationPage() {
  const [docs, setDocs] = useState<MedicalDocument[]>([]);
  const [notice, setNotice] = useState('');

  async function load() {
    const res = await apiFetch<{ documents: MedicalDocument[] }>('/api/documents');
    setDocs(res.documents);
  }

  useEffect(() => {
    load().catch(() => {});
  }, []);

  async function verifyDoc(id: number) {
    const res = await apiFetch<{ doc_uid: string; integrity_verified: boolean }>(`/api/documents/${id}/verify`, {
      method: 'POST',
    });
    setNotice(`${res.doc_uid}: ${res.integrity_verified ? 'Integrity Verified' : 'Integrity Warning'}`);
    await load();
  }

  return (
    <div className="space-y-4">
      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-800">{notice}</div>}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="font-display text-sm font-semibold text-slate-900">Diagnostic Document Verification Queue</h2>
          <p className="text-xs text-slate-500">Verify document integrity status without exposing technical blockchain hashes.</p>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-3 font-semibold">Document</th>
              <th className="px-4 py-3 font-semibold">Patient</th>
              <th className="px-4 py-3 font-semibold">Category</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 text-right font-semibold">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {docs.map((d) => (
              <tr key={d.id}>
                <td className="px-4 py-3 font-semibold text-slate-900">{d.file_name}</td>
                <td className="px-4 py-3">{d.patient_name}</td>
                <td className="px-4 py-3">{d.category}</td>
                <td className="px-4 py-3">
                  <span className="inline-flex items-center gap-1 font-medium text-teal-700">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{d.integrity_verified ? 'Verified' : 'Warning'}</span>
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => verifyDoc(d.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    <span>Run Verification</span>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// --- PROFILE & DPDP PRIVACY SETTINGS ---
export function ProfilePrivacyPage() {
  const { user, refreshUser } = useAuth();
  const { lang, setLang } = useLanguage();
  const [phone, setPhone] = useState(user?.phone || '');
  const [selectedLang, setSelectedLang] = useState<LanguageCode>(lang);
  const [dataReqType, setDataReqType] = useState('Data Correction');
  const [dataReqDetails, setDataReqDetails] = useState('');
  const [notice, setNotice] = useState('');

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify({ phone, language_pref: selectedLang }),
    });
    setLang(selectedLang);
    await refreshUser();
    setNotice('Profile and language preferences updated.');
  }

  async function handleDataRequest(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/auth/data-request', {
      method: 'POST',
      body: JSON.stringify({ request_type: dataReqType, details: dataReqDetails }),
    });
    setDataReqDetails('');
    setNotice('DPDP Act 2023 data request logged and submitted to Data Fiduciary.');
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <form onSubmit={handleSaveProfile} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6">
        <h2 className="font-display text-sm font-semibold text-slate-900">Account Profile & Language</h2>
        {notice && <div className="rounded-lg bg-teal-50 px-3 py-2 text-xs text-teal-800">{notice}</div>}
        <div>
          <label className="block text-xs font-medium text-slate-700">Name</label>
          <input type="text" disabled value={user?.name || ''} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700">Email</label>
          <input type="text" disabled value={user?.email || ''} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600" />
        </div>
        <div>
          <label htmlFor="prof-phone" className="block text-xs font-medium text-slate-700">Phone</label>
          <input id="prof-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
        </div>
        <div>
          <label htmlFor="prof-lang" className="block text-xs font-medium text-slate-700">Portal Language</label>
          <select id="prof-lang" value={selectedLang} onChange={(e) => setSelectedLang(e.target.value as LanguageCode)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs">
            <option value="en">English</option>
            <option value="ta">தமிழ் (Tamil)</option>
            <option value="hi">हिन्दी (Hindi)</option>
          </select>
        </div>
        <button type="submit" className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Save Profile</button>
      </form>

      <form onSubmit={handleDataRequest} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6">
        <h2 className="font-display text-sm font-semibold text-slate-900">Indian Healthcare Privacy & DPDP Act 2023</h2>
        <p className="text-xs leading-relaxed text-slate-600">
          MedVault applies purpose limitation, informed consent, data minimization, and access history logging in alignment with the Digital Personal Data Protection Act, 2023 and IT Act, 2000 principles.
        </p>
        <div>
          <label htmlFor="dpdp-type" className="block text-xs font-medium text-slate-700">Rights Request Type</label>
          <select id="dpdp-type" value={dataReqType} onChange={(e) => setDataReqType(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs">
            <option value="Data Correction">Request Profile / Record Correction</option>
            <option value="Data Export">Request Personal Data Export</option>
            <option value="Data Erasure">Request Account Erasure (Subject to Statutory Retention)</option>
          </select>
        </div>
        <div>
          <label htmlFor="dpdp-det" className="block text-xs font-medium text-slate-700">Request Details</label>
          <textarea id="dpdp-det" required rows={3} value={dataReqDetails} onChange={(e) => setDataReqDetails(e.target.value)} placeholder="Describe the correction or export request..." className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
        </div>
        <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white">Submit Privacy Request</button>
      </form>
    </div>
  );
}
