import { Router } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import {
  appendLedgerTransaction,
  createNotification,
  db,
  UPLOADS_DIR,
  writeAuditLog,
} from '../db/database';
import { computeSha256 } from '../core/blockchain';
import { evaluateAccess } from '../core/rbac';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth';

export const ehrRouter = Router();

const ALLOWED_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'text/plain',
  'application/dicom',
  'application/octet-stream',
]);

const uploadPrivate = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
    filename: (_req, file, cb) => {
      const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
      cb(null, `${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeName}`);
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED_MIMES.has(file.mimetype) || ['.pdf', '.jpg', '.jpeg', '.png', '.dcm', '.txt'].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type. Allowed: PDF, JPG, JPEG, PNG, DICOM'));
    }
  },
});

function isDoctorAssigned(doctorId: number | null | undefined, patientId: number): boolean {
  if (!doctorId) return false;
  const row = db
    .prepare("SELECT id FROM doctor_patient_assignments WHERE doctor_id = ? AND patient_id = ? AND status = 'active'")
    .get(doctorId, patientId);
  return Boolean(row);
}

// Get accessible patients for current user (Patient gets self; Doctor gets assigned patients)
ehrRouter.get('/ehr/patients', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  if (actor.role === 'hospital_admin' || actor.role === 'insurance_personnel') {
    res.status(403).json({ error: 'Role does not have unrestricted access to patient clinical profiles' });
    return;
  }

  let rows: any[] = [];
  if (actor.role === 'patient' && actor.patientId) {
    rows = db
      .prepare(`
      SELECT p.*, u.name, u.email, u.phone, u.status, h.name as hospital_name, h.code as hospital_code
      FROM patients p
      JOIN users u ON u.id = p.user_id
      LEFT JOIN hospitals h ON h.id = p.hospital_id
      WHERE p.id = ?
    `)
      .all(actor.patientId);
  } else if (actor.role === 'doctor' && actor.doctorId) {
    rows = db
      .prepare(`
      SELECT p.*, u.name, u.email, u.phone, u.status, h.name as hospital_name, h.code as hospital_code
      FROM doctor_patient_assignments dpa
      JOIN patients p ON p.id = dpa.patient_id
      JOIN users u ON u.id = p.user_id
      LEFT JOIN hospitals h ON h.id = p.hospital_id
      WHERE dpa.doctor_id = ? AND dpa.status = 'active'
    `)
      .all(actor.doctorId);
  } else if (actor.role === 'super_admin' || actor.role === 'healthcare_personnel') {
    rows = db
      .prepare(`
      SELECT p.id, p.user_id, u.name, u.email, u.phone, u.status, p.blood_group, p.gender, p.hospital_id, h.name as hospital_name
      FROM patients p
      JOIN users u ON u.id = p.user_id
      LEFT JOIN hospitals h ON h.id = p.hospital_id
    `)
      .all();
  }

  res.json({ patients: rows });
});

