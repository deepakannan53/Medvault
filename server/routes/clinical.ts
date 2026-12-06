import { Router } from 'express';
import { createNotification, db, writeAuditLog } from '../db/database';
import {
  calculateAdministrativePriorityScore,
  DEFAULT_PRIORITY_WEIGHTS,
  type PriorityWeights,
  type UrgencyCategory,
} from '../core/geocare';
import { enforcePermission, requireAuth, type AuthenticatedRequest } from '../middleware/auth';

export const clinicalRouter = Router();

// --- APPOINTMENTS ---
clinicalRouter.get('/appointments/slots', requireAuth, (req, res) => {
  const doctorId = Number(req.query.doctor_id);
  const date = String(req.query.date || '');
  if (!doctorId || !date) {
    res.status(400).json({ error: 'doctor_id and date are required' });
    return;
  }

  const allSlots = db
    .prepare('SELECT slot_time FROM appointment_slots WHERE doctor_id = ? AND is_active = 1 ORDER BY id ASC')
    .all(doctorId) as Array<{ slot_time: string }>;

  const booked = db
    .prepare("SELECT slot_time FROM appointments WHERE doctor_id = ? AND appointment_date = ? AND status IN ('scheduled', 'rescheduled')")
    .all(doctorId, date) as Array<{ slot_time: string }>;

  const bookedSet = new Set(booked.map((b) => b.slot_time));
  res.json({
    slots: allSlots.map((s) => ({
      slot_time: s.slot_time,
      available: !bookedSet.has(s.slot_time),
    })),
  });
});

clinicalRouter.get('/appointments', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  let query = `
    SELECT a.*, u_pat.name as patient_name, u_doc.name as doctor_name, d.specialty as doctor_specialty,
           h.name as hospital_name, dep.name as department_name
    FROM appointments a
    JOIN patients p ON p.id = a.patient_id
    JOIN users u_pat ON u_pat.id = p.user_id
    JOIN doctors d ON d.id = a.doctor_id
    JOIN users u_doc ON u_doc.id = d.user_id
    JOIN hospitals h ON h.id = a.hospital_id
    JOIN departments dep ON dep.id = a.department_id
  `;
  const params: any[] = [];

  if (actor.role === 'patient' && actor.patientId) {
    query += ' WHERE a.patient_id = ?';
    params.push(actor.patientId);
  } else if (actor.role === 'doctor' && actor.doctorId) {
    query += ' WHERE a.doctor_id = ?';
    params.push(actor.doctorId);
  } else if (actor.role === 'hospital_admin' && actor.hospitalId) {
    query += ' WHERE a.hospital_id = ?';
    params.push(actor.hospitalId);
  }

  query += ' ORDER BY a.appointment_date DESC, a.slot_time ASC';
  const appointments = db.prepare(query).all(...params);
  res.json({ appointments });
});

