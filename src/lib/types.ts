export type ParameterStatus = 'low' | 'normal' | 'high';

export interface BloodParameter {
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

export interface XrayObservation {
  region: string;
  observation: string;
  severity: 'info' | 'review' | 'attention';
  confidence: 'low' | 'moderate' | 'limited';
  explanation: string;
}

export interface BloodAnalysisResult {
  labName: string;
  reportDate: string;
  parameters: BloodParameter[];
  summary: string;
  attentionItems: string[];
  disclaimer: string;
}

export interface XrayAnalysisResult {
  isChestXray: boolean;
  projectionView: string;
  qualityStatus: 'adequate' | 'suboptimal' | 'unsuitable';
  qualityNotes: string;
  observations: XrayObservation[];
  summary: string;
  limitations: string;
  reviewItems: string[];
  disclaimer: string;
}

export interface CombinedSummaryResult {
  overallSummary: string;
  priorityReviewItems: string[];
  questionsForDoctor: string[];
  disclaimer: string;
}

export type ReportStatus = 'analyzed' | 'review_requested' | 'reviewed';

export type PatientSex = 'Female' | 'Male' | 'Other' | 'Prefer not to say';

export interface MedicalReportRecord {
  id: string;
  reportCode: string;
  ownerId: string;
  patientName: string;
  patientAge: number;
  patientSex: PatientSex;
  clinicalContext: string;
  consentGiven: boolean;
  status: ReportStatus;
  hasBloodReport: boolean;
  hasXrayReport: boolean;
  bloodFileName: string;
  xrayFileName: string;
  bloodParameterCount: number;
  abnormalCount: number;
  bloodParameters: BloodParameter[];
  bloodSummary: string;
  xrayQualityStatus: string;
  xrayObservations: XrayObservation[];
  xraySummary: string;
  xrayLimitations: string;
  overallSummary: string;
  priorityReviewItems: string[];
  questionsForDoctor: string[];
  disclaimer: string;
  clinicianNotes: string;
  reviewedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AuditAction =
  | 'CONSENT_ACCEPTED'
  | 'REPORT_CREATED'
  | 'REPORT_VIEWED'
  | 'PDF_DOWNLOADED'
  | 'REVIEW_REQUESTED'
  | 'REVIEW_COMPLETED'
  | 'REPORT_DELETED';

export interface AuditLogRecord {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: AuditAction;
  reportId: string;
  details: string;
  timestamp?: unknown;
}

export interface UserProfileRecord {
  uid: string;
  displayName: string;
  email: string;
  consentAcknowledged: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const MEDICAL_DISCLAIMER =
  'AI-Generated Content Disclaimer: MedAI Report Analyzer is an educational and clinical-review assistance tool. It does not independently diagnose diseases, claim that any imaging study is definitively normal, or replace evaluation by a qualified physician. Always review all laboratory values, X-ray observations, and next steps with a licensed healthcare professional.';
