import { GoogleGenAI, Type } from '@google/genai';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import * as XLSX from 'xlsx';
import {
  buildBlockchainAuditDataset,
  computeSha256,
  verifyBlockchain,
  type BlockchainOperationRow,
  type BlockchainTransactionRow,
} from '../core/blockchain';
import { evaluateAccess, ROLE_PERMISSIONS } from '../core/rbac';
import {
  appendLedgerTransaction,
  backupDatabase,
  createNotification,
  db,
  writeAuditLog,
} from '../db/database';
import { authenticateOptional, enforcePermission, requireAuth, type AuthenticatedRequest } from '../middleware/auth';
import type { BlockchainBlockItem, LanguageCode, UserRole } from '../../src/types/medvault';

export const governanceRouter = Router();

// --- INSURANCE ---
governanceRouter.get('/insurance/providers', requireAuth, (_req, res) => {
  res.json({ providers: db.prepare('SELECT * FROM insurance_providers').all() });
});

governanceRouter.get('/insurance/policies', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  let query = `
    SELECT ip.*, prov.name as provider_name, prov.support_phone, u.name as patient_name
    FROM insurance_policies ip
    JOIN insurance_providers prov ON prov.id = ip.provider_id
    JOIN patients p ON p.id = ip.patient_id
    JOIN users u ON u.id = p.user_id
  `;
  const params: any[] = [];
  if (actor.role === 'patient' && actor.patientId) {
    query += ' WHERE ip.patient_id = ?';
    params.push(actor.patientId);
  }
  res.json({ policies: db.prepare(query).all(...params) });
});

governanceRouter.post('/insurance/policies', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const { provider_id, policy_number, plan_name, coverage_amount, valid_until } = req.body || {};
  const pid = actor.patientId || Number(req.body?.patient_id);
  if (!pid || !provider_id || !policy_number || !plan_name) {
    res.status(400).json({ error: 'provider_id, policy_number, and plan_name are required' });
    return;
  }
  try {
    const r = db
      .prepare(`
      INSERT INTO insurance_policies (patient_id, provider_id, policy_number, plan_name, coverage_amount, valid_until, status)
      VALUES (?, ?, ?, ?, ?, ?, 'active')
    `)
      .run(pid, Number(provider_id), String(policy_number).trim(), String(plan_name).trim(), Number(coverage_amount || 300000), String(valid_until || '2027-12-31'));
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Policy number already exists' });
  }
});

governanceRouter.get('/insurance/claims', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  let query = `
    SELECT ic.*, u.name as patient_name, ip.policy_number, prov.name as provider_name, h.name as hospital_name
    FROM insurance_claims ic
    JOIN patients p ON p.id = ic.patient_id
    JOIN users u ON u.id = p.user_id
    JOIN insurance_policies ip ON ip.id = ic.policy_id
    JOIN insurance_providers prov ON prov.id = ip.provider_id
    JOIN hospitals h ON h.id = ic.hospital_id
  `;
  const params: any[] = [];
  if (actor.role === 'patient' && actor.patientId) {
    query += ' WHERE ic.patient_id = ?';
    params.push(actor.patientId);
  }
  query += ' ORDER BY ic.created_at DESC';
  res.json({ claims: db.prepare(query).all(...params) });
});

governanceRouter.post('/insurance/claims', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const pid = actor.patientId || Number(req.body?.patient_id);
  const { policy_id, hospital_id, diagnosis_summary, claim_amount } = req.body || {};
  if (!pid || !policy_id || !hospital_id || !diagnosis_summary || !claim_amount) {
    res.status(400).json({ error: 'policy_id, hospital_id, diagnosis_summary, and claim_amount are required' });
    return;
  }
  const now = new Date().toISOString();
  const uid = `CLM-MV-${Date.now().toString(36).toUpperCase()}`;
  const officer = db.prepare("SELECT id FROM users WHERE role = 'insurance_personnel' LIMIT 1").get() as { id: number } | undefined;

  const r = db
    .prepare(`
    INSERT INTO insurance_claims (claim_uid, patient_id, policy_id, hospital_id, diagnosis_summary, claim_amount, status, reviewer_notes, assigned_officer_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'submitted', 'Submitted by patient', ?, ?)
  `)
    .run(uid, pid, Number(policy_id), Number(hospital_id), String(diagnosis_summary), Number(claim_amount), officer?.id ?? null, now);

  writeAuditLog({
    actorId: actor.userId,
    actorName: actor.name,
    actorRole: actor.role,
    patientId: pid,
    hospitalId: Number(hospital_id),
    action: 'INSURANCE_CLAIM_SUBMITTED',
    resourceType: 'insurance_claim',
    resourceId: uid,
    details: `Amount INR ${claim_amount}`,
  });

  if (officer) {
    createNotification({
      userId: officer.id,
      title: 'New Insurance Claim Submitted',
      message: `${uid}: INR ${claim_amount} (${diagnosis_summary.slice(0, 60)})`,
      category: 'insurance',
      targetTab: 'insurance',
    });
  }

  res.status(201).json({ id: Number(r.lastInsertRowid), claim_uid: uid });
});

governanceRouter.patch('/insurance/claims/:id', requireAuth, enforcePermission('insurance:manage'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const { status, reviewer_notes } = req.body || {};
  const claim = db.prepare('SELECT * FROM insurance_claims WHERE id = ?').get(id) as any;
  if (!claim) {
    res.status(404).json({ error: 'Claim not found' });
    return;
  }
  db.prepare('UPDATE insurance_claims SET status = ?, reviewer_notes = ? WHERE id = ?').run(
    String(status || claim.status),
    String(reviewer_notes ?? claim.reviewer_notes),
    id
  );
  const pat = db.prepare('SELECT user_id FROM patients WHERE id = ?').get(claim.patient_id) as { user_id: number };
  if (pat) {
    createNotification({
      userId: pat.user_id,
      title: `Claim ${claim.claim_uid} Updated`,
      message: `Status changed to ${status}`,
      category: 'insurance',
      targetTab: 'insurance',
    });
  }
  writeAuditLog({
    actorId: req.actor!.userId,
    actorName: req.actor!.name,
    actorRole: req.actor!.role,
    patientId: claim.patient_id,
    action: 'INSURANCE_CLAIM_UPDATED',
    resourceType: 'insurance_claim',
    resourceId: claim.claim_uid,
    details: `Updated status to ${status}`,
  });
  res.json({ ok: true });
});

// --- GRIEVANCES ---
governanceRouter.get('/grievances', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  let query = `
    SELECT g.*, u_pat.name as patient_name, u_adm.name as assigned_admin_name
    FROM grievances g
    JOIN patients p ON p.id = g.patient_id
    JOIN users u_pat ON u_pat.id = p.user_id
    LEFT JOIN users u_adm ON u_adm.id = g.assigned_admin_id
  `;
  const params: any[] = [];
  if (actor.role === 'patient' && actor.patientId) {
    query += ' WHERE g.patient_id = ?';
    params.push(actor.patientId);
  }
  query += ' ORDER BY g.created_at DESC';
  res.json({ grievances: db.prepare(query).all(...params) });
});