clinicalRouter.post('/appointments', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const { patient_id, doctor_id, hospital_id, department_id, appointment_date, slot_time, reason } = req.body || {};

  const targetPatientId = actor.role === 'patient' ? actor.patientId : Number(patient_id);
  if (!targetPatientId || !doctor_id || !hospital_id || !department_id || !appointment_date || !slot_time || !reason) {
    res.status(400).json({ error: 'All appointment booking fields are required' });
    return;
  }

  // Duplicate slot prevention
  const conflict = db
    .prepare("SELECT id FROM appointments WHERE doctor_id = ? AND appointment_date = ? AND slot_time = ? AND status IN ('scheduled', 'rescheduled')")
    .get(Number(doctor_id), String(appointment_date), String(slot_time));
  if (conflict) {
    res.status(409).json({ error: 'This appointment slot is already booked. Please choose another time.' });
    return;
  }

  const now = new Date().toISOString();
  const r = db
    .prepare(`
    INSERT INTO appointments (patient_id, doctor_id, hospital_id, department_id, appointment_date, slot_time, reason, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'scheduled', ?)
  `)
    .run(
      targetPatientId,
      Number(doctor_id),
      Number(hospital_id),
      Number(department_id),
      String(appointment_date),
      String(slot_time),
      String(reason).trim(),
      now
    );

  const apptId = Number(r.lastInsertRowid);

  // Ensure doctor-patient assignment & chat room exist when patient books
  db.prepare(`
    INSERT OR IGNORE INTO doctor_patient_assignments (doctor_id, patient_id, hospital_id, purpose, status, assigned_at)
    VALUES (?, ?, ?, 'Appointment Consultation', 'active', ?)
  `).run(Number(doctor_id), targetPatientId, Number(hospital_id), now);

  const doc = db.prepare('SELECT user_id FROM doctors WHERE id = ?').get(Number(doctor_id)) as { user_id: number };
  const pat = db.prepare('SELECT user_id FROM patients WHERE id = ?').get(targetPatientId) as { user_id: number };

  if (doc && pat) {
    const existingConv = db
      .prepare(`
      SELECT c.id FROM conversations c
      JOIN conversation_members cm1 ON cm1.conversation_id = c.id AND cm1.user_id = ?
      JOIN conversation_members cm2 ON cm2.conversation_id = c.id AND cm2.user_id = ?
      LIMIT 1
    `)
      .get(doc.user_id, pat.user_id) as { id: number } | undefined;

    let convId = existingConv?.id;
    if (!convId) {
      const docName = (db.prepare('SELECT name FROM users WHERE id = ?').get(doc.user_id) as { name: string }).name;
      const patName = (db.prepare('SELECT name FROM users WHERE id = ?').get(pat.user_id) as { name: string }).name;
      const cRes = db.prepare('INSERT INTO conversations (title, patient_id, created_at) VALUES (?, ?, ?)').run(
        `${docName} — ${patName}`,
        targetPatientId,
        now
      );
      convId = Number(cRes.lastInsertRowid);
      db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(convId, doc.user_id);
      db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(convId, pat.user_id);
    }

    db.prepare(`
      INSERT INTO messages (conversation_id, sender_id, message_type, content, is_read, created_at)
      VALUES (?, ?, 'appointment_reminder', ?, 0, ?)
    `).run(convId, actor.userId, `Appointment Confirmed: ${appointment_date} at ${slot_time} — ${reason}`, now);

    createNotification({
      userId: doc.user_id,
      title: 'New Appointment Booked',
      message: `${appointment_date} at ${slot_time}: ${reason}`,
      category: 'appointment',
      targetTab: 'appointments',
    });
  }

  writeAuditLog({
    actorId: actor.userId,
    actorName: actor.name,
    actorRole: actor.role,
    patientId: targetPatientId,
    hospitalId: Number(hospital_id),
    action: 'APPOINTMENT_CREATED',
    resourceType: 'appointment',
    resourceId: `APPT-${apptId}`,
    details: `Booked for ${appointment_date} ${slot_time}`,
  });

  res.status(201).json({ id: apptId });
});

clinicalRouter.patch('/appointments/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const id = Number(req.params.id);
  const { status, appointment_date, slot_time } = req.body || {};

  const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id) as any;
  if (!appt) {
    res.status(404).json({ error: 'Appointment not found' });
    return;
  }

  if (actor.role === 'patient' && actor.patientId !== appt.patient_id) {
    res.status(403).json({ error: 'Cannot modify another patient appointment' });
    return;
  }

  const nextDate = appointment_date || appt.appointment_date;
  const nextSlot = slot_time || appt.slot_time;
  const nextStatus = status || appt.status;

  if ((appointment_date || slot_time) && nextStatus !== 'cancelled') {
    const conflict = db
      .prepare("SELECT id FROM appointments WHERE doctor_id = ? AND appointment_date = ? AND slot_time = ? AND id != ? AND status IN ('scheduled', 'rescheduled')")
      .get(appt.doctor_id, nextDate, nextSlot, id);
    if (conflict) {
      res.status(409).json({ error: 'Requested reschedule slot is already taken' });
      return;
    }
  }

  db.prepare('UPDATE appointments SET status = ?, appointment_date = ?, slot_time = ? WHERE id = ?').run(
    nextStatus,
    nextDate,
    nextSlot,
    id
  );

  writeAuditLog({
    actorId: actor.userId,
    actorName: actor.name,
    actorRole: actor.role,
    patientId: appt.patient_id,
    hospitalId: appt.hospital_id,
    action: `APPOINTMENT_${String(nextStatus).toUpperCase()}`,
    resourceType: 'appointment',
    resourceId: `APPT-${id}`,
    details: `Updated to ${nextStatus} (${nextDate} ${nextSlot})`,
  });

  res.json({ ok: true });
});

