export type ParameterStatus = 'low' | 'normal' | 'high';

export interface BloodParameterRecord {
  name: string;
  category: string;
  value: string;
  numericValue: number | null;
  unit: string;
  referenceRange: string;
  refMin: number | null;
  refMax: number | null;
  status: ParameterStatus;
  reviewPriority: 'routine' | 'attention' | 'urgent';
  explanation: string;
  deviationNote: string;
}

export const MEDICAL_DISCLAIMER =
  'AI-Generated Content Disclaimer: MedAI Report Analyzer is an educational and clinical-review assistance tool. It does not independently diagnose diseases, claim that any imaging study is definitively normal, or replace evaluation by a qualified physician. Always review all laboratory values, X-ray observations, and next steps with a licensed healthcare professional.';

interface FallbackRule {
  keywords: string[];
  min: number;
  max: number;
  unit: string;
  category: string;
}

const STANDARD_REFERENCE_RULES: FallbackRule[] = [
  { keywords: ['hemoglobin', 'haemoglobin', 'hgb', 'hb '], min: 12.0, max: 17.5, unit: 'g/dL', category: 'Complete Blood Count' },
  { keywords: ['wbc', 'white blood cell', 'leukocyte', 'total leucocyte'], min: 4.0, max: 11.0, unit: 'x10^3/uL', category: 'Complete Blood Count' },
  { keywords: ['rbc', 'red blood cell', 'erythrocyte'], min: 4.2, max: 5.9, unit: 'x10^6/uL', category: 'Complete Blood Count' },
  { keywords: ['platelet', 'plt'], min: 150, max: 450, unit: 'x10^3/uL', category: 'Complete Blood Count' },
  { keywords: ['fasting glucose', 'blood glucose', 'glucose', 'fbs'], min: 70, max: 99, unit: 'mg/dL', category: 'Metabolic & Glycemic' },
  { keywords: ['hba1c', 'a1c', 'glycated hemoglobin'], min: 4.0, max: 5.6, unit: '%', category: 'Metabolic & Glycemic' },
  { keywords: ['total cholesterol', 'cholesterol'], min: 125, max: 200, unit: 'mg/dL', category: 'Lipid Panel' },
  { keywords: ['ldl'], min: 0, max: 100, unit: 'mg/dL', category: 'Lipid Panel' },
  { keywords: ['hdl'], min: 40, max: 90, unit: 'mg/dL', category: 'Lipid Panel' },
  { keywords: ['triglyceride'], min: 0, max: 150, unit: 'mg/dL', category: 'Lipid Panel' },
  { keywords: ['creatinine'], min: 0.6, max: 1.3, unit: 'mg/dL', category: 'Renal Function' },
  { keywords: ['alt', 'sgpt'], min: 7, max: 56, unit: 'U/L', category: 'Liver Function' },
  { keywords: ['ast', 'sgot'], min: 10, max: 40, unit: 'U/L', category: 'Liver Function' },
  { keywords: ['bilirubin'], min: 0.1, max: 1.2, unit: 'mg/dL', category: 'Liver Function' },
  { keywords: ['alkaline phosphatase', 'alp'], min: 44, max: 147, unit: 'U/L', category: 'Liver Function' },
];

