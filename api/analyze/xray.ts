import type { ServerlessReq, ServerlessRes } from '../_lib/shared.js';
import {
  ensurePostMethod,
  getGeminiClient,
  parseJsonBody,
  requireAuthUser,
  sanitizeJsonOutput,
  sendJson,
  xrayRequestSchema,
} from '../_lib/shared.js';
import { MEDICAL_DISCLAIMER } from '../_lib/clinicalRules.js';

interface RawObservation {
  region?: string;
  observation?: string;
  severity?: string;
  confidence?: string;
  explanation?: string;
}

export default async function handler(req: ServerlessReq, res: ServerlessRes): Promise<void> {
  if (!ensurePostMethod(req, res)) return;

  const caller = await requireAuthUser(req, res);
  if (!caller) return;

  let body: unknown;
  try {
    body = await parseJsonBody(req);
  } catch {
    sendJson(res, 400, { error: 'Malformed JSON request body.' });
    return;
  }

  const parsed = xrayRequestSchema.safeParse(body);
  if (!parsed.success) {
    sendJson(res, 400, {
      error: 'Invalid X-ray image payload. Please upload a valid JPG, PNG, or WebP image under 10 MB.',
    });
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
      observations?: RawObservation[];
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

    sendJson(res, 200, {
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
    if (message.includes('GEMINI_API_KEY') || message.includes('API_KEY') || message.includes('PERMISSION_DENIED')) {
      sendJson(res, 502, {
        error: 'AI analysis service could not authenticate. Please verify GEMINI_API_KEY in Vercel Environment Variables.',
      });
      return;
    }
    if (message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) {
      sendJson(res, 429, { error: 'AI analysis rate limit reached. Please try again shortly.' });
      return;
    }
    sendJson(res, 500, {
      error: 'Failed to analyze the uploaded X-ray image. Please verify the image quality and try again.',
    });
  }
}