governanceRouter.post('/grievances', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const pid = actor.patientId || Number(req.body?.patient_id);
  const { category, description } = req.body || {};
  if (!pid || !category || !description) {
    res.status(400).json({ error: 'category and description are required' });
    return;
  }
  const admin = db.prepare("SELECT id FROM users WHERE role = 'hospital_admin' LIMIT 1").get() as { id: number } | undefined;
  const uid = `GRV-MV-${Date.now().toString(36).toUpperCase()}`;
  const now = new Date().toISOString();
  const r = db
    .prepare(`
    INSERT INTO grievances (grievance_uid, patient_id, category, description, assigned_admin_id, status, resolution_notes, created_at)
    VALUES (?, ?, ?, ?, ?, 'open', '', ?)
  `)
    .run(uid, pid, String(category), String(description), admin?.id ?? null, now);

  writeAuditLog({
    actorId: actor.userId,
    actorName: actor.name,
    actorRole: actor.role,
    patientId: pid,
    action: 'GRIEVANCE_SUBMITTED',
    resourceType: 'grievance',
    resourceId: uid,
    details: `${category}: ${String(description).slice(0, 80)}`,
  });
  res.status(201).json({ id: Number(r.lastInsertRowid), grievance_uid: uid });
});

governanceRouter.patch('/grievances/:id', requireAuth, enforcePermission('grievance:resolve'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const { status, resolution_notes } = req.body || {};
  const g = db.prepare('SELECT * FROM grievances WHERE id = ?').get(id) as any;
  if (!g) {
    res.status(404).json({ error: 'Grievance not found' });
    return;
  }
  const closedAt = status === 'resolved' || status === 'closed' ? new Date().toISOString() : g.closed_at;
  db.prepare('UPDATE grievances SET status = ?, resolution_notes = ?, closed_at = ? WHERE id = ?').run(
    String(status || g.status),
    String(resolution_notes ?? g.resolution_notes),
    closedAt,
    id
  );
  const pat = db.prepare('SELECT user_id FROM patients WHERE id = ?').get(g.patient_id) as { user_id: number };
  if (pat) {
    createNotification({
      userId: pat.user_id,
      title: `Grievance ${g.grievance_uid} Updated`,
      message: `Status: ${status}. ${resolution_notes || ''}`,
      category: 'grievance',
      targetTab: 'grievances',
    });
  }
  writeAuditLog({
    actorId: req.actor!.userId,
    actorName: req.actor!.name,
    actorRole: req.actor!.role,
    patientId: g.patient_id,
    action: 'GRIEVANCE_UPDATED',
    resourceType: 'grievance',
    resourceId: g.grievance_uid,
    details: `Status set to ${status}`,
  });
  res.json({ ok: true });
});

// --- FAMILY ACCESS & GRANULAR CONSENT ---
governanceRouter.get('/family-consent', requireAuth, (req: AuthenticatedRequest, res) => {
  const pid = req.actor!.patientId || Number(req.query.patient_id);
  if (!pid) {
    res.status(400).json({ error: 'patient_id required' });
    return;
  }
  const members = db.prepare('SELECT * FROM family_members WHERE patient_id = ? ORDER BY id DESC').all(pid);
  const consents = db.prepare('SELECT * FROM consent_records WHERE patient_id = ? ORDER BY id DESC').all(pid);
  res.json({ members, consents });
});

governanceRouter.post('/family-consent', requireAuth, enforcePermission('family_consent:manage'), (req: AuthenticatedRequest, res) => {
  const pid = req.actor!.patientId;
  const { member_name, relation, email, phone, can_view_appointments, can_view_prescriptions, can_view_diagnostics, can_emergency_access, duration_days } =
    req.body || {};
  if (!pid || !member_name || !relation || !email) {
    res.status(400).json({ error: 'member_name, relation, and email are required' });
    return;
  }
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + Number(duration_days || 90) * 86400000).toISOString();

  const r = db
    .prepare(`
    INSERT INTO family_members (patient_id, member_name, relation, email, phone, identity_verified, can_view_appointments, can_view_prescriptions, can_view_diagnostics, can_emergency_access, expires_at, status, created_at)
    VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, 'active', ?)
  `)
    .run(
      pid,
      String(member_name),
      String(relation),
      String(email),
      String(phone || ''),
      can_view_appointments ? 1 : 0,
      can_view_prescriptions ? 1 : 0,
      can_view_diagnostics ? 1 : 0,
      can_emergency_access ? 1 : 0,
      expiresAt,
      now
    );

  const famId = Number(r.lastInsertRowid);
  const scopes = [
    can_view_appointments ? 'appointments' : null,
    can_view_prescriptions ? 'prescriptions' : null,
    can_view_diagnostics ? 'diagnostics' : null,
    can_emergency_access ? 'emergency_min' : null,
  ]
    .filter(Boolean)
    .join(',');

  db.prepare(`
    INSERT INTO consent_records (patient_id, grantee_type, grantee_id, purpose, scope, status, granted_at, expires_at)
    VALUES (?, 'family_member', ?, ?, ?, 'active', ?, ?)
  `).run(pid, famId, `${relation} Caregiver Access (${member_name})`, scopes || 'none', now, expiresAt);

  appendLedgerTransaction({
    txType: 'CONSENT_GRANT',
    recordId: `FAM-${famId}`,
    documentHash: computeSha256(`${pid}:${famId}:${scopes}:${now}`),
    actorRef: `user:${req.actor!.userId}`,
    metadata: { scope: scopes, expires_at: expiresAt },
  });

  writeAuditLog({
    actorId: req.actor!.userId,
    actorName: req.actor!.name,
    actorRole: req.actor!.role,
    patientId: pid,
    action: 'FAMILY_CONSENT_GRANTED',
    resourceType: 'family_consent',
    resourceId: `FAM-${famId}`,
    details: `Granted [${scopes}] to ${member_name} (${relation}) until ${expiresAt.slice(0, 10)}`,
  });

  res.status(201).json({ id: famId });
});

governanceRouter.post('/family-consent/:id/revoke', requireAuth, enforcePermission('family_consent:manage'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const pid = req.actor!.patientId!;
  db.prepare("UPDATE family_members SET status = 'revoked' WHERE id = ? AND patient_id = ?").run(id, pid);
  db.prepare("UPDATE consent_records SET status = 'revoked' WHERE grantee_type = 'family_member' AND grantee_id = ? AND patient_id = ?").run(id, pid);

  writeAuditLog({
    actorId: req.actor!.userId,
    actorName: req.actor!.name,
    actorRole: req.actor!.role,
    patientId: pid,
    action: 'FAMILY_CONSENT_REVOKED',
    resourceType: 'family_consent',
    resourceId: `FAM-${id}`,
    details: 'Revoked family caregiver access',
  });
  res.json({ ok: true });
});

