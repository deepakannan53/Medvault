export type UserRole =
  | 'super_admin'
  | 'hospital_admin'
  | 'doctor'
  | 'patient'
  | 'insurance_personnel'
  | 'healthcare_personnel'
  | 'emergency_caller';

export type LanguageCode = 'en' | 'ta' | 'hi';

export type DashboardTabId =
  | 'overview'
  | 'hospitals'
  | 'users'
  | 'policies'
  | 'blockchain'
  | 'audit'
  | 'priority_config'
  | 'notifications_i18n'
  | 'bulk_import'
  | 'appointments'
  | 'priority_queue'
  | 'doc_requests'
  | 'records'
  | 'chat'
  | 'geocare'
  | 'insurance'
  | 'grievances'
  | 'family_consent'
  | 'emergency'
  | 'verification'
  | 'profile';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  status: 'active' | 'pending_activation' | 'suspended';
  hospital_id: number | null;
  hospital_name?: string | null;
  language_pref: LanguageCode;
  patient_id?: number | null;
  doctor_id?: number | null;
}

export interface Hospital {
  id: number;
  code: string;
  name: string;
  city: string;
  district?: string;
  facility_type?: string;
  facility_category?: 'hospital' | 'clinic';
  zone?: string;
  ward?: string;
  location_verified?: number;
  area: string;
  pin_code: string;
  address: string;
  phone: string;
  email: string;
  latitude: number;
  longitude: number;
  emergency_available: number;
  accreditation: string;
  specialties?: string;
  total_beds?: number;
  available_beds?: number;
  capacity_status?: 'available' | 'limited' | 'full';
  capacity_updated_at?: string;
  branches_count?: number;
  departments?: Department[];
  distance_km?: number;
}

export interface Department {
  id: number;
  hospital_id: number;
  name: string;
  floor: string;
  head_doctor?: string;
}

export interface PatientProfile {
  id: number;
  user_id: number;
  name: string;
  email: string;
  phone: string;
  dob: string;
  gender: string;
  blood_group: string;
  address: string;
  emergency_contact: string;
  allergies: string;
  existing_conditions: string;
  hospital_id: number;
  hospital_code?: string;
  hospital_name?: string;
  status: string;
}

export interface MedicalRecord {
  id: number;
  patient_id: number;
  patient_name?: string;
  doctor_id: number | null;
  doctor_name?: string;
  hospital_id: number;
  hospital_name?: string;
  record_type: 'prescription' | 'consultation' | 'diagnostic' | 'hospitalization' | 'discharge' | 'vaccination';
  title: string;
  summary: string;
  medications: string;
  follow_up_date: string | null;
  created_at: string;
  integrity_verified: boolean;
}

export interface MedicalDocument {
  id: number;
  doc_uid: string;
  patient_id: number;
  patient_name?: string;
  hospital_id: number;
  hospital_name?: string;
  uploaded_by: number;
  uploader_name?: string;
  category: 'Prescription' | 'MRI' | 'X-Ray' | 'Lab Report' | 'Discharge Summary' | 'Insurance Claim' | 'Other';
  file_name: string;
  mime_type: string;
  file_size: number;
  description: string;
  access_classification: 'standard' | 'restricted' | 'emergency_min';
  integrity_verified: boolean;
  // sha256_hash is strictly omitted for non-super_admin responses
  sha256_hash?: string;
  created_at: string;
}

