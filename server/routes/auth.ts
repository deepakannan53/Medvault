import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { z } from 'zod';
import { db, writeAuditLog, createNotification } from '../db/database';
import { authenticateOptional, requireAuth, signAuthToken, type AuthenticatedRequest } from '../middleware/auth';
import type { LanguageCode, UserRole } from '../../src/types/medvault';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

authRouter.post('/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email and password (min 6 chars) are required' });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email) as
    | {
        id: number;
        name: string;
        email: string;
        phone: string;
        password_hash: string;
        role: UserRole;
        status: string;
        hospital_id: number | null;
        language_pref: LanguageCode;
        failed_login_attempts: number;
        locked_until: string | null;
      }
    | undefined;

  if (!user) {
    writeAuditLog({
      actorId: null,
      actorName: email,
      actorRole: 'anonymous',
      action: 'LOGIN_FAILED',
      resourceType: 'auth',
      resourceId: email,
      status: 'denied',
      details: 'Unknown email login attempt',
      ipAddress: req.ip,
    });
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }

  if (user.locked_until && Date.parse(user.locked_until) > Date.now()) {
    res.status(429).json({ error: 'Account temporarily locked due to repeated failed attempts. Try again later.' });
    return;
  }

  if (user.status === 'pending_activation') {
    res.status(403).json({
      error: 'Account is pending OTP activation. Please verify your 6-digit activation OTP first.',
      requiresActivation: true,
      email: user.email,
    });
    return;
  }

  if (user.status !== 'active') {
    res.status(403).json({ error: 'Account is suspended. Contact administrator.' });
    return;
  }

  const validPass = bcrypt.compareSync(parsed.data.password, user.password_hash);
  if (!validPass) {
    const attempts = user.failed_login_attempts + 1;
    const lockedUntil = attempts >= 5 ? new Date(Date.now() + 5 * 60 * 1000).toISOString() : null;
    db.prepare('UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?').run(
      attempts,
      lockedUntil,
      user.id
    );
    writeAuditLog({
      actorId: user.id,
      actorName: user.name,
      actorRole: user.role,
      hospitalId: user.hospital_id,
      action: 'LOGIN_FAILED',
      resourceType: 'auth',
      resourceId: String(user.id),
      status: 'denied',
      details: `Invalid password (attempt ${attempts})`,
      ipAddress: req.ip,
    });
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }

  db.prepare('UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?').run(user.id);

  const tokenId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO user_sessions (token_id, user_id, expires_at, revoked, created_at) VALUES (?, ?, ?, 0, ?)').run(
    tokenId,
    user.id,
    expiresAt,
    new Date().toISOString()
  );

  const token = signAuthToken({ userId: user.id, role: user.role, tokenId });
  const pat = db.prepare('SELECT id FROM patients WHERE user_id = ?').get(user.id) as { id: number } | undefined;
  const doc = db.prepare('SELECT id FROM doctors WHERE user_id = ?').get(user.id) as { id: number } | undefined;
  const hosp = user.hospital_id
    ? (db.prepare('SELECT name FROM hospitals WHERE id = ?').get(user.hospital_id) as { name: string } | undefined)
    : undefined;

  writeAuditLog({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.role,
    patientId: pat?.id ?? null,
    hospitalId: user.hospital_id,
    action: 'LOGIN_SUCCESS',
    resourceType: 'auth',
    resourceId: String(user.id),
    details: 'Authenticated via JWT session',
    ipAddress: req.ip,
  });

  res.json({
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      status: user.status,
      hospital_id: user.hospital_id,
      hospital_name: hosp?.name ?? null,
      language_pref: user.language_pref,
      patient_id: pat?.id ?? null,
      doctor_id: doc?.id ?? null,
    },
  });
});

const registerSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email(),
  phone: z.string().min(7).max(20),
  password: z.string().min(6).max(100),
  dob: z.string().optional().default('1995-01-01'),
  gender: z.string().optional().default('Not specified'),
  blood_group: z.string().optional().default('O+'),
  address: z.string().optional().default(''),
  emergency_contact: z.string().optional().default(''),
  hospital_id: z.number().int().positive().optional(),
  language_pref: z.enum(['en', 'ta', 'hi']).optional().default('en'),
});