// --- EMERGENCY SOS & BREAK-GLASS ACCESS ---
governanceRouter.get('/emergency/list', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  let query = `
    SELECT ea.*, u_caller.name as caller_name, u_pat.name as patient_name
    FROM emergency_access ea
    JOIN users u_caller ON u_caller.id = ea.caller_id
    JOIN patients p ON p.id = ea.patient_id
    JOIN users u_pat ON u_pat.id = p.user_id
  `;
  const params: any[] = [];
  if (actor.role === 'emergency_caller') {
    query += ' WHERE ea.caller_id = ?';
    params.push(actor.userId);
  } else if (actor.role === 'patient' && actor.patientId) {
    query += ' WHERE ea.patient_id = ?';
    params.push(actor.patientId);
  }
  query += ' ORDER BY ea.granted_at DESC';
  res.json({ records: db.prepare(query).all(...params) });
});

// Patient SOS trigger
governanceRouter.post('/emergency/sos', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  if (!actor.patientId) {
    res.status(400).json({ error: 'Only patient accounts can trigger personal SOS' });
    return;
  }
  const { emergency_type, notes } = req.body || {};
  const now = new Date().toISOString();
  const uid = `SOS-${Date.now().toString(36).toUpperCase()}`;
  const pat = db.prepare('SELECT emergency_contact, hospital_id FROM patients WHERE id = ?').get(actor.patientId) as any;

  writeAuditLog({
    actorId: actor.userId,
    actorName: actor.name,
    actorRole: actor.role,
    patientId: actor.patientId,
    hospitalId: pat?.hospital_id ?? null,
    action: 'EMERGENCY_SOS_TRIGGERED',
    resourceType: 'emergency_sos',
    resourceId: uid,
    status: 'warning',
    details: `${emergency_type || 'Medical SOS'}: ${notes || 'Immediate assistance requested'}. Contact notified: ${pat?.emergency_contact}`,
  });

  // Notify emergency caller desk & hospital admin
  const responders = db.prepare("SELECT id FROM users WHERE role IN ('emergency_caller', 'hospital_admin')").all() as Array<{ id: number }>;
  for (const r of responders) {
    createNotification({
      userId: r.id,
      title: `SOS Alert: ${actor.name}`,
      message: `${emergency_type || 'Medical Emergency'} — ${notes || 'Immediate help needed'}`,
      category: 'emergency',
      targetTab: 'emergency',
    });
  }

  res.status(201).json({ ok: true, sos_uid: uid, notified_contact: pat?.emergency_contact });
});

// Emergency/AR Caller Break-Glass Request -> returns ONLY minimum-necessary emergency fields
governanceRouter.post('/emergency/break-glass', requireAuth, enforcePermission('emergency:break_glass'), (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const { patient_email, patient_id, emergency_type, justification, duration_minutes } = req.body || {};
  if (!justification || String(justification).trim().length < 8) {
    res.status(400).json({ error: 'Detailed emergency justification (min 8 chars) is mandatory for break-glass access' });
    return;
  }

  let patRow: any;
  if (patient_id) {
    patRow = db
      .prepare('SELECT p.*, u.name, u.email, u.phone FROM patients p JOIN users u ON u.id = p.user_id WHERE p.id = ?')
      .get(Number(patient_id));
  } else if (patient_email) {
    patRow = db
      .prepare('SELECT p.*, u.name, u.email, u.phone FROM patients p JOIN users u ON u.id = p.user_id WHERE LOWER(u.email) = ?')
      .get(String(patient_email).trim().toLowerCase());
  }

  if (!patRow) {
    res.status(404).json({ error: 'Patient not found by ID or Email' });
    return;
  }

  const mins = Math.min(60, Math.max(5, Number(duration_minutes || 30)));
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + mins * 60 * 1000).toISOString();
  const uid = `EMRG-${Date.now().toString(36).toUpperCase()}`;

  const decision = evaluateAccess(actor, {
    action: 'ehr:read_emergency_min',
    targetPatientId: patRow.id,
    hasActiveEmergencyBreakGlass: true,
    emergencyExpiresAt: expiresAt,
    nowIso: now,
  });

  if (!decision.allowed) {
    res.status(403).json({ error: decision.reason });
    return;
  }

  db.prepare(`
    INSERT INTO emergency_access (request_uid, caller_id, patient_id, justification, emergency_type, status, granted_at, expires_at)
    VALUES (?, ?, ?, ?, ?, 'active', ?, ?)
  `).run(uid, actor.userId, patRow.id, String(justification).trim(), String(emergency_type || 'Trauma / Acute Care'), now, expiresAt);

  writeAuditLog({
    actorId: actor.userId,
    actorName: actor.name,
    actorRole: actor.role,
    patientId: patRow.id,
    hospitalId: patRow.hospital_id,
    action: 'EMERGENCY_BREAK_GLASS',
    resourceType: 'emergency_access',
    resourceId: uid,
    status: 'warning',
    details: `Break-glass (${mins}m): ${justification}`,
  });

  // Notify patient & admins for post-access review
  createNotification({
    userId: patRow.user_id,
    title: 'Emergency Break-Glass Access Logged',
    message: `${actor.name} accessed minimum emergency profile (${emergency_type || 'Emergency'}). Valid ${mins} mins.`,
    category: 'emergency',
    targetTab: 'emergency',
  });

  const admins = db.prepare("SELECT id FROM users WHERE role IN ('super_admin', 'hospital_admin')").all() as Array<{ id: number }>;
  for (const a of admins) {
    createNotification({
      userId: a.id,
      title: 'Post-Access Emergency Review Required',
      message: `${uid}: ${actor.name} accessed emergency info for ${patRow.name}`,
      category: 'emergency',
      targetTab: 'emergency',
    });
  }

  // Strictly minimum-necessary fields ONLY (no full EHR history, no documents, no blockchain hashes)
  res.status(201).json({
    request_uid: uid,
    expires_at: expiresAt,
    minimum_emergency_profile: {
      patient_id: patRow.id,
      name: patRow.name,
      blood_group: patRow.blood_group,
      allergies: patRow.allergies,
      existing_conditions: patRow.existing_conditions,
      emergency_contact: patRow.emergency_contact,
      phone: patRow.phone,
    },
  });
});

governanceRouter.post('/emergency/:id/review', requireAuth, enforcePermission('emergency:review'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const { review_notes } = req.body || {};
  db.prepare("UPDATE emergency_access SET status = 'reviewed', reviewed_by = ?, review_notes = ? WHERE id = ?").run(
    req.actor!.userId,
    String(review_notes || 'Reviewed and verified by administrator'),
    id
  );
  writeAuditLog({
    actorId: req.actor!.userId,
    actorName: req.actor!.name,
    actorRole: req.actor!.role,
    action: 'EMERGENCY_ACCESS_REVIEWED',
    resourceType: 'emergency_access',
    resourceId: String(id),
    details: String(review_notes || 'Post-access audit review completed'),
  });
  res.json({ ok: true });
});