export interface DocumentRequestItem {
  id: number;
  request_uid: string;
  requester_id: number;
  requester_name: string;
  requester_role: UserRole;
  patient_id: number;
  patient_name: string;
  conversation_id: number | null;
  claim_id: number | null;
  category: string;
  description: string;
  reason: string;
  priority: 'Low' | 'Normal' | 'High' | 'Urgent';
  required_by: string;
  status: 'pending' | 'approved' | 'rejected' | 'clarification_requested';
  document_id: number | null;
  document_name?: string;
  grant_expires_at?: string | null;
  clarification_note?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AppointmentItem {
  id: number;
  patient_id: number;
  patient_name: string;
  doctor_id: number;
  doctor_name: string;
  doctor_specialty: string;
  hospital_id: number;
  hospital_name: string;
  department_id: number;
  department_name: string;
  appointment_date: string;
  slot_time: string;
  reason: string;
  status: 'scheduled' | 'completed' | 'cancelled' | 'rescheduled';
  created_at: string;
}

export interface ConversationItem {
  id: number;
  title: string;
  patient_id: number;
  patient_name: string;
  other_user_id: number;
  other_user_name: string;
  other_user_role: UserRole;
  last_message?: string;
  last_message_at?: string;
  unread_count: number;
}

export interface ChatMessageItem {
  id: number;
  conversation_id: number;
  sender_id: number;
  sender_name: string;
  sender_role: UserRole;
  message_type: 'text' | 'attachment' | 'document_request' | 'appointment_reminder';
  content: string;
  attachment_doc_id?: number | null;
  attachment_name?: string | null;
  doc_request_id?: number | null;
  doc_request?: DocumentRequestItem | null;
  is_read: number;
  created_at: string;
}

export interface BlockchainBlockItem {
  block_index: number;
  previous_hash: string;
  current_hash: string;
  timestamp: string;
  tx_type: string;
  record_id: string;
  document_hash: string;
  actor_ref: string;
  metadata: string;
}

export interface AuditLogItem {
  id: number;
  actor_id: number | null;
  actor_name: string;
  actor_role: string;
  patient_id: number | null;
  patient_name?: string | null;
  hospital_id: number | null;
  action: string;
  resource_type: string;
  resource_id: string;
  status: 'success' | 'denied' | 'warning';
  details: string;
  ip_address: string;
  created_at: string;
  blockchain_hash?: string;
}

export interface BlockchainAuditBlockEntry {
  block_index: number;
  tx_uid: string;
  timestamp: string;
  tx_type: string;
  record_id: string;
  actor_ref: string;
  actor_name: string;
  document_hash: string;
  previous_hash: string;
  current_hash: string;
  integrity_status: 'Verified' | 'Tampered';
  metadata: string;
}

export interface BlockchainAuditResponse {
  verification: {
    valid: boolean;
    totalBlocks: number;
    verifiedBlocks: number;
    brokenAtBlock: number | null;
    errors: string[];
  };
  summary: {
    totalBlocks: number;
    totalTransactions: number;
    totalOperations: number;
    valid: boolean;
    latestBlockHash?: string;
  };
  blocks: BlockchainAuditBlockEntry[];
  operations: AuditLogItem[];
}

export interface PriorityQueueItem {
  id: number;
  patient_id: number;
  patient_name: string;
  hospital_id: number;
  hospital_name?: string;
  department_id: number;
  department_name?: string;
  urgency_category: 'Routine' | 'Moderate' | 'High' | 'Emergency';
  emergency_flag: number;
  resource_level: number;
  arrival_time: string;
  wait_minutes: number;
  priority_score: number;
  status: 'waiting' | 'in_consultation' | 'completed';
  notes: string;
}

export interface InsuranceClaimItem {
  id: number;
  claim_uid: string;
  patient_id: number;
  patient_name: string;
  policy_id: number;
  policy_number: string;
  provider_name: string;
  hospital_id: number;
  hospital_name: string;
  diagnosis_summary: string;
  claim_amount: number;
  status: 'submitted' | 'under_review' | 'docs_requested' | 'approved' | 'rejected';
  reviewer_notes: string;
  created_at: string;
}

export interface GrievanceItem {
  id: number;
  grievance_uid: string;
  patient_id: number;
  patient_name: string;
  category: string;
  description: string;
  assigned_admin_id: number | null;
  assigned_admin_name?: string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  resolution_notes: string;
  closed_at: string | null;
  created_at: string;
}

export interface FamilyMemberItem {
  id: number;
  patient_id: number;
  member_name: string;
  relation: string;
  email: string;
  phone: string;
  identity_verified: number;
  can_view_appointments: number;
  can_view_prescriptions: number;
  can_view_diagnostics: number;
  can_emergency_access: number;
  expires_at: string;
  status: 'active' | 'revoked' | 'expired';
  created_at: string;
}

export interface EmergencyAccessItem {
  id: number;
  request_uid: string;
  caller_id: number;
  caller_name: string;
  patient_id: number;
  patient_name: string;
  justification: string;
  emergency_type: string;
  status: 'active' | 'expired' | 'reviewed';
  granted_at: string;
  expires_at: string;
  reviewed_by?: number | null;
  review_notes?: string | null;
}