authRouter.post('/register', (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data' });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  const exists = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email);
  if (exists) {
    res.status(409).json({ error: 'An account with this email already exists' });
    return;
  }

  const firstHosp = db.prepare('SELECT id FROM hospitals ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined;
  const hospId = parsed.data.hospital_id || firstHosp?.id || null;
  const now = new Date().toISOString();
  const passHash = bcrypt.hashSync(parsed.data.password, 10);

  const userRes = db
    .prepare(`
    INSERT INTO users (name, email, phone, password_hash, role, status, hospital_id, language_pref, created_at)
    VALUES (?, ?, ?, ?, 'patient', 'active', ?, ?, ?)
  `)
    .run(parsed.data.name.trim(), email, parsed.data.phone.trim(), passHash, hospId, parsed.data.language_pref, now);

  const userId = Number(userRes.lastInsertRowid);
  const patRes = db
    .prepare(`
    INSERT INTO patients (user_id, hospital_id, dob, gender, blood_group, address, emergency_contact, allergies, existing_conditions)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'None reported', 'None reported')
  `)
    .run(
      userId,
      hospId,
      parsed.data.dob,
      parsed.data.gender,
      parsed.data.blood_group,
      parsed.data.address,
      parsed.data.emergency_contact
    );

  const patientId = Number(patRes.lastInsertRowid);

  // Auto-issue token so registration signs in cleanly
  const tokenId = crypto.randomUUID();
  db.prepare('INSERT INTO user_sessions (token_id, user_id, expires_at, revoked, created_at) VALUES (?, ?, ?, 0, ?)').run(
    tokenId,
    userId,
    new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString(),
    now
  );

  writeAuditLog({
    actorId: userId,
    actorName: parsed.data.name.trim(),
    actorRole: 'patient',
    patientId,
    hospitalId: hospId,
    action: 'PATIENT_REGISTERED',
    resourceType: 'user',
    resourceId: String(userId),
    details: 'Patient self-registration completed with DPDP consent acknowledgement',
    ipAddress: req.ip,
  });

  createNotification({
    userId,
    title: 'Welcome to MedVault',
    message: 'Your patient account is active. You can now manage EHR records, appointments, and GeoCare.',
    category: 'info',
    targetTab: 'overview',
  });

  res.status(201).json({
    token: signAuthToken({ userId, role: 'patient', tokenId }),
    user: {
      id: userId,
      name: parsed.data.name.trim(),
      email,
      phone: parsed.data.phone.trim(),
      role: 'patient',
      status: 'active',
      hospital_id: hospId,
      language_pref: parsed.data.language_pref,
      patient_id: patientId,
      doctor_id: null,
    },
  });
});

authRouter.post('/logout', authenticateOptional, (req: AuthenticatedRequest, res) => {
  if (req.actor) {
    db.prepare('UPDATE user_sessions SET revoked = 1 WHERE token_id = ?').run(req.actor.tokenId);
    writeAuditLog({
      actorId: req.actor.userId,
      actorName: req.actor.name,
      actorRole: req.actor.role,
      patientId: req.actor.patientId,
      hospitalId: req.actor.hospitalId,
      action: 'LOGOUT',
      resourceType: 'auth',
      resourceId: String(req.actor.userId),
      details: 'Session invalidated on logout',
      ipAddress: req.ip,
    });
  }
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = db
    .prepare('SELECT id, name, email, phone, role, status, hospital_id, language_pref FROM users WHERE id = ?')
    .get(req.actor!.userId) as Record<string, unknown>;
  const hosp = req.actor!.hospitalId
    ? (db.prepare('SELECT name FROM hospitals WHERE id = ?').get(req.actor!.hospitalId) as { name: string } | undefined)
    : undefined;
  const unreadNotifs = db
    .prepare('SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND is_read = 0')
    .get(req.actor!.userId) as { c: number };

  res.json({
    user: {
      ...user,
      hospital_name: hosp?.name ?? null,
      patient_id: req.actor!.patientId,
      doctor_id: req.actor!.doctorId,
    },
    unreadNotifications: unreadNotifs.c,
  });
});

authRouter.put('/profile', requireAuth, (req: AuthenticatedRequest, res) => {
  const { language_pref, phone, address, emergency_contact, allergies, existing_conditions, current_password, new_password } = req.body || {};
  const userId = req.actor!.userId;

  if (language_pref && ['en', 'ta', 'hi'].includes(language_pref)) {
    db.prepare('UPDATE users SET language_pref = ? WHERE id = ?').run(language_pref, userId);
  }
  if (typeof phone === 'string' && phone.trim().length >= 6) {
    db.prepare('UPDATE users SET phone = ? WHERE id = ?').run(phone.trim(), userId);
  }

  if (req.actor!.patientId) {
    const p = db.prepare('SELECT address, emergency_contact, allergies, existing_conditions FROM patients WHERE id = ?').get(req.actor!.patientId) as {
      address: string;
      emergency_contact: string;
      allergies: string;
      existing_conditions: string;
    };
    if (p) {
      db.prepare(`
        UPDATE patients SET address = ?, emergency_contact = ?, allergies = ?, existing_conditions = ?
        WHERE id = ?
      `).run(
        typeof address === 'string' ? address : p.address,
        typeof emergency_contact === 'string' ? emergency_contact : p.emergency_contact,
        typeof allergies === 'string' ? allergies : p.allergies,
        typeof existing_conditions === 'string' ? existing_conditions : p.existing_conditions,
        req.actor!.patientId
      );
    }
  }

  if (current_password && new_password) {
    if (String(new_password).length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters' });
      return;
    }
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId) as { password_hash: string };
    if (!bcrypt.compareSync(String(current_password), row.password_hash)) {
      res.status(400).json({ error: 'Current password is incorrect' });
      return;
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(String(new_password), 10), userId);
  }

  writeAuditLog({
    actorId: userId,
    actorName: req.actor!.name,
    actorRole: req.actor!.role,
    patientId: req.actor!.patientId,
    hospitalId: req.actor!.hospitalId,
    action: 'PROFILE_UPDATED',
    resourceType: 'user',
    resourceId: String(userId),
    details: 'Updated profile or language preference',
  });

  res.json({ ok: true });
});

