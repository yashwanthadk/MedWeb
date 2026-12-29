import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  documentId,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType, BOOTSTRAPPED_ADMIN_EMAIL } from './firebase.ts';
import type {
  MedicalReportRecord,
  AuditAction,
  AuditLogRecord,
  UserProfileRecord,
  ReportStatus,
  PatientSex,
  BloodParameter,
  XrayObservation,
} from './types.ts';
import { MEDICAL_DISCLAIMER } from './types.ts';
import {
  syncProfileToSupabase,
  syncReportCreateToSupabase,
  syncReportUpdateToSupabase,
  syncReportDeleteToSupabase,
  syncAuditLogToSupabase,
} from './supabaseSync.ts';

function generateSafeId(prefix: string): string {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  const token = Array.from(bytes)
    .map((b) => b.toString(36).padStart(2, '0'))
    .join('')
    .slice(0, 14)
    .replace(/[^a-zA-Z0-9]/g, 'x');
  return `${prefix}_${Date.now()}_${token}`;
}

export function generateReportCode(): string {
  const year = new Date().getFullYear();
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const suffix = Array.from(bytes)
    .map((b) => alphabet[b % alphabet.length])
    .join('');
  return `MED-${year}-${suffix}`;
}

export async function checkIsAdmin(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if (user.email === BOOTSTRAPPED_ADMIN_EMAIL) return true;
  const path = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch (error) {
    // Expected for non-admins only if denied; log softly
    console.warn('Admin status check returned non-admin:', path, error);
    return false;
  }
}

export async function ensureUserProfile(
  user: User,
  preferredDisplayName?: string
): Promise<UserProfileRecord | null> {
  if (!user.email) return null;
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfileRecord;
    }
    const displayName = (preferredDisplayName || user.displayName || user.email.split('@')[0] || 'Patient').slice(0, 120);
    const newProfile = {
      uid: user.uid,
      displayName,
      email: user.email,
      consentAcknowledged: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, newProfile);
    syncProfileToSupabase(user, displayName, false).catch(() => {});
    return {
      uid: user.uid,
      displayName,
      email: user.email,
      consentAcknowledged: false,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function markUserConsentAcknowledged(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  try {
    const displayName = (user.displayName || user.email?.split('@')[0] || 'Patient').slice(0, 120);
    await updateDoc(doc(db, 'users', user.uid), {
      displayName,
      consentAcknowledged: true,
      updatedAt: serverTimestamp(),
    });
    syncProfileToSupabase(user, displayName, true).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function logAuditEvent(
  user: User,
  action: AuditAction,
  reportId: string,
  details: string
): Promise<void> {
  if (!user.email) return;
  const logId = generateSafeId('log');
  const path = `auditLogs/${logId}`;
  try {
    await setDoc(doc(db, 'auditLogs', logId), {
      actorUid: user.uid,
      actorEmail: user.email,
      action,
      reportId: String(reportId || '').slice(0, 128),
      details: String(details || '').slice(0, 300),
      timestamp: serverTimestamp(),
    });
    syncAuditLogToSupabase(user, logId, action, reportId, details).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export interface CreateReportInput {
  patientName: string;
  patientAge: number;
  patientSex: PatientSex;
  clinicalContext: string;
  consentGiven: boolean;
  hasBloodReport: boolean;
  hasXrayReport: boolean;
  bloodFileName: string;
  xrayFileName: string;
  bloodParameters: BloodParameter[];
  bloodSummary: string;
  xrayQualityStatus: string;
  xrayObservations: XrayObservation[];
  xraySummary: string;
  xrayLimitations: string;
  overallSummary: string;
  priorityReviewItems: string[];
  questionsForDoctor: string[];
  disclaimer?: string;
}

export async function saveMedicalReport(
  user: User,
  input: CreateReportInput
): Promise<MedicalReportRecord> {
  const reportId = generateSafeId('rpt');
  const reportCode = generateReportCode();
  const path = `reports/${reportId}`;

  const boundedParams = input.bloodParameters.slice(0, 60);
  const abnormalCount = boundedParams.filter((p) => p.status !== 'normal').length;
  const boundedObservations = input.xrayObservations.slice(0, 25);
  const boundedPriority = input.priorityReviewItems.slice(0, 15).map((i) => String(i).slice(0, 260));
  const boundedQuestions = input.questionsForDoctor.slice(0, 12).map((q) => String(q).slice(0, 260));

  const payload = {
    reportCode,
    ownerId: user.uid,
    patientName: input.patientName.trim().slice(0, 120),
    patientAge: Math.max(0, Math.min(130, Math.round(input.patientAge))),
    patientSex: input.patientSex,
    clinicalContext: input.clinicalContext.trim().slice(0, 1000),
    consentGiven: true as const,
    status: 'analyzed' as ReportStatus,
    hasBloodReport: input.hasBloodReport,
    hasXrayReport: input.hasXrayReport,
    bloodFileName: input.bloodFileName.slice(0, 180),
    xrayFileName: input.xrayFileName.slice(0, 180),
    bloodParameterCount: boundedParams.length,
    abnormalCount,
    bloodParameters: boundedParams,
    bloodSummary: input.bloodSummary.slice(0, 4000),
    xrayQualityStatus: input.xrayQualityStatus.slice(0, 40),
    xrayObservations: boundedObservations,
    xraySummary: input.xraySummary.slice(0, 4000),
    xrayLimitations: input.xrayLimitations.slice(0, 2000),
    overallSummary: (input.overallSummary || 'Report analyzed. Review findings with a clinician.').slice(0, 5000),
    priorityReviewItems: boundedPriority,
    questionsForDoctor: boundedQuestions,
    disclaimer: (input.disclaimer || MEDICAL_DISCLAIMER).slice(0, 1000),
    clinicianNotes: '',
    reviewedBy: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'reports', reportId), payload);
    const savedRecord: MedicalReportRecord = {
      id: reportId,
      ...payload,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const syncOutcome = await syncReportCreateToSupabase(user, savedRecord);
    if (!syncOutcome.synced && syncOutcome.message) {
      console.warn('Supabase report sync pending setup:', syncOutcome.message);
    }
    return savedRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchPatientReports(user: User): Promise<MedicalReportRecord[]> {
  const path = 'reports';
  try {
    const q = query(
      collection(db, 'reports'),
      where('ownerId', '==', user.uid),
      orderBy('createdAt', 'desc'),
      orderBy(documentId(), 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<MedicalReportRecord, 'id'>),
    }));
  } catch (error) {
    // Fallback without composite index requirement if index is still building
    try {
      const qFallback = query(
        collection(db, 'reports'),
        where('ownerId', '==', user.uid),
        limit(50)
      );
      const snap = await getDocs(qFallback);
      return snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MedicalReportRecord, 'id'>),
        }))
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
    } catch (innerErr) {
      handleFirestoreError(innerErr, OperationType.LIST, path);
    }
    throw error;
  }
}

