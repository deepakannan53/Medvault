import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAccess, type AccessActor } from '../server/core/rbac';

const superAdmin: AccessActor = { userId: 1, role: 'super_admin', status: 'active' };
const hospitalAdmin: AccessActor = { userId: 2, role: 'hospital_admin', hospitalId: 1, status: 'active' };
const doctor: AccessActor = { userId: 3, role: 'doctor', hospitalId: 1, doctorId: 10, status: 'active' };
const patientA: AccessActor = { userId: 4, role: 'patient', hospitalId: 1, patientId: 100, status: 'active' };
const insurance: AccessActor = { userId: 5, role: 'insurance_personnel', status: 'active' };
const emergency: AccessActor = { userId: 6, role: 'emergency_caller', status: 'active' };

test('Blockchain isolation: only Super Admin can view hashes or manage settings, while all admins can download blockchain audit', () => {
  assert.equal(evaluateAccess(superAdmin, { action: 'blockchain:view_hashes' }).allowed, true);
  assert.equal(evaluateAccess(superAdmin, { action: 'blockchain:manage_settings' }).allowed, true);
  assert.equal(evaluateAccess(superAdmin, { action: 'audit:blockchain' }).allowed, true);
  assert.equal(evaluateAccess(hospitalAdmin, { action: 'audit:blockchain' }).allowed, true);

  for (const actor of [hospitalAdmin, doctor, patientA, insurance, emergency]) {
    assert.equal(evaluateAccess(actor, { action: 'blockchain:view_hashes' }).allowed, false);
    assert.equal(evaluateAccess(actor, { action: 'blockchain:manage_settings' }).allowed, false);
  }
  for (const nonAdmin of [doctor, patientA, insurance, emergency]) {
    assert.equal(evaluateAccess(nonAdmin, { action: 'audit:blockchain' }).allowed, false);
  }
});

test('Patient RBAC/TBAC: can access own records, denied on another patient and audit reports', () => {
  assert.equal(evaluateAccess(patientA, { action: 'ehr:read', targetPatientId: 100 }).allowed, true);
  assert.equal(evaluateAccess(patientA, { action: 'ehr:read', targetPatientId: 101 }).allowed, false);
  assert.equal(evaluateAccess(patientA, { action: 'ehr:write', targetPatientId: 100 }).allowed, false);
  assert.equal(evaluateAccess(patientA, { action: 'audit:view_own', targetPatientId: 100 }).allowed, false);
});

test('Doctor TBAC: assigned patient allowed, unassigned denied, expired grant denied', () => {
  assert.equal(
    evaluateAccess(doctor, { action: 'ehr:read', targetPatientId: 100, isAssignedDoctor: true, consentActive: true }).allowed,
    true
  );
  assert.equal(
    evaluateAccess(doctor, { action: 'ehr:read', targetPatientId: 101, isAssignedDoctor: false }).allowed,
    false
  );
  assert.equal(
    evaluateAccess(doctor, {
      action: 'document:download',
      targetPatientId: 100,
      hasActiveGrant: true,
      grantExpiresAt: '2020-01-01T00:00:00Z',
      nowIso: '2026-11-17T00:00:00Z',
    }).allowed,
    false
  );
});

test('Hospital Admin cannot access unrestricted clinical EHR', () => {
  assert.equal(evaluateAccess(hospitalAdmin, { action: 'appointments:manage', targetHospitalId: 1 }).allowed, true);
  assert.equal(evaluateAccess(hospitalAdmin, { action: 'ehr:read', targetPatientId: 100 }).allowed, false);
  assert.equal(evaluateAccess(hospitalAdmin, { action: 'appointments:manage', targetHospitalId: 2 }).allowed, false);
});

test('Insurance Personnel: denied full EHR, allowed claim-scoped approved doc', () => {
  assert.equal(evaluateAccess(insurance, { action: 'ehr:read', targetPatientId: 100 }).allowed, false);
  assert.equal(
    evaluateAccess(insurance, {
      action: 'document:download',
      targetPatientId: 100,
      hasActiveClaimScope: true,
      hasActiveGrant: true,
      grantExpiresAt: '2027-01-01T00:00:00Z',
      nowIso: '2026-11-17T00:00:00Z',
    }).allowed,
    true
  );
  assert.equal(
    evaluateAccess(insurance, { action: 'document:download', targetPatientId: 100, hasActiveClaimScope: false }).allowed,
    false
  );
});

test('Emergency Caller: break-glass minimum-necessary allowed only while active and unexpired', () => {
  assert.equal(evaluateAccess(emergency, { action: 'ehr:read', targetPatientId: 100 }).allowed, false);
  assert.equal(
    evaluateAccess(emergency, {
      action: 'ehr:read_emergency_min',
      targetPatientId: 100,
      hasActiveEmergencyBreakGlass: true,
      emergencyExpiresAt: '2026-11-17T12:00:00Z',
      nowIso: '2026-11-17T10:00:00Z',
    }).allowed,
    true
  );
  assert.equal(
    evaluateAccess(emergency, {
      action: 'ehr:read_emergency_min',
      targetPatientId: 100,
      hasActiveEmergencyBreakGlass: true,
      emergencyExpiresAt: '2026-11-17T09:00:00Z',
      nowIso: '2026-11-17T10:00:00Z',
    }).allowed,
    false
  );
});