authRouter.post('/otp/verify-activate', (req, res) => {
  const { email, otp_code, new_password } = req.body || {};
  if (!email || !otp_code || !new_password || String(new_password).length < 6) {
    res.status(400).json({ error: 'Email, 6-digit OTP, and a new password (min 6 chars) are required' });
    return;
  }

  const cleanEmail = String(email).trim().toLowerCase();
  const otpRow = db
    .prepare('SELECT * FROM otp_verifications WHERE LOWER(email) = ? AND verified = 0 ORDER BY id DESC LIMIT 1')
    .get(cleanEmail) as
    | {
        id: number;
        user_id: number;
        otp_code: string;
        attempts: number;
        expires_at: string;
      }
    | undefined;

  if (!otpRow) {
    res.status(404).json({ error: 'No pending OTP activation found for this email' });
    return;
  }

  if (otpRow.attempts >= 5) {
    res.status(429).json({ error: 'Maximum OTP retry attempts exceeded. Please request a new OTP.' });
    return;
  }

  if (Date.parse(otpRow.expires_at) < Date.now()) {
    res.status(400).json({ error: 'OTP has expired. Please ask admin to resend or request resend.' });
    return;
  }

  if (otpRow.otp_code !== String(otp_code).trim()) {
    db.prepare('UPDATE otp_verifications SET attempts = attempts + 1 WHERE id = ?').run(otpRow.id);
    res.status(400).json({ error: 'Incorrect 6-digit OTP code' });
    return;
  }

  const hash = bcrypt.hashSync(String(new_password), 10);
  db.prepare('UPDATE otp_verifications SET verified = 1 WHERE id = ?').run(otpRow.id);
  db.prepare("UPDATE users SET password_hash = ?, status = 'active' WHERE id = ?").run(hash, otpRow.user_id);

  writeAuditLog({
    actorId: otpRow.user_id,
    actorName: cleanEmail,
    actorRole: 'patient',
    action: 'ACCOUNT_ACTIVATED_OTP',
    resourceType: 'user',
    resourceId: String(otpRow.user_id),
    details: 'Patient verified 6-digit OTP and activated account',
    ipAddress: req.ip,
  });

  res.json({ ok: true, message: 'Account activated successfully. You may now log in.' });
});

authRouter.post('/otp/resend', (req, res) => {
  const { email } = req.body || {};
  if (!email) {
    res.status(400).json({ error: 'Email is required' });
    return;
  }
  const cleanEmail = String(email).trim().toLowerCase();
  const user = db.prepare('SELECT id, email, status FROM users WHERE LOWER(email) = ?').get(cleanEmail) as
    | { id: number; email: string; status: string }
    | undefined;

  if (!user) {
    res.status(404).json({ error: 'Account not found' });
    return;
  }

  const latest = db
    .prepare('SELECT last_sent_at FROM otp_verifications WHERE user_id = ? ORDER BY id DESC LIMIT 1')
    .get(user.id) as { last_sent_at: string } | undefined;

  if (latest && Date.now() - Date.parse(latest.last_sent_at) < 30 * 1000) {
    res.status(429).json({ error: 'Please wait 30 seconds before requesting another OTP (resend cooldown).' });
    return;
  }

  const code = String(Math.floor(100000 + Math.random() * 900000));
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  db.prepare(`
    INSERT INTO otp_verifications (user_id, email, otp_code, purpose, attempts, expires_at, last_sent_at, verified)
    VALUES (?, ?, ?, 'activation', 0, ?, ?, 0)
  `).run(user.id, user.email, code, expiresAt, now);

  res.json({
    ok: true,
    message: '6-digit OTP generated (demo email dispatch)',
    demoOtpPreview: code,
    expiresAt,
  });
});

authRouter.post('/data-request', requireAuth, (req: AuthenticatedRequest, res) => {
  const { request_type, details } = req.body || {};
  if (!request_type || !details) {
    res.status(400).json({ error: 'Request type and details are required' });
    return;
  }
  db.prepare('INSERT INTO data_requests (user_id, request_type, details, status, created_at) VALUES (?, ?, ?, ?, ?)').run(
    req.actor!.userId,
    String(request_type),
    String(details),
    'pending',
    new Date().toISOString()
  );
  writeAuditLog({
    actorId: req.actor!.userId,
    actorName: req.actor!.name,
    actorRole: req.actor!.role,
    patientId: req.actor!.patientId,
    action: 'DPDP_DATA_REQUEST',
    resourceType: 'privacy',
    resourceId: String(req.actor!.userId),
    details: `${request_type}: ${String(details).slice(0, 120)}`,
  });
  res.status(201).json({ ok: true });
});