// --- REAL-TIME CHAT ---
clinicalRouter.get('/chat/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.actor!.userId;
  const convs = db
    .prepare(`
    SELECT c.id, c.title, c.patient_id, u_pat.name as patient_name,
           u_other.id as other_user_id, u_other.name as other_user_name, u_other.role as other_user_role,
           (SELECT m.content FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) as last_message,
           (SELECT m.created_at FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) as last_message_at,
           (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.sender_id != ? AND m.is_read = 0) as unread_count
    FROM conversations c
    JOIN conversation_members cm_me ON cm_me.conversation_id = c.id AND cm_me.user_id = ?
    JOIN conversation_members cm_other ON cm_other.conversation_id = c.id AND cm_other.user_id != ?
    JOIN users u_other ON u_other.id = cm_other.user_id
    JOIN patients p ON p.id = c.patient_id
    JOIN users u_pat ON u_pat.id = p.user_id
    ORDER BY COALESCE(last_message_at, c.created_at) DESC
  `)
    .all(uid, uid, uid);

  res.json({ conversations: convs });
});

clinicalRouter.post('/chat/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const { target_user_id, patient_id } = req.body || {};
  const targetUid = Number(target_user_id);
  if (!targetUid) {
    res.status(400).json({ error: 'target_user_id is required' });
    return;
  }

  const existing = db
    .prepare(`
    SELECT c.id FROM conversations c
    JOIN conversation_members cm1 ON cm1.conversation_id = c.id AND cm1.user_id = ?
    JOIN conversation_members cm2 ON cm2.conversation_id = c.id AND cm2.user_id = ?
    LIMIT 1
  `)
    .get(actor.userId, targetUid) as { id: number } | undefined;

  if (existing) {
    res.json({ id: existing.id });
    return;
  }

  const otherUser = db.prepare('SELECT id, name FROM users WHERE id = ?').get(targetUid) as { id: number; name: string } | undefined;
  if (!otherUser) {
    res.status(404).json({ error: 'Target user not found' });
    return;
  }

  const pid = Number(patient_id || actor.patientId || 1);
  const now = new Date().toISOString();
  const r = db.prepare('INSERT INTO conversations (title, patient_id, created_at) VALUES (?, ?, ?)').run(
    `${actor.name} — ${otherUser.name}`,
    pid,
    now
  );
  const cid = Number(r.lastInsertRowid);
  db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(cid, actor.userId);
  db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(cid, targetUid);

  res.status(201).json({ id: cid });
});

clinicalRouter.get('/chat/conversations/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
  const convId = Number(req.params.id);
  const member = db
    .prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
    .get(convId, req.actor!.userId);

  if (!member) {
    res.status(403).json({ error: 'Unauthorized conversation access' });
    return;
  }

  db.prepare('UPDATE messages SET is_read = 1 WHERE conversation_id = ? AND sender_id != ?').run(convId, req.actor!.userId);

  const rawMsgs = db
    .prepare(`
    SELECT m.*, u.name as sender_name, u.role as sender_role, md.file_name as attachment_name
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    LEFT JOIN medical_documents md ON md.id = m.attachment_doc_id
    WHERE m.conversation_id = ?
    ORDER BY m.id ASC
  `)
    .all(convId) as any[];

  const enriched = rawMsgs.map((m) => {
    let docReq = null;
    if (m.doc_request_id) {
      docReq = db
        .prepare(`
        SELECT dr.*, u_req.name as requester_name, u_req.role as requester_role,
               u_pat.name as patient_name, md.file_name as document_name, dag.expires_at as grant_expires_at
        FROM document_requests dr
        JOIN users u_req ON u_req.id = dr.requester_id
        JOIN patients p ON p.id = dr.patient_id
        JOIN users u_pat ON u_pat.id = p.user_id
        LEFT JOIN medical_documents md ON md.id = dr.document_id
        LEFT JOIN document_access_grants dag ON dag.request_id = dr.id AND dag.revoked = 0
        WHERE dr.id = ?
      `)
        .get(m.doc_request_id);
    }
    return { ...m, doc_request: docReq };
  });

  res.json({ messages: enriched });
});

