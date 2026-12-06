import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, KeyRound, UserPlus } from 'lucide-react';
import { apiDownloadFile, apiFetch } from '../../utils/api';

interface PatientDirItem {
  patient_id: number;
  user_id: number;
  name: string;
  email: string;
  phone: string;
  status: string;
  hospital_code: string;
  hospital_name: string;
  blood_group: string;
  assigned_doctors: string | null;
}

export function BulkImportActivationPage() {
  const [patients, setPatients] = useState<PatientDirItem[]>([]);
  const [doctors, setDoctors] = useState<Array<{ id: number; name: string; specialty: string }>>([]);
  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [importResult, setImportResult] = useState<{
    total: number;
    successful: Array<{ name: string; email: string }>;
    failed: Array<{ row: number; email: string; reason: string }>;
  } | null>(null);
  const [otpPreview, setOtpPreview] = useState<{ email: string; otp: string } | null>(null);
  const [allocPatientId, setAllocPatientId] = useState<number>(1);
  const [allocDoctorId, setAllocDoctorId] = useState<number>(1);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function load() {
    const [pRes, dRes] = await Promise.all([
      apiFetch<{ patients: PatientDirItem[] }>('/api/hospitals/patients-directory'),
      apiFetch<{ doctors: any[] }>('/api/doctors'),
    ]);
    setPatients(pRes.patients);
    setDoctors(dRes.doctors);
    if (pRes.patients[0]) setAllocPatientId(pRes.patients[0].patient_id);
    if (dRes.doctors[0]) setAllocDoctorId(dRes.doctors[0].id);
  }

  useEffect(() => {
    load().catch(() => {});
  }, []);

  async function handleBulkUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!excelFile) return;
    setError('');
    const fd = new FormData();
    fd.append('file', excelFile);
    try {
      const res = await apiFetch<typeof importResult>('/api/hospitals/patients/bulk-import', {
        method: 'POST',
        body: fd,
      });
      setImportResult(res);
      setExcelFile(null);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Bulk import failed');
    }
  }

  async function handleActivate(userId: number) {
    setError('');
    try {
      const res = await apiFetch<{ email: string; demoOtpPreview: string }>(`/api/hospitals/patients/${userId}/activate`, {
        method: 'POST',
      });
      setOtpPreview({ email: res.email, otp: res.demoOtpPreview });
      setNotice(`6-digit OTP issued for ${res.email}`);
    } catch (err: any) {
      setError(err?.message || 'OTP generation failed');
    }
  }

  async function handleAllocate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/allocations', {
        method: 'POST',
        body: JSON.stringify({ patient_id: allocPatientId, doctor_id: allocDoctorId }),
      });
      setNotice('Patient allocated to doctor and chat channel initialized.');
      await load();
    } catch (err: any) {
      setError(err?.message || 'Allocation failed');
    }
  }

  return (
    <div className="space-y-6">
      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">{error}</div>}
      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-800">{notice}</div>}

      {otpPreview && (
        <div className="rounded-xl border border-teal-300 bg-teal-50 p-4 text-xs text-teal-900">
          <p className="font-semibold">Demo OTP Dispatch Preview</p>
          <p className="mt-1">
            Account: <strong>{otpPreview.email}</strong> · 6-Digit Activation OTP:{' '}
            <span className="font-mono text-sm font-bold">{otpPreview.otp}</span> (Patient uses this on the OTP Activate tab to set their password).
          </p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Bulk Excel Import */}
        <form onSubmit={handleBulkUpload} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-teal-700" />
              <h2 className="font-display text-sm font-semibold text-slate-900">Bulk Patient Excel Import</h2>
            </div>
            <button
              type="button"
              onClick={() => apiDownloadFile('/api/hospitals/patients/template', 'medvault_patient_import_template.xlsx')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download Template</span>
            </button>
          </div>
          <p className="text-xs text-slate-500">
            Exact 9 columns: Name, Email, Phone, Date of Birth, Gender, Blood Group, Address, Emergency Contacts, Hospital Code.
          </p>
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            required
            onChange={(e) => setExcelFile(e.target.files?.[0] || null)}
            className="w-full text-xs text-slate-600"
          />
          <button type="submit" disabled={!excelFile} className="w-full rounded-lg bg-teal-700 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
            Upload & Validate Excel
          </button>

          {importResult && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              <p className="font-semibold text-slate-900">
                Processed {importResult.total} rows: {importResult.successful.length} imported (pending_activation), {importResult.failed.length} failed.
              </p>
              {importResult.failed.map((f) => (
                <p key={f.row} className="mt-1 text-rose-700">
                  Row {f.row} ({f.email}): {f.reason}
                </p>
              ))}
            </div>
          )}
        </form>

        {/* Doctor-Patient Allocation */}
        <form onSubmit={handleAllocate} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-teal-700" />
            <h2 className="font-display text-sm font-semibold text-slate-900">Allocate Patient to Doctor</h2>
          </div>
          <div>
            <label htmlFor="alloc-pat" className="block text-xs font-medium text-slate-700">Patient</label>
            <select
              id="alloc-pat"
              value={allocPatientId}
              onChange={(e) => setAllocPatientId(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              {patients.map((p) => (
                <option key={p.patient_id} value={p.patient_id}>
                  {p.name} ({p.email})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="alloc-doc" className="block text-xs font-medium text-slate-700">Doctor</label>
            <select
              id="alloc-doc"
              value={allocDoctorId}
              onChange={(e) => setAllocDoctorId(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} — {d.specialty}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="w-full rounded-lg bg-slate-900 py-2.5 text-xs font-semibold text-white hover:bg-slate-800">
            Assign Care Team
          </button>
        </form>
      </div>

      {/* Patient Directory & OTP Activation */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h3 className="font-display text-sm font-semibold text-slate-900">Patient Activation & Allocation Directory</h3>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-3 font-semibold">Name & Email</th>
              <th className="px-4 py-3 font-semibold">Hospital</th>
              <th className="px-4 py-3 font-semibold">Assigned Doctors</th>
              <th className="px-4 py-3 font-semibold">Account Status</th>
              <th className="px-4 py-3 text-right font-semibold">Activation</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {patients.map((p) => (
              <tr key={p.patient_id}>
                <td className="px-4 py-3">
                  <div className="font-semibold text-slate-900">{p.name}</div>
                  <div className="text-[11px] text-slate-500">{p.email}</div>
                </td>
                <td className="px-4 py-3 text-slate-700">{p.hospital_code || 'N/A'}</td>
                <td className="px-4 py-3 text-slate-700">{p.assigned_doctors || 'Unassigned'}</td>
                <td className="px-4 py-3 font-semibold capitalize">
                  <span className={p.status === 'active' ? 'text-teal-700' : 'text-amber-700'}>
                    {p.status.replace('_', ' ')}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  {p.status === 'pending_activation' ? (
                    <button
                      type="button"
                      onClick={() => handleActivate(p.user_id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>Activate (Send OTP)</span>
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-400">Active</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