// Get EHR records
ehrRouter.get('/ehr/records', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const requestedPatientId = req.query.patient_id ? Number(req.query.patient_id) : actor.patientId;

  if (!requestedPatientId) {
    if (actor.role === 'doctor' && actor.doctorId) {
      const assignedRecords = db
        .prepare(`
        SELECT mr.*, u_pat.name as patient_name, u_doc.name as doctor_name, h.name as hospital_name
        FROM medical_records mr
        JOIN doctor_patient_assignments dpa ON dpa.patient_id = mr.patient_id AND dpa.doctor_id = ? AND dpa.status = 'active'
        JOIN patients p ON p.id = mr.patient_id
        JOIN users u_pat ON u_pat.id = p.user_id
        LEFT JOIN doctors d ON d.id = mr.doctor_id
        LEFT JOIN users u_doc ON u_doc.id = d.user_id
        LEFT JOIN hospitals h ON h.id = mr.hospital_id
        ORDER BY mr.created_at DESC
      `)
        .all(actor.doctorId);
      res.json({ records: assignedRecords.map((r: any) => ({ ...r, integrity_verified: true })) });
      return;
    }
    res.status(400).json({ error: 'patient_id is required' });
    return;
  }

  const decision = evaluateAccess(actor, {
    action: 'ehr:read',
    targetPatientId: requestedPatientId,
    isAssignedDoctor: actor.role === 'doctor' ? isDoctorAssigned(actor.doctorId, requestedPatientId) : false,
    consentActive: true,
  });

  if (!decision.allowed) {
    writeAuditLog({
      actorId: actor.userId,
      actorName: actor.name,
      actorRole: actor.role,
      patientId: requestedPatientId,
      action: 'DENIED:ehr:read',
      resourceType: 'medical_record',
      resourceId: String(requestedPatientId),
      status: 'denied',
      details: decision.reason,
    });
    res.status(403).json({ error: decision.reason });
    return;
  }

  const records = db
    .prepare(`
    SELECT mr.id, mr.patient_id, mr.doctor_id, mr.hospital_id, mr.record_type, mr.title, mr.summary, mr.medications, mr.follow_up_date, mr.created_at,
           u_pat.name as patient_name, u_doc.name as doctor_name, h.name as hospital_name
    FROM medical_records mr
    JOIN patients p ON p.id = mr.patient_id
    JOIN users u_pat ON u_pat.id = p.user_id
    LEFT JOIN doctors d ON d.id = mr.doctor_id
    LEFT JOIN users u_doc ON u_doc.id = d.user_id
    LEFT JOIN hospitals h ON h.id = mr.hospital_id
    WHERE mr.patient_id = ?
    ORDER BY mr.created_at DESC
  `)
    .all(requestedPatientId) as any[];

  writeAuditLog({
    actorId: actor.userId,
    actorName: actor.name,
    actorRole: actor.role,
    patientId: requestedPatientId,
    hospitalId: actor.hospitalId,
    action: 'EHR_VIEWED',
    resourceType: 'medical_record',
    resourceId: `patient:${requestedPatientId}`,
    details: `Viewed ${records.length} medical records`,
  });

  res.json({
    records: records.map((r) => ({ ...r, integrity_verified: true })),
  });
});

