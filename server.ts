import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import { applyClinicalRules } from './src/lib/clinicalRules.ts';
import { MEDICAL_DISCLAIMER } from './src/lib/types.ts';
import type { BloodParameter, XrayObservation } from './src/lib/types.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const ADMIN_EMAIL = 'yashwanthadk451@gmail.com';
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://ajxvqgiqsnuyunhovgyl.supabase.co';

function getSupabaseAdminClient() {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return null;
  return createClient(SUPABASE_URL, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// Initialize Firebase Admin strictly for IAM-free ID token verification
const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

// Shared server-side Gemini client
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Server AI service is not configured.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

interface AuthedRequest extends Request {
  user?: {
    uid: string;
    email: string;
    emailVerified: boolean;
  };
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
      return;
    }
    const decoded = await adminAuth.verifyIdToken(match[1]);
    if (!decoded.uid || !decoded.email) {
      res.status(403).json({ error: 'A signed-in account with an email address is required.' });
      return;
    }
    req.user = {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: decoded.email_verified === true,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired sign-in session. Please sign in again.' });
  }
}

const MAX_BASE64_LEN = 14 * 1024 * 1024; // ~10 MB raw file

const bloodRequestSchema = z.object({
  mimeType: z.enum(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']),
  base64Data: z.string().min(16).max(MAX_BASE64_LEN),
  fileName: z.string().min(1).max(180),
  patientAge: z.number().int().min(0).max(130),
  patientSex: z.enum(['Female', 'Male', 'Other', 'Prefer not to say']),
  clinicalContext: z.string().max(1000).optional().default(''),
});

const xrayRequestSchema = z.object({
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  base64Data: z.string().min(16).max(MAX_BASE64_LEN),
  fileName: z.string().min(1).max(180),
  patientAge: z.number().int().min(0).max(130),
  patientSex: z.enum(['Female', 'Male', 'Other', 'Prefer not to say']),
  clinicalContext: z.string().max(1000).optional().default(''),
});

const combinedRequestSchema = z.object({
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

function sanitizeJsonOutput(text: string | undefined): string {
  const trimmed = (text ?? '').trim();
  if (trimmed.startsWith('```')) {
    return trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  return trimmed;
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '18mb' }));

// Reject overly broad errors cleanly on malformed JSON
app.use((err: Error & { status?: number }, _req: Request, res: Response, next: NextFunction) => {
  if (err && err.status === 413) {
    res.status(413).json({ error: 'Uploaded file is too large. Maximum supported size is 10 MB.' });
    return;
  }
  if (err instanceof SyntaxError) {
    res.status(400).json({ error: 'Malformed JSON request body.' });
    return;
  }
  next(err);
});

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

app.post('/api/analyze/blood', requireAuth, async (req: AuthedRequest, res: Response) => {
  const parsed = bloodRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid blood report upload payload. Please upload a valid PDF, JPG, or PNG under 10 MB.' });
    return;
  }

  const { mimeType, base64Data, fileName, patientAge, patientSex, clinicalContext } = parsed.data;
  const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;

  try {
    const ai = getGeminiClient();
    const blockType = mimeType === 'application/pdf' ? 'document' : 'image';

    const prompt = [
      `Extract all legible laboratory blood test parameters from the attached report (${fileName}).`,
      `Patient context: Age ${patientAge}, Sex ${patientSex}.`,
      clinicalContext ? `Patient notes: ${clinicalContext}.` : '',
      'For each test parameter, extract exact test name, clinical category (e.g. Complete Blood Count, Metabolic & Glycemic, Lipid Panel, Renal Function, Liver Function, Thyroid, Electrolytes), reported value, numeric value (null if non-numeric), unit, laboratory reference range string, numeric refMin/refMax if clearly stated (null otherwise), preliminary status (low, normal, or high), and a clear 1-2 sentence plain-language explanation of what this marker measures for a patient.',
      'Pay close attention to Hemoglobin, WBC, RBC, Platelets, Blood glucose, HbA1c, Cholesterol, LDL, HDL, Triglycerides, Creatinine, and Liver function markers (ALT, AST, Bilirubin, ALP) if present.',
      'Do NOT invent parameters that do not appear in the document. If the document is not a readable blood report, return an empty parameters array and explain clearly in the summary.',
      'Write a calm, clear, non-diagnostic patient-friendly summary and list any markers requiring clinician review.',
    ]
      .filter(Boolean)
      .join(' ');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction:
        'You are a careful clinical laboratory OCR and patient-education assistant. Extract exact values faithfully without fabricating missing results. Never diagnose diseases or prescribe treatments. Always frame out-of-range markers as findings to discuss with a qualified healthcare professional.',
      input: [
        {
          type: blockType,
          mime_type: mimeType,
          data: cleanBase64,
        },
        {
          type: 'text',
          text: prompt,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            labName: { type: 'string' },
            reportDate: { type: 'string' },
            parameters: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  category: { type: 'string' },
                  value: { type: 'string' },
                  numericValue: { type: ['number', 'null'] },
                  unit: { type: 'string' },
                  referenceRange: { type: 'string' },
                  refMin: { type: ['number', 'null'] },
                  refMax: { type: ['number', 'null'] },
                  status: { type: 'string', enum: ['low', 'normal', 'high'] },
                  explanation: { type: 'string' },
                },
                required: ['name', 'category', 'value', 'unit', 'referenceRange', 'status', 'explanation'],
              },
            },
            summary: { type: 'string' },
            attentionItems: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: ['labName', 'reportDate', 'parameters', 'summary', 'attentionItems'],
        },
      },
    });

    const jsonText = sanitizeJsonOutput(interaction.output_text);
    const result = JSON.parse(jsonText) as {
      labName?: string;
      reportDate?: string;
      parameters?: BloodParameter[];
      summary?: string;
      attentionItems?: string[];
    };

    const validatedParams = (Array.isArray(result.parameters) ? result.parameters : [])
      .slice(0, 60)
      .map((p) => applyClinicalRules(p));

    const abnormalAttention = validatedParams
      .filter((p) => p.status !== 'normal')
      .map((p) => `${p.name}: ${p.value} ${p.unit} (${p.status.toUpperCase()} — ref ${p.referenceRange || 'see lab'})`);

    const mergedAttention = Array.from(
      new Set([...(abnormalAttention), ...(Array.isArray(result.attentionItems) ? result.attentionItems : [])])
    )
      .slice(0, 15)
      .map((item) => String(item).slice(0, 260));

    res.json({
      labName: String(result.labName || 'Laboratory Report').slice(0, 120),
      reportDate: String(result.reportDate || new Date().toISOString().slice(0, 10)).slice(0, 40),
      parameters: validatedParams,
      summary: String(result.summary || 'Analysis completed. Please review all extracted markers with your healthcare provider.').slice(0, 4000),
      attentionItems: mergedAttention,
      disclaimer: MEDICAL_DISCLAIMER,
    });
  } catch (error) {
    console.error('Blood analysis error:', error instanceof Error ? error.message : String(error));
    const message = error instanceof Error ? error.message : 'Unable to analyze blood report.';
    if (message.includes('API_KEY') || message.includes('PERMISSION_DENIED')) {
      res.status(502).json({ error: 'AI analysis service could not authenticate. Please verify the GEMINI_API_KEY secret.' });
      return;
    }
    if (message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) {
      res.status(429).json({ error: 'AI analysis rate limit reached. Please try again shortly.' });
      return;
    }
    res.status(500).json({ error: 'Failed to analyze the uploaded blood report. Please ensure the file is clear and try again.' });
  }
});

