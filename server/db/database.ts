import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import { computeSha256, createBlock } from '../core/blockchain';
import { calculateAdministrativePriorityScore } from '../core/geocare';
import { ROLE_PERMISSIONS } from '../core/rbac';
import type { UserRole } from '../../src/types/medvault';
import { DISTRICT_HOSPITALS_DIRECTORY } from './districtHospitalsData';
import { CHENNAI_ZONE_CLINICS_DIRECTORY } from './chennaiZoneClinicsData';

const ROOT_DIR = process.cwd();
export const DB_DIR = path.join(ROOT_DIR, 'database');
export const BACKUPS_DIR = path.join(DB_DIR, 'backups');
export const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');
export const DB_PATH = path.join(DB_DIR, 'medvault.db');

fs.mkdirSync(DB_DIR, { recursive: true });
fs.mkdirSync(BACKUPS_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      role_name TEXT NOT NULL,
      permission_code TEXT NOT NULL,
      PRIMARY KEY (role_name, permission_code)
    );

    CREATE TABLE IF NOT EXISTS hospitals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      district TEXT NOT NULL DEFAULT '',
      facility_type TEXT NOT NULL DEFAULT 'Private',
      facility_category TEXT NOT NULL DEFAULT 'hospital',
      zone TEXT NOT NULL DEFAULT '',
      ward TEXT NOT NULL DEFAULT '',
      location_verified INTEGER NOT NULL DEFAULT 0,
      area TEXT NOT NULL,
      pin_code TEXT NOT NULL,
      address TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      emergency_available INTEGER NOT NULL DEFAULT 1,
      accreditation TEXT NOT NULL DEFAULT 'NABH Demo Accredited',
      specialties TEXT NOT NULL DEFAULT '',
      total_beds INTEGER NOT NULL DEFAULT 100,
      available_beds INTEGER NOT NULL DEFAULT 40,
      capacity_updated_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS hospital_branches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hospital_id INTEGER NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
      branch_name TEXT NOT NULL,
      area TEXT NOT NULL,
      city TEXT NOT NULL,
      phone TEXT NOT NULL,
      is_main INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hospital_id INTEGER NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      floor TEXT NOT NULL,
      head_doctor TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      hospital_id INTEGER REFERENCES hospitals(id) ON DELETE SET NULL,
      language_pref TEXT NOT NULL DEFAULT 'en',
      failed_login_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS doctors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      hospital_id INTEGER NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
      department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
      specialty TEXT NOT NULL,
      registration_no TEXT NOT NULL,
      experience_years INTEGER NOT NULL DEFAULT 5
    );

    CREATE TABLE IF NOT EXISTS patients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      hospital_id INTEGER REFERENCES hospitals(id) ON DELETE SET NULL,
      dob TEXT NOT NULL DEFAULT '',
      gender TEXT NOT NULL DEFAULT '',
      blood_group TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      emergency_contact TEXT NOT NULL DEFAULT '',
      allergies TEXT NOT NULL DEFAULT 'None reported',
      existing_conditions TEXT NOT NULL DEFAULT 'None reported'
    );

    CREATE TABLE IF NOT EXISTS doctor_patient_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      doctor_id INTEGER NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
      patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      hospital_id INTEGER NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
      purpose TEXT NOT NULL DEFAULT 'Primary Care & Consultation',
      status TEXT NOT NULL DEFAULT 'active',
      assigned_at TEXT NOT NULL,
      UNIQUE(doctor_id, patient_id)
    );

    CREATE TABLE IF NOT EXISTS task_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      patient_id INTEGER REFERENCES patients(id) ON DELETE CASCADE,
      task_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      expires_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS family_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      member_name TEXT NOT NULL,
      relation TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      identity_verified INTEGER NOT NULL DEFAULT 0,
      can_view_appointments INTEGER NOT NULL DEFAULT 1,
      can_view_prescriptions INTEGER NOT NULL DEFAULT 0,
      can_view_diagnostics INTEGER NOT NULL DEFAULT 0,
      can_emergency_access INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS consent_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      grantee_type TEXT NOT NULL,
      grantee_id INTEGER,
      purpose TEXT NOT NULL,
      scope TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      granted_at TEXT NOT NULL,
      expires_at TEXT
    );

    CREATE TABLE IF NOT EXISTS medical_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      doctor_id INTEGER REFERENCES doctors(id) ON DELETE SET NULL,
      hospital_id INTEGER NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
      record_type TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      medications TEXT NOT NULL DEFAULT '',
      follow_up_date TEXT,
      record_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS medical_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      doc_uid TEXT UNIQUE NOT NULL,
      patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      hospital_id INTEGER NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
      uploaded_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      file_name TEXT NOT NULL,
      stored_path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      access_classification TEXT NOT NULL DEFAULT 'standard',
      sha256_hash TEXT NOT NULL,
      integrity_verified INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversation_members (
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (conversation_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS document_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_uid TEXT UNIQUE NOT NULL,
      requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL,
      claim_id INTEGER,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      reason TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'Normal',
      required_by TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      document_id INTEGER REFERENCES medical_documents(id) ON DELETE SET NULL,
      clarification_note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS document_access_grants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL REFERENCES document_requests(id) ON DELETE CASCADE,
      document_id INTEGER NOT NULL REFERENCES medical_documents(id) ON DELETE CASCADE,
      grantee_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      approved_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,
      approved_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      last_downloaded_at TEXT,
      revoked INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      message_type TEXT NOT NULL DEFAULT 'text',
      content TEXT NOT NULL,
      attachment_doc_id INTEGER REFERENCES medical_documents(id) ON DELETE SET NULL,
      doc_request_id INTEGER REFERENCES document_requests(id) ON DELETE SET NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS appointment_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      doctor_id INTEGER NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
      slot_time TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      doctor_id INTEGER NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
      hospital_id INTEGER NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
      department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
      appointment_date TEXT NOT NULL,
      slot_time TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'scheduled',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'info',
      is_read INTEGER NOT NULL DEFAULT 0,
      target_tab TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS insurance_providers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      code TEXT UNIQUE NOT NULL,
      support_phone TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS insurance_policies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      provider_id INTEGER NOT NULL REFERENCES insurance_providers(id) ON DELETE CASCADE,
      policy_number TEXT UNIQUE NOT NULL,
      plan_name TEXT NOT NULL,
      coverage_amount INTEGER NOT NULL,
      valid_until TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active'
    );

    CREATE TABLE IF NOT EXISTS insurance_claims (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      claim_uid TEXT UNIQUE NOT NULL,
      patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      policy_id INTEGER NOT NULL REFERENCES insurance_policies(id) ON DELETE CASCADE,
      hospital_id INTEGER NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
      diagnosis_summary TEXT NOT NULL,
      claim_amount INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'submitted',
      reviewer_notes TEXT NOT NULL DEFAULT '',
      assigned_officer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS grievances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      grievance_uid TEXT UNIQUE NOT NULL,
      patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      attachment_doc_id INTEGER REFERENCES medical_documents(id) ON DELETE SET NULL,
      assigned_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'open',
      resolution_notes TEXT NOT NULL DEFAULT '',
      closed_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS emergency_access (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_uid TEXT UNIQUE NOT NULL,
      caller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      justification TEXT NOT NULL,
      emergency_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      granted_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      review_notes TEXT
    );

    CREATE TABLE IF NOT EXISTS blockchain_blocks (
      block_index INTEGER PRIMARY KEY,
      previous_hash TEXT NOT NULL,
      current_hash TEXT UNIQUE NOT NULL,
      timestamp TEXT NOT NULL,
      tx_type TEXT NOT NULL,
      record_id TEXT NOT NULL,
      document_hash TEXT NOT NULL,
      actor_ref TEXT NOT NULL,
      metadata TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS blockchain_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tx_uid TEXT UNIQUE NOT NULL,
      block_index INTEGER NOT NULL REFERENCES blockchain_blocks(block_index) ON DELETE CASCADE,
      tx_type TEXT NOT NULL,
      record_id TEXT NOT NULL,
      document_hash TEXT NOT NULL,
      actor_ref TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      patient_id INTEGER REFERENCES patients(id) ON DELETE SET NULL,
      hospital_id INTEGER REFERENCES hospitals(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'success',
      details TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '127.0.0.1',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS otp_verifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      otp_code TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT 'activation',
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      last_sent_at TEXT NOT NULL,
      verified INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS user_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_id TEXT UNIQUE NOT NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS translations (
      key TEXT NOT NULL,
      lang TEXT NOT NULL,
      value TEXT NOT NULL,
      PRIMARY KEY (key, lang)
    );

    CREATE TABLE IF NOT EXISTS chatbot_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_uid TEXT NOT NULL,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      role TEXT NOT NULL DEFAULT 'guest',
      lang TEXT NOT NULL DEFAULT 'en',
      user_message TEXT NOT NULL,
      bot_reply TEXT NOT NULL,
      nav_action TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS priority_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      hospital_id INTEGER NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
      department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
      urgency_category TEXT NOT NULL,
      emergency_flag INTEGER NOT NULL DEFAULT 0,
      resource_level INTEGER NOT NULL DEFAULT 1,
      arrival_time TEXT NOT NULL,
      wait_minutes INTEGER NOT NULL DEFAULT 0,
      priority_score REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'waiting',
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS data_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      request_type TEXT NOT NULL,
      details TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_audit_patient ON audit_logs(patient_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs(actor_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_docs_patient ON medical_documents(patient_id);
    CREATE INDEX IF NOT EXISTS idx_appts_doctor_date ON appointments(doctor_id, appointment_date, slot_time);
    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, is_read);
  `);

  // Safe schema upgrade for pre-existing databases
  const hospitalCols = db.prepare('PRAGMA table_info(hospitals)').all() as Array<{ name: string }>;
  const colNames = new Set(hospitalCols.map((c) => c.name));
  if (!colNames.has('district')) {
    db.exec("ALTER TABLE hospitals ADD COLUMN district TEXT NOT NULL DEFAULT ''");
  }
  if (!colNames.has('facility_type')) {
    db.exec("ALTER TABLE hospitals ADD COLUMN facility_type TEXT NOT NULL DEFAULT 'Private'");
  }
  if (!colNames.has('specialties')) {
    db.exec("ALTER TABLE hospitals ADD COLUMN specialties TEXT NOT NULL DEFAULT ''");
  }
  if (!colNames.has('total_beds')) {
    db.exec('ALTER TABLE hospitals ADD COLUMN total_beds INTEGER NOT NULL DEFAULT 100');
  }
  if (!colNames.has('available_beds')) {
    db.exec('ALTER TABLE hospitals ADD COLUMN available_beds INTEGER NOT NULL DEFAULT 40');
  }
  if (!colNames.has('capacity_updated_at')) {
    db.exec("ALTER TABLE hospitals ADD COLUMN capacity_updated_at TEXT NOT NULL DEFAULT ''");
  }
  if (!colNames.has('facility_category')) {
    db.exec("ALTER TABLE hospitals ADD COLUMN facility_category TEXT NOT NULL DEFAULT 'hospital'");
  }
  if (!colNames.has('zone')) {
    db.exec("ALTER TABLE hospitals ADD COLUMN zone TEXT NOT NULL DEFAULT ''");
  }
  if (!colNames.has('ward')) {
    db.exec("ALTER TABLE hospitals ADD COLUMN ward TEXT NOT NULL DEFAULT ''");
  }
  if (!colNames.has('location_verified')) {
    db.exec('ALTER TABLE hospitals ADD COLUMN location_verified INTEGER NOT NULL DEFAULT 0');
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_hospitals_pin ON hospitals(pin_code);
    CREATE INDEX IF NOT EXISTS idx_hospitals_district ON hospitals(district);
    CREATE INDEX IF NOT EXISTS idx_hospitals_category ON hospitals(facility_category);
    CREATE INDEX IF NOT EXISTS idx_hospitals_zone ON hospitals(zone);
  `);

  seedDemoData();
  syncDistrictHospitalsDirectory();
  syncChennaiZoneDirectory();
  syncInitialBedCapacities();

  db.prepare("DELETE FROM role_permissions WHERE role_name = 'patient' AND permission_code = 'audit:view_own'").run();
  db.prepare("INSERT OR IGNORE INTO permissions (code, description) VALUES ('audit:blockchain', 'audit:blockchain')").run();
  db.prepare("INSERT OR IGNORE INTO role_permissions (role_name, permission_code) VALUES ('super_admin', 'audit:blockchain')").run();
  db.prepare("INSERT OR IGNORE INTO role_permissions (role_name, permission_code) VALUES ('hospital_admin', 'audit:blockchain')").run();
  db.prepare("UPDATE roles SET description = ? WHERE name = 'patient'").run(
    'Personal EHR, uploads, document approvals, appointments, GeoCare, insurance, emergency access, and family consent'
  );
}

export function appendLedgerTransaction(params: {
  txType: string;
  recordId: string;
  documentHash: string;
  actorRef: string;
  metadata: Record<string, unknown>;
}) {
  const latest = db
    .prepare('SELECT block_index, current_hash FROM blockchain_blocks ORDER BY block_index DESC LIMIT 1')
    .get() as { block_index: number; current_hash: string } | undefined;

  const nextIndex = latest ? latest.block_index + 1 : 0;
  const previousHash = latest ? latest.current_hash : '0'.repeat(64);
  const timestamp = new Date().toISOString();
  const metadataStr = JSON.stringify(params.metadata);

  const block = createBlock({
    blockIndex: nextIndex,
    previousHash,
    timestamp,
    txType: params.txType,
    recordId: params.recordId,
    documentHash: params.documentHash,
    actorRef: params.actorRef,
    metadata: metadataStr,
  });

  db.prepare(`
    INSERT INTO blockchain_blocks (block_index, previous_hash, current_hash, timestamp, tx_type, record_id, document_hash, actor_ref, metadata)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    block.block_index,
    block.previous_hash,
    block.current_hash,
    block.timestamp,
    block.tx_type,
    block.record_id,
    block.document_hash,
    block.actor_ref,
    block.metadata
  );

  const txUid = `TX-${block.block_index}-${Date.now().toString(36).toUpperCase()}`;
  db.prepare(`
    INSERT INTO blockchain_transactions (tx_uid, block_index, tx_type, record_id, document_hash, actor_ref, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(txUid, block.block_index, block.tx_type, block.record_id, block.document_hash, block.actor_ref, timestamp);

  return block;
}

export function writeAuditLog(params: {
  actorId: number | null;
  actorName: string;
  actorRole: string;
  patientId?: number | null;
  hospitalId?: number | null;
  action: string;
  resourceType: string;
  resourceId: string;
  status?: 'success' | 'denied' | 'warning';
  details?: string;
  ipAddress?: string;
}) {
  db.prepare(`
    INSERT INTO audit_logs (actor_id, actor_name, actor_role, patient_id, hospital_id, action, resource_type, resource_id, status, details, ip_address, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.actorId,
    params.actorName,
    params.actorRole,
    params.patientId ?? null,
    params.hospitalId ?? null,
    params.action,
    params.resourceType,
    params.resourceId,
    params.status ?? 'success',
    params.details ?? '',
    params.ipAddress ?? '127.0.0.1',
    new Date().toISOString()
  );
}

export function createNotification(params: {
  userId: number;
  title: string;
  message: string;
  category?: string;
  targetTab?: string;
}) {
  db.prepare(`
    INSERT INTO notifications (user_id, title, message, category, is_read, target_tab, created_at)
    VALUES (?, ?, ?, ?, 0, ?, ?)
  `).run(
    params.userId,
    params.title,
    params.message,
    params.category ?? 'info',
    params.targetTab ?? 'overview',
    new Date().toISOString()
  );
}

export function backupDatabase(): string {
  const fileName = `medvault_backup_${Date.now()}.db`;
  const dest = path.join(BACKUPS_DIR, fileName);
  fs.copyFileSync(DB_PATH, dest);
  return fileName;
}

function seedDemoData(): void {
  const existingUsers = db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number };
  if (existingUsers.c > 0) return;

  const now = new Date().toISOString();

  db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (1, ?, ?)').run(
    'initial_medvault_schema',
    now
  );

  // Seed Roles & Permissions
  const roleDefs: Array<[UserRole, string, string]> = [
    ['super_admin', 'Super Administrator', 'Platform governance, hospitals, policies, general audit, and exclusive blockchain ledger settings'],
    ['hospital_admin', 'Hospital Administrator', 'Hospital branches, doctor registration, bulk patient Excel import, appointments, and queue oversight'],
    ['doctor', 'Doctor', 'Assigned patients, clinical EHR, prescriptions, real-time chat, and document requests'],
    ['patient', 'Patient', 'Personal EHR, uploads, document approvals, appointments, GeoCare, insurance, emergency access, and family consent'],
    ['insurance_personnel', 'Insurance Personnel', 'Claim review, claim-scoped document requests, and patient claim communication'],
    ['healthcare_personnel', 'Authorized Healthcare Personnel', 'Diagnostic document verification, patient coordination, and priority queue assistance'],
    ['emergency_caller', 'Emergency / AR Caller', 'Break-glass minimum-necessary emergency identification and time-limited access'],
  ];

  const insertRole = db.prepare('INSERT INTO roles (name, display_name, description) VALUES (?, ?, ?)');
  for (const [name, disp, desc] of roleDefs) {
    insertRole.run(name, disp, desc);
    for (const perm of ROLE_PERMISSIONS[name]) {
      db.prepare('INSERT OR IGNORE INTO permissions (code, description) VALUES (?, ?)').run(perm, perm);
      db.prepare('INSERT OR IGNORE INTO role_permissions (role_name, permission_code) VALUES (?, ?)').run(name, perm);
    }
  }

  // Seed System Settings (Blockchain mode + Priority weights + Retention)
  const settings: Array<[string, string]> = [
    ['blockchain_mode', 'local_sha256_fabric_sim'],
    ['blockchain_channel', 'medvault-ehr-channel'],
    ['blockchain_chaincode', 'medvault_integrity_v1'],
    ['priority_weights', JSON.stringify({ urgencyWeight: 20, waitTimeWeight: 0.5, emergencyBonus: 35, resourceWeight: 5 })],
    ['data_retention_days', '2555'],
    ['gemini_model', 'gemini-4-hydrogen'],
    ['dpdp_notice_version', 'DPDP-2023-v1.0'],
  ];
  const insertSetting = db.prepare('INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)');
  for (const [k, v] of settings) insertSetting.run(k, v, now);

  // Seed 3 Hospitals (Fictional Demonstration Data across India)
  const hospitals = [
    {
      code: 'MV-CHE-01',
      name: 'MedVault Apex Medical Center (Demo)',
      city: 'Chennai',
      area: 'Greams Road, Thousand Lights',
      pin_code: '600006',
      address: '21 Greams Lane, Thousand Lights, Chennai, Tamil Nadu 600006',
      phone: '+91-44-2829-0100',
      email: 'contact@apexdemo.medvault.in',
      lat: 13.0631,
      lng: 80.2516,
      emergency: 1,
    },
    {
      code: 'MV-BLR-02',
      name: 'Sahyadri Care Institute (Demo)',
      city: 'Bengaluru',
      area: 'Indiranagar',
      pin_code: '560038',
      address: '100 Feet Road, HAL 2nd Stage, Indiranagar, Bengaluru, Karnataka 560038',
      phone: '+91-80-4112-0200',
      email: 'care@sahyadridemo.medvault.in',
      lat: 12.9718,
      lng: 77.6412,
      emergency: 1,
    },
    {
      code: 'MV-CBE-03',
      name: 'Kovai Heart & Trauma Hospital (Demo)',
      city: 'Coimbatore',
      area: 'Race Course Road',
      pin_code: '641018',
      address: '45 Race Course Road, Gopalapuram, Coimbatore, Tamil Nadu 641018',
      phone: '+91-422-222-0300',
      email: 'helpdesk@kovaidemo.medvault.in',
      lat: 11.0018,
      lng: 76.9685,
      emergency: 1,
    },
  ];

  const hospitalIds: number[] = [];
  for (const h of hospitals) {
    const res = db
      .prepare(`
      INSERT INTO hospitals (code, name, city, area, pin_code, address, phone, email, latitude, longitude, emergency_available, accreditation, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NABH Demo Standard', ?)
    `)
      .run(h.code, h.name, h.city, h.area, h.pin_code, h.address, h.phone, h.email, h.lat, h.lng, h.emergency, now);
    const hid = Number(res.lastInsertRowid);
    hospitalIds.push(hid);

    db.prepare('INSERT INTO hospital_branches (hospital_id, branch_name, area, city, phone, is_main) VALUES (?, ?, ?, ?, ?, 1)').run(
      hid,
      `${h.name} - Main Campus`,
      h.area,
      h.city,
      h.phone
    );
  }

  // Seed Departments
  const deptSpecs = [
    [hospitalIds[0], 'Cardiology', 'Floor 3', 'Dr. Kavya Raman'],
    [hospitalIds[0], 'Neurology', 'Floor 4', 'Dr. Arjun Menon'],
    [hospitalIds[0], 'Radiology & Diagnostics', 'Floor 1', 'Dr. Sneha Iyer'],
    [hospitalIds[0], 'Emergency & Trauma', 'Ground Floor', 'Dr. Vikram Rao'],
    [hospitalIds[1], 'Orthopedics', 'Floor 2', 'Dr. Vikram Rao'],
    [hospitalIds[1], 'General Medicine', 'Floor 1', 'Dr. Meera Nair'],
    [hospitalIds[2], 'Cardiology', 'Floor 2', 'Dr. Kavya Raman'],
    [hospitalIds[2], 'Emergency & Trauma', 'Ground Floor', 'Dr. Meera Nair'],
  ] as const;

  const deptIds: number[] = [];
  for (const [hid, dname, floor, head] of deptSpecs) {
    const r = db
      .prepare('INSERT INTO departments (hospital_id, name, floor, head_doctor) VALUES (?, ?, ?, ?)')
      .run(hid, dname, floor, head);
    deptIds.push(Number(r.lastInsertRowid));
  }

  // Password hash for demo accounts (DemoPass@123)
  const demoPassHash = bcrypt.hashSync('DemoPass@123', 10);

  const insertUser = db.prepare(`
    INSERT INTO users (name, email, phone, password_hash, role, status, hospital_id, language_pref, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'en', ?)
  `);

  // 1 Super Admin
  const superAdminId = Number(
    insertUser.run('Ananya Krishnan (Super Admin)', 'superadmin@medvault.in', '+91-98400-10001', demoPassHash, 'super_admin', 'active', null, now).lastInsertRowid
  );
  // 1 Hospital Admin
  const hospAdminId = Number(
    insertUser.run('Rajesh Sundaram (Hospital Admin)', 'hospadmin@medvault.in', '+91-98400-10002', demoPassHash, 'hospital_admin', 'active', hospitalIds[0], now).lastInsertRowid
  );
  // 5 Doctors
  const docUsers = [
    { name: 'Dr. Kavya Raman', email: 'dr.kavya@medvault.in', phone: '+91-98400-20001', hid: hospitalIds[0], did: deptIds[0], spec: 'Interventional Cardiology', reg: 'TNMC-88421', exp: 12 },
    { name: 'Dr. Arjun Menon', email: 'dr.arjun@medvault.in', phone: '+91-98400-20002', hid: hospitalIds[0], did: deptIds[1], spec: 'Neurology & Spine', reg: 'TNMC-89104', exp: 10 },
    { name: 'Dr. Sneha Iyer', email: 'dr.sneha@medvault.in', phone: '+91-98400-20003', hid: hospitalIds[0], did: deptIds[2], spec: 'Diagnostic Radiology', reg: 'TNMC-90211', exp: 8 },
    { name: 'Dr. Vikram Rao', email: 'dr.vikram@medvault.in', phone: '+91-98400-20004', hid: hospitalIds[1], did: deptIds[4], spec: 'Orthopedic Surgery', reg: 'KMC-77412', exp: 14 },
    { name: 'Dr. Meera Nair', email: 'dr.meera@medvault.in', phone: '+91-98400-20005', hid: hospitalIds[1], did: deptIds[5], spec: 'Internal Medicine', reg: 'KMC-81209', exp: 9 },
  ];

  const doctorIds: number[] = [];
  const doctorUserIds: number[] = [];
  for (const d of docUsers) {
    const uid = Number(insertUser.run(d.name, d.email, d.phone, demoPassHash, 'doctor', 'active', d.hid, now).lastInsertRowid);
    doctorUserIds.push(uid);
    const did = Number(
      db
        .prepare('INSERT INTO doctors (user_id, hospital_id, department_id, specialty, registration_no, experience_years) VALUES (?, ?, ?, ?, ?, ?)')
        .run(uid, d.hid, d.did, d.spec, d.reg, d.exp).lastInsertRowid
    );
    doctorIds.push(did);
    for (const slot of ['09:30 AM', '10:30 AM', '11:30 AM', '02:30 PM', '04:00 PM']) {
      db.prepare('INSERT INTO appointment_slots (doctor_id, slot_time, is_active) VALUES (?, ?, 1)').run(did, slot);
    }
  }

  // 3 Active Demo Patients
  const patDefs = [
    {
      name: 'Aarav Sharma (Demo Patient)',
      email: 'aarav.sharma@medvault.in',
      phone: '+91-98400-30001',
      hid: hospitalIds[0],
      dob: '1991-05-14',
      gender: 'Male',
      blood: 'O+',
      addr: '14 Anna Nagar East, Chennai 600102',
      emerg: 'Priya Sharma (+91-98400-39901)',
      allergies: 'Penicillin (mild rash)',
      conditions: 'Mild Hypertension, Seasonal Migraine',
    },
    {
      name: 'Divya Lakshmi (Demo Patient)',
      email: 'divya.lakshmi@medvault.in',
      phone: '+91-98400-30002',
      hid: hospitalIds[0],
      dob: '1986-11-22',
      gender: 'Female',
      blood: 'A+',
      addr: '82 Adyar LB Road, Chennai 600020',
      emerg: 'Karthik Lakshmi (+91-98400-39902)',
      allergies: 'Sulfa drugs',
      conditions: 'Type 2 Diabetes (controlled)',
    },
    {
      name: 'Rohan Verma (Demo Patient)',
      email: 'rohan.verma@medvault.in',
      phone: '+91-98400-30003',
      hid: hospitalIds[1],
      dob: '1995-02-09',
      gender: 'Male',
      blood: 'B+',
      addr: '19 Koramangala 4th Block, Bengaluru 560034',
      emerg: 'Neha Verma (+91-98400-39903)',
      allergies: 'None reported',
      conditions: 'ACL Knee Rehabilitation',
    },
  ];

  const patientIds: number[] = [];
  const patientUserIds: number[] = [];
  for (const p of patDefs) {
    const uid = Number(insertUser.run(p.name, p.email, p.phone, demoPassHash, 'patient', 'active', p.hid, now).lastInsertRowid);
    patientUserIds.push(uid);
    const pid = Number(
      db
        .prepare(`
        INSERT INTO patients (user_id, hospital_id, dob, gender, blood_group, address, emergency_contact, allergies, existing_conditions)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
        .run(uid, p.hid, p.dob, p.gender, p.blood, p.addr, p.emerg, p.allergies, p.conditions).lastInsertRowid
    );
    patientIds.push(pid);
  }

  // 1 Insurance Personnel, 1 Authorized Healthcare Personnel, 1 Emergency/AR Caller
  const insuranceUserId = Number(
    insertUser.run('Suresh Menon (Insurance Officer)', 'insurance@medvault.in', '+91-98400-40001', demoPassHash, 'insurance_personnel', 'active', null, now).lastInsertRowid
  );
  const staffUserId = Number(
    insertUser.run('Lakshmi Priya (Diagnostics Coordinator)', 'staff@medvault.in', '+91-98400-50001', demoPassHash, 'healthcare_personnel', 'active', hospitalIds[0], now).lastInsertRowid
  );
  const emergencyUserId = Number(
    insertUser.run('Arvind Kumar (Emergency AR Desk)', 'emergency@medvault.in', '+91-98400-60001', demoPassHash, 'emergency_caller', 'active', hospitalIds[0], now).lastInsertRowid
  );

  // Allocate patients to doctors
  db.prepare('INSERT INTO doctor_patient_assignments (doctor_id, patient_id, hospital_id, purpose, status, assigned_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    doctorIds[0], patientIds[0], hospitalIds[0], 'Cardiology & Hypertension Follow-up', 'active', now
  );
  db.prepare('INSERT INTO doctor_patient_assignments (doctor_id, patient_id, hospital_id, purpose, status, assigned_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    doctorIds[1], patientIds[0], hospitalIds[0], 'Migraine Neurology Consultation', 'active', now
  );
  db.prepare('INSERT INTO doctor_patient_assignments (doctor_id, patient_id, hospital_id, purpose, status, assigned_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    doctorIds[0], patientIds[1], hospitalIds[0], 'Diabetic Cardiac Screening', 'active', now
  );
  db.prepare('INSERT INTO doctor_patient_assignments (doctor_id, patient_id, hospital_id, purpose, status, assigned_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    doctorIds[3], patientIds[2], hospitalIds[1], 'Orthopedic ACL Post-Op Follow-up', 'active', now
  );

  // Seed Genesis Block + Initial Ledger Anchors
  appendLedgerTransaction({
    txType: 'GENESIS',
    recordId: 'MEDVAULT-CHAIN-0',
    documentHash: computeSha256('MEDVAULT-GENESIS-FABRIC-SIM-2026'),
    actorRef: `user:${superAdminId}`,
    metadata: { network: 'medvault-ehr-channel', note: 'Fictional demo ledger initialization' },
  });

  // Seed Medical Records (EHR)
  const rec1Content = 'Fictional Demo Record: Routine blood pressure evaluation (128/82 mmHg). Continue low-sodium diet and morning walk.';
  db.prepare(`
    INSERT INTO medical_records (patient_id, doctor_id, hospital_id, record_type, title, summary, medications, follow_up_date, record_hash, created_at)
    VALUES (?, ?, ?, 'prescription', ?, ?, ?, '2026-12-01', ?, ?)
  `).run(
    patientIds[0],
    doctorIds[0],
    hospitalIds[0],
    'Cardiology Outpatient Prescription (Demo)',
    rec1Content,
    'Telmisartan 40mg OD after breakfast; Atorvastatin 10mg HS',
    computeSha256(rec1Content),
    now
  );

  db.prepare(`
    INSERT INTO medical_records (patient_id, doctor_id, hospital_id, record_type, title, summary, medications, follow_up_date, record_hash, created_at)
    VALUES (?, ?, ?, 'consultation', ?, ?, ?, '2026-12-10', ?, ?)
  `).run(
    patientIds[0],
    doctorIds[1],
    hospitalIds[0],
    'Neurology Migraine Assessment (Demo)',
    'Fictional Demo Note: Episodic migraine without aura. Sleep hygiene and hydration advised. Prior brain MRI requested for baseline.',
    'Sumatriptan 50mg SOS (max 2 tabs/24h)',
    computeSha256('Neurology Migraine Assessment'),
    now
  );

  db.prepare(`
    INSERT INTO medical_records (patient_id, doctor_id, hospital_id, record_type, title, summary, medications, follow_up_date, record_hash, created_at)
    VALUES (?, ?, ?, 'vaccination', ?, ?, ?, null, ?, ?)
  `).run(
    patientIds[1],
    doctorIds[0],
    hospitalIds[0],
    'Annual Influenza Immunization (Demo)',
    'Fictional Demo Record: Quadrivalent influenza vaccine administered in left deltoid without adverse reaction.',
    'Influenza Vaccine 0.5mL IM',
    computeSha256('Annual Influenza Immunization'),
    now
  );

  // Create real private sample files in /uploads/ outside public web dir
  const sampleDoc1Name = 'demo_cardiology_ecg_report.txt';
  const sampleDoc1Path = path.join(UPLOADS_DIR, 'MV_DOC_1001_ecg.txt');
  const sampleDoc1Bytes = Buffer.from(
    'MEDVAULT FICTIONAL DEMO DOCUMENT\nPatient: Aarav Sharma (Demo)\nStudy: 12-Lead ECG & Lipid Panel\nResult: Normal sinus rhythm, HR 72 bpm.\nNote: Demonstration sample record only.\n',
    'utf-8'
  );
  fs.writeFileSync(sampleDoc1Path, sampleDoc1Bytes);
  const doc1Hash = computeSha256(sampleDoc1Bytes);

  const doc1Id = Number(
    db
      .prepare(`
      INSERT INTO medical_documents (doc_uid, patient_id, hospital_id, uploaded_by, category, file_name, stored_path, mime_type, file_size, description, access_classification, sha256_hash, integrity_verified, created_at)
      VALUES (?, ?, ?, ?, 'Lab Report', ?, ?, 'text/plain', ?, ?, 'standard', ?, 1, ?)
    `)
      .run(
        'DOC-MV-1001',
        patientIds[0],
        hospitalIds[0],
        doctorUserIds[0],
        sampleDoc1Name,
        sampleDoc1Path,
        sampleDoc1Bytes.length,
        'Fictional Demo 12-Lead ECG & Baseline Lipid Summary',
        doc1Hash,
        now
      ).lastInsertRowid
  );

  appendLedgerTransaction({
    txType: 'DOCUMENT_REGISTER',
    recordId: 'DOC-MV-1001',
    documentHash: doc1Hash,
    actorRef: `user:${doctorUserIds[0]}`,
    metadata: { category: 'Lab Report', patient_id: patientIds[0] },
  });

  const sampleDoc2Name = 'demo_brain_mri_scan_summary.txt';
  const sampleDoc2Path = path.join(UPLOADS_DIR, 'MV_DOC_1002_mri.txt');
  const sampleDoc2Bytes = Buffer.from(
    'MEDVAULT FICTIONAL DEMO MRI SUMMARY\nPatient: Aarav Sharma (Demo)\nModality: 1.5T MRI Brain (Non-Contrast)\nFindings: Normal ventricular system, no acute infarct or mass lesion.\n',
    'utf-8'
  );
  fs.writeFileSync(sampleDoc2Path, sampleDoc2Bytes);
  const doc2Hash = computeSha256(sampleDoc2Bytes);

  db.prepare(`
    INSERT INTO medical_documents (doc_uid, patient_id, hospital_id, uploaded_by, category, file_name, stored_path, mime_type, file_size, description, access_classification, sha256_hash, integrity_verified, created_at)
    VALUES (?, ?, ?, ?, 'MRI', ?, ?, 'text/plain', ?, ?, 'restricted', ?, 1, ?)
  `).run(
    'DOC-MV-1002',
    patientIds[0],
    hospitalIds[0],
    patientUserIds[0],
    sampleDoc2Name,
    sampleDoc2Path,
    sampleDoc2Bytes.length,
    'Fictional Demo Brain MRI Scan Summary (Patient Uploaded)',
    doc2Hash,
    now
  );

  appendLedgerTransaction({
    txType: 'DOCUMENT_REGISTER',
    recordId: 'DOC-MV-1002',
    documentHash: doc2Hash,
    actorRef: `user:${patientUserIds[0]}`,
    metadata: { category: 'MRI', patient_id: patientIds[0] },
  });

  // Seed Conversations & Messages + Pending Document Request in Chat
  const conv1Id = Number(
    db.prepare('INSERT INTO conversations (title, patient_id, created_at) VALUES (?, ?, ?)').run(
      'Dr. Kavya Raman — Aarav Sharma',
      patientIds[0],
      now
    ).lastInsertRowid
  );
  db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(conv1Id, doctorUserIds[0]);
  db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(conv1Id, patientUserIds[0]);

  const conv2Id = Number(
    db.prepare('INSERT INTO conversations (title, patient_id, created_at) VALUES (?, ?, ?)').run(
      'Dr. Arjun Menon — Aarav Sharma',
      patientIds[0],
      now
    ).lastInsertRowid
  );
  db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(conv2Id, doctorUserIds[1]);
  db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(conv2Id, patientUserIds[0]);

  const req1Id = Number(
    db.prepare(`
      INSERT INTO document_requests (request_uid, requester_id, patient_id, conversation_id, category, description, reason, priority, required_by, status, created_at, updated_at)
      VALUES ('REQ-MV-201', ?, ?, ?, 'MRI', 'Previous Brain MRI Scan Report', 'Needed to verify migraine baseline before adjusting therapy', 'High', '2026-11-24', 'pending', ?, ?)
    `).run(doctorUserIds[1], patientIds[0], conv2Id, now, now).lastInsertRowid
  );

  db.prepare(`
    INSERT INTO messages (conversation_id, sender_id, message_type, content, is_read, created_at)
    VALUES (?, ?, 'text', ?, 1, ?)
  `).run(conv1Id, doctorUserIds[0], 'Hello Aarav, your ECG and lipid panel results look stable. Please continue your morning walks.', now);

  db.prepare(`
    INSERT INTO messages (conversation_id, sender_id, message_type, content, is_read, created_at)
    VALUES (?, ?, 'text', ?, 0, ?)
  `).run(conv1Id, patientUserIds[0], 'Thank you Doctor. Should I repeat the lipid profile next month?', now);

  db.prepare(`
    INSERT INTO messages (conversation_id, sender_id, message_type, content, doc_request_id, is_read, created_at)
    VALUES (?, ?, 'document_request', ?, ?, 0, ?)
  `).run(
    conv2Id,
    doctorUserIds[1],
    'Document Request: Previous Brain MRI Scan Report (Priority: High)',
    req1Id,
    now
  );

  // Seed Appointments
  db.prepare(`
    INSERT INTO appointments (patient_id, doctor_id, hospital_id, department_id, appointment_date, slot_time, reason, status, created_at)
    VALUES (?, ?, ?, ?, '2026-11-22', '10:30 AM', 'Cardiology Follow-up & BP Check (Demo)', 'scheduled', ?)
  `).run(patientIds[0], doctorIds[0], hospitalIds[0], deptIds[0], now);

  db.prepare(`
    INSERT INTO appointments (patient_id, doctor_id, hospital_id, department_id, appointment_date, slot_time, reason, status, created_at)
    VALUES (?, ?, ?, ?, '2026-11-25', '02:30 PM', 'Diabetes & Cardiac Screening (Demo)', 'scheduled', ?)
  `).run(patientIds[1], doctorIds[0], hospitalIds[0], deptIds[0], now);

  // Seed Priority Queue
  const q1Score = calculateAdministrativePriorityScore({ urgencyCategory: 'High', waitMinutes: 25, emergencyFlag: false, resourceLevel: 2 });
  const q2Score = calculateAdministrativePriorityScore({ urgencyCategory: 'Routine', waitMinutes: 15, emergencyFlag: false, resourceLevel: 1 });
  db.prepare(`
    INSERT INTO priority_queue (patient_id, hospital_id, department_id, urgency_category, emergency_flag, resource_level, arrival_time, wait_minutes, priority_score, status, notes)
    VALUES (?, ?, ?, 'High', 0, 2, ?, 25, ?, 'waiting', 'Administrative queue priority — pending cardiology ECG review')
  `).run(patientIds[0], hospitalIds[0], deptIds[0], now, q1Score);

  db.prepare(`
    INSERT INTO priority_queue (patient_id, hospital_id, department_id, urgency_category, emergency_flag, resource_level, arrival_time, wait_minutes, priority_score, status, notes)
    VALUES (?, ?, ?, 'Routine', 0, 1, ?, 15, ?, 'waiting', 'Scheduled outpatient follow-up')
  `).run(patientIds[1], hospitalIds[0], deptIds[0], now, q2Score);

  // Seed Insurance Provider, Policy & Claim
  const provId = Number(
    db.prepare("INSERT INTO insurance_providers (name, code, support_phone) VALUES ('StarHealth Demo Assurance', 'STAR-DEMO-01', '1800-102-4477')").run()
      .lastInsertRowid
  );
  const polId = Number(
    db.prepare(`
      INSERT INTO insurance_policies (patient_id, provider_id, policy_number, plan_name, coverage_amount, valid_until, status)
      VALUES (?, ?, 'POL-MV-90812', 'Family Floater Comprehensive (Demo)', 500000, '2027-08-31', 'active')
    `).run(patientIds[0], provId).lastInsertRowid
  );
  db.prepare(`
    INSERT INTO insurance_claims (claim_uid, patient_id, policy_id, hospital_id, diagnosis_summary, claim_amount, status, reviewer_notes, assigned_officer_id, created_at)
    VALUES ('CLM-MV-301', ?, ?, ?, 'Outpatient Cardiology Diagnostic Evaluation (Demo)', 14500, 'under_review', 'Awaiting supporting diagnostic report if required', ?, ?)
  `).run(patientIds[0], polId, hospitalIds[0], insuranceUserId, now);

  // Seed Grievance
  db.prepare(`
    INSERT INTO grievances (grievance_uid, patient_id, category, description, assigned_admin_id, status, resolution_notes, created_at)
    VALUES ('GRV-MV-401', ?, 'Billing & Insurance', 'Demo Grievance: Requesting itemized breakdown for outpatient diagnostic fee.', ?, 'in_progress', 'Assigned to hospital billing desk for verification.', ?)
  `).run(patientIds[0], hospAdminId, now);

  // Seed Family Member & Consent
  db.prepare(`
    INSERT INTO family_members (patient_id, member_name, relation, email, phone, identity_verified, can_view_appointments, can_view_prescriptions, can_view_diagnostics, can_emergency_access, expires_at, status, created_at)
    VALUES (?, 'Priya Sharma', 'Spouse', 'priya.sharma@example.in', '+91-98400-39901', 1, 1, 1, 0, 1, '2027-11-17T00:00:00.000Z', 'active', ?)
  `).run(patientIds[0], now);

  db.prepare(`
    INSERT INTO consent_records (patient_id, grantee_type, grantee_id, purpose, scope, status, granted_at, expires_at)
    VALUES (?, 'family_member', 1, 'Caregiver appointment & prescription coordination', 'appointments,prescriptions,emergency_min', 'active', ?, '2027-11-17T00:00:00.000Z')
  `).run(patientIds[0], now);

  // Seed Notifications
  createNotification({
    userId: patientUserIds[0],
    title: 'Document Request from Dr. Arjun Menon',
    message: 'Requested Previous Brain MRI Scan Report (Priority: High)',
    category: 'document_request',
    targetTab: 'chat',
  });
  createNotification({
    userId: doctorUserIds[0],
    title: 'Upcoming Cardiology Appointment',
    message: 'Aarav Sharma scheduled for 2026-11-22 at 10:30 AM',
    category: 'appointment',
    targetTab: 'appointments',
  });

  // Seed Initial Audit Logs
  writeAuditLog({
    actorId: doctorUserIds[0],
    actorName: 'Dr. Kavya Raman',
    actorRole: 'doctor',
    patientId: patientIds[0],
    hospitalId: hospitalIds[0],
    action: 'DOCUMENT_UPLOAD',
    resourceType: 'medical_document',
    resourceId: 'DOC-MV-1001',
    details: 'Uploaded demo ECG report and anchored SHA-256 hash to ledger',
  });
  writeAuditLog({
    actorId: patientUserIds[0],
    actorName: 'Aarav Sharma (Demo Patient)',
    actorRole: 'patient',
    patientId: patientIds[0],
    hospitalId: hospitalIds[0],
    action: 'CONSENT_GRANTED',
    resourceType: 'family_consent',
    resourceId: 'FAM-1',
    details: 'Granted granular appointment & prescription view to Priya Sharma (Spouse)',
  });
  writeAuditLog({
    actorId: superAdminId,
    actorName: 'Ananya Krishnan (Super Admin)',
    actorRole: 'super_admin',
    action: 'SYSTEM_SEED_INIT',
    resourceType: 'system',
    resourceId: 'MEDVAULT-INIT',
    details: 'Initialized fictional demonstration dataset with RBAC/TBAC policies',
  });
}

function syncDistrictHospitalsDirectory(): void {
  const existingCount = (
    db.prepare("SELECT COUNT(*) as c FROM hospitals WHERE code LIKE 'CHN-%' OR code LIKE 'TLR-%'").get() as { c: number }
  ).c;

  const now = new Date().toISOString();

  // Backfill district/facility_type on initial 3 demo hospitals if empty
  db.prepare("UPDATE hospitals SET district = 'Chennai', facility_type = 'Private', specialties = 'Cardiology, Neurology, Radiology & Diagnostics, Emergency & Trauma' WHERE code = 'MV-CHE-01' AND district = ''").run();
  db.prepare("UPDATE hospitals SET district = 'Bengaluru Urban', facility_type = 'Private', specialties = 'Orthopedics, General Medicine' WHERE code = 'MV-BLR-02' AND district = ''").run();
  db.prepare("UPDATE hospitals SET district = 'Coimbatore', facility_type = 'Private', specialties = 'Cardiology, Emergency & Trauma' WHERE code = 'MV-CBE-03' AND district = ''").run();

  if (existingCount >= DISTRICT_HOSPITALS_DIRECTORY.length) {
    return;
  }

  const insertHospital = db.prepare(`
    INSERT OR IGNORE INTO hospitals (
      code, name, city, district, facility_type, area, pin_code, address,
      phone, email, latitude, longitude, emergency_available, accreditation, specialties, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const findByCode = db.prepare('SELECT id FROM hospitals WHERE code = ?');
  const countBranches = db.prepare('SELECT COUNT(*) as c FROM hospital_branches WHERE hospital_id = ?');
  const insertBranch = db.prepare(
    'INSERT INTO hospital_branches (hospital_id, branch_name, area, city, phone, is_main) VALUES (?, ?, ?, ?, ?, 1)'
  );
  const countDepts = db.prepare('SELECT COUNT(*) as c FROM departments WHERE hospital_id = ?');
  const insertDept = db.prepare(
    'INSERT INTO departments (hospital_id, name, floor, head_doctor) VALUES (?, ?, ?, ?)'
  );

  const tx = db.transaction(() => {
    for (const h of DISTRICT_HOSPITALS_DIRECTORY) {
      const accreditation =
        h.facility_type === 'Public'
          ? `Public Healthcare (${h.district} District Directory)`
          : `Private Healthcare (${h.district} District Directory)`;
      const phone = h.district === 'Chennai' ? '+91-44-2530-5000' : '+91-44-2766-0100';
      const emailSlug = h.code.toLowerCase();

      insertHospital.run(
        h.code,
        h.name,
        h.city,
        h.district,
        h.facility_type,
        h.area,
        h.pin_code,
        h.address,
        phone,
        `${emailSlug}@directory.medvault.in`,
        h.latitude,
        h.longitude,
        h.emergency_available,
        accreditation,
        h.specialties,
        now
      );

      const row = findByCode.get(h.code) as { id: number } | undefined;
      if (!row) continue;

      if ((countBranches.get(row.id) as { c: number }).c === 0) {
        insertBranch.run(row.id, `${h.name} - Main`, h.area, h.city, phone);
      }

      if ((countDepts.get(row.id) as { c: number }).c === 0) {
        const specs = h.specialties
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 6);
        specs.forEach((spec, idx) => {
          insertDept.run(row.id, spec, idx === 0 ? 'Ground Floor' : `Floor ${idx}`, '');
        });
      }
    }

    db.prepare('INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (2, ?, ?)').run(
      'chennai_thiruvallur_hospitals_directory_108',
      now
    );
  });

  tx();
}

function syncChennaiZoneDirectory(): void {
  const migration = db.prepare('SELECT 1 FROM schema_migrations WHERE version = 3').get();
  if (migration) return;

  const now = new Date().toISOString();
  const existingRows = db.prepare('SELECT id, name, district FROM hospitals').all() as Array<{
    id: number;
    name: string;
    district: string;
  }>;
  const existingByNorm = new Map<string, number>();
  for (const row of existingRows) {
    const norm = row.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (norm && !existingByNorm.has(norm)) {
      existingByNorm.set(norm, row.id);
    }
  }

  const updateExistingZone = db.prepare(
    'UPDATE hospitals SET zone = ?, ward = ?, facility_category = ? WHERE id = ? AND zone = ?'
  );
  const insertFacility = db.prepare(`
    INSERT OR IGNORE INTO hospitals (
      code, name, city, district, facility_type, facility_category, zone, ward,
      area, pin_code, address, phone, email, latitude, longitude,
      emergency_available, accreditation, specialties, created_at
    ) VALUES (?, ?, 'Chennai', 'Chennai', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const findByCode = db.prepare('SELECT id FROM hospitals WHERE code = ?');
  const countBranches = db.prepare('SELECT COUNT(*) as c FROM hospital_branches WHERE hospital_id = ?');
  const insertBranch = db.prepare(
    'INSERT INTO hospital_branches (hospital_id, branch_name, area, city, phone, is_main) VALUES (?, ?, ?, ?, ?, 1)'
  );
  const countDepts = db.prepare('SELECT COUNT(*) as c FROM departments WHERE hospital_id = ?');
  const insertDept = db.prepare(
    'INSERT INTO departments (hospital_id, name, floor, head_doctor) VALUES (?, ?, ?, ?)'
  );

  const tx = db.transaction(() => {
    for (const item of CHENNAI_ZONE_CLINICS_DIRECTORY) {
      const norm = item.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      const existingId = existingByNorm.get(norm);
      if (existingId) {
        updateExistingZone.run(item.zone, item.ward, item.facility_category, existingId, '');
        continue;
      }

      const accreditation =
        item.facility_category === 'clinic'
          ? `Chennai Zone Clinic (${item.zone} · Ward ${item.ward})`
          : `Chennai Zone Hospital (${item.zone} · Ward ${item.ward})`;
      const emailSlug = item.code.toLowerCase();

      insertFacility.run(
        item.code,
        item.name,
        item.facility_type,
        item.facility_category,
        item.zone,
        item.ward,
        item.area,
        item.pin_code,
        item.address,
        item.phone,
        `${emailSlug}@directory.medvault.in`,
        item.latitude,
        item.longitude,
        item.emergency_available,
        accreditation,
        item.specialties,
        now
      );

      const inserted = findByCode.get(item.code) as { id: number } | undefined;
      if (!inserted) continue;
      existingByNorm.set(norm, inserted.id);

      if ((countBranches.get(inserted.id) as { c: number }).c === 0) {
        insertBranch.run(inserted.id, `${item.name} - Main`, item.area, 'Chennai', item.phone);
      }
      if ((countDepts.get(inserted.id) as { c: number }).c === 0) {
        const specs = item.specialties
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 4);
        if (specs.length === 0) specs.push('General Medicine');
        specs.forEach((spec, idx) => {
          insertDept.run(inserted.id, spec, idx === 0 ? 'Ground Floor' : `Floor ${idx}`, '');
        });
      }
    }

    db.prepare('INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (3, ?, ?)').run(
      'chennai_zone_clinics_directory_801',
      now
    );
  });

  tx();
}

function syncInitialBedCapacities(): void {
  const unseededBeds = db
    .prepare(
      "SELECT id, code, facility_type, facility_category, emergency_available FROM hospitals WHERE capacity_updated_at = '' ORDER BY id ASC"
    )
    .all() as Array<{
    id: number;
    code: string;
    facility_type: string;
    facility_category: string;
    emergency_available: number;
  }>;

  if (unseededBeds.length === 0) return;

  const now = new Date().toISOString();
  const updateCapacity = db.prepare(
    'UPDATE hospitals SET total_beds = ?, available_beds = ?, capacity_updated_at = ? WHERE id = ?'
  );
  const seedBedTx = db.transaction(() => {
    for (const h of unseededBeds) {
      let total = h.facility_type === 'Public' ? 180 : 120;
      let available = h.facility_type === 'Public' ? 52 : 44;

      if (h.facility_category === 'clinic') {
        total = 6 + (h.id % 15);
        if (h.id % 11 === 0) {
          available = 0;
        } else if (h.id % 8 === 0) {
          available = 1;
        } else {
          available = Math.max(2, total - (h.id % 4) - 1);
        }
      } else if (h.code === 'MV-CHE-01') {
        total = 120;
        available = 48;
      } else if (h.code === 'CHN-PUB-01') {
        total = 350;
        available = 64;
      } else if (h.id % 9 === 0) {
        // Full capacity sample hospitals (Red)
        total = h.facility_type === 'Public' ? 140 : 90;
        available = 0;
      } else if (h.id % 7 === 0) {
        // Limited capacity sample hospitals (Amber <= 15%)
        total = 120;
        available = 10;
      } else {
        total = h.facility_type === 'Public' ? 160 + (h.id % 5) * 20 : 80 + (h.id % 6) * 15;
        available = Math.max(18, Math.round(total * (0.28 + ((h.id % 4) * 0.08))));
      }

      updateCapacity.run(total, available, now, h.id);
    }
  });
  seedBedTx();
}
