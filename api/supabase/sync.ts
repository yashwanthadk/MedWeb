import type { ServerlessReq, ServerlessRes } from '../_lib/shared.js';
import {
  ADMIN_EMAIL,
  ensurePostMethod,
  getSupabaseAdminClient,
  parseJsonBody,
  requireAuthUser,
  sendJson,
  supabaseSyncSchema,
} from '../_lib/shared.js';

export default async function handler(req: ServerlessReq, res: ServerlessRes): Promise<void> {
  if (!ensurePostMethod(req, res)) return;

  const caller = await requireAuthUser(req, res);
  if (!caller) return;

  const supabaseAdmin = getSupabaseAdminClient();
  if (!supabaseAdmin) {
    sendJson(res, 501, {
      code: 'SUPABASE_SERVER_KEY_MISSING',
      error: 'SUPABASE_SERVICE_ROLE_KEY is not configured in environment variables.',
    });
    return;
  }

  let body: unknown;
  try {
    body = await parseJsonBody(req);
  } catch {
    sendJson(res, 400, { error: 'Malformed JSON request body.' });
    return;
  }

  const parsed = supabaseSyncSchema.safeParse(body);
  if (!parsed.success) {
    sendJson(res, 400, { error: 'Invalid Supabase sync payload.' });
    return;
  }

  const isAdmin = caller.emailVerified && caller.email === ADMIN_EMAIL;

  try {
    const payload = parsed.data;
    if (payload.op === 'upsert_profile') {
      const { error } = await supabaseAdmin.from('user_profiles').upsert(
        {
          uid: caller.uid,
          display_name: payload.displayName,
          email: caller.email,
          consent_acknowledged: payload.consentAcknowledged,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'uid' }
      );
      if (error) throw error;
    } else if (payload.op === 'save_report') {
      if (payload.report.owner_id !== caller.uid) {
        sendJson(res, 403, { error: 'Cannot save a report for another user.' });
        return;
      }
      const { error } = await supabaseAdmin.from('medical_reports').insert({
        ...payload.report,
        owner_id: caller.uid,
        clinician_notes: '',
        reviewed_by: '',
      });
      if (error) throw error;
    } else if (payload.op === 'update_report') {
      const { data: existing, error: fetchErr } = await supabaseAdmin
        .from('medical_reports')
        .select('owner_id, status')
        .eq('id', payload.reportId)
        .single();
      if (fetchErr || !existing) {
        sendJson(res, 404, { error: 'Report not found in Supabase.' });
        return;
      }
      if (isAdmin) {
        const patch: Record<string, unknown> = {
          status: payload.status,
          updated_at: new Date().toISOString(),
        };
        if (payload.clinicianNotes !== undefined) patch.clinician_notes = payload.clinicianNotes;
        if (payload.reviewedBy !== undefined) patch.reviewed_by = caller.email;
        const { error } = await supabaseAdmin.from('medical_reports').update(patch).eq('id', payload.reportId);
        if (error) throw error;
      } else if (
        existing.owner_id === caller.uid &&
        existing.status === 'analyzed' &&
        payload.status === 'review_requested'
      ) {
        const { error } = await supabaseAdmin
          .from('medical_reports')
          .update({ status: 'review_requested', updated_at: new Date().toISOString() })
          .eq('id', payload.reportId)
          .eq('owner_id', caller.uid);
        if (error) throw error;
      } else {
        sendJson(res, 403, { error: 'Not authorized to update this report.' });
        return;
      }
    } else if (payload.op === 'delete_report') {
      let query = supabaseAdmin.from('medical_reports').delete().eq('id', payload.reportId);
      if (!isAdmin) query = query.eq('owner_id', caller.uid);
      const { error } = await query;
      if (error) throw error;
    } else if (payload.op === 'log_audit') {
      const { error } = await supabaseAdmin.from('audit_logs').insert({
        id: payload.id,
        actor_uid: caller.uid,
        actor_email: caller.email,
        action: payload.action,
        report_id: payload.reportId,
        details: payload.details,
      });
      if (error) throw error;
    }
    sendJson(res, 200, { ok: true });
  } catch (error) {
    console.error('Supabase sync error:', error instanceof Error ? error.message : String(error));
    sendJson(res, 500, {
      error: 'Failed to sync record to Supabase. Please verify supabase/schema.sql has been executed.',
    });
  }
}
