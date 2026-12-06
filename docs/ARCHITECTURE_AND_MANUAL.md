# MedVault System Architecture, RBAC/TBAC Matrix & User Manual

## 1. Role Separation & Dedicated Pages
MedVault enforces strict Role-Based (RBAC) and Task-Based (TBAC) Access Control across 7 distinct roles, each mounted with its own separate sidebar tabs and page views:

1. **Super Administrator (`super_admin`)**: Platform Governance, Hospitals/Depts, Users & Roles, Policy Matrix, **Blockchain Ledger & Settings (Exclusive)**, General Audit Reports, Priority Weight Config, Broadcast & Language, GeoCare, Emergency Post-Access Review, Profile.
2. **Hospital Administrator (`hospital_admin`)**: Overview, Hospital Management, Bulk Excel Patient Import & OTP Activation, Appointments, Priority Queue, Document Request Oversight, Grievances, Hospital Audit Reports, Emergency Post-Access Review, GeoCare, Profile. *(Blocked from raw clinical EHR files and blocked from Blockchain Settings).*
3. **Doctor (`doctor`)**: Overview, Assigned Patient Medical Records, Appointments, Patient-Doctor Chat, Document Requests, Priority Queue, GeoCare, Profile. *(Cannot access unassigned patients or Blockchain Settings).*
4. **Patient (`patient`)**: Overview, My Medical Records, My Appointments, Messages & Document Requests, GeoCare Map, Insurance & Claims, Grievances, Family & Consent Controls, **Personal Audit Report (who accessed my records & why)**, Emergency SOS, Profile & DPDP Privacy. *(Never shown technical SHA-256 hashes or Blockchain Settings).*
5. **Insurance Personnel (`insurance_personnel`)**: Overview, Claims Verification, Document Proof Requests, Claim Chat, Profile. *(Strictly limited to patient-approved claim attachments).*
6. **Authorized Healthcare Personnel (`healthcare_personnel`)**: Overview, Patient Identity Verification, Priority Intake Queue, Coordination Chat, GeoCare, Profile.
7. **Emergency / AR Caller (`emergency_caller`)**: Overview, Break-Glass Minimum-Necessary Emergency Lookup (Time-Limited & Mandatory Audit), GeoCare Emergency Routing, Priority Queue, Profile.

## 2. Database Schema Overview
SQLite (`database/medvault.db`) stores 34 normalized tables covering users, revoked sessions, hospital networks, departments, doctors, patients, EHR records, private document metadata, blockchain ledger blocks, blockchain settings, chat conversations/members/messages, document requests, time-limited download grants, appointments, priority weights & queue entries, insurance providers/policies/claims, grievances, family links, consent logs, emergency break-glass & SOS logs, audit logs, notifications, broadcasts, and AI chatbot sessions.

## 3. Running Automated Tests
```bash
npx tsx --test tests/*.test.ts
```