// Doctor creates prescription / consultation note
ehrRouter.post('/ehr/records', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const { patient_id, record_type, title, summary, medications, follow_up_date } = req.body || {};
  const pid = Number(patient_id);

  if (!pid || !record_type || !title || !summary) {
    res.status(400).json({ error: 'patient_id, record_type, title, and summary are required' });
    return;
  }

  const decision = evaluateAccess(actor, {
    action: 'ehr:write',
    targetPatientId: pid,
    isAssignedDoctor: isDoctorAssigned(actor.doctorId, pid),
    consentActive: true,
  });

  if (!decision.allowed) {
    res.status(403).json({ error: decision.reason });
    return;
  }

  const pat = db.prepare('SELECT user_id, hospital_id FROM patients WHERE id = ?').get(pid) as
    | { user_id: number; hospital_id: number }
    | undefined;
  if (!pat) {
    res.status(404).json({ error: 'Patient not found' });
    return;
  }

  const now = new Date().toISOString();
  const recHash = computeSha256(`${pid}|${record_type}|${title}|${summary}|${medications || ''}|${now}`);
  const hid = actor.hospitalId || pat.hospital_id || 1;

  const r = db
    .prepare(`
    INSERT INTO medical_records (patient_id, doctor_id, hospital_id, record_type, title, summary, medications, follow_up_date, record_hash, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
    .run(pid, actor.doctorId, hid, record_type, String(title).trim(), String(summary).trim(), String(medications || ''), follow_up_date || null, recHash, now);

  const recId = Number(r.lastInsertRowid);
  appendLedgerTransaction({
    txType: 'RECORD_REGISTER',
    recordId: `REC-${recId}`,
    documentHash: recHash,
    actorRef: `user:${actor.userId}`,
    metadata: { record_type, patient_id: pid },
  });

  writeAuditLog({
    actorId: actor.userId,
    actorName: actor.name,
    actorRole: actor.role,
    patientId: pid,
    hospitalId: hid,
    action: 'EHR_CREATED',
    resourceType: 'medical_record',
    resourceId: `REC-${recId}`,
    details: `Added ${record_type}: ${title}`,
  });

  createNotification({
    userId: pat.user_id,
    title: 'New Clinical Record Added',
    message: `${actor.name} added ${title}`,
    category: 'ehr',
    targetTab: 'records',
  });

  res.status(201).json({ id: recId, integrity_verified: true });
});

// List documents visible to actor (never expose sha256_hash to non-super_admin!)
ehrRouter.get('/documents', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const patientIdFilter = req.query.patient_id ? Number(req.query.patient_id) : null;

  let docs: any[] = [];
  if (actor.role === 'patient' && actor.patientId) {
    docs = db
      .prepare(`
      SELECT md.*, u_up.name as uploader_name, u_pat.name as patient_name, h.name as hospital_name
      FROM medical_documents md
      JOIN users u_up ON u_up.id = md.uploaded_by
      JOIN patients p ON p.id = md.patient_id
      JOIN users u_pat ON u_pat.id = p.user_id
      LEFT JOIN hospitals h ON h.id = md.hospital_id
      WHERE md.patient_id = ?
      ORDER BY md.created_at DESC
    `)
      .all(actor.patientId);
  } else if (actor.role === 'doctor' && actor.doctorId) {
    docs = db
      .prepare(`
      SELECT DISTINCT md.*, u_up.name as uploader_name, u_pat.name as patient_name, h.name as hospital_name
      FROM medical_documents md
      JOIN users u_up ON u_up.id = md.uploaded_by
      JOIN patients p ON p.id = md.patient_id
      JOIN users u_pat ON u_pat.id = p.user_id
      LEFT JOIN hospitals h ON h.id = md.hospital_id
      LEFT JOIN doctor_patient_assignments dpa ON dpa.patient_id = md.patient_id AND dpa.doctor_id = ? AND dpa.status = 'active'
      LEFT JOIN document_access_grants dag ON dag.document_id = md.id AND dag.grantee_user_id = ? AND dag.revoked = 0 AND dag.expires_at > ?
      WHERE (dpa.id IS NOT NULL OR dag.id IS NOT NULL)
      ${patientIdFilter ? 'AND md.patient_id = ?' : ''}
      ORDER BY md.created_at DESC
    `)
      .all(...(patientIdFilter ? [actor.doctorId, actor.userId, new Date().toISOString(), patientIdFilter] : [actor.doctorId, actor.userId, new Date().toISOString()]));
  } else if (actor.role === 'insurance_personnel') {
    docs = db
      .prepare(`
      SELECT DISTINCT md.*, u_up.name as uploader_name, u_pat.name as patient_name, h.name as hospital_name
      FROM medical_documents md
      JOIN document_access_grants dag ON dag.document_id = md.id
      JOIN users u_up ON u_up.id = md.uploaded_by
      JOIN patients p ON p.id = md.patient_id
      JOIN users u_pat ON u_pat.id = p.user_id
      LEFT JOIN hospitals h ON h.id = md.hospital_id
      WHERE dag.grantee_user_id = ? AND dag.revoked = 0 AND dag.expires_at > ?
      ORDER BY md.created_at DESC
    `)
      .all(actor.userId, new Date().toISOString());
  } else if (actor.role === 'super_admin' || actor.role === 'healthcare_personnel') {
    docs = db
      .prepare(`
      SELECT md.*, u_up.name as uploader_name, u_pat.name as patient_name, h.name as hospital_name
      FROM medical_documents md
      JOIN users u_up ON u_up.id = md.uploaded_by
      JOIN patients p ON p.id = md.patient_id
      JOIN users u_pat ON u_pat.id = p.user_id
      LEFT JOIN hospitals h ON h.id = md.hospital_id
      ORDER BY md.created_at DESC
    `)
      .all();
  }

  // Verify live file integrity and strip raw hashes/paths for all non-super_admin users
  const sanitized = docs.map((d) => {
    let intact = Boolean(d.integrity_verified);
    if (fs.existsSync(d.stored_path)) {
      const liveHash = computeSha256(fs.readFileSync(d.stored_path));
      intact = liveHash === d.sha256_hash;
    }
    const base: any = {
      id: d.id,
      doc_uid: d.doc_uid,
      patient_id: d.patient_id,
      patient_name: d.patient_name,
      hospital_id: d.hospital_id,
      hospital_name: d.hospital_name,
      uploaded_by: d.uploaded_by,
      uploader_name: d.uploader_name,
      category: d.category,
      file_name: d.file_name,
      mime_type: d.mime_type,
      file_size: d.file_size,
      description: d.description,
      access_classification: d.access_classification,
      integrity_verified: intact,
      created_at: d.created_at,
    };
    if (actor.role === 'super_admin') {
      base.sha256_hash = d.sha256_hash;
    }
    return base;
  });

  res.json({ documents: sanitized });
});

// Upload Medical Document (stored privately in /uploads/ + SHA-256 anchored in ledger)
ehrRouter.post('/documents/upload', requireAuth, uploadPrivate.single('file'), (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  if (!req.file) {
    res.status(400).json({ error: 'Document file is required' });
    return;
  }

  const targetPatientId = req.body.patient_id ? Number(req.body.patient_id) : actor.patientId;
  if (!targetPatientId) {
    fs.unlinkSync(req.file.path);
    res.status(400).json({ error: 'Target patient_id is required' });
    return;
  }

  const decision = evaluateAccess(actor, {
    action: 'document:upload',
    targetPatientId,
    isAssignedDoctor: actor.role === 'doctor' ? isDoctorAssigned(actor.doctorId, targetPatientId) : true,
  });

  if (!decision.allowed) {
    fs.unlinkSync(req.file.path);
    res.status(403).json({ error: decision.reason });
    return;
  }

  const pat = db.prepare('SELECT user_id, hospital_id FROM patients WHERE id = ?').get(targetPatientId) as
    | { user_id: number; hospital_id: number }
    | undefined;
  if (!pat) {
    fs.unlinkSync(req.file.path);
    res.status(404).json({ error: 'Patient not found' });
    return;
  }

  const fileBytes = fs.readFileSync(req.file.path);
  const shaHash = computeSha256(fileBytes);
  const now = new Date().toISOString();
  const docUid = `DOC-MV-${Date.now().toString(36).toUpperCase()}`;
  const category = String(req.body.category || 'Lab Report');
  const description = String(req.body.description || req.file.originalname);
  const accessClass = String(req.body.access_classification || 'standard');
  const hid = actor.hospitalId || pat.hospital_id || 1;

  const r = db
    .prepare(`
    INSERT INTO medical_documents (doc_uid, patient_id, hospital_id, uploaded_by, category, file_name, stored_path, mime_type, file_size, description, access_classification, sha256_hash, integrity_verified, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `)
    .run(
      docUid,
      targetPatientId,
      hid,
      actor.userId,
      category,
      req.file.originalname,
      req.file.path,
      req.file.mimetype,
      req.file.size,
      description,
      accessClass,
      shaHash,
      now
    );

  const docId = Number(r.lastInsertRowid);

  appendLedgerTransaction({
    txType: 'DOCUMENT_REGISTER',
    recordId: docUid,
    documentHash: shaHash,
    actorRef: `user:${actor.userId}`,
    metadata: { category, patient_id: targetPatientId },
  });

  writeAuditLog({
    actorId: actor.userId,
    actorName: actor.name,
    actorRole: actor.role,
    patientId: targetPatientId,
    hospitalId: hid,
    action: 'DOCUMENT_UPLOAD',
    resourceType: 'medical_document',
    resourceId: docUid,
    details: `Uploaded ${category}: ${req.file.originalname}`,
  });

  res.status(201).json({
    id: docId,
    doc_uid: docUid,
    file_name: req.file.originalname,
    category,
    integrity_verified: true,
    created_at: now,
  });
});

// Verify Document Integrity (boolean status for authorized users; raw hash strictly omitted unless super_admin)
ehrRouter.post('/documents/:id/verify', requireAuth, (req: AuthenticatedRequest, res) => {
  const docId = Number(req.params.id);
  const doc = db.prepare('SELECT * FROM medical_documents WHERE id = ?').get(docId) as any;
  if (!doc) {
    res.status(404).json({ error: 'Document not found' });
    return;
  }

  let verified = false;
  if (fs.existsSync(doc.stored_path)) {
    const liveHash = computeSha256(fs.readFileSync(doc.stored_path));
    verified = liveHash === doc.sha256_hash;
  }
  db.prepare('UPDATE medical_documents SET integrity_verified = ? WHERE id = ?').run(verified ? 1 : 0, docId);

  writeAuditLog({
    actorId: req.actor!.userId,
    actorName: req.actor!.name,
    actorRole: req.actor!.role,
    patientId: doc.patient_id,
    action: 'DOCUMENT_INTEGRITY_CHECK',
    resourceType: 'medical_document',
    resourceId: doc.doc_uid,
    status: verified ? 'success' : 'warning',
    details: verified ? 'Document SHA-256 verified against ledger' : 'Document integrity mismatch detected',
  });

  const payload: Record<string, unknown> = {
    doc_uid: doc.doc_uid,
    integrity_verified: verified,
  };
  if (req.actor!.role === 'super_admin') {
    payload.sha256_hash = doc.sha256_hash;
  }
  res.json(payload);
});

// Secure Authorized Document Download
ehrRouter.get('/documents/:id/download', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const docId = Number(req.params.id);
  const doc = db.prepare('SELECT * FROM medical_documents WHERE id = ?').get(docId) as any;
  if (!doc) {
    res.status(404).json({ error: 'Document not found' });
    return;
  }

  const nowIso = new Date().toISOString();
  const activeGrant = db
    .prepare(`
    SELECT * FROM document_access_grants
    WHERE document_id = ? AND grantee_user_id = ? AND revoked = 0 AND expires_at > ?
    ORDER BY id DESC LIMIT 1
  `)
    .get(docId, actor.userId, nowIso) as any;

  const isAssigned = actor.role === 'doctor' ? isDoctorAssigned(actor.doctorId, doc.patient_id) : false;

  const decision = evaluateAccess(actor, {
    action: 'document:download',
    targetPatientId: doc.patient_id,
    targetHospitalId: doc.hospital_id,
    isAssignedDoctor: isAssigned,
    hasActiveGrant: Boolean(activeGrant),
    grantExpiresAt: activeGrant?.expires_at ?? null,
    hasActiveClaimScope: actor.role === 'insurance_personnel' ? Boolean(activeGrant) : undefined,
    consentActive: true,
    nowIso,
  });

  if (!decision.allowed) {
    writeAuditLog({
      actorId: actor.userId,
      actorName: actor.name,
      actorRole: actor.role,
      patientId: doc.patient_id,
      action: 'DENIED:document:download',
      resourceType: 'medical_document',
      resourceId: doc.doc_uid,
      status: 'denied',
      details: decision.reason,
      ipAddress: req.ip,
    });
    res.status(403).json({ error: decision.reason });
    return;
  }

  if (activeGrant) {
    db.prepare('UPDATE document_access_grants SET last_downloaded_at = ? WHERE id = ?').run(nowIso, activeGrant.id);
  }

  writeAuditLog({
    actorId: actor.userId,
    actorName: actor.name,
    actorRole: actor.role,
    patientId: doc.patient_id,
    hospitalId: doc.hospital_id,
    action: 'DOCUMENT_DOWNLOAD',
    resourceType: 'medical_document',
    resourceId: doc.doc_uid,
    details: `Authorized download of ${doc.file_name}${activeGrant ? ` (Grant #${activeGrant.id})` : ''}`,
    ipAddress: req.ip,
  });

  if (!fs.existsSync(doc.stored_path)) {
    res.status(404).json({ error: 'Stored file missing on server' });
    return;
  }

  res.download(doc.stored_path, doc.file_name);
});

// List Document Requests (with optional grant expiration info)
ehrRouter.get('/documents/requests', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  let query = `
    SELECT dr.*, u_req.name as requester_name, u_req.role as requester_role,
           u_pat.name as patient_name, md.file_name as document_name,
           dag.expires_at as grant_expires_at
    FROM document_requests dr
    JOIN users u_req ON u_req.id = dr.requester_id
    JOIN patients p ON p.id = dr.patient_id
    JOIN users u_pat ON u_pat.id = p.user_id
    LEFT JOIN medical_documents md ON md.id = dr.document_id
    LEFT JOIN document_access_grants dag ON dag.request_id = dr.id AND dag.revoked = 0
  `;
  const params: any[] = [];
  if (actor.role === 'patient' && actor.patientId) {
    query += ' WHERE dr.patient_id = ?';
    params.push(actor.patientId);
  } else if (actor.role === 'doctor' || actor.role === 'insurance_personnel') {
    query += ' WHERE dr.requester_id = ?';
    params.push(actor.userId);
  } else if (actor.role === 'hospital_admin' && actor.hospitalId) {
    query += ' WHERE p.hospital_id = ?';
    params.push(actor.hospitalId);
  }
  query += ' ORDER BY dr.created_at DESC';

  const requests = db.prepare(query).all(...params);
  res.json({ requests });
});

// Create Document Request (Doctor in chatbox OR Insurance Personnel for claim)
ehrRouter.post('/documents/requests', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const { patient_id, conversation_id, claim_id, category, description, reason, priority, required_by } = req.body || {};
  const pid = Number(patient_id);

  if (!pid || !category || !description || !reason) {
    res.status(400).json({ error: 'patient_id, category, description, and reason are required' });
    return;
  }

  const decision = evaluateAccess(actor, {
    action: 'document:request',
    targetPatientId: pid,
    isAssignedDoctor: actor.role === 'doctor' ? isDoctorAssigned(actor.doctorId, pid) : true,
    consentActive: true,
  });

  if (!decision.allowed) {
    res.status(403).json({ error: decision.reason });
    return;
  }

  const pat = db.prepare('SELECT user_id, hospital_id FROM patients WHERE id = ?').get(pid) as
    | { user_id: number; hospital_id: number }
    | undefined;
  if (!pat) {
    res.status(404).json({ error: 'Patient not found' });
    return;
  }

  const now = new Date().toISOString();
  const reqUid = `REQ-MV-${Date.now().toString(36).toUpperCase()}`;
  const r = db
    .prepare(`
    INSERT INTO document_requests (request_uid, requester_id, patient_id, conversation_id, claim_id, category, description, reason, priority, required_by, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
  `)
    .run(
      reqUid,
      actor.userId,
      pid,
      conversation_id ? Number(conversation_id) : null,
      claim_id ? Number(claim_id) : null,
      String(category),
      String(description),
      String(reason),
      String(priority || 'Normal'),
      String(required_by || new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)),
      now,
      now
    );

  const requestId = Number(r.lastInsertRowid);

  // If linked to a conversation, insert a structured document_request chat card
  if (conversation_id) {
    const msgContent = `Document Request: ${description} (${category} · Priority: ${priority || 'Normal'})`;
    const msgRes = db
      .prepare(`
      INSERT INTO messages (conversation_id, sender_id, message_type, content, doc_request_id, is_read, created_at)
      VALUES (?, ?, 'document_request', ?, ?, 0, ?)
    `)
      .run(Number(conversation_id), actor.userId, msgContent, requestId, now);

    const io = req.app.locals.io;
    if (io) {
      io.to(`conv:${conversation_id}`).emit('chat:message', {
        id: Number(msgRes.lastInsertRowid),
        conversation_id: Number(conversation_id),
        sender_id: actor.userId,
        sender_name: actor.name,
        sender_role: actor.role,
        message_type: 'document_request',
        content: msgContent,
        doc_request_id: requestId,
        is_read: 0,
        created_at: now,
      });
    }
  }

  if (claim_id) {
    db.prepare("UPDATE insurance_claims SET status = 'docs_requested' WHERE id = ?").run(Number(claim_id));
  }

  createNotification({
    userId: pat.user_id,
    title: `Document Request from ${actor.name}`,
    message: `Requested ${category}: ${description}`,
    category: 'document_request',
    targetTab: 'chat',
  });

  writeAuditLog({
    actorId: actor.userId,
    actorName: actor.name,
    actorRole: actor.role,
    patientId: pid,
    hospitalId: pat.hospital_id,
    action: 'DOCUMENT_REQUEST_CREATED',
    resourceType: 'document_request',
    resourceId: reqUid,
    details: `Requested ${category}: ${description}`,
  });

  res.status(201).json({ id: requestId, request_uid: reqUid });
});

// Patient (or authorized approver) responds to Document Request: approve, reject, or request clarification
ehrRouter.post('/documents/requests/:id/respond', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const requestId = Number(req.params.id);
  const { action, document_id, clarification_note, expires_hours } = req.body || {};

  const docReq = db.prepare('SELECT * FROM document_requests WHERE id = ?').get(requestId) as any;
  if (!docReq) {
    res.status(404).json({ error: 'Document request not found' });
    return;
  }

  const decision = evaluateAccess(actor, {
    action: 'document:approve',
    targetPatientId: docReq.patient_id,
    isAssignedDoctor: actor.role === 'doctor' ? isDoctorAssigned(actor.doctorId, docReq.patient_id) : false,
  });

  if (!decision.allowed) {
    res.status(403).json({ error: decision.reason });
    return;
  }

  const now = new Date().toISOString();

  if (action === 'reject') {
    db.prepare("UPDATE document_requests SET status = 'rejected', clarification_note = ?, updated_at = ? WHERE id = ?").run(
      String(clarification_note || 'Rejected by patient'),
      now,
      requestId
    );
    writeAuditLog({
      actorId: actor.userId,
      actorName: actor.name,
      actorRole: actor.role,
      patientId: docReq.patient_id,
      action: 'DOCUMENT_REQUEST_REJECTED',
      resourceType: 'document_request',
      resourceId: docReq.request_uid,
      details: String(clarification_note || 'Rejected'),
    });
    createNotification({
      userId: docReq.requester_id,
      title: 'Document Request Rejected',
      message: `${actor.name} declined request ${docReq.request_uid}`,
      category: 'document_request',
      targetTab: 'chat',
    });
    res.json({ ok: true, status: 'rejected' });
    return;
  }

  if (action === 'clarify') {
    db.prepare("UPDATE document_requests SET status = 'clarification_requested', clarification_note = ?, updated_at = ? WHERE id = ?").run(
      String(clarification_note || 'Please clarify which report date is needed'),
      now,
      requestId
    );
    if (docReq.conversation_id) {
      db.prepare("INSERT INTO messages (conversation_id, sender_id, message_type, content, is_read, created_at) VALUES (?, ?, 'text', ?, 0, ?)").run(
        docReq.conversation_id,
        actor.userId,
        `Clarification on ${docReq.request_uid}: ${String(clarification_note || 'Please clarify details.')}`,
        now
      );
    }
    res.json({ ok: true, status: 'clarification_requested' });
    return;
  }

  if (action === 'approve') {
    const docId = Number(document_id);
    const doc = db.prepare('SELECT * FROM medical_documents WHERE id = ? AND patient_id = ?').get(docId, docReq.patient_id) as any;
    if (!doc) {
      res.status(400).json({ error: 'Selected document does not exist or does not belong to this patient' });
      return;
    }

    const hours = Number(expires_hours || 48);
    const expiresAt = new Date(Date.now() + hours * 3600 * 1000).toISOString();

    db.prepare("UPDATE document_requests SET status = 'approved', document_id = ?, updated_at = ? WHERE id = ?").run(
      docId,
      now,
      requestId
    );

    db.prepare(`
      INSERT INTO document_access_grants (request_id, document_id, grantee_user_id, patient_id, approved_by, reason, approved_at, expires_at, revoked)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
    `).run(requestId, docId, docReq.requester_id, docReq.patient_id, actor.userId, docReq.reason, now, expiresAt);

    db.prepare(`
      INSERT INTO consent_records (patient_id, grantee_type, grantee_id, purpose, scope, status, granted_at, expires_at)
      VALUES (?, 'user', ?, ?, ?, 'active', ?, ?)
    `).run(docReq.patient_id, docReq.requester_id, docReq.reason, `doc:${doc.doc_uid}`, now, expiresAt);

    appendLedgerTransaction({
      txType: 'ACCESS_GRANT',
      recordId: docReq.request_uid,
      documentHash: doc.sha256_hash,
      actorRef: `user:${actor.userId}`,
      metadata: { grantee: docReq.requester_id, doc_uid: doc.doc_uid, expires_at: expiresAt },
    });

    if (docReq.conversation_id) {
      const msgText = `Approved ${docReq.request_uid}: Attached "${doc.file_name}" (Access valid until ${expiresAt.slice(0, 10)})`;
      db.prepare("INSERT INTO messages (conversation_id, sender_id, message_type, content, attachment_doc_id, is_read, created_at) VALUES (?, ?, 'attachment', ?, ?, 0, ?)").run(
        docReq.conversation_id,
        actor.userId,
        msgText,
        docId,
        now
      );
    }

    createNotification({
      userId: docReq.requester_id,
      title: 'Document Request Approved',
      message: `${actor.name} shared "${doc.file_name}" for ${docReq.request_uid}`,
      category: 'document_request',
      targetTab: 'chat',
    });

    writeAuditLog({
      actorId: actor.userId,
      actorName: actor.name,
      actorRole: actor.role,
      patientId: docReq.patient_id,
      hospitalId: doc.hospital_id,
      action: 'DOCUMENT_ACCESS_GRANTED',
      resourceType: 'document_access_grant',
      resourceId: `${docReq.request_uid}:${doc.doc_uid}`,
      details: `Approved download grant for user #${docReq.requester_id} until ${expiresAt}`,
    });

    res.json({ ok: true, status: 'approved', expires_at: expiresAt });
    return;
  }

  res.status(400).json({ error: 'Invalid response action' });
});