clinicalRouter.post('/chat/conversations/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
  const convId = Number(req.params.id);
  const member = db
    .prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
    .get(convId, req.actor!.userId);

  if (!member) {
    res.status(403).json({ error: 'Unauthorized conversation access' });
    return;
  }

  const { content, message_type, attachment_doc_id } = req.body || {};
  if (!content && !attachment_doc_id) {
    res.status(400).json({ error: 'Message content or attachment is required' });
    return;
  }

  const now = new Date().toISOString();
  const r = db
    .prepare(`
    INSERT INTO messages (conversation_id, sender_id, message_type, content, attachment_doc_id, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, 0, ?)
  `)
    .run(
      convId,
      req.actor!.userId,
      attachment_doc_id ? 'attachment' : String(message_type || 'text'),
      String(content || 'Shared a clinical document'),
      attachment_doc_id ? Number(attachment_doc_id) : null,
      now
    );

  const msgId = Number(r.lastInsertRowid);
  const conv = db.prepare('SELECT patient_id FROM conversations WHERE id = ?').get(convId) as { patient_id: number } | undefined;

  let attachmentName = null;
  if (attachment_doc_id) {
    const doc = db.prepare('SELECT file_name FROM medical_documents WHERE id = ?').get(Number(attachment_doc_id)) as { file_name: string } | undefined;
    attachmentName = doc?.file_name ?? null;
  }

  const payload = {
    id: msgId,
    conversation_id: convId,
    sender_id: req.actor!.userId,
    sender_name: req.actor!.name,
    sender_role: req.actor!.role,
    message_type: attachment_doc_id ? 'attachment' : String(message_type || 'text'),
    content: String(content || 'Shared a clinical document'),
    attachment_doc_id: attachment_doc_id ? Number(attachment_doc_id) : null,
    attachment_name: attachmentName,
    is_read: 0,
    created_at: now,
  };

  const io = req.app.locals.io;
  if (io) {
    io.to(`conv:${convId}`).emit('chat:message', payload);
  }

  const otherMembers = db
    .prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ? AND user_id != ?')
    .all(convId, req.actor!.userId) as Array<{ user_id: number }>;
  for (const m of otherMembers) {
    createNotification({
      userId: m.user_id,
      title: `New message from ${req.actor!.name}`,
      message: String(content || 'Sent an attachment').slice(0, 80),
      category: 'chat',
      targetTab: 'chat',
    });
  }

  writeAuditLog({
    actorId: req.actor!.userId,
    actorName: req.actor!.name,
    actorRole: req.actor!.role,
    patientId: conv?.patient_id ?? null,
    action: 'CHAT_MESSAGE_SENT',
    resourceType: 'conversation',
    resourceId: `CONV-${convId}`,
    details: 'Encrypted chat message metadata recorded (content omitted from audit log)',
  });

  res.status(201).json({ message: payload });
});

// --- PRIORITY QUEUE (BCGeo-inspired Administrative Prioritization) ---
function getPriorityWeights(): PriorityWeights {
  const row = db.prepare("SELECT value FROM system_settings WHERE key = 'priority_weights'").get() as { value: string } | undefined;
  if (!row) return DEFAULT_PRIORITY_WEIGHTS;
  try {
    return JSON.parse(row.value) as PriorityWeights;
  } catch {
    return DEFAULT_PRIORITY_WEIGHTS;
  }
}

clinicalRouter.get('/priority', requireAuth, enforcePermission('priority:view'), (req: AuthenticatedRequest, res) => {
  const hospitalId = req.query.hospital_id ? Number(req.query.hospital_id) : req.actor!.hospitalId;
  const departmentId = req.query.department_id ? Number(req.query.department_id) : null;

  let query = `
    SELECT pq.*, u_pat.name as patient_name, h.name as hospital_name, dep.name as department_name
    FROM priority_queue pq
    JOIN patients p ON p.id = pq.patient_id
    JOIN users u_pat ON u_pat.id = p.user_id
    JOIN hospitals h ON h.id = pq.hospital_id
    JOIN departments dep ON dep.id = pq.department_id
    WHERE 1=1
  `;
  const params: any[] = [];
  if (hospitalId && req.actor!.role !== 'super_admin') {
    query += ' AND pq.hospital_id = ?';
    params.push(hospitalId);
  }
  if (departmentId) {
    query += ' AND pq.department_id = ?';
    params.push(departmentId);
  }
  query += ' ORDER BY pq.priority_score DESC, pq.arrival_time ASC';

  const queue = db.prepare(query).all(...params);
  res.json({ queue, weights: getPriorityWeights() });
});