app.post('/api/analyze/xray', requireAuth, async (req: AuthedRequest, res: Response) => {
  const parsed = xrayRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid X-ray image payload. Please upload a valid JPG, PNG, or WebP image under 10 MB.' });
    return;
  }

  const { mimeType, base64Data, fileName, patientAge, patientSex, clinicalContext } = parsed.data;
  const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;

  try {
    const ai = getGeminiClient();
    const prompt = [
      `Review the attached image (${fileName}) for chest X-ray image-type validation, image quality assessment, and educational visual observations intended strictly for clinician review.`,
      `Patient context: Age ${patientAge}, Sex ${patientSex}.`,
      clinicalContext ? `Patient notes: ${clinicalContext}.` : '',
      'CRITICAL SAFETY RULES:',
      '1. First determine whether the image actually appears to be a chest radiograph (isChestXray boolean). If it is not a chest X-ray, mark qualityStatus as "unsuitable" and do not fabricate thoracic findings.',
      '2. Assess projection view if visible (e.g., PA, AP, Lateral, Unknown) and image quality (rotation, exposure, cropping, artifacts).',
      '3. NEVER state or imply that the chest X-ray is definitively "normal", "clear", "disease-free", or "healthy".',
      '4. NEVER diagnose specific diseases (e.g. do not assert confirmed pneumonia, cancer, TB, or heart failure). Instead describe visible visual characteristics neutrally as "potentially notable observations for clinician/radiologist review".',
      '5. Explicitly communicate uncertainty, confidence limitations, and recommend formal radiologist / physician interpretation.',
    ]
      .filter(Boolean)
      .join(' ');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction:
        'You are a medical imaging education assistant supporting patient comprehension prior to qualified radiologist review. You are NOT a validated diagnostic radiology device. Never declare an X-ray definitively normal or issue a medical diagnosis. Always emphasize limitations, uncertainty, and the necessity of qualified clinician review.',
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: cleanBase64,
        },
        {
          type: 'text',
          text: prompt,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            isChestXray: { type: 'boolean' },
            projectionView: { type: 'string' },
            qualityStatus: { type: 'string', enum: ['adequate', 'suboptimal', 'unsuitable'] },
            qualityNotes: { type: 'string' },
            observations: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  region: { type: 'string' },
                  observation: { type: 'string' },
                  severity: { type: 'string', enum: ['info', 'review', 'attention'] },
                  confidence: { type: 'string', enum: ['low', 'moderate', 'limited'] },
                  explanation: { type: 'string' },
                },
                required: ['region', 'observation', 'severity', 'confidence', 'explanation'],
              },
            },
            summary: { type: 'string' },
            limitations: { type: 'string' },
            reviewItems: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: [
            'isChestXray',
            'projectionView',
            'qualityStatus',
            'qualityNotes',
            'observations',
            'summary',
            'limitations',
            'reviewItems',
          ],
        },
      },
    });

    const jsonText = sanitizeJsonOutput(interaction.output_text);
    const result = JSON.parse(jsonText) as {
      isChestXray?: boolean;
      projectionView?: string;
      qualityStatus?: 'adequate' | 'suboptimal' | 'unsuitable';
      qualityNotes?: string;
      observations?: XrayObservation[];
      summary?: string;
      limitations?: string;
      reviewItems?: string[];
    };

    const observations = (Array.isArray(result.observations) ? result.observations : [])
      .slice(0, 25)
      .map((obs) => ({
        region: String(obs.region || 'Thoracic Region').slice(0, 80),
        observation: String(obs.observation || '').slice(0, 280),
        severity: obs.severity === 'attention' || obs.severity === 'review' ? obs.severity : 'info',
        confidence: obs.confidence === 'moderate' || obs.confidence === 'low' ? obs.confidence : 'limited',
        explanation: String(obs.explanation || '').slice(0, 600),
      }));

    res.json({
      isChestXray: Boolean(result.isChestXray),
      projectionView: String(result.projectionView || 'Unspecified view').slice(0, 60),
      qualityStatus:
        result.qualityStatus === 'adequate' || result.qualityStatus === 'suboptimal'
          ? result.qualityStatus
          : 'unsuitable',
      qualityNotes: String(result.qualityNotes || 'Image quality requires professional review.').slice(0, 600),
      observations,
      summary: String(
        result.summary ||
          'Preliminary visual observations are provided for educational context only. Formal interpretation by a qualified radiologist or physician is required.'
      ).slice(0, 4000),
      limitations: String(
        result.limitations ||
          'This automated visual review cannot confirm whether a chest X-ray is normal or diagnose medical conditions. Subtle findings, overlapping structures, image compression, and lack of clinical history limit automated assessment.'
      ).slice(0, 2000),
      reviewItems: (Array.isArray(result.reviewItems) ? result.reviewItems : [])
        .slice(0, 15)
        .map((item) => String(item).slice(0, 260)),
      disclaimer: MEDICAL_DISCLAIMER,
    });
  } catch (error) {
    console.error('X-ray analysis error:', error instanceof Error ? error.message : String(error));
    const message = error instanceof Error ? error.message : 'Unable to analyze X-ray image.';
    if (message.includes('API_KEY') || message.includes('PERMISSION_DENIED')) {
      res.status(502).json({ error: 'AI analysis service could not authenticate. Please verify the GEMINI_API_KEY secret.' });
      return;
    }
    if (message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) {
      res.status(429).json({ error: 'AI analysis rate limit reached. Please try again shortly.' });
      return;
    }
    res.status(500).json({ error: 'Failed to analyze the uploaded X-ray image. Please verify the image quality and try again.' });
  }
});

