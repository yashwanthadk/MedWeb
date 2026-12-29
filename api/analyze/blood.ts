import type { ServerlessReq, ServerlessRes } from '../_lib/shared.js';
import {
  bloodRequestSchema,
  ensurePostMethod,
  getGeminiClient,
  parseJsonBody,
  requireAuthUser,
  sanitizeJsonOutput,
  sendJson,
} from '../_lib/shared.js';
import { applyClinicalRules, MEDICAL_DISCLAIMER } from '../_lib/clinicalRules.js';
import type { BloodParameterRecord } from '../_lib/clinicalRules.js';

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

  const parsed = bloodRequestSchema.safeParse(body);
  if (!parsed.success) {
    sendJson(res, 400, {
      error: 'Invalid blood report upload payload. Please upload a valid PDF, JPG, or PNG under 10 MB.',
    });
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
      parameters?: Partial<BloodParameterRecord>[];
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
      new Set([...abnormalAttention, ...(Array.isArray(result.attentionItems) ? result.attentionItems : [])])
    )
      .slice(0, 15)
      .map((item) => String(item).slice(0, 260));

    sendJson(res, 200, {
      labName: String(result.labName || 'Laboratory Report').slice(0, 120),
      reportDate: String(result.reportDate || new Date().toISOString().slice(0, 10)).slice(0, 40),
      parameters: validatedParams,
      summary: String(
        result.summary || 'Analysis completed. Please review all extracted markers with your healthcare provider.'
      ).slice(0, 4000),
      attentionItems: mergedAttention,
      disclaimer: MEDICAL_DISCLAIMER,
    });
  } catch (error) {
    console.error('Blood analysis error:', error instanceof Error ? error.message : String(error));
    const message = error instanceof Error ? error.message : 'Unable to analyze blood report.';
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
      error: 'Failed to analyze the uploaded blood report. Please ensure the file is clear and try again.',
    });
  }
}
