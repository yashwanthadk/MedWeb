import type { User } from 'firebase/auth';
import { supabase } from './supabase.ts';
import type { AuditAction, MedicalReportRecord, ReportStatus } from './types.ts';

export interface SupabaseSyncOutcome {
  synced: boolean;
  message?: string;
}

function formatSupabaseError(err: { code?: string; message?: string } | null | undefined): string {
  if (!err) return 'Supabase sync failed.';
  if (err.code === '42P01' || err.message?.includes('does not exist') || err.message?.includes('Could not find the table')) {
    return 'Supabase tables not created yet. Run supabase/schema.sql in your Supabase SQL Editor.';
  }
  if (err.code === '42501' || err.message?.toLowerCase().includes('row-level security')) {
    return 'Supabase RLS blocked this write. Add SUPABASE_SERVICE_ROLE_KEY in Secrets or enable Firebase Third-Party Auth in Supabase.';
  }
  return err.message || 'Unable to sync data to Supabase.';
}

async function tryServerSync(
  user: User,
  payload: Record<string, unknown>
): Promise<{ handled: boolean; outcome?: SupabaseSyncOutcome }> {
  try {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/supabase/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    if (res.status === 501) {
      // Server-side service role key not configured; fall back to direct client sync
      return { handled: false };
    }
    const rawText = await res.text();
    let data: { ok?: boolean; error?: string } = {};
    if (rawText.trim()) {
      try {
        data = JSON.parse(rawText) as { ok?: boolean; error?: string };
      } catch {
        return { handled: false };
      }
    }
    if (!res.ok) {
      return {
        handled: true,
        outcome: { synced: false, message: data.error || 'Supabase server sync failed.' },
      };
    }
    return { handled: true, outcome: { synced: true } };
  } catch {
    return { handled: false };
  }
}

export async function syncProfileToSupabase(
  user: User,
  displayName: string,
  consentAcknowledged: boolean
): Promise<SupabaseSyncOutcome> {
  if (!user.email) return { synced: false };

  const server = await tryServerSync(user, {
    op: 'upsert_profile',
    displayName: displayName.slice(0, 120),
    consentAcknowledged,
  });
  if (server.handled && server.outcome) return server.outcome;

  const { error } = await supabase.from('user_profiles').upsert(
    {
      uid: user.uid,
      display_name: displayName.slice(0, 120),
      email: user.email,
      consent_acknowledged: consentAcknowledged,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'uid' }
  );
  if (error) return { synced: false, message: formatSupabaseError(error) };
  return { synced: true };
}

export async function syncReportCreateToSupabase(
  user: User,
  report: MedicalReportRecord
): Promise<SupabaseSyncOutcome> {
  const row = {
    id: report.id,
    report_code: report.reportCode,
    owner_id: report.ownerId,
    patient_name: report.patientName,
    patient_age: report.patientAge,
    patient_sex: report.patientSex,
    clinical_context: report.clinicalContext,
    consent_given: report.consentGiven,
    status: report.status,
    has_blood_report: report.hasBloodReport,
    has_xray_report: report.hasXrayReport,
    blood_file_name: report.bloodFileName,
    xray_file_name: report.xrayFileName,
    blood_parameter_count: report.bloodParameterCount,
    abnormal_count: report.abnormalCount,
    blood_parameters: report.bloodParameters,
    blood_summary: report.bloodSummary,
    xray_quality_status: report.xrayQualityStatus,
    xray_observations: report.xrayObservations,
    xray_summary: report.xraySummary,
    xray_limitations: report.xrayLimitations,
    overall_summary: report.overallSummary,
    priority_review_items: report.priorityReviewItems,
    questions_for_doctor: report.questionsForDoctor,
    disclaimer: report.disclaimer,
    clinician_notes: report.clinicianNotes,
    reviewed_by: report.reviewedBy,
  };

  const server = await tryServerSync(user, { op: 'save_report', report: row });
  if (server.handled && server.outcome) return server.outcome;

  const { error } = await supabase.from('medical_reports').insert(row);
  if (error) return { synced: false, message: formatSupabaseError(error) };
  return { synced: true };
}

export async function syncReportUpdateToSupabase(
  user: User,
  reportId: string,
  updates: { status: ReportStatus; clinicianNotes?: string; reviewedBy?: string }
): Promise<SupabaseSyncOutcome> {
  const server = await tryServerSync(user, {
    op: 'update_report',
    reportId,
    status: updates.status,
    clinicianNotes: updates.clinicianNotes,
    reviewedBy: updates.reviewedBy,
  });
  if (server.handled && server.outcome) return server.outcome;

  const patch: Record<string, unknown> = {
    status: updates.status,
    updated_at: new Date().toISOString(),
  };
  if (updates.clinicianNotes !== undefined) patch.clinician_notes = updates.clinicianNotes;
  if (updates.reviewedBy !== undefined) patch.reviewed_by = updates.reviewedBy;

  const { error } = await supabase.from('medical_reports').update(patch).eq('id', reportId);
  if (error) return { synced: false, message: formatSupabaseError(error) };
  return { synced: true };
}

export async function syncReportDeleteToSupabase(
  user: User,
  reportId: string
): Promise<SupabaseSyncOutcome> {
  const server = await tryServerSync(user, { op: 'delete_report', reportId });
  if (server.handled && server.outcome) return server.outcome;

  const { error } = await supabase.from('medical_reports').delete().eq('id', reportId);
  if (error) return { synced: false, message: formatSupabaseError(error) };
  return { synced: true };
}

export async function syncAuditLogToSupabase(
  user: User,
  logId: string,
  action: AuditAction,
  reportId: string,
  details: string
): Promise<SupabaseSyncOutcome> {
  if (!user.email) return { synced: false };

  const server = await tryServerSync(user, {
    op: 'log_audit',
    id: logId,
    action,
    reportId,
    details,
  });
  if (server.handled && server.outcome) return server.outcome;

  const { error } = await supabase.from('audit_logs').insert({
    id: logId,
    actor_uid: user.uid,
    actor_email: user.email,
    action,
    report_id: String(reportId || '').slice(0, 128),
    details: String(details || '').slice(0, 300),
  });
  if (error) return { synced: false, message: formatSupabaseError(error) };
  return { synced: true };
}