// --- AUDIT REPORTS (General + Individual Patient, CSV/Excel Export) ---
governanceRouter.get('/audit/general', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  if (actor.role !== 'super_admin' && actor.role !== 'hospital_admin') {
    res.status(403).json({ error: 'Only administrators can view general audit logs' });
    return;
  }

  const { role, action, status, hospital_id, patient_id, date_from, date_to, q } = req.query;
  let query = `
    SELECT al.*, u_pat.name as patient_name
    FROM audit_logs al
    LEFT JOIN patients p ON p.id = al.patient_id
    LEFT JOIN users u_pat ON u_pat.id = p.user_id
    WHERE 1=1
  `;
  const params: any[] = [];

  if (actor.role === 'hospital_admin' && actor.hospitalId) {
    query += ' AND (al.hospital_id = ? OR al.hospital_id IS NULL)';
    params.push(actor.hospitalId);
  }
  if (hospital_id) {
    query += ' AND al.hospital_id = ?';
    params.push(Number(hospital_id));
  }
  if (patient_id) {
    query += ' AND al.patient_id = ?';
    params.push(Number(patient_id));
  }
  if (role) {
    query += ' AND al.actor_role = ?';
    params.push(String(role));
  }
  if (action) {
    query += ' AND al.action LIKE ?';
    params.push(`%${String(action)}%`);
  }
  if (status) {
    query += ' AND al.status = ?';
    params.push(String(status));
  }
  if (date_from) {
    query += ' AND al.created_at >= ?';
    params.push(String(date_from));
  }
  if (date_to) {
    query += ' AND al.created_at <= ?';
    params.push(`${String(date_to)}T23:59:59.999Z`);
  }
  if (q) {
    query += ' AND (al.actor_name LIKE ? OR al.details LIKE ? OR al.action LIKE ?)';
    const like = `%${String(q)}%`;
    params.push(like, like, like);
  }

  query += ' ORDER BY al.id DESC LIMIT 250';
  const logs = db.prepare(query).all(...params);
  res.json({ logs });
});

governanceRouter.get('/audit/general/export', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  if (actor.role !== 'super_admin' && actor.role !== 'hospital_admin') {
    res.status(403).json({ error: 'Only administrators can export general audit reports' });
    return;
  }

  const format = String(req.query.format || 'xlsx').toLowerCase();
  const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 500').all() as any[];

  writeAuditLog({
    actorId: actor.userId,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'AUDIT_REPORT_EXPORTED',
    resourceType: 'audit_logs',
    resourceId: `general:${format}`,
    details: `Exported ${logs.length} audit rows as ${format.toUpperCase()}`,
  });

  if (format === 'csv') {
    const ws = XLSX.utils.json_to_sheet(logs);
    const csv = XLSX.utils.sheet_to_csv(ws);
    res.setHeader('Content-Disposition', 'attachment; filename="medvault_general_audit.csv"');
    res.setHeader('Content-Type', 'text/csv');
    res.send(csv);
    return;
  }

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(logs);
  XLSX.utils.book_append_sheet(wb, ws, 'GeneralAudit');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', 'attachment; filename="medvault_general_audit.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

governanceRouter.get('/audit/patient/:patientId', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const pid = Number(req.params.patientId);

  if (actor.role !== 'super_admin' && actor.role !== 'hospital_admin') {
    res.status(403).json({ error: 'Only administrators can inspect patient audit reports' });
    return;
  }

  const logs = db
    .prepare('SELECT * FROM audit_logs WHERE patient_id = ? ORDER BY id DESC LIMIT 200')
    .all(pid);
  res.json({ logs });
});