function parseReferenceBounds(rangeStr: string): { min: number | null; max: number | null } {
  if (!rangeStr || typeof rangeStr !== 'string') return { min: null, max: null };
  const cleaned = rangeStr.replace(/,/g, '').trim();

  const betweenMatch = cleaned.match(/(-?\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(-?\d+(?:\.\d+)?)/i);
  if (betweenMatch) {
    const min = Number.parseFloat(betweenMatch[1]);
    const max = Number.parseFloat(betweenMatch[2]);
    if (Number.isFinite(min) && Number.isFinite(max) && max >= min) {
      return { min, max };
    }
  }

  const ltMatch = cleaned.match(/(?:<|<=|up to|under|less than)\s*(\d+(?:\.\d+)?)/i);
  if (ltMatch) {
    const max = Number.parseFloat(ltMatch[1]);
    if (Number.isFinite(max)) return { min: 0, max };
  }

  const gtMatch = cleaned.match(/(?:>|>=|above|over|greater than)\s*(\d+(?:\.\d+)?)/i);
  if (gtMatch) {
    const min = Number.parseFloat(gtMatch[1]);
    if (Number.isFinite(min)) return { min, max: null };
  }

  return { min: null, max: null };
}

function findFallbackRule(name: string): FallbackRule | undefined {
  const lower = `${name.toLowerCase()} `;
  return STANDARD_REFERENCE_RULES.find((rule) => rule.keywords.some((kw) => lower.includes(kw)));
}

export function applyClinicalRules(raw: Partial<BloodParameterRecord>): BloodParameterRecord {
  const parsedNum =
    typeof raw.numericValue === 'number' && Number.isFinite(raw.numericValue)
      ? raw.numericValue
      : (() => {
          const m = String(raw.value ?? '').replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
          return m ? Number.parseFloat(m[0]) : null;
        })();

  const parsedBounds = parseReferenceBounds(raw.referenceRange ?? '');
  let refMin = typeof raw.refMin === 'number' && Number.isFinite(raw.refMin) ? raw.refMin : parsedBounds.min;
  let refMax = typeof raw.refMax === 'number' && Number.isFinite(raw.refMax) ? raw.refMax : parsedBounds.max;

  const fallback = findFallbackRule(raw.name ?? '');
  let referenceRange = raw.referenceRange || '';
  if (refMin === null && refMax === null && fallback) {
    refMin = fallback.min;
    refMax = fallback.max;
    if (!referenceRange) {
      referenceRange = `${fallback.min}–${fallback.max} ${fallback.unit} (general adult reference)`;
    }
  }

  let status: ParameterStatus = raw.status === 'low' || raw.status === 'high' ? raw.status : 'normal';
  let reviewPriority: 'routine' | 'attention' | 'urgent' = 'routine';
  let deviationNote = 'Within reported reference range';

  if (parsedNum !== null) {
    if (refMin !== null && parsedNum < refMin) {
      status = 'low';
      const pctBelow = refMin > 0 ? ((refMin - parsedNum) / refMin) * 100 : 0;
      if (pctBelow >= 30) {
        reviewPriority = 'urgent';
        deviationNote = `${pctBelow.toFixed(0)}% below lower reference bound — prompt clinician review advised`;
      } else {
        reviewPriority = 'attention';
        deviationNote = `${pctBelow.toFixed(0)}% below lower reference bound`;
      }
    } else if (refMax !== null && parsedNum > refMax) {
      status = 'high';
      const pctAbove = refMax > 0 ? ((parsedNum - refMax) / refMax) * 100 : 0;
      if (pctAbove >= 35) {
        reviewPriority = 'urgent';
        deviationNote = `${pctAbove.toFixed(0)}% above upper reference bound — prompt clinician review advised`;
      } else {
        reviewPriority = 'attention';
        deviationNote = `${pctAbove.toFixed(0)}% above upper reference bound`;
      }
    } else if (refMin !== null || refMax !== null) {
      status = 'normal';
      reviewPriority = 'routine';
      deviationNote = 'Within reference range';
    }
  }

  return {
    name: String(raw.name ?? 'Unnamed Marker').slice(0, 120),
    category: String(raw.category || fallback?.category || 'General Panel').slice(0, 80),
    value: String(raw.value ?? '').slice(0, 40),
    numericValue: parsedNum,
    unit: String(raw.unit ?? '').slice(0, 32),
    referenceRange: String(referenceRange).slice(0, 80),
    refMin,
    refMax,
    status,
    reviewPriority,
    explanation: String(raw.explanation ?? '').slice(0, 600),
    deviationNote: deviationNote.slice(0, 160),
  };
}
