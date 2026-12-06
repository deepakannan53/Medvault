import type { UserRole } from '../../src/types/medvault';

export type PermissionAction =
  | 'hospitals:manage'
  | 'hospitals:read'
  | 'users:manage_all'
  | 'users:manage_hospital'
  | 'patients:bulk_import'
  | 'patients:activate'
  | 'patients:allocate'
  | 'ehr:read'
  | 'ehr:write'
  | 'ehr:read_emergency_min'
  | 'document:upload'
  | 'document:download'
  | 'document:request'
  | 'document:approve'
  | 'document:verify'
  | 'appointments:book'
  | 'appointments:manage'
  | 'chat:access'
  | 'blockchain:view_hashes'
  | 'blockchain:manage_settings'
  | 'audit:view_all'
  | 'audit:view_hospital'
  | 'audit:view_own'
  | 'audit:blockchain'
  | 'insurance:manage'
  | 'insurance:submit_claim'
  | 'grievance:submit'
  | 'grievance:resolve'
  | 'family_consent:manage'
  | 'emergency:break_glass'
  | 'emergency:review'
  | 'priority:view'
  | 'priority:configure'
  | 'policies:manage'
  | 'translations:manage';

export const ROLE_PERMISSIONS: Record<UserRole, PermissionAction[]> = {
  super_admin: [
    'hospitals:manage',
    'hospitals:read',
    'users:manage_all',
    'users:manage_hospital',
    'patients:bulk_import',
    'patients:activate',
    'patients:allocate',
    'ehr:read',
    'document:verify',
    'appointments:manage',
    'blockchain:view_hashes',
    'blockchain:manage_settings',
    'audit:view_all',
    'audit:view_hospital',
    'audit:blockchain',
    'grievance:resolve',
    'emergency:review',
    'priority:view',
    'priority:configure',
    'policies:manage',
    'translations:manage',
  ],
  hospital_admin: [
    'hospitals:manage',
    'hospitals:read',
    'users:manage_hospital',
    'patients:bulk_import',
    'patients:activate',
    'patients:allocate',
    'appointments:manage',
    'document:verify',
    'audit:view_hospital',
    'audit:blockchain',
    'grievance:resolve',
    'emergency:review',
    'priority:view',
    'priority:configure',
  ],
  doctor: [
    'hospitals:read',
    'ehr:read',
    'ehr:write',
    'document:upload',
    'document:download',
    'document:request',
    'document:approve',
    'appointments:manage',
    'chat:access',
    'priority:view',
  ],
  patient: [
    'hospitals:read',
    'ehr:read',
    'document:upload',
    'document:download',
    'document:approve',
    'appointments:book',
    'chat:access',
    'insurance:submit_claim',
    'grievance:submit',
    'family_consent:manage',
  ],
  insurance_personnel: [
    'hospitals:read',
    'document:request',
    'document:download',
    'insurance:manage',
    'chat:access',
    'audit:view_own',
  ],
  healthcare_personnel: [
    'hospitals:read',
    'document:upload',
    'document:verify',
    'document:download',
    'chat:access',
    'priority:view',
  ],
  emergency_caller: [
    'hospitals:read',
    'ehr:read_emergency_min',
    'emergency:break_glass',
    'priority:view',
  ],
};

export interface AccessActor {
  userId: number;
  role: UserRole;
  hospitalId?: number | null;
  patientId?: number | null;
  doctorId?: number | null;
  status: string;
}

export interface AccessContext {
  action: PermissionAction;
  targetPatientId?: number | null;
  targetHospitalId?: number | null;
  isAssignedDoctor?: boolean;
  hasActiveGrant?: boolean;
  grantExpiresAt?: string | null;
  hasActiveEmergencyBreakGlass?: boolean;
  emergencyExpiresAt?: string | null;
  hasActiveClaimScope?: boolean;
  consentActive?: boolean;
  taskStatus?: 'active' | 'expired' | 'revoked';
  nowIso?: string;
}

export interface AccessDecision {
  allowed: boolean;
  reason: string;
  scope: 'full' | 'restricted' | 'emergency_min' | 'none';
}

export function hasRolePermission(role: UserRole, action: PermissionAction): boolean {
  const perms = ROLE_PERMISSIONS[role];
  if (!perms) return false;
  return perms.includes(action);
}