clinicalRouter.post('/priority', requireAuth, enforcePermission('priority:view'), (req: AuthenticatedRequest, res) => {
  const { patient_id, hospital_id, department_id, urgency_category, emergency_flag, resource_level, wait_minutes, notes } = req.body || {};
  if (!patient_id || !hospital_id || !department_id || !urgency_category) {
    res.status(400).json({ error: 'patient_id, hospital_id, department_id, and urgency_category are required' });
    return;
  }
  const weights = getPriorityWeights();
  const score = calculateAdministrativePriorityScore(
    {
      urgencyCategory: urgency_category as UrgencyCategory,
      waitMinutes: Number(wait_minutes || 0),
      emergencyFlag: Boolean(emergency_flag),
      resourceLevel: Number(resource_level || 1),
    },
    weights
  );
  const now = new Date().toISOString();
  const r = db
    .prepare(`
    INSERT INTO priority_queue (patient_id, hospital_id, department_id, urgency_category, emergency_flag, resource_level, arrival_time, wait_minutes, priority_score, status, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'waiting', ?)
  `)
    .run(
      Number(patient_id),
      Number(hospital_id),
      Number(department_id),
      String(urgency_category),
      emergency_flag ? 1 : 0,
      Number(resource_level || 1),
      now,
      Number(wait_minutes || 0),
      score,
      String(notes || '')
    );

  writeAuditLog({
    actorId: req.actor!.userId,
    actorName: req.actor!.name,
    actorRole: req.actor!.role,
    patientId: Number(patient_id),
    hospitalId: Number(hospital_id),
    action: 'PRIORITY_QUEUE_ADDED',
    resourceType: 'priority_queue',
    resourceId: String(r.lastInsertRowid),
    details: `Score ${score} (${urgency_category})`,
  });

  res.status(201).json({ id: Number(r.lastInsertRowid), priority_score: score });
});

clinicalRouter.patch('/priority/:id', requireAuth, enforcePermission('priority:view'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const { status, wait_minutes, urgency_category } = req.body || {};
  const row = db.prepare('SELECT * FROM priority_queue WHERE id = ?').get(id) as any;
  if (!row) {
    res.status(404).json({ error: 'Queue entry not found' });
    return;
  }
  const nextUrgency = (urgency_category || row.urgency_category) as UrgencyCategory;
  const nextWait = wait_minutes !== undefined ? Number(wait_minutes) : row.wait_minutes;
  const nextStatus = status || row.status;
  const nextScore = calculateAdministrativePriorityScore(
    {
      urgencyCategory: nextUrgency,
      waitMinutes: nextWait,
      emergencyFlag: Boolean(row.emergency_flag),
      resourceLevel: row.resource_level,
    },
    getPriorityWeights()
  );

  db.prepare('UPDATE priority_queue SET status = ?, wait_minutes = ?, urgency_category = ?, priority_score = ? WHERE id = ?').run(
    nextStatus,
    nextWait,
    nextUrgency,
    nextScore,
    id
  );
  res.json({ ok: true, priority_score: nextScore });
});

clinicalRouter.put('/priority/config', requireAuth, enforcePermission('priority:configure'), (req: AuthenticatedRequest, res) => {
  const { urgencyWeight, waitTimeWeight, emergencyBonus, resourceWeight } = req.body || {};
  const next: PriorityWeights = {
    urgencyWeight: Number(urgencyWeight ?? 20),
    waitTimeWeight: Number(waitTimeWeight ?? 0.5),
    emergencyBonus: Number(emergencyBonus ?? 35),
    resourceWeight: Number(resourceWeight ?? 5),
  };
  db.prepare("INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES ('priority_weights', ?, ?)").run(
    JSON.stringify(next),
    new Date().toISOString()
  );
  writeAuditLog({
    actorId: req.actor!.userId,
    actorName: req.actor!.name,
    actorRole: req.actor!.role,
    action: 'PRIORITY_CONFIG_UPDATED',
    resourceType: 'system_settings',
    resourceId: 'priority_weights',
    details: JSON.stringify(next),
  });
  res.json({ ok: true, weights: next });
});

// --- NOTIFICATIONS ---
clinicalRouter.get('/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
  const items = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 30')
    .all(req.actor!.userId);
  res.json({ notifications: items });
});

clinicalRouter.patch('/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.actor!.userId);
  res.json({ ok: true });
});

clinicalRouter.post('/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.actor!.userId);
  res.json({ ok: true });
});
