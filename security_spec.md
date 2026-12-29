# MedAI Report Analyzer — Security Specification

## 1. Data Invariants
1. **Identity Isolation**: Every `UserProfile` at `/users/{userId}` can only be read or updated by the owning verified user (`request.auth.uid == userId`) or a verified admin. No client can self-assign admin privileges.
2. **Report Ownership**: Every `MedicalReport` at `/reports/{reportId}` has an immutable `ownerId` matching `request.auth.uid` on creation. Patients can only `get`, `list`, request review, or `delete` their own reports; admins can `get`, `list`, and complete clinician reviews.
3. **Consent Gate**: No `MedicalReport` can be created unless `consentGiven == true`.
4. **Immutable Audit Trail**: `AuditLogEntry` documents at `/auditLogs/{logId}` are append-only (`update` and `delete` strictly denied). `actorUid` must match `request.auth.uid`, and `timestamp` must equal `request.time`.
5. **Temporal & Structural Integrity**: All `createdAt`, `updatedAt`, `grantedAt`, and `timestamp` fields must equal `request.time` on write. Document IDs are regex-validated (`^[a-zA-Z0-9_\-]+$`, max 128 chars). All string lengths and array sizes are strictly bounded.
6. **Terminal State Lock**: Once a report reaches `status: 'reviewed'`, patients cannot revert or alter it; only an admin can amend clinician review fields.
7. **Server-Side AI Privacy**: All medical report analysis happens via Express server routes verifying the caller's Firebase ID token (`verifyIdToken`), calling Gemini API with `store: false`, and storing only structured analysis output in Firestore (no raw PDF/X-ray binary blobs in Firestore).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing on Report Create**: `{ ownerId: "victim-uid", consentGiven: true, ... }` -> MUST return `PERMISSION_DENIED`.
2. **Shadow Field Injection (Ghost Admin Flag)**: `/users/{uid}` update with `{ isAdmin: true, role: "admin" }` -> MUST return `PERMISSION_DENIED`.
3. **Unverified Admin Email Spoof**: Token with `{ email: "yashwanthadk451@gmail.com", email_verified: false }` listing `/reports` -> MUST return `PERMISSION_DENIED`.
4. **Cross-Tenant PII Read**: User B calling `get` on `/users/userA` -> MUST return `PERMISSION_DENIED`.
5. **Blanket Report List Without Owner Scope**: User B calling `list` on `/reports` without `where('ownerId', '==', userB)` -> MUST return `PERMISSION_DENIED`.
6. **Consent Bypass**: Report create with `{ consentGiven: false }` -> MUST return `PERMISSION_DENIED`.
7. **ID Poisoning**: Creating `/reports/` with a 500-character ID or invalid chars (`../admin`) -> MUST return `PERMISSION_DENIED`.
8. **Value Poisoning on Update**: Updating `status` to an invalid string `"diagnosed"` or `clinicianNotes` as a patient -> MUST return `PERMISSION_DENIED`.
9. **Audit Log Tampering**: Calling `update` or `delete` on `/auditLogs/{logId}` as owner or admin -> MUST return `PERMISSION_DENIED`.
10. **Forged Timestamp**: Report create with client-supplied `createdAt` not matching `request.time` -> MUST return `PERMISSION_DENIED`.
11. **Terminal State Revert**: Patient attempting to change `status` from `'reviewed'` back to `'analyzed'` -> MUST return `PERMISSION_DENIED`.
12. **Self-Granted Admin Record**: Non-admin user creating `/admins/{uid}` -> MUST return `PERMISSION_DENIED`.