export function evaluateAccess(actor: AccessActor | null, ctx: AccessContext): AccessDecision {
  // 1. User authentication & active account check
  if (!actor || !actor.userId) {
    return { allowed: false, reason: 'Authentication required', scope: 'none' };
  }
  if (actor.status !== 'active') {
    return { allowed: false, reason: 'Account is not active', scope: 'none' };
  }

  // 2. Strict Blockchain Isolation: ONLY Super Administrator can view technical hashes or manage blockchain settings
  if (ctx.action === 'blockchain:view_hashes' || ctx.action === 'blockchain:manage_settings') {
    if (actor.role !== 'super_admin') {
      return {
        allowed: false,
        reason: 'Only Super Administrator can access blockchain settings and technical hashes',
        scope: 'none',
      };
    }
    return { allowed: true, reason: 'Super Administrator blockchain policy verified', scope: 'full' };
  }

  // 3. RBAC check
  if (!hasRolePermission(actor.role, ctx.action)) {
    return {
      allowed: false,
      reason: `Role '${actor.role}' is not permitted to perform '${ctx.action}'`,
      scope: 'none',
    };
  }

  // 4. Task & expiration check (TBAC)
  if (ctx.taskStatus === 'expired' || ctx.taskStatus === 'revoked') {
    return {
      allowed: false,
      reason: `Task authorization is ${ctx.taskStatus}`,
      scope: 'none',
    };
  }

  const nowMs = ctx.nowIso ? Date.parse(ctx.nowIso) : Date.now();

  // 5. Role-specific TBAC rules
  if (actor.role === 'super_admin') {
    return { allowed: true, reason: 'Super Administrator platform policy', scope: 'full' };
  }

  if (actor.role === 'hospital_admin') {
    // Hospital administrators must NOT automatically receive unrestricted access to every patient's clinical EHR
    if (ctx.action === 'ehr:read' || ctx.action === 'ehr:write') {
      return {
        allowed: false,
        reason: 'Hospital administrators cannot access unrestricted clinical records',
        scope: 'none',
      };
    }
    if (ctx.targetHospitalId && actor.hospitalId && ctx.targetHospitalId !== actor.hospitalId) {
      return {
        allowed: false,
        reason: 'Cross-hospital administrative access is denied',
        scope: 'none',
      };
    }
    return { allowed: true, reason: 'Hospital administration scope verified', scope: 'restricted' };
  }

  if (actor.role === 'patient') {
    if (ctx.targetPatientId != null && actor.patientId !== ctx.targetPatientId) {
      return {
        allowed: false,
        reason: 'Patients can only access their own records and requests',
        scope: 'none',
      };
    }
    return { allowed: true, reason: 'Patient resource ownership verified', scope: 'full' };
  }

  if (actor.role === 'doctor') {
    if (ctx.action === 'ehr:read' || ctx.action === 'ehr:write' || ctx.action === 'document:download' || ctx.action === 'document:request') {
      if (ctx.action === 'document:download' && ctx.hasActiveGrant) {
        if (ctx.grantExpiresAt && Date.parse(ctx.grantExpiresAt) < nowMs) {
          return { allowed: false, reason: 'Document download grant has expired', scope: 'none' };
        }
        return { allowed: true, reason: 'Active patient-approved document grant verified', scope: 'restricted' };
      }
      if (!ctx.isAssignedDoctor) {
        return {
          allowed: false,
          reason: 'Doctor is not assigned to this patient (TBAC assignment required)',
          scope: 'none',
        };
      }
      if (ctx.consentActive === false) {
        return {
          allowed: false,
          reason: 'Patient consent is revoked or inactive',
          scope: 'none',
        };
      }
      return { allowed: true, reason: 'Assigned doctor consultation task verified', scope: 'full' };
    }
    return { allowed: true, reason: 'Doctor role task permitted', scope: 'restricted' };
  }

  if (actor.role === 'insurance_personnel') {
    if (ctx.action === 'ehr:read' || ctx.action === 'ehr:write') {
      return {
        allowed: false,
        reason: 'Insurance personnel cannot access unrestricted clinical medical history',
        scope: 'none',
      };
    }
    if (ctx.action === 'document:download') {
      if (!ctx.hasActiveClaimScope || !ctx.hasActiveGrant) {
        return {
          allowed: false,
          reason: 'Insurance download requires an approved claim-scoped document grant',
          scope: 'none',
        };
      }
      if (ctx.grantExpiresAt && Date.parse(ctx.grantExpiresAt) < nowMs) {
        return { allowed: false, reason: 'Claim document access grant has expired', scope: 'none' };
      }
      return { allowed: true, reason: 'Claim-scoped approved document access verified', scope: 'restricted' };
    }
    return { allowed: true, reason: 'Insurance claim workflow verified', scope: 'restricted' };
  }

  if (actor.role === 'healthcare_personnel') {
    if (ctx.action === 'document:download' && !ctx.hasActiveGrant && !ctx.isAssignedDoctor) {
      if (ctx.targetHospitalId && actor.hospitalId && ctx.targetHospitalId !== actor.hospitalId) {
        return { allowed: false, reason: 'Diagnostic scope limited to assigned hospital', scope: 'none' };
      }
    }
    return { allowed: true, reason: 'Authorized healthcare personnel duty verified', scope: 'restricted' };
  }

  if (actor.role === 'emergency_caller') {
    if (ctx.action === 'ehr:read') {
      return {
        allowed: false,
        reason: 'Emergency callers only receive minimum-necessary emergency information',
        scope: 'none',
      };
    }
    if (ctx.action === 'ehr:read_emergency_min') {
      if (!ctx.hasActiveEmergencyBreakGlass) {
        return {
          allowed: false,
          reason: 'Approved break-glass emergency justification required',
          scope: 'none',
        };
      }
      if (ctx.emergencyExpiresAt && Date.parse(ctx.emergencyExpiresAt) < nowMs) {
        return {
          allowed: false,
          reason: 'Temporary emergency break-glass access has expired',
          scope: 'none',
        };
      }
      return {
        allowed: true,
        reason: 'Temporary break-glass minimum-necessary emergency access verified',
        scope: 'emergency_min',
      };
    }
    return { allowed: true, reason: 'Emergency workflow permitted', scope: 'restricted' };
  }

  return { allowed: false, reason: 'Access denied by default policy', scope: 'none' };
}
