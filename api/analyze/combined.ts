import type { ServerlessReq, ServerlessRes } from '../_lib/shared.js';
import {
  combinedRequestSchema,
  ensurePostMethod,
  getGeminiClient,
  parseJsonBody,
  requireAuthUser,
  sanitizeJsonOutput,
  sendJson,
} from '../_lib/shared.js';
import { MEDICAL_DISCLAIMER } from '../_lib/clinicalRules.js';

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

  const parsed = combinedRequestSchema.safeParse(body);
  if (!parsed.success || (!parsed.data.bloodAnalysis && !parsed.data.xrayAnalysis)) {
    sendJson(res, 400, {
      error: 'Provide at least one blood report or X-ray analysis to generate a combined summary.',
    });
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

    sendJson(res, 200, {
      overallSummary: String(
        result.overallSummary || 'Combined analysis generated. Please review with your clinician.'
      ).slice(0, 5000),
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
    const message = error instanceof Error ? error.message : '';
    if (message.includes('GEMINI_API_KEY') || message.includes('API_KEY') || message.includes('PERMISSION_DENIED')) {
      sendJson(res, 502, {
        error: 'AI analysis service could not authenticate. Please verify GEMINI_API_KEY in Vercel Environment Variables.',
      });
      return;
    }
    sendJson(res, 500, { error: 'Unable to generate the combined medical summary right now.' });
  }
}
