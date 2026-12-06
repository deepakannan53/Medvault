from enum import Enum
from typing import Dict, Set


class UserRole(str, Enum):
    SUPER_ADMIN = "super_admin"
    HOSPITAL_ADMIN = "hospital_admin"
    DOCTOR = "doctor"
    PATIENT = "patient"
    INSURANCE_PERSONNEL = "insurance_personnel"
    HEALTHCARE_PERSONNEL = "healthcare_personnel"
    EMERGENCY_CALLER = "emergency_caller"


ROLE_PERMISSIONS: Dict[UserRole, Set[str]] = {
    UserRole.SUPER_ADMIN: {
        "hospitals:manage",
        "users:manage",
        "policies:manage",
        "blockchain:view_hashes",
        "blockchain:manage_settings",
        "blockchain:verify",
        "audit:read_all",
        "audit:export",
        "priority:configure",
        "broadcast:send",
        "system:backup",
        "emergency:review_post_access",
    },
    UserRole.HOSPITAL_ADMIN: {
        "hospitals:manage_own",
        "patients:allocate",
        "patients:bulk_import",
        "appointments:manage_hospital",
        "priority:view_queue",
        "grievances:manage",
        "audit:read_hospital",
        "audit:export",
        "emergency:review_post_access",
    },
    UserRole.DOCTOR: {
        "ehr:read_assigned",
        "ehr:write_assigned",
        "documents:request_patient",
        "documents:download_granted",
        "appointments:manage_own",
        "chat:participate",
        "priority:view_queue",
    },
    UserRole.PATIENT: {
        "ehr:read_own",
        "documents:upload_own",
        "documents:respond_request",
        "documents:download_own",
        "appointments:book_own",
        "chat:participate",
        "insurance:manage_own",
        "grievances:submit_own",
        "consent:manage_own",
        "family:manage_own",
        "audit:read_own",
        "audit:export_own",
        "sos:trigger_own",
        "privacy:manage_own",
    },
    UserRole.INSURANCE_PERSONNEL: {
        "insurance:review_claims",
        "documents:request_claim_proof",
        "documents:download_granted",
        "chat:participate",
    },
    UserRole.HEALTHCARE_PERSONNEL: {
        "patients:verify_identity",
        "priority:view_queue",
        "priority:manage_intake",
        "chat:participate",
    },
    UserRole.EMERGENCY_CALLER: {
        "emergency:break_glass",
        "priority:view_queue",
        "geocare:search",
    },
}


def has_permission(role: str, permission: str) -> bool:
    """Enforces strict RBAC. Blockchain hashes/settings are restricted strictly to super_admin."""
    if permission.startswith("blockchain:") and role != UserRole.SUPER_ADMIN.value:
        return False
    try:
        r = UserRole(role)
    except ValueError:
        return False
    return permission in ROLE_PERMISSIONS.get(r, set())