app.post('/api/analyze/combined', requireAuth, async (req: AuthedRequest, res: Response) => {
  const parsed = combinedRequestSchema.safeParse(req.body);
  if (!parsed.success || (!parsed.data.bloodAnalysis && !parsed.data.xrayAnalysis)) {
    res.status(400).json({ error: 'Provide at least one blood report or X-ray analysis to generate a combined summary.' });
    return;
  }

  const { patientName, patientAge, patientSex, clinicalContext, bloodAnalysis, xrayAnalysis } = parsed.data;

  try {
    const ai = getGeminiClient();
    const synthesisInput = JSON.stringify({
      patient: { age: patientAge, sex: patientSex, clinicalContext },
      bloodReportSummary: bloodAnalysis?.summary ?? null,
      bloodOutOfRange: (bloodAnalysis?.parameters ?? [])
        .filter((p) => p && p.status !== 'normal')
        .slice(0, 25)
        .map((p) => ({
          name: p.name,
          value: p.value,
          unit: p.unit,
          referenceRange: p.referenceRange,
          status: p.status,
        })),
      xraySummary: xrayAnalysis?.summary ?? null,
      xrayQualityStatus: xrayAnalysis?.qualityStatus ?? null,
      xrayReviewItems: xrayAnalysis?.reviewItems ?? [],
      xrayLimitations: xrayAnalysis?.limitations ?? null,
    });

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction:
        'You are a careful patient-communication assistant synthesizing laboratory and imaging notes into one clear, empathetic, non-diagnostic report. Never diagnose diseases or declare an X-ray definitively normal. Focus on helping the patient prepare informed questions for their doctor.',
      input: `Create a consolidated patient-friendly medical report summary for ${patientName} based on the structured findings below. Provide:\n1. overallSummary (2–4 clear, calm paragraphs summarizing available blood and/or X-ray findings without diagnosing).\n2. priorityReviewItems (concise list of specific out-of-range markers or X-ray observations to bring to a doctor).\n3. questionsForDoctor (5–8 thoughtful, practical questions the patient can ask at their appointment).\n\nStructured findings:\n${synthesisInput}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            overallSummary: { type: 'string' },
            priorityReviewItems: {
              type: 'array',
              items: { type: 'string' },
            },
            questionsForDoctor: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: ['overallSummary', 'priorityReviewItems', 'questionsForDoctor'],
        },
      },
    });

    const jsonText = sanitizeJsonOutput(interaction.output_text);
    const result = JSON.parse(jsonText) as {
      overallSummary?: string;
      priorityReviewItems?: string[];
      questionsForDoctor?: string[];
    };

    res.json({
      overallSummary: String(result.overallSummary || 'Combined analysis generated. Please review with your clinician.').slice(0, 5000),
      priorityReviewItems: (Array.isArray(result.priorityReviewItems) ? result.priorityReviewItems : [])
        .slice(0, 15)
        .map((item) => String(item).slice(0, 260)),
      questionsForDoctor: (Array.isArray(result.questionsForDoctor) ? result.questionsForDoctor : [])
        .slice(0, 12)
        .map((q) => String(q).slice(0, 260)),
      disclaimer: MEDICAL_DISCLAIMER,
    });
  } catch (error) {
    console.error('Combined summary error:', error instanceof Error ? error.message : String(error));
    res.status(500).json({ error: 'Unable to generate the combined medical summary right now.' });
  }
});

const supabaseSyncSchema = z.discriminatedUnion('op', [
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

app.post('/api/supabase/sync', requireAuth, async (req: AuthedRequest, res: Response) => {
  const supabaseAdmin = getSupabaseAdminClient();
  if (!supabaseAdmin) {
    res.status(501).json({
      code: 'SUPABASE_SERVER_KEY_MISSING',
      error: 'SUPABASE_SERVICE_ROLE_KEY is not configured in Settings > Secrets.',
    });
    return;
  }

  const parsed = supabaseSyncSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid Supabase sync payload.' });
    return;
  }

  const caller = req.user!;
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
        res.status(403).json({ error: 'Cannot save a report for another user.' });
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
        res.status(404).json({ error: 'Report not found in Supabase.' });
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
      } else if (existing.owner_id === caller.uid && existing.status === 'analyzed' && payload.status === 'review_requested') {
        const { error } = await supabaseAdmin
          .from('medical_reports')
          .update({ status: 'review_requested', updated_at: new Date().toISOString() })
          .eq('id', payload.reportId)
          .eq('owner_id', caller.uid);
        if (error) throw error;
      } else {
        res.status(403).json({ error: 'Not authorized to update this report.' });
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
    res.json({ ok: true });
  } catch (error) {
    console.error('Supabase sync error:', error instanceof Error ? error.message : String(error));
    res.status(500).json({ error: 'Failed to sync record to Supabase. Please verify supabase/schema.sql has been executed.' });
  }
});

// Always return JSON for unmatched /api/* routes (never HTML 404 pages)
app.use('/api', (req: Request, res: Response) => {
  res.status(404).json({
    error: `API endpoint ${req.method} ${req.originalUrl} was not found.`,
  });
});

// Catch-all JSON error handler for unexpected /api/* failures
app.use((err: Error & { status?: number }, req: Request, res: Response, next: NextFunction) => {
  if (req.path.startsWith('/api/')) {
    console.error('Unhandled API error:', err?.message || err);
    res.status(err?.status && err.status >= 400 && err.status < 600 ? err.status : 500).json({
      error: 'An unexpected server error occurred while processing the request.',
    });
    return;
  }
  next(err);
});

async function startServer() {
  const distPath = path.resolve(process.cwd(), 'dist');
  const hasDistBuild = fs.existsSync(path.join(distPath, 'index.html'));

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (hasDistBuild) {
    app.use(express.static(distPath));
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method === 'GET' && !req.path.startsWith('/api/')) {
        res.sendFile(path.join(distPath, 'index.html'));
        return;
      }
      next();
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MedAI server listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server boot failure:', err);
  process.exit(1);
});
