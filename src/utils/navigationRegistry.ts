import type { DashboardTabId, UserRole } from '../types/medvault';

export interface RoleTabItem {
  id: DashboardTabId;
  labelKey: string;
}

/**
 * Strict role-based dashboard tabs.
 * CRITICAL: Only `super_admin` has access to the `blockchain` tab & settings.
 * Patients and all other roles never see blockchain settings or technical hashes.
 */
export const ROLE_TABS: Record<UserRole, RoleTabItem[]> = {
  super_admin: [
    { id: 'overview', labelKey: 'tab.overview' },
    { id: 'hospitals', labelKey: 'tab.hospitals' },
    { id: 'users', labelKey: 'tab.users' },
    { id: 'policies', labelKey: 'tab.policies' },
    { id: 'blockchain', labelKey: 'tab.blockchain' },
    { id: 'audit', labelKey: 'tab.audit' },
    { id: 'priority_config', labelKey: 'tab.priority_config' },
    { id: 'notifications_i18n', labelKey: 'tab.notifications_i18n' },
    { id: 'geocare', labelKey: 'tab.geocare' },
    { id: 'emergency', labelKey: 'tab.emergency' },
    { id: 'profile', labelKey: 'tab.profile' },
  ],
  hospital_admin: [
    { id: 'overview', labelKey: 'tab.overview' },
    { id: 'hospitals', labelKey: 'tab.hospitals' },
    { id: 'bulk_import', labelKey: 'tab.bulk_import' },
    { id: 'appointments', labelKey: 'tab.appointments' },
    { id: 'priority_queue', labelKey: 'tab.priority_queue' },
    { id: 'doc_requests', labelKey: 'tab.doc_requests' },
    { id: 'grievances', labelKey: 'tab.grievances' },
    { id: 'audit', labelKey: 'tab.audit' },
    { id: 'emergency', labelKey: 'tab.emergency' },
    { id: 'geocare', labelKey: 'tab.geocare' },
    { id: 'profile', labelKey: 'tab.profile' },
  ],
  doctor: [
    { id: 'overview', labelKey: 'tab.overview' },
    { id: 'records', labelKey: 'tab.records' },
    { id: 'appointments', labelKey: 'tab.appointments' },
    { id: 'chat', labelKey: 'tab.chat' },
    { id: 'doc_requests', labelKey: 'tab.doc_requests' },
    { id: 'priority_queue', labelKey: 'tab.priority_queue' },
    { id: 'geocare', labelKey: 'tab.geocare' },
    { id: 'profile', labelKey: 'tab.profile' },
  ],
  patient: [
    { id: 'overview', labelKey: 'tab.overview' },
    { id: 'records', labelKey: 'tab.records' },
    { id: 'appointments', labelKey: 'tab.appointments' },
    { id: 'chat', labelKey: 'tab.chat' },
    { id: 'geocare', labelKey: 'tab.geocare' },
    { id: 'insurance', labelKey: 'tab.insurance' },
    { id: 'grievances', labelKey: 'tab.grievances' },
    { id: 'family_consent', labelKey: 'tab.family_consent' },
    { id: 'emergency', labelKey: 'tab.emergency' },
    { id: 'profile', labelKey: 'tab.profile' },
  ],
  insurance_personnel: [
    { id: 'overview', labelKey: 'tab.overview' },
    { id: 'insurance', labelKey: 'tab.insurance' },
    { id: 'doc_requests', labelKey: 'tab.doc_requests' },
    { id: 'chat', labelKey: 'tab.chat' },
    { id: 'profile', labelKey: 'tab.profile' },
  ],
  healthcare_personnel: [
    { id: 'overview', labelKey: 'tab.overview' },
    { id: 'verification', labelKey: 'tab.verification' },
    { id: 'priority_queue', labelKey: 'tab.priority_queue' },
    { id: 'chat', labelKey: 'tab.chat' },
    { id: 'geocare', labelKey: 'tab.geocare' },
    { id: 'profile', labelKey: 'tab.profile' },
  ],
  emergency_caller: [
    { id: 'overview', labelKey: 'tab.overview' },
    { id: 'emergency', labelKey: 'tab.emergency' },
    { id: 'geocare', labelKey: 'tab.geocare' },
    { id: 'priority_queue', labelKey: 'tab.priority_queue' },
    { id: 'profile', labelKey: 'tab.profile' },
  ],
};

export function isTabAllowedForRole(role: UserRole, tab: DashboardTabId): boolean {
  if (tab === 'blockchain' && role !== 'super_admin') {
    return false;
  }
  if (tab === 'audit' && role !== 'super_admin' && role !== 'hospital_admin') {
    return false;
  }
  return ROLE_TABS[role].some((item) => item.id === tab);
}