governanceRouter.get('/audit/patient/:patientId/export', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const pid = Number(req.params.patientId);
  if (actor.role !== 'super_admin' && actor.role !== 'hospital_admin') {
    res.status(403).json({ error: 'Only administrators can generate or download patient audit reports' });
    return;
  }

  const logs = db.prepare('SELECT * FROM audit_logs WHERE patient_id = ? ORDER BY id DESC').all(pid) as any[];

  // Audit report downloads must themselves be audited
  writeAuditLog({
    actorId: actor.userId,
    actorName: actor.name,
    actorRole: actor.role,
    patientId: pid,
    action: 'PATIENT_AUDIT_EXPORTED',
    resourceType: 'audit_logs',
    resourceId: `patient:${pid}`,
    details: `Admin downloaded patient audit report (${logs.length} events)`,
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(logs);
  XLSX.utils.book_append_sheet(wb, ws, 'PatientAudit');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', `attachment; filename="medvault_patient_${pid}_audit.xlsx"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

// --- BLOCKCHAIN AUDIT REPORT (ALL ADMINS: Super Admin & Hospital Admin) ---
function queryBlockchainAuditReport(filters: { txType?: string; status?: string; q?: string }) {
  const blocks = db.prepare('SELECT * FROM blockchain_blocks ORDER BY block_index ASC').all() as BlockchainBlockItem[];
  const transactions = db
    .prepare('SELECT * FROM blockchain_transactions ORDER BY block_index ASC')
    .all() as BlockchainTransactionRow[];
  const operations = db
    .prepare(`
      SELECT id, created_at, actor_name, actor_role, action, resource_type, resource_id, status, details
      FROM audit_logs
      WHERE resource_type = 'blockchain'
         OR action LIKE '%BLOCKCHAIN%'
         OR action LIKE '%INTEGRITY%'
         OR action IN ('EHR_CREATED', 'DOCUMENT_UPLOAD', 'DOCUMENT_ACCESS_GRANTED', 'FAMILY_CONSENT_GRANTED')
      ORDER BY id DESC
      LIMIT 1000
    `)
    .all() as BlockchainOperationRow[];

  const userRows = db.prepare('SELECT id, name, role FROM users').all() as Array<{ id: number; name: string; role: string }>;
  const actorLabels: Record<string, string> = {
    'system:init': 'MedVault System Genesis',
    'system:seed': 'MedVault System Seed',
  };
  for (const u of userRows) {
    actorLabels[`user:${u.id}`] = `${u.name} (${u.role})`;
  }

  const dataset = buildBlockchainAuditDataset({
    blocks,
    transactions,
    operations,
    actorLabels,
  });

  const qLower = (filters.q || '').trim().toLowerCase();
  const txFilter = (filters.txType || '').trim();
  const statusFilter = (filters.status || '').trim().toLowerCase();

  const filteredBlocks = dataset.createdBlocks.filter((b) => {
    if (txFilter && b.tx_type !== txFilter) return false;
    if (statusFilter && b.integrity_status.toLowerCase() !== statusFilter && statusFilter !== 'success') return false;
    if (qLower) {
      const hay = `${b.tx_uid} ${b.tx_type} ${b.record_id} ${b.actor_name} ${b.document_hash} ${b.current_hash} ${b.metadata}`.toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  });

  const filteredOps = dataset.operations.filter((op) => {
    if (txFilter && op.action !== txFilter) return false;
    if (statusFilter && op.status.toLowerCase() !== statusFilter) return false;
    if (qLower) {
      const hay = `${op.action} ${op.resource_type} ${op.resource_id} ${op.actor_name} ${op.details} ${op.blockchain_hash}`.toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  });

  const filteredTimeline = dataset.combinedTimeline.filter((item) => {
    if (txFilter && item.operation !== txFilter) return false;
    if (statusFilter && item.status.toLowerCase() !== statusFilter) return false;
    if (qLower) {
      const hay = `${item.entry_category} ${item.tx_uid} ${item.operation} ${item.record_id} ${item.actor} ${item.hash_ref} ${item.details}`.toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  });

  return {
    verification: dataset.verification,
    summary: {
      totalBlocks: dataset.createdBlocks.length,
      totalTransactions: transactions.length,
      totalOperations: dataset.operations.length,
      valid: dataset.verification.valid,
      latestBlockHash: dataset.createdBlocks[0]?.current_hash || '',
    },
    blocks: filteredBlocks,
    operations: filteredOps,
    timeline: filteredTimeline,
  };
}

governanceRouter.get('/audit/blockchain', requireAuth, enforcePermission('audit:blockchain'), (req: AuthenticatedRequest, res) => {
  const report = queryBlockchainAuditReport({
    txType: req.query.tx_type ? String(req.query.tx_type) : undefined,
    status: req.query.status ? String(req.query.status) : undefined,
    q: req.query.q ? String(req.query.q) : undefined,
  });
  res.json(report);
});

governanceRouter.get(
  '/audit/blockchain/export',
  requireAuth,
  enforcePermission('audit:blockchain'),
  (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const format = String(req.query.format || 'xlsx').toLowerCase() === 'csv' ? 'csv' : 'xlsx';
    const report = queryBlockchainAuditReport({
      txType: req.query.tx_type ? String(req.query.tx_type) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
      q: req.query.q ? String(req.query.q) : undefined,
    });

    writeAuditLog({
      actorId: actor.userId,
      actorName: actor.name,
      actorRole: actor.role,
      hospitalId: actor.hospitalId ?? null,
      action: 'BLOCKCHAIN_AUDIT_EXPORTED',
      resourceType: 'blockchain',
      resourceId: `blockchain:${format}`,
      details: `Exported blockchain audit report (${report.blocks.length} blocks created, ${report.operations.length} operations) as ${format.toUpperCase()}`,
    });

    if (format === 'csv') {
      const ws = XLSX.utils.json_to_sheet(report.timeline);
      const csv = XLSX.utils.sheet_to_csv(ws);
      res.setHeader('Content-Disposition', 'attachment; filename="medvault_blockchain_audit.csv"');
      res.setHeader('Content-Type', 'text/csv');
      res.send(csv);
      return;
    }

    const wb = XLSX.utils.book_new();
    const summaryRows = [
      {
        generated_at: new Date().toISOString(),
        exported_by: `${actor.name} (${actor.role})`,
        total_blocks_created: report.summary.totalBlocks,
        total_anchored_transactions: report.summary.totalTransactions,
        total_operations_logged: report.summary.totalOperations,
        chain_integrity: report.verification.valid ? 'VERIFIED_INTACT' : `BROKEN_AT_BLOCK_${report.verification.brokenAtBlock}`,
        verified_blocks: report.verification.verifiedBlocks,
        verification_errors: report.verification.errors.join('; ') || 'None',
      },
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Summary');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(report.blocks), 'BlockchainCreated');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(report.operations), 'BlockchainOperations');

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Disposition', 'attachment; filename="medvault_blockchain_audit.xlsx"');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buf);
  }
);

// --- BLOCKCHAIN LEDGER & SETTINGS (STRICTLY SUPER ADMIN ONLY!) ---
governanceRouter.get(
  '/blockchain/ledger',
  requireAuth,
  enforcePermission('blockchain:view_hashes'),
  (_req: AuthenticatedRequest, res) => {
    const blocks = db.prepare('SELECT * FROM blockchain_blocks ORDER BY block_index DESC').all() as BlockchainBlockItem[];
    const txCount = (db.prepare('SELECT COUNT(*) as c FROM blockchain_transactions').get() as { c: number }).c;
    const verification = verifyBlockchain(blocks);
    const failedAudits = db
      .prepare("SELECT COUNT(*) as c FROM audit_logs WHERE status = 'warning' AND action LIKE '%INTEGRITY%'")
      .get() as { c: number };

    const settingsRows = db.prepare("SELECT key, value FROM system_settings WHERE key LIKE 'blockchain_%'").all() as Array<{
      key: string;
      value: string;
    }>;
    const settings: Record<string, string> = {};
    for (const s of settingsRows) settings[s.key] = s.value;

    res.json({
      totalBlocks: blocks.length,
      latestBlock: blocks[0] ?? null,
      transactionCount: txCount,
      verification,
      failedVerificationAttempts: failedAudits.c,
      settings,
      blocks,
    });
  }
);

governanceRouter.post(
  '/blockchain/verify',
  requireAuth,
  enforcePermission('blockchain:view_hashes'),
  (req: AuthenticatedRequest, res) => {
    const blocks = db.prepare('SELECT * FROM blockchain_blocks ORDER BY block_index ASC').all() as BlockchainBlockItem[];
    const result = verifyBlockchain(blocks);

    writeAuditLog({
      actorId: req.actor!.userId,
      actorName: req.actor!.name,
      actorRole: req.actor!.role,
      action: 'BLOCKCHAIN_CHAIN_VERIFIED',
      resourceType: 'blockchain',
      resourceId: `blocks:${blocks.length}`,
      status: result.valid ? 'success' : 'warning',
      details: result.valid ? 'All blocks verified via SHA-256 chain check' : result.errors.join('; '),
    });

    res.json({ verification: result });
  }
);

governanceRouter.put(
  '/blockchain/settings',
  requireAuth,
  enforcePermission('blockchain:manage_settings'),
  (req: AuthenticatedRequest, res) => {
    const { blockchain_mode, blockchain_channel, blockchain_chaincode } = req.body || {};
    const now = new Date().toISOString();
    const entries: Array<[string, string]> = [
      ['blockchain_mode', String(blockchain_mode || 'local_sha256_fabric_sim')],
      ['blockchain_channel', String(blockchain_channel || 'medvault-ehr-channel')],
      ['blockchain_chaincode', String(blockchain_chaincode || 'medvault_integrity_v1')],
    ];
    for (const [k, v] of entries) {
      db.prepare('INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)').run(k, v, now);
    }

    writeAuditLog({
      actorId: req.actor!.userId,
      actorName: req.actor!.name,
      actorRole: req.actor!.role,
      action: 'BLOCKCHAIN_SETTINGS_UPDATED',
      resourceType: 'blockchain',
      resourceId: 'settings',
      details: `Mode: ${blockchain_mode}, Channel: ${blockchain_channel}`,
    });

    res.json({ ok: true });
  }
);

// Super Admin Tamper Simulation & Restore for verification demo
governanceRouter.post(
  '/blockchain/simulate-tamper',
  requireAuth,
  enforcePermission('blockchain:manage_settings'),
  (req: AuthenticatedRequest, res) => {
    const latest = db.prepare('SELECT * FROM blockchain_blocks ORDER BY block_index DESC LIMIT 1').get() as BlockchainBlockItem | undefined;
    if (!latest || latest.block_index === 0) {
      res.status(400).json({ error: 'Need at least 1 non-genesis block to test tamper detection' });
      return;
    }
    db.prepare('UPDATE blockchain_blocks SET document_hash = ? WHERE block_index = ?').run(
      computeSha256('SIMULATED-TAMPER-' + Date.now()),
      latest.block_index
    );
    const blocks = db.prepare('SELECT * FROM blockchain_blocks ORDER BY block_index ASC').all() as BlockchainBlockItem[];
    const result = verifyBlockchain(blocks);

    writeAuditLog({
      actorId: req.actor!.userId,
      actorName: req.actor!.name,
      actorRole: req.actor!.role,
      action: 'BLOCKCHAIN_TAMPER_DETECTED_TEST',
      resourceType: 'blockchain',
      resourceId: `block:${latest.block_index}`,
      status: 'warning',
      details: `Tamper simulation flagged block #${latest.block_index}`,
    });

    res.json({ verification: result });
  }
);

governanceRouter.post(
  '/blockchain/repair-tamper-demo',
  requireAuth,
  enforcePermission('blockchain:manage_settings'),
  (req: AuthenticatedRequest, res) => {
    const blocks = db.prepare('SELECT * FROM blockchain_blocks ORDER BY block_index ASC').all() as BlockchainBlockItem[];
    let prevHash = '0'.repeat(64);
    for (const b of blocks) {
      const recalculated = computeSha256(
        [b.block_index, prevHash, b.timestamp, b.tx_type, b.record_id, b.document_hash, b.actor_ref, b.metadata].join('|')
      );
      db.prepare('UPDATE blockchain_blocks SET previous_hash = ?, current_hash = ? WHERE block_index = ?').run(
        prevHash,
        recalculated,
        b.block_index
      );
      prevHash = recalculated;
    }
    const updated = db.prepare('SELECT * FROM blockchain_blocks ORDER BY block_index ASC').all() as BlockchainBlockItem[];
    res.json({ verification: verifyBlockchain(updated) });
  }
);

// --- SUPER ADMIN PLATFORM STATS, USERS, POLICIES, BACKUP ---
governanceRouter.get('/admin/overview', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const hospitals = (db.prepare('SELECT COUNT(*) as c FROM hospitals').get() as { c: number }).c;
  const doctors = (db.prepare('SELECT COUNT(*) as c FROM doctors').get() as { c: number }).c;
  const patients = (db.prepare('SELECT COUNT(*) as c FROM patients').get() as { c: number }).c;
  const appointments = (db.prepare('SELECT COUNT(*) as c FROM appointments').get() as { c: number }).c;
  const documents = (db.prepare('SELECT COUNT(*) as c FROM medical_documents').get() as { c: number }).c;
  const pendingRequests = (db.prepare("SELECT COUNT(*) as c FROM document_requests WHERE status = 'pending'").get() as { c: number }).c;
  const claims = (db.prepare('SELECT COUNT(*) as c FROM insurance_claims').get() as { c: number }).c;
  const deniedAttempts = (db.prepare("SELECT COUNT(*) as c FROM audit_logs WHERE status = 'denied'").get() as { c: number }).c;

  const deptStats = db
    .prepare(`
    SELECT dep.name, COUNT(a.id) as appointments
    FROM departments dep
    LEFT JOIN appointments a ON a.department_id = dep.id
    GROUP BY dep.name
  `)
    .all();

  const auditTrend = db
    .prepare(`
    SELECT action, COUNT(*) as count
    FROM audit_logs
    GROUP BY action
    ORDER BY count DESC
    LIMIT 6
  `)
    .all();

  res.json({
    stats: {
      hospitals,
      doctors,
      patients,
      appointments,
      documents,
      pendingRequests,
      claims,
      deniedAttempts,
      role: actor.role,
    },
    deptStats,
    auditTrend,
  });
});

governanceRouter.get('/admin/users', requireAuth, enforcePermission('users:manage_all'), (_req, res) => {
  const users = db
    .prepare(`
    SELECT u.id, u.name, u.email, u.phone, u.role, u.status, u.hospital_id, h.name as hospital_name, u.language_pref, u.created_at
    FROM users u
    LEFT JOIN hospitals h ON h.id = u.hospital_id
    ORDER BY u.id DESC
  `)
    .all();
  res.json({ users });
});

governanceRouter.post('/admin/users', requireAuth, enforcePermission('users:manage_all'), (req: AuthenticatedRequest, res) => {
  const { name, email, phone, password, role, hospital_id } = req.body || {};
  if (!name || !email || !role) {
    res.status(400).json({ error: 'Name, email, and role are required' });
    return;
  }
  const cleanEmail = String(email).trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(cleanEmail)) {
    res.status(409).json({ error: 'Email already exists' });
    return;
  }
  const hash = bcrypt.hashSync(String(password || 'DemoPass@123'), 10);
  const now = new Date().toISOString();
  const r = db
    .prepare("INSERT INTO users (name, email, phone, password_hash, role, status, hospital_id, language_pref, created_at) VALUES (?, ?, ?, ?, ?, 'active', ?, 'en', ?)")
    .run(String(name).trim(), cleanEmail, String(phone || ''), hash, String(role), hospital_id ? Number(hospital_id) : null, now);
  const uid = Number(r.lastInsertRowid);

  if (role === 'patient') {
    db.prepare('INSERT INTO patients (user_id, hospital_id) VALUES (?, ?)').run(uid, hospital_id ? Number(hospital_id) : 1);
  } else if (role === 'doctor') {
    db.prepare("INSERT INTO doctors (user_id, hospital_id, specialty, registration_no) VALUES (?, ?, 'General Medicine', ?)").run(
      uid,
      hospital_id ? Number(hospital_id) : 1,
      `REG-${uid}`
    );
  }

  writeAuditLog({
    actorId: req.actor!.userId,
    actorName: req.actor!.name,
    actorRole: req.actor!.role,
    action: 'ADMIN_USER_CREATED',
    resourceType: 'user',
    resourceId: String(uid),
    details: `Created ${role} user ${cleanEmail}`,
  });

  res.status(201).json({ id: uid });
});

governanceRouter.patch('/admin/users/:id/status', requireAuth, enforcePermission('users:manage_all'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const { status } = req.body || {};
  if (!['active', 'suspended', 'pending_activation'].includes(status)) {
    res.status(400).json({ error: 'Invalid status' });
    return;
  }
  db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, id);
  writeAuditLog({
    actorId: req.actor!.userId,
    actorName: req.actor!.name,
    actorRole: req.actor!.role,
    action: 'USER_STATUS_CHANGED',
    resourceType: 'user',
    resourceId: String(id),
    details: `Changed user status to ${status}`,
  });
  res.json({ ok: true });
});

governanceRouter.get('/admin/policies', requireAuth, enforcePermission('policies:manage'), (_req, res) => {
  const roles = db.prepare('SELECT * FROM roles').all();
  const retention = db.prepare("SELECT value FROM system_settings WHERE key = 'data_retention_days'").get() as { value: string } | undefined;
  const geminiModel = db.prepare("SELECT value FROM system_settings WHERE key = 'gemini_model'").get() as { value: string } | undefined;
  res.json({
    roles,
    matrix: ROLE_PERMISSIONS,
    settings: {
      data_retention_days: retention?.value ?? '2555',
      gemini_model: geminiModel?.value ?? 'gemini-4-hydrogen',
      gemini_configured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    },
  });
});

governanceRouter.post('/admin/backup', requireAuth, enforcePermission('policies:manage'), (req: AuthenticatedRequest, res) => {
  const fileName = backupDatabase();
  writeAuditLog({
    actorId: req.actor!.userId,
    actorName: req.actor!.name,
    actorRole: req.actor!.role,
    action: 'DATABASE_BACKUP_CREATED',
    resourceType: 'database',
    resourceId: fileName,
    details: 'Created SQLite medvault.db snapshot backup',
  });
  res.json({ ok: true, fileName });
});

governanceRouter.post('/admin/broadcast', requireAuth, enforcePermission('policies:manage'), (req: AuthenticatedRequest, res) => {
  const { title, message, target_role } = req.body || {};
  if (!title || !message) {
    res.status(400).json({ error: 'Title and message are required' });
    return;
  }
  const users = target_role
    ? (db.prepare('SELECT id FROM users WHERE role = ?').all(String(target_role)) as Array<{ id: number }>)
    : (db.prepare('SELECT id FROM users').all() as Array<{ id: number }>);
  for (const u of users) {
    createNotification({ userId: u.id, title: String(title), message: String(message), category: 'broadcast', targetTab: 'overview' });
  }
  res.json({ ok: true, notifiedCount: users.length });
});

// --- PUBLIC & AUTHENTICATED GEMINI AI CHATBOT ---
const chatbotRateMap = new Map<string, { count: number; resetAt: number }>();

const NAV_KEYWORDS: Array<{ keywords: string[]; tab: string; roles?: UserRole[]; label: string }> = [
  { keywords: ['record', 'ehr', 'prescription', 'mri', 'x-ray', 'lab', 'பதிவு', 'மருத்துவ', 'रिकॉर्ड', 'प्रिस्क्रिप्शन'], tab: 'records', label: 'Medical Records' },
  { keywords: ['appointment', 'book', 'slot', 'schedule', 'சந்திப்பு', 'நேரம்', 'अपॉइंटमेंट', 'बुकिंग'], tab: 'appointments', label: 'Appointments' },
  { keywords: ['geocare', 'map', 'hospital', 'nearby', 'route', 'மருத்துவமனை', 'வரைபடம்', 'अस्पताल', 'नक्शा'], tab: 'geocare', label: 'GeoCare Map' },
  { keywords: ['chat', 'message', 'doctor', 'document request', 'request', 'செய்தி', 'மருத்துவர்', 'संदेश', 'डॉक्टर'], tab: 'chat', label: 'Messages & Document Requests' },
  { keywords: ['insurance', 'claim', 'காப்பீடு', 'बीमा', 'क्लेम'], tab: 'insurance', label: 'Insurance & Claims' },
  { keywords: ['grievance', 'complaint', 'புகார்', 'शिकायत'], tab: 'grievances', label: 'Grievances' },
  { keywords: ['family', 'consent', 'குடும்பம்', 'சம்மதம்', 'परिवार', 'सहमति'], tab: 'family_consent', label: 'Family & Consent' },
  { keywords: ['audit', 'history', 'report', 'தணிக்கை', 'ऑडिट', 'रिपोर्ट'], tab: 'audit', roles: ['super_admin', 'hospital_admin'], label: 'Audit Reports' },
  { keywords: ['emergency', 'sos', 'break-glass', 'அவசர', 'आपातकाल'], tab: 'emergency', label: 'Emergency SOS' },
  { keywords: ['queue', 'priority', 'வரிசை', 'प्राथमिकता'], tab: 'priority_queue', label: 'Priority Queue' },
  { keywords: ['blockchain', 'ledger', 'hash'], tab: 'blockchain', roles: ['super_admin'], label: 'Blockchain Ledger' },
  { keywords: ['profile', 'settings', 'language', 'சுயவிவரம்', 'प्रोफ़ाइल'], tab: 'profile', label: 'Profile & Settings' },
];

function detectDeterministicNavigation(message: string, role?: UserRole): { tab: string; label: string } | null {
  const lower = message.toLowerCase();
  const wantsNav =
    /(open|show|go to|take me|navigate|view|download|message|find|book|திற|காட்டு|போ|खोलें|दिखाएं|जाएं)/.test(lower) ||
    NAV_KEYWORDS.some((k) => k.keywords.some((kw) => lower.includes(kw)));

  if (!wantsNav) return null;

  for (const item of NAV_KEYWORDS) {
    if (item.keywords.some((kw) => lower.includes(kw))) {
      if (item.roles && (!role || !item.roles.includes(role))) {
        return null;
      }
      return { tab: item.tab, label: item.label };
    }
  }
  return null;
}

governanceRouter.post('/chatbot/message', authenticateOptional, async (req: AuthenticatedRequest, res) => {
  const ipKey = req.ip || 'local';
  const nowMs = Date.now();
  const rate = chatbotRateMap.get(ipKey);
  if (rate && rate.resetAt > nowMs) {
    if (rate.count >= 30) {
      res.status(429).json({ error: 'Chatbot rate limit reached. Please wait a minute.' });
      return;
    }
    rate.count += 1;
  } else {
    chatbotRateMap.set(ipKey, { count: 1, resetAt: nowMs + 60 * 1000 });
  }

  const { message, lang = 'en', session_uid = 'public', history = [] } = req.body || {};
  if (!message || String(message).trim().length === 0) {
    res.status(400).json({ error: 'Message is required' });
    return;
  }

  const userMsg = String(message).trim();
  const language: LanguageCode = ['en', 'ta', 'hi'].includes(lang) ? lang : 'en';
  const actor = req.actor;

  // Minimal safe context only when authenticated
  let safeContext = 'Visitor (not logged in). Public healthcare guide & GeoCare navigation only.';
  if (actor) {
    safeContext = `Authenticated user role: ${actor.role}, name: ${actor.name}.`;
    if (actor.role === 'patient' && actor.patientId) {
      const nextAppt = db
        .prepare("SELECT appointment_date, slot_time, status FROM appointments WHERE patient_id = ? AND status = 'scheduled' ORDER BY appointment_date ASC LIMIT 1")
        .get(actor.patientId) as any;
      const pendingReqs = db
        .prepare("SELECT COUNT(*) as c FROM document_requests WHERE patient_id = ? AND status = 'pending'")
        .get(actor.patientId) as { c: number };
      safeContext += ` Next appointment: ${nextAppt ? `${nextAppt.appointment_date} ${nextAppt.slot_time}` : 'none'}. Pending document requests: ${pendingReqs.c}.`;
    } else if (actor.role === 'doctor' && actor.doctorId) {
      const assignedCount = (db.prepare("SELECT COUNT(*) as c FROM doctor_patient_assignments WHERE doctor_id = ? AND status = 'active'").get(actor.doctorId) as { c: number }).c;
      safeContext += ` Assigned active patients count: ${assignedCount}.`;
    }
  }

  const deterministicNav = detectDeterministicNavigation(userMsg, actor?.role);
  const apiKey = process.env.GEMINI_API_KEY;
  const hasRealKey = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY' && apiKey.trim().length > 10);

  const langNames: Record<LanguageCode, string> = {
    en: 'English',
    ta: 'Tamil (தமிழ்)',
    hi: 'Hindi (हिन्दी)',
  };

  let replyText = '';
  let navTab: string | null = deterministicNav?.tab ?? null;
  let navLabel: string | null = deterministicNav?.label ?? null;
  let source: 'gemini' | 'fallback' = 'fallback';

  if (hasRealKey) {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const systemInstruction = `You are the MedVault Public Healthcare Assistant & Portal Navigator.
Respond strictly in ${langNames[language]}.
Rules:
1. Answer general healthcare questions, explain medical terminology, and explain how MedVault works (EHR, GeoCare, Appointments, Insurance, Family Consent).
2. NEVER diagnose diseases or prescribe medications. Always include a brief medical disclaimer when answering clinical/symptom questions.
3. For emergencies (chest pain, difficulty breathing, severe bleeding, stroke symptoms), immediately advise calling 112 / 108 or visiting the nearest Emergency Department via GeoCare.
4. For portal navigation, return navigationTab ONLY from this allowed registry: [overview, records, appointments, chat, geocare, insurance, grievances, family_consent, emergency, priority_queue, profile${actor?.role === 'super_admin' || actor?.role === 'hospital_admin' ? ', audit' : ''}${actor?.role === 'super_admin' ? ', blockchain' : ''}]. Never suggest blockchain tab to non-super_admin users or audit tab to non-admin users.
5. Do not fabricate patient data. Context: ${safeContext}`;

      const contents = [
        ...(Array.isArray(history) ? history.slice(-4).map((h: any) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.text}`) : []),
        `User: ${userMsg}`,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: { type: Type.STRING, description: 'Helpful response in the requested language.' },
              navigationTab: { type: Type.STRING, description: 'Optional allowed portal tab ID or empty string.' },
              navigationLabel: { type: Type.STRING, description: 'Optional human-readable button label for the tab.' },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        reply?: string;
        navigationTab?: string;
        navigationLabel?: string;
      };
      if (parsed.reply) {
        replyText = parsed.reply;
        source = 'gemini';
        if (parsed.navigationTab) {
          if (parsed.navigationTab === 'blockchain' && actor?.role !== 'super_admin') {
            navTab = null;
            navLabel = null;
          } else if (
            parsed.navigationTab === 'audit' &&
            actor?.role !== 'super_admin' &&
            actor?.role !== 'hospital_admin'
          ) {
            navTab = null;
            navLabel = null;
          } else {
            navTab = parsed.navigationTab;
            navLabel = parsed.navigationLabel || parsed.navigationTab;
          }
        }
      }
    } catch {
      // Fall back gracefully below
    }
  }

  if (!replyText) {
    const disclaimers: Record<LanguageCode, string> = {
      en: 'Note: This is general health & portal information, not a medical diagnosis. In an emergency, call 112 / 108 immediately.',
      ta: 'குறிப்பு: இது பொதுவான சுகாதாரத் தகவல் மட்டுமே, மருத்துவ நோயறிதல் அல்ல. அவசர நிலையில் உடனடியாக 112 / 108 அழைக்கவும்.',
      hi: 'नोट: यह केवल सामान्य स्वास्थ्य जानकारी है, चिकित्सा निदान नहीं। आपात स्थिति में तुरंत 112 / 108 पर कॉल करें।',
    };

    const lower = userMsg.toLowerCase();
    if (/(chest pain|bleeding|unconscious|stroke|emergency|heart attack|அவசர|आपात)/.test(lower)) {
      const urg: Record<LanguageCode, string> = {
        en: 'If you are experiencing a medical emergency, please call 112 or 108 immediately or visit the nearest emergency center using GeoCare.',
        ta: 'நீங்கள் மருத்துவ அவசர நிலையில் இருந்தால், உடனடியாக 112 அல்லது 108 ஐ அழைக்கவும் அல்லது GeoCare மூலம் அருகிலுள்ள அவசர மையத்திற்குச் செல்லவும்.',
        hi: 'यदि आप चिकित्सीय आपात स्थिति का सामना कर रहे हैं, तो तुरंत 112 या 108 पर कॉल करें या GeoCare से निकटतम आपात केंद्र खोजें।',
      };
      replyText = urg[language];
      navTab = 'geocare';
      navLabel = 'GeoCare Map';
    } else if (deterministicNav) {
      const navMsg: Record<LanguageCode, string> = {
        en: actor
          ? `I can take you to ${deterministicNav.label}. Use the quick navigation button below. (${safeContext})`
          : `Please sign in to access ${deterministicNav.label} in your MedVault dashboard, or explore GeoCare publicly.`,
        ta: actor
          ? `உங்களை ${deterministicNav.label} பகுதிக்கு அழைத்துச் செல்ல முடியும். கீழே உள்ள பொத்தானை அழுத்தவும்.`
          : `${deterministicNav.label} பகுதியை அணுக தயவுசெய்து MedVault கணக்கில் உள்நுழையவும்.`,
        hi: actor
          ? `मैं आपको ${deterministicNav.label} अनुभाग पर ले जा सकता हूँ। नीचे दिए गए बटन का उपयोग करें।`
          : `${deterministicNav.label} देखने के लिए कृपया अपने MedVault खाते में लॉग इन करें।`,
      };
      replyText = `${navMsg[language]}\n\n${disclaimers[language]}`;
    } else {
      const genMsg: Record<LanguageCode, string> = {
        en: `MedVault helps patients, doctors, and hospitals manage EHR records safely, discover nearby hospitals via GeoCare, book appointments, and communicate in real time. You can ask me to open your records, appointments, GeoCare map, messages, or explain medical terms.\n\n${disclaimers.en}`,
        ta: `MedVault நோயாளிகள், மருத்துவர்கள் மற்றும் மருத்துவமனைகள் சுகாதாரப் பதிவுகளை பாதுகாப்பாக நிர்வகிக்கவும், GeoCare மூலம் அருகிலுள்ள மருத்துவமனைகளைக் கண்டறியவும் உதவுகிறது.\n\n${disclaimers.ta}`,
        hi: `MedVault रोगियों, डॉक्टरों और अस्पतालों को सुरक्षित रूप से स्वास्थ्य रिकॉर्ड प्रबंधित करने, GeoCare द्वारा नजदीकी अस्पताल खोजने और अपॉइंटमेंट बुक करने में मदद करता है।\n\n${disclaimers.hi}`,
      };
      replyText = genMsg[language];
    }
  }

  db.prepare(`
    INSERT INTO chatbot_sessions (session_uid, user_id, role, lang, user_message, bot_reply, nav_action, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(String(session_uid), actor?.userId ?? null, actor?.role ?? 'guest', language, userMsg, replyText, navTab, new Date().toISOString());

  res.json({
    reply: replyText,
    navigationTab: navTab,
    navigationLabel: navLabel,
    source,
    requiresAuthForNav: navTab && navTab !== 'geocare' && !actor,
  });
});