export async function fetchAllReportsAdmin(): Promise<MedicalReportRecord[]> {
  const path = 'reports';
  try {
    const q = query(collection(db, 'reports'), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({
        id: d.id,
        ...(d.data() as Omit<MedicalReportRecord, 'id'>),
      }))
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function requestClinicianReview(user: User, reportId: string): Promise<void> {
  const path = `reports/${reportId}`;
  try {
    await updateDoc(doc(db, 'reports', reportId), {
      status: 'review_requested',
      updatedAt: serverTimestamp(),
    });
    syncReportUpdateToSupabase(user, reportId, { status: 'review_requested' }).catch(() => {});
    await logAuditEvent(user, 'REVIEW_REQUESTED', reportId, 'Patient requested clinician review');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function completeClinicianReview(
  adminUser: User,
  reportId: string,
  clinicianNotes: string
): Promise<void> {
  const path = `reports/${reportId}`;
  const cleanNotes = clinicianNotes.trim().slice(0, 2000);
  const reviewer = (adminUser.email || adminUser.uid).slice(0, 128);
  try {
    await updateDoc(doc(db, 'reports', reportId), {
      status: 'reviewed',
      clinicianNotes: cleanNotes,
      reviewedBy: reviewer,
      updatedAt: serverTimestamp(),
    });
    syncReportUpdateToSupabase(adminUser, reportId, {
      status: 'reviewed',
      clinicianNotes: cleanNotes,
      reviewedBy: reviewer,
    }).catch(() => {});
    await logAuditEvent(adminUser, 'REVIEW_COMPLETED', reportId, 'Clinician review completed and annotated');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteReportRecord(user: User, reportId: string, reportCode: string): Promise<void> {
  const path = `reports/${reportId}`;
  try {
    await deleteDoc(doc(db, 'reports', reportId));
    syncReportDeleteToSupabase(user, reportId).catch(() => {});
    await logAuditEvent(user, 'REPORT_DELETED', reportId, `Deleted report ${reportCode}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchAuditLogsAdmin(): Promise<AuditLogRecord[]> {
  const path = 'auditLogs';
  try {
    const q = query(collection(db, 'auditLogs'), limit(120));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AuditLogRecord, 'id'>),
      }))
      .sort((a, b) => toMillis(b.timestamp) - toMillis(a.timestamp));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  const d = new Date(String(ts));
  return Number.isNaN(d.getTime()) ? 0 : d.getTime();
}

export function formatDisplayDate(ts: unknown): string {
  const ms = toMillis(ts);
  if (!ms) return '—';
  return new Date(ms).toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDisplayDateTime(ts: unknown): string {
  const ms = toMillis(ts);
  if (!ms) return '—';
  return new Date(ms).toLocaleString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
