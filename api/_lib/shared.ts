import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { GoogleGenAI } from '@google/genai';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

export type ServerlessReq = IncomingMessage & {
  method?: string;
  body?: unknown;
  headers: Record<string, string | string[] | undefined>;
};

export type ServerlessRes = ServerResponse & {
  status?: (code: number) => ServerlessRes;
  json?: (body: unknown) => void;
};

export interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export const ADMIN_EMAIL = 'yashwanthadk451@gmail.com';
const DEFAULT_FIREBASE_PROJECT_ID = 'gen-lang-client-0612517410';
const DEFAULT_SUPABASE_URL = 'https://ajxvqgiqsnuyunhovgyl.supabase.co';
export const MAX_BASE64_LEN = 14 * 1024 * 1024;

function resolveFirebaseProjectId(): string {
  if (process.env.FIREBASE_PROJECT_ID) return process.env.FIREBASE_PROJECT_ID;
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
      if (parsed.projectId) return parsed.projectId;
    }
  } catch {
    // Fall back to default public projectId
  }
  return DEFAULT_FIREBASE_PROJECT_ID;
}

function getFirebaseAdminAuth() {
  const adminApp = getApps().length
    ? getApp()
    : initializeApp({ projectId: resolveFirebaseProjectId() });
  return getAuth(adminApp);
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function getSupabaseAdminClient() {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return null;
  const supabaseUrl = process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL;
  return createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function sendJson(res: ServerlessRes, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(payload));
}

export function ensurePostMethod(req: ServerlessReq, res: ServerlessRes): boolean {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return false;
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, { error: `Method ${req.method || 'UNKNOWN'} not allowed. Use POST.` });
    return false;
  }
  return true;
}

export async function parseJsonBody(req: ServerlessReq): Promise<unknown> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      return JSON.parse(req.body);
    }
    return req.body;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

export async function requireAuthUser(
  req: ServerlessReq,
  res: ServerlessRes
): Promise<VerifiedCaller | null> {
  try {
    const rawHeader = req.headers.authorization;
    const authHeader = Array.isArray(rawHeader) ? rawHeader[0] || '' : rawHeader || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      sendJson(res, 401, { error: 'Authentication required. Please sign in to continue.' });
      return null;
    }
    const adminAuth = getFirebaseAdminAuth();
    const decoded = await adminAuth.verifyIdToken(match[1]);
    if (!decoded.uid || !decoded.email) {
      sendJson(res, 403, { error: 'A signed-in account with an email address is required.' });
      return null;
    }
    return {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: decoded.email_verified === true,
    };
  } catch {
    sendJson(res, 401, { error: 'Invalid or expired sign-in session. Please sign in again.' });
    return null;
  }
}

export function sanitizeJsonOutput(text: string | undefined): string {
  const trimmed = (text ?? '').trim();
  if (trimmed.startsWith('```')) {
    return trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  return trimmed;
}

export const bloodRequestSchema = z.object({
  mimeType: z.enum(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']),
  base64Data: z.string().min(16).max(MAX_BASE64_LEN),
  fileName: z.string().min(1).max(180),
  patientAge: z.number().int().min(0).max(130),
  patientSex: z.enum(['Female', 'Male', 'Other', 'Prefer not to say']),
  clinicalContext: z.string().max(1000).optional().default(''),
});

export const xrayRequestSchema = z.object({
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  base64Data: z.string().min(16).max(MAX_BASE64_LEN),
  fileName: z.string().min(1).max(180),
  patientAge: z.number().int().min(0).max(130),
  patientSex: z.enum(['Female', 'Male', 'Other', 'Prefer not to say']),
  clinicalContext: z.string().max(1000).optional().default(''),
});

export const combinedRequestSchema = z.object({
  patientName: z.string().min(1).max(120),
  patientAge: z.number().int().min(0).max(130),
  patientSex: z.enum(['Female', 'Male', 'Other', 'Prefer not to say']),
  clinicalContext: z.string().max(1000).optional().default(''),
  bloodAnalysis: z
    .object({
      parameters: z.array(z.any()).max(60),
      summary: z.string().max(4000),
      attentionItems: z.array(z.string()).max(20).optional().default([]),
    })
    .nullable()
    .optional(),
  xrayAnalysis: z
    .object({
      isChestXray: z.boolean(),
      qualityStatus: z.string().max(40),
      observations: z.array(z.any()).max(25),
      summary: z.string().max(4000),
      limitations: z.string().max(2000),
      reviewItems: z.array(z.string()).max(20).optional().default([]),
    })
    .nullable()
    .optional(),
});

export const supabaseSyncSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('upsert_profile'),
    displayName: z.string().min(1).max(120),
    consentAcknowledged: z.boolean(),
  }),
  z.object({
    op: z.literal('save_report'),
    report: z.object({
      id: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_\-]+$/),
      report_code: z.string().min(8).max(32).regex(/^MED-[0-9]{4}-[A-Z0-9]{4,8}$/),
      owner_id: z.string().min(1).max(128),
      patient_name: z.string().min(1).max(120),
      patient_age: z.number().int().min(0).max(130),
      patient_sex: z.enum(['Female', 'Male', 'Other', 'Prefer not to say']),
      clinical_context: z.string().max(1000),
      consent_given: z.literal(true),
      status: z.literal('analyzed'),
      has_blood_report: z.boolean(),
      has_xray_report: z.boolean(),
      blood_file_name: z.string().max(180),
      xray_file_name: z.string().max(180),
      blood_parameter_count: z.number().int().min(0).max(60),
      abnormal_count: z.number().int().min(0).max(60),
      blood_parameters: z.array(z.any()).max(60),
      blood_summary: z.string().max(4000),
      xray_quality_status: z.string().max(40),
      xray_observations: z.array(z.any()).max(25),
      xray_summary: z.string().max(4000),
      xray_limitations: z.string().max(2000),
      overall_summary: z.string().min(1).max(5000),
      priority_review_items: z.array(z.string()).max(15),
      questions_for_doctor: z.array(z.string()).max(12),
      disclaimer: z.string().min(10).max(1000),
      clinician_notes: z.string().max(2000),
      reviewed_by: z.string().max(128),
    }),
  }),
  z.object({
    op: z.literal('update_report'),
    reportId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_\-]+$/),
    status: z.enum(['analyzed', 'review_requested', 'reviewed']),
    clinicianNotes: z.string().max(2000).optional(),
    reviewedBy: z.string().max(128).optional(),
  }),
  z.object({
    op: z.literal('delete_report'),
    reportId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_\-]+$/),
  }),
  z.object({
    op: z.literal('log_audit'),
    id: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_\-]+$/),
    action: z.enum([
      'CONSENT_ACCEPTED',
      'REPORT_CREATED',
      'REPORT_VIEWED',
      'PDF_DOWNLOADED',
      'REVIEW_REQUESTED',
      'REVIEW_COMPLETED',
      'REPORT_DELETED',
    ]),
    reportId: z.string().max(128),
    details: z.string().max(300),
  }),
]);
