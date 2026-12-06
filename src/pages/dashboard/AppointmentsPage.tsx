import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Check, Clock, MapPin, Phone, XCircle } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import type { AppointmentItem, Hospital } from '../../types/medvault';
import { apiFetch } from '../../utils/api';

interface DoctorItem {
  id: number;
  name: string;
  hospital_id: number;
  department_id: number;
  department_name: string;
  specialty: string;
}

export function AppointmentsPage({ preselectedHospitalId }: { preselectedHospitalId?: number | null }) {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [doctors, setDoctors] = useState<DoctorItem[]>([]);
  const [slots, setSlots] = useState<Array<{ slot_time: string; available: boolean }>>([]);

  const [hospitalId, setHospitalId] = useState<number>(1);
  const [departmentId, setDepartmentId] = useState<number>(1);
  const [doctorId, setDoctorId] = useState<number>(1);
  const [facilityFilter, setFacilityFilter] = useState<string>('');
  const [facilityCategoryFilter, setFacilityCategoryFilter] = useState<'all' | 'hospital' | 'clinic'>('all');
  const [apptDate, setApptDate] = useState<string>('2026-11-28');
  const [slotTime, setSlotTime] = useState<string>('');
  const [reason, setReason] = useState<string>('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);

  async function loadAppointments() {
    setLoading(true);
    try {
      const [aRes, hRes, dRes] = await Promise.all([
        apiFetch<{ appointments: AppointmentItem[] }>('/api/appointments'),
        apiFetch<{ hospitals: Hospital[] }>('/api/geocare/hospitals'),
        apiFetch<{ doctors: DoctorItem[] }>('/api/doctors'),
      ]);
      setAppointments(aRes.appointments);
      setHospitals(hRes.hospitals);
      setDoctors(dRes.doctors);
      if (hRes.hospitals.length > 0) {
        const target =
          (preselectedHospitalId ? hRes.hospitals.find((h) => h.id === preselectedHospitalId) : undefined) ||
          hRes.hospitals[0];
        setHospitalId(target.id);
        if (preselectedHospitalId && (target.facility_category === 'clinic' || target.facility_category === 'hospital')) {
          setFacilityCategoryFilter(target.facility_category);
        }
        const dep0 = target.departments?.[0]?.id || 1;
        setDepartmentId(dep0);
        const matchedDoc = dRes.doctors.find((d) => d.hospital_id === target.id) || dRes.doctors[0];
        if (matchedDoc) setDoctorId(matchedDoc.id);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load appointments');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAppointments();
  }, []);

  useEffect(() => {
    if (!preselectedHospitalId || hospitals.length === 0) return;
    const target = hospitals.find((h) => h.id === preselectedHospitalId);
    if (!target) return;
    setHospitalId(target.id);
    if (target.facility_category === 'clinic' || target.facility_category === 'hospital') {
      setFacilityCategoryFilter(target.facility_category);
    }
    const dep0 = target.departments?.[0]?.id || 1;
    setDepartmentId(dep0);
    const matchedDoc = doctors.find((d) => d.hospital_id === target.id) || doctors[0];
    if (matchedDoc) setDoctorId(matchedDoc.id);
  }, [preselectedHospitalId, hospitals.length]);

  useEffect(() => {
    if (!doctorId || !apptDate) return;
    apiFetch<{ slots: Array<{ slot_time: string; available: boolean }> }>(
      `/api/appointments/slots?doctor_id=${doctorId}&date=${apptDate}`
    )
      .then((d) => {
        setSlots(d.slots);
        const firstAvail = d.slots.find((s) => s.available);
        setSlotTime(firstAvail?.slot_time || '');
      })
      .catch(() => setSlots([]));
  }, [doctorId, apptDate]);

  const currentHospital = hospitals.find((h) => h.id === hospitalId);
  const hospitalDepartments = currentHospital?.departments || [];
  const filteredDoctors = doctors.filter((d) => d.hospital_id === hospitalId && (!departmentId || d.department_id === departmentId));

  async function handleBook(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/appointments', {
        method: 'POST',
        body: JSON.stringify({
          hospital_id: hospitalId,
          department_id: departmentId,
          doctor_id: doctorId,
          appointment_date: apptDate,
          slot_time: slotTime,
          reason,
        }),
      });
      setReason('');
      setNotice('Appointment booked successfully and reminder sent to chat.');
      await loadAppointments();
    } catch (err: any) {
      setError(err?.message || 'Booking failed');
    }
  }

  async function updateStatus(id: number, status: string) {
    setError('');
    try {
      await apiFetch(`/api/appointments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadAppointments();
    } catch (err: any) {
      setError(err?.message || 'Update failed');
    }
  }

  const filteredHospitals = useMemo(() => {
    const q = facilityFilter.trim().toLowerCase();
    const list = hospitals.filter((h) => {
      if (facilityCategoryFilter !== 'all' && (h.facility_category || 'hospital') !== facilityCategoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        h.name.toLowerCase().includes(q) ||
        h.pin_code.includes(q) ||
        (h.zone || '').toLowerCase().includes(q) ||
        h.area.toLowerCase().includes(q) ||
        h.address.toLowerCase().includes(q)
      );
    });
    const limited = list.slice(0, 120);
    if (currentHospital && !limited.some((h) => h.id === currentHospital.id)) {
      return [currentHospital, ...limited];
    }
    return limited;
  }, [hospitals, facilityFilter, facilityCategoryFilter, currentHospital?.id]);

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className={`${user?.role === 'patient' ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-4`}>
        <h2 className="font-display text-base font-semibold text-slate-900">
          {user?.role === 'doctor' ? 'Doctor Appointment Calendar' : user?.role === 'hospital_admin' ? 'Hospital Appointments' : 'Your Appointment History'}
        </h2>
        {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">{error}</div>}
        {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-800">{notice}</div>}

        <div className="space-y-3">
          {loading ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-500">{t('common.loading')}</div>
          ) : appointments.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-500">{t('common.noData')}</div>
          ) : (
            appointments.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4">
                <div>
                  <p className="text-xs text-slate-500">
                    {a.hospital_name} · {a.department_name}
                  </p>
                  <p className="mt-1 font-display text-sm font-semibold text-slate-900">
                    {user?.role === 'patient' ? `${a.doctor_name} (${a.doctor_specialty})` : `${a.patient_name} — ${a.doctor_name}`}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">{a.reason}</p>
                  <p className="mt-1.5 flex items-center gap-2 font-mono text-xs text-slate-700 tabular-nums">
                    <Calendar className="h-3.5 w-3.5 text-teal-700" />
                    <span>{a.appointment_date}</span>
                    <Clock className="ml-1 h-3.5 w-3.5 text-teal-700" />
                    <span>{a.slot_time}</span>
                    <span>·</span>
                    <span className="font-sans font-semibold capitalize text-teal-800">{a.status}</span>
                  </p>
                </div>

                {a.status === 'scheduled' && (
                  <div className="flex items-center gap-2">
                    {(user?.role === 'doctor' || user?.role === 'hospital_admin') && (
                      <button
                        type="button"
                        onClick={() => updateStatus(a.id, 'completed')}
                        className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Complete</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => updateStatus(a.id, 'cancelled')}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>{t('common.cancel')}</span>
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {user?.role === 'patient' && (
        <form onSubmit={handleBook} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5 h-fit">
          <h3 className="font-display text-sm font-semibold text-slate-900">Book New Appointment</h3>

          <div className="grid grid-cols-3 gap-2">
            <input
              type="text"
              value={facilityFilter}
              onChange={(e) => setFacilityFilter(e.target.value)}
              placeholder="Filter hospital or clinic..."
              aria-label="Filter hospital or clinic"
              className="col-span-2 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <select
              aria-label="Filter category"
              value={facilityCategoryFilter}
              onChange={(e) => setFacilityCategoryFilter(e.target.value as 'all' | 'hospital' | 'clinic')}
              className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
            >
              <option value="all">All</option>
              <option value="clinic">Clinics</option>
              <option value="hospital">Hospitals</option>
            </select>
          </div>

          <div>
            <label htmlFor="appt-hosp" className="block text-xs font-medium text-slate-700">Hospital / Clinic</label>
            <select
              id="appt-hosp"
              value={hospitalId}
              onChange={(e) => {
                const hid = Number(e.target.value);
                setHospitalId(hid);
                const h = hospitals.find((x) => x.id === hid);
                const dep = h?.departments?.[0]?.id || 1;
                setDepartmentId(dep);
                const firstDoc = doctors.find((d) => d.hospital_id === hid) || doctors[0];
                if (firstDoc) setDoctorId(firstDoc.id);
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              {filteredHospitals.map((h) => (
                <option key={h.id} value={h.id}>
                  [{h.facility_category === 'clinic' ? 'Clinic' : 'Hospital'}] {h.name} ({h.area} · {h.pin_code})
                </option>
              ))}
            </select>
            {currentHospital && (
              <div className="mt-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                <p className="flex items-start gap-1.5">
                  <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-teal-700" />
                  <span>
                    {currentHospital.address} · {currentHospital.zone || currentHospital.city} ({currentHospital.pin_code})
                  </span>
                </p>
                <p className="mt-1 flex items-center gap-1.5 font-mono text-teal-800">
                  <Phone className="h-3 w-3 shrink-0" />
                  <span>{currentHospital.phone}</span>
                </p>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="appt-dept" className="block text-xs font-medium text-slate-700">Department</label>
            <select
              id="appt-dept"
              value={departmentId}
              onChange={(e) => {
                const did = Number(e.target.value);
                setDepartmentId(did);
                const doc = doctors.find((d) => d.hospital_id === hospitalId && d.department_id === did);
                if (doc) setDoctorId(doc.id);
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              {hospitalDepartments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.floor})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="appt-doc" className="block text-xs font-medium text-slate-700">Doctor</label>
            <select
              id="appt-doc"
              value={doctorId}
              onChange={(e) => setDoctorId(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              {(filteredDoctors.length > 0 ? filteredDoctors : doctors).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} — {d.specialty}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="appt-date" className="block text-xs font-medium text-slate-700">Appointment Date</label>
            <input
              id="appt-date"
              type="date"
              required
              value={apptDate}
              onChange={(e) => setApptDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700">Available Slots</span>
            <div className="mt-1.5 grid grid-cols-3 gap-2">
              {slots.map((s) => (
                <button
                  key={s.slot_time}
                  type="button"
                  disabled={!s.available}
                  onClick={() => setSlotTime(s.slot_time)}
                  className={`rounded-lg border px-2 py-2 font-mono text-[11px] font-medium ${
                    !s.available
                      ? 'cursor-not-allowed border-slate-100 bg-slate-100 text-slate-400 line-through'
                      : slotTime === s.slot_time
                        ? 'border-teal-700 bg-teal-700 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-teal-600'
                  }`}
                >
                  {s.slot_time}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="appt-reason" className="block text-xs font-medium text-slate-700">Reason for Consultation</label>
            <input
              id="appt-reason"
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Blood pressure review"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={!slotTime}
            className="w-full rounded-lg bg-teal-700 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            Confirm Appointment Booking
          </button>
        </form>
      )}
    </div>
  );
}
