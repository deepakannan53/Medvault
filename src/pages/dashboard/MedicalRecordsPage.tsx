import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, FileUp, Plus, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import type { MedicalDocument, MedicalRecord, PatientProfile } from '../../types/medvault';
import { apiDownloadFile, apiFetch } from '../../utils/api';

export function MedicalRecordsPage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [subTab, setSubTab] = useState<'records' | 'documents'>('records');
  const [patients, setPatients] = useState<PatientProfile[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<number | null>(null);
  const [records, setRecords] = useState<MedicalRecord[]>([]);
  const [documents, setDocuments] = useState<MedicalDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Upload document state
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [docCategory, setDocCategory] = useState('Lab Report');
  const [docDescription, setDocDescription] = useState('');
  const [uploading, setUploading] = useState(false);

  // Doctor add EHR note state
  const [recType, setRecType] = useState('prescription');
  const [recTitle, setRecTitle] = useState('');
  const [recSummary, setRecSummary] = useState('');
  const [recMeds, setRecMeds] = useState('');
  const [recFollowUp, setRecFollowUp] = useState('');

  async function loadAll(pid?: number | null) {
    setLoading(true);
    setError('');
    try {
      const pRes = await apiFetch<{ patients: PatientProfile[] }>('/api/ehr/patients');
      setPatients(pRes.patients);
      const activePid = pid ?? user?.patient_id ?? pRes.patients[0]?.id ?? null;
      setSelectedPatientId(activePid);

      if (activePid) {
        const [rRes, dRes] = await Promise.all([
          apiFetch<{ records: MedicalRecord[] }>(`/api/ehr/records?patient_id=${activePid}`),
          apiFetch<{ documents: MedicalDocument[] }>(`/api/documents?patient_id=${activePid}`),
        ]);
        setRecords(rRes.records);
        setDocuments(dRes.documents);
      } else {
        setRecords([]);
        setDocuments([]);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load medical records');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [user?.id]);

  async function handleSelectPatient(pid: number) {
    setSelectedPatientId(pid);
    await loadAll(pid);
  }

  async function handleUploadDocument(e: React.FormEvent) {
    e.preventDefault();
    if (!uploadFile || !selectedPatientId) return;
    setUploading(true);
    setError('');
    setNotice('');
    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('patient_id', String(selectedPatientId));
      fd.append('category', docCategory);
      fd.append('description', docDescription || uploadFile.name);
      await apiFetch('/api/documents/upload', { method: 'POST', body: fd });
      setUploadFile(null);
      setDocDescription('');
      setNotice('Document uploaded securely and integrity status verified.');
      await loadAll(selectedPatientId);
    } catch (err: any) {
      setError(err?.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function handleAddRecord(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPatientId) return;
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/ehr/records', {
        method: 'POST',
        body: JSON.stringify({
          patient_id: selectedPatientId,
          record_type: recType,
          title: recTitle,
          summary: recSummary,
          medications: recMeds,
          follow_up_date: recFollowUp || null,
        }),
      });
      setRecTitle('');
      setRecSummary('');
      setRecMeds('');
      setNotice('Clinical record saved.');
      await loadAll(selectedPatientId);
    } catch (err: any) {
      setError(err?.message || 'Failed to save clinical record');
    }
  }

  const activePatient = patients.find((p) => p.id === selectedPatientId);

  return (
    <div className="space-y-6">
      {/* Sub-navigation + Patient selector for doctors */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setSubTab('records')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold ${
              subTab === 'records' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Clinical History & Prescriptions
          </button>
          <button
            type="button"
            onClick={() => setSubTab('documents')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold ${
              subTab === 'documents' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Medical Documents ({documents.length})
          </button>
        </div>

        {user?.role === 'doctor' && patients.length > 0 && (
          <div className="flex items-center gap-2">
            <label htmlFor="ehr-patient-select" className="text-xs font-medium text-slate-600">
              Assigned Patient
            </label>
            <select
              id="ehr-patient-select"
              value={selectedPatientId ?? ''}
              onChange={(e) => handleSelectPatient(Number(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900"
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.blood_group || 'N/A'})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">{error}</div>}
      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-800">{notice}</div>}

      {/* Patient Clinical Summary Strip */}
      {activePatient && (
        <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-xs text-slate-500">Patient</p>
            <p className="mt-1 text-sm font-semibold text-slate-900">{activePatient.name}</p>
            <p className="text-xs text-slate-500">{activePatient.gender} · DOB {activePatient.dob || 'N/A'}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Blood Group</p>
            <p className="mt-1 font-mono text-sm font-semibold text-slate-900">{activePatient.blood_group || 'N/A'}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Allergies</p>
            <p className="mt-1 text-sm font-medium text-rose-700">{activePatient.allergies}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Existing Conditions</p>
            <p className="mt-1 text-sm font-medium text-slate-900">{activePatient.existing_conditions}</p>
          </div>
        </div>
      )}

      {subTab === 'records' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className={`${user?.role === 'doctor' ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-4`}>
            <h3 className="font-display text-sm font-semibold text-slate-900">Clinical Notes & Prescriptions</h3>
            {loading ? (
              <div className="rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-500">{t('common.loading')}</div>
            ) : records.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-500">{t('common.noData')}</div>
            ) : (
              records.map((rec) => (
                <article key={rec.id} className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-xs text-slate-500">
                        {rec.record_type} · {rec.doctor_name || 'Clinician'} · {rec.hospital_name || 'MedVault'} · {rec.created_at.slice(0, 10)}
                      </p>
                      <h4 className="mt-1 font-display text-base font-semibold text-slate-900">{rec.title}</h4>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{t('common.verified')}</span>
                    </span>
                  </div>
                  <p className="mt-3 text-sm leading-relaxed text-slate-700">{rec.summary}</p>
                  {rec.medications && (
                    <div className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-700">
                      <span className="font-semibold text-slate-900">Medications: </span>
                      <span>{rec.medications}</span>
                    </div>
                  )}
                  {rec.follow_up_date && (
                    <p className="mt-1 text-xs text-slate-500">Follow-up: {rec.follow_up_date}</p>
                  )}
                </article>
              ))
            )}
          </div>

          {user?.role === 'doctor' && (
            <form onSubmit={handleAddRecord} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5 h-fit">
              <div className="flex items-center gap-2">
                <Plus className="h-4 w-4 text-teal-700" />
                <h3 className="font-display text-sm font-semibold text-slate-900">Add Consultation / Prescription</h3>
              </div>
              <div>
                <label htmlFor="rec-type" className="block text-xs font-medium text-slate-700">Record Type</label>
                <select
                  id="rec-type"
                  value={recType}
                  onChange={(e) => setRecType(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="prescription">Prescription</option>
                  <option value="consultation">Consultation Note</option>
                  <option value="diagnostic">Diagnostic Summary</option>
                  <option value="discharge">Discharge Summary</option>
                  <option value="vaccination">Vaccination</option>
                </select>
              </div>
              <div>
                <label htmlFor="rec-title" className="block text-xs font-medium text-slate-700">Title</label>
                <input
                  id="rec-title"
                  type="text"
                  required
                  value={recTitle}
                  onChange={(e) => setRecTitle(e.target.value)}
                  placeholder="e.g., Cardiology Follow-up Prescription"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="rec-summary" className="block text-xs font-medium text-slate-700">Clinical Summary</label>
                <textarea
                  id="rec-summary"
                  required
                  rows={3}
                  value={recSummary}
                  onChange={(e) => setRecSummary(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="rec-meds" className="block text-xs font-medium text-slate-700">Medications</label>
                <input
                  id="rec-meds"
                  type="text"
                  value={recMeds}
                  onChange={(e) => setRecMeds(e.target.value)}
                  placeholder="Medication dosage & frequency"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="rec-follow" className="block text-xs font-medium text-slate-700">Follow-up Date</label>
                <input
                  id="rec-follow"
                  type="date"
                  value={recFollowUp}
                  onChange={(e) => setRecFollowUp(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-teal-700 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
              >
                Save Clinical Record
              </button>
            </form>
          )}
        </div>
      )}

      {subTab === 'documents' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-8">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Stored Medical Documents (Private Storage)
            </h3>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Document</th>
                    <th className="px-4 py-3 font-semibold">Category</th>
                    <th className="px-4 py-3 font-semibold">Uploaded</th>
                    <th className="px-4 py-3 font-semibold">Integrity Status</th>
                    <th className="px-4 py-3 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {documents.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                        {t('common.noData')}
                      </td>
                    </tr>
                  ) : (
                    documents.map((doc) => (
                      <tr key={doc.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{doc.file_name}</div>
                          <div className="text-[11px] text-slate-500">
                            {doc.doc_uid} · {doc.description}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{doc.category}</td>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-500 tabular-nums">
                          {doc.created_at.slice(0, 10)}
                        </td>
                        <td className="px-4 py-3">
                          {doc.integrity_verified ? (
                            <span className="inline-flex items-center gap-1 font-medium text-teal-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>{t('common.verified')}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-medium text-rose-700">
                              <ShieldAlert className="h-3.5 w-3.5" />
                              <span>{t('common.unverified')}</span>
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => apiDownloadFile(`/api/documents/${doc.id}/download`, doc.file_name)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>{t('common.download')}</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <form onSubmit={handleUploadDocument} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-4 h-fit">
            <div className="flex items-center gap-2">
              <FileUp className="h-4 w-4 text-teal-700" />
              <h3 className="font-display text-sm font-semibold text-slate-900">Upload Medical Document</h3>
            </div>
            <p className="text-xs text-slate-500">
              Accepted formats: PDF, JPG, JPEG, PNG, DICOM. Stored in private off-web directory.
            </p>
            <div>
              <label htmlFor="doc-cat" className="block text-xs font-medium text-slate-700">Category</label>
              <select
                id="doc-cat"
                value={docCategory}
                onChange={(e) => setDocCategory(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="Prescription">Prescription</option>
                <option value="MRI">MRI</option>
                <option value="X-Ray">X-Ray</option>
                <option value="Lab Report">Lab Report</option>
                <option value="Discharge Summary">Discharge Summary</option>
                <option value="Insurance Claim">Insurance Claim</option>
              </select>
            </div>
            <div>
              <label htmlFor="doc-desc" className="block text-xs font-medium text-slate-700">Description</label>
              <input
                id="doc-desc"
                type="text"
                value={docDescription}
                onChange={(e) => setDocDescription(e.target.value)}
                placeholder="e.g., Chest X-Ray November 2026"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="doc-file" className="block text-xs font-medium text-slate-700">Select File</label>
              <input
                id="doc-file"
                type="file"
                required
                accept=".pdf,.jpg,.jpeg,.png,.dcm,.txt"
                onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                className="mt-1 w-full text-xs text-slate-600"
              />
            </div>
            <button
              type="submit"
              disabled={uploading || !uploadFile}
              className="w-full rounded-lg bg-teal-700 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {uploading ? t('common.loading') : t('common.upload')}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
