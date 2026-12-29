import { useState, useRef } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import type { User } from 'firebase/auth';
import { Upload, FileText, ScanLine, X, ArrowRight, ArrowLeft, Check, AlertCircle, Loader2 } from 'lucide-react';
import type {
  BloodAnalysisResult,
  XrayAnalysisResult,
  CombinedSummaryResult,
  PatientSex,
  MedicalReportRecord,
} from '../lib/types.ts';
import { MEDICAL_DISCLAIMER } from '../lib/types.ts';
import {
  saveMedicalReport,
  markUserConsentAcknowledged,
  logAuditEvent,
} from '../lib/firestoreService.ts';

interface UploadWizardProps {
  user: User;
  onCancel: () => void;
  onReportCreated: (report: MedicalReportRecord, sessionXrayUrl: string | null) => void;
}

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const BLOOD_ALLOWED = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const XRAY_ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];

function inferMimeType(file: File): string {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return '';
}

async function parseApiResponse<T>(res: Response, endpoint: string): Promise<T> {
  const rawText = await res.text();
  const contentType = res.headers.get('content-type') || '';
  let parsed: unknown = null;
  let isJson = false;

  if (rawText.trim()) {
    try {
      parsed = JSON.parse(rawText);
      isJson = true;
    } catch {
      isJson = false;
    }
  }

  const serverError =
    isJson && parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error?: unknown }).error === 'string'
      ? (parsed as { error: string }).error
      : null;

  if (!res.ok) {
    if (serverError) {
      throw new Error(serverError);
    }
    const snippet = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (res.status === 404) {
      throw new Error(
        `Analysis endpoint (${endpoint}) returned 404 Not Found. Verify the backend server is running and serving /api routes${snippet ? ` ("${snippet}")` : ''}.`
      );
    }
    if (res.status === 413) {
      throw new Error(
        'The uploaded file is too large for the serverless request limit (max ~3 MB raw file on Vercel after encoding). Please compress or resize the file and try again.'
      );
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error('Your sign-in session could not be verified. Please sign out and sign in again.');
    }
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new Error(`The analysis server is temporarily unavailable (HTTP ${res.status}). Please try again.`);
    }
    throw new Error(
      `Request to ${endpoint} failed with HTTP ${res.status}${snippet ? `: ${snippet}` : ''}.`
    );
  }

  if (!isJson) {
    const snippet = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
    throw new Error(
      `Expected JSON from ${endpoint} (${contentType || 'unknown content type'}), but received an unexpected response${snippet ? `: "${snippet}"` : ''}.`
    );
  }

  return parsed as T;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result);
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function UploadWizard({ user, onCancel, onReportCreated }: UploadWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Patient info
  const [patientName, setPatientName] = useState(user.displayName || '');
  const [patientAge, setPatientAge] = useState('34');
  const [patientSex, setPatientSex] = useState<PatientSex>('Prefer not to say');
  const [clinicalContext, setClinicalContext] = useState('');
  const [consentGiven, setConsentGiven] = useState(false);

  // Files
  const [bloodFile, setBloodFile] = useState<File | null>(null);
  const [xrayFile, setXrayFile] = useState<File | null>(null);
  const [xrayPreviewUrl, setXrayPreviewUrl] = useState<string | null>(null);
  const [dragBlood, setDragBlood] = useState(false);
  const [dragXray, setDragXray] = useState(false);

  // Errors & progress
  const [error, setError] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [progressStage, setProgressStage] = useState<string>('');
  const [stageIndex, setStageIndex] = useState(0);

  const bloodInputRef = useRef<HTMLInputElement>(null);
  const xrayInputRef = useRef<HTMLInputElement>(null);

  const validateAndSetBlood = (file: File | null) => {
    setError(null);
    if (!file) {
      setBloodFile(null);
      return;
    }
    const mime = inferMimeType(file);
    if (!BLOOD_ALLOWED.includes(mime)) {
      setError('Blood report must be a PDF, JPG, PNG, or WebP file.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('Blood report file exceeds the 10 MB limit.');
      return;
    }
    setBloodFile(file);
  };

  const validateAndSetXray = (file: File | null) => {
    setError(null);
    if (!file) {
      setXrayFile(null);
      if (xrayPreviewUrl) {
        URL.revokeObjectURL(xrayPreviewUrl);
        setXrayPreviewUrl(null);
      }
      return;
    }
    const mime = inferMimeType(file);
    if (!XRAY_ALLOWED.includes(mime)) {
      setError('Chest X-ray image must be a JPG, PNG, or WebP file.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('Chest X-ray file exceeds the 10 MB limit.');
      return;
    }
    if (xrayPreviewUrl) URL.revokeObjectURL(xrayPreviewUrl);
    setXrayFile(file);
    setXrayPreviewUrl(URL.createObjectURL(file));
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>, target: 'blood' | 'xray') => {
    e.preventDefault();
    if (target === 'blood') setDragBlood(false);
    else setDragXray(false);
    const file = e.dataTransfer.files?.[0] ?? null;
    if (target === 'blood') validateAndSetBlood(file);
    else validateAndSetXray(file);
  };

  const handleNextStep1 = () => {
    setError(null);
    const ageNum = Number.parseInt(patientAge, 10);
    if (!patientName.trim()) {
      setError('Please enter the patient name for the report header.');
      return;
    }
    if (!Number.isFinite(ageNum) || ageNum < 0 || ageNum > 130) {
      setError('Please enter a valid patient age between 0 and 130.');
      return;
    }
    if (!consentGiven) {
      setError('Explicit consent is required before medical report processing.');
      return;
    }
    setStep(2);
  };

  const handleRunAnalysis = async () => {
    if (!bloodFile && !xrayFile) {
      setError('Please upload a blood test report, a chest X-ray image, or both.');
      return;
    }

    setError(null);
    setStep(3);
    setAnalyzing(true);
    setStageIndex(1);

    try {
      const idToken = await user.getIdToken();
      const ageNum = Number.parseInt(patientAge, 10);
      const authHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      };

      // Record consent acknowledgement
      setProgressStage('Recording consent & securing session...');
      await markUserConsentAcknowledged(user);
      await logAuditEvent(user, 'CONSENT_ACCEPTED', '', 'Patient accepted pre-processing consent terms');

      let bloodResult: BloodAnalysisResult | null = null;
      let xrayResult: XrayAnalysisResult | null = null;

      if (bloodFile) {
        setStageIndex(2);
        setProgressStage('Extracting blood test parameters & checking reference ranges...');
        const base64Data = await readFileAsBase64(bloodFile);
        const res = await fetch('/api/analyze/blood', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            mimeType: inferMimeType(bloodFile),
            base64Data,
            fileName: bloodFile.name,
            patientAge: ageNum,
            patientSex,
            clinicalContext,
          }),
        });
        bloodResult = await parseApiResponse<BloodAnalysisResult>(res, '/api/analyze/blood');
      }

      if (xrayFile) {
        setStageIndex(3);
        setProgressStage('Validating chest X-ray quality & generating observations...');
        const base64Data = await readFileAsBase64(xrayFile);
        const res = await fetch('/api/analyze/xray', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            mimeType: inferMimeType(xrayFile),
            base64Data,
            fileName: xrayFile.name,
            patientAge: ageNum,
            patientSex,
            clinicalContext,
          }),
        });
        xrayResult = await parseApiResponse<XrayAnalysisResult>(res, '/api/analyze/xray');
      }

      setStageIndex(4);
      setProgressStage('Generating combined patient-friendly summary...');
      const combinedRes = await fetch('/api/analyze/combined', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          patientName: patientName.trim(),
          patientAge: ageNum,
          patientSex,
          clinicalContext,
          bloodAnalysis: bloodResult,
          xrayAnalysis: xrayResult,
        }),
      });
      const combined = await parseApiResponse<CombinedSummaryResult>(combinedRes, '/api/analyze/combined');

      setStageIndex(5);
      setProgressStage('Saving structured report securely...');
      const saved = await saveMedicalReport(user, {
        patientName,
        patientAge: ageNum,
        patientSex,
        clinicalContext,
        consentGiven: true,
        hasBloodReport: Boolean(bloodResult),
        hasXrayReport: Boolean(xrayResult),
        bloodFileName: bloodFile?.name || '',
        xrayFileName: xrayFile?.name || '',
        bloodParameters: bloodResult?.parameters ?? [],
        bloodSummary: bloodResult?.summary ?? '',
        xrayQualityStatus: xrayResult?.qualityStatus ?? '',
        xrayObservations: xrayResult?.observations ?? [],
        xraySummary: xrayResult?.summary ?? '',
        xrayLimitations: xrayResult?.limitations ?? '',
        overallSummary: combined.overallSummary,
        priorityReviewItems: combined.priorityReviewItems,
        questionsForDoctor: combined.questionsForDoctor,
        disclaimer: combined.disclaimer || MEDICAL_DISCLAIMER,
      });

      await logAuditEvent(
        user,
        'REPORT_CREATED',
        saved.id,
        `Created ${saved.reportCode} (${saved.hasBloodReport ? 'blood' : ''}${saved.hasBloodReport && saved.hasXrayReport ? '+' : ''}${saved.hasXrayReport ? 'xray' : ''})`
      );

      // Keep local preview URL alive for session inspection inside XrayAnalysisView
      let persistentSessionUrl: string | null = null;
      if (xrayFile) {
        persistentSessionUrl = await readFileAsBase64(xrayFile);
      }

      onReportCreated(saved, persistentSessionUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analysis failed. Please try again.');
      setAnalyzing(false);
      setStep(2);
    }
  };

  return (
    <div className="max-w-3xl mx-auto">
      <div className="mb-8 flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0F1C22]">New Report Analysis</h1>
          <p className="text-sm text-[#475A63] mt-1">
            Step {step} of 3 · {step === 1 ? 'Patient details & consent' : step === 2 ? 'Upload medical files' : 'Analyzing reports'}
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          disabled={analyzing}
          className="px-3.5 py-2 text-sm font-medium text-[#475A63] hover:text-[#0F1C22] border border-[#DDE4E7] bg-white rounded-md transition-colors whitespace-nowrap disabled:opacity-50 cursor-pointer"
        >
          Cancel
        </button>
      </div>

      {/* Step progress bar */}
      <div className="grid grid-cols-3 gap-2 mb-8">
        {[
          { num: 1, label: '01. Patient & Consent' },
          { num: 2, label: '02. Upload Reports' },
          { num: 3, label: '03. Analysis' },
        ].map((s) => (
          <div key={s.num} className="space-y-1.5">
            <div className={`h-1 rounded-full transition-colors ${step >= s.num ? 'bg-[#0F766E]' : 'bg-[#DDE4E7]'}`} />
            <span className={`block text-xs font-medium ${step >= s.num ? 'text-[#0F1C22]' : 'text-[#647680]'}`}>
              {s.label}
            </span>
          </div>
        ))}
      </div>

      {error && (
        <div role="alert" className="mb-6 flex items-start gap-2.5 p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-sm text-[#991B1B]">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {step === 1 && (
        <div className="bg-white border border-[#DDE4E7] rounded-lg p-6 sm:p-8 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="sm:col-span-2">
              <label htmlFor="patient-name" className="block text-sm font-medium text-[#0F1C22] mb-1.5">
                Patient Name
              </label>
              <input
                id="patient-name"
                type="text"
                maxLength={120}
                value={patientName}
                onChange={(e) => setPatientName(e.target.value)}
                placeholder="Full name as printed on report"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DDE4E7] rounded-md text-[#0F1C22] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label htmlFor="patient-age" className="block text-sm font-medium text-[#0F1C22] mb-1.5">
                Age (Years)
              </label>
              <input
                id="patient-age"
                type="number"
                min={0}
                max={130}
                value={patientAge}
                onChange={(e) => setPatientAge(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-[#DDE4E7] rounded-md text-[#0F1C22] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label htmlFor="patient-sex" className="block text-sm font-medium text-[#0F1C22] mb-1.5">
                Sex
              </label>
              <select
                id="patient-sex"
                value={patientSex}
                onChange={(e) => setPatientSex(e.target.value as PatientSex)}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DDE4E7] rounded-md text-[#0F1C22] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
              >
                <option value="Prefer not to say">Prefer not to say</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="clinical-context" className="block text-sm font-medium text-[#0F1C22] mb-1.5">
                Optional Context or Symptoms
              </label>
              <textarea
                id="clinical-context"
                rows={3}
                maxLength={1000}
                value={clinicalContext}
                onChange={(e) => setClinicalContext(e.target.value)}
                placeholder="Example: Routine annual screening, mild fatigue over 2 weeks, or follow-up check."
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DDE4E7] rounded-md text-[#0F1C22] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E] resize-none"
              />
              <p className="text-xs text-[#647680] mt-1">Include only minimal information relevant to your report.</p>
            </div>
          </div>

          <div className="pt-5 border-t border-[#DDE4E7]">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={consentGiven}
                onChange={(e) => setConsentGiven(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-[#CBD5E1] text-[#0F766E] focus:ring-[#0F766E]"
              />
              <span className="text-sm text-[#475A63] leading-relaxed">
                <strong className="font-semibold text-[#0F1C22]">Patient Consent & Privacy Acknowledgement:</strong>{' '}
                I consent to automated educational analysis of the medical report(s) I upload. I understand raw uploaded
                files are processed transiently and not permanently stored or used for model training, structured summaries
                are saved solely in my private account with audit logging, and MedAI does not provide a medical diagnosis.
              </span>
            </label>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={handleNextStep1}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-[#0F766E] text-white hover:bg-[#0D615B] rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              Continue to Upload
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="bg-white border border-[#DDE4E7] rounded-lg p-6 sm:p-8 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Blood Report Dropzone */}
            <div>
              <div className="flex items-center gap-2 mb-2">
                <FileText className="w-4 h-4 text-[#0F766E]" />
                <h2 className="text-sm font-semibold text-[#0F1C22]">Blood Test Report</h2>
                <span className="text-xs text-[#647680]">· PDF, JPG, PNG</span>
              </div>
              <input
                ref={bloodInputRef}
                type="file"
                accept=".pdf,image/jpeg,image/png,image/webp"
                onChange={(e: ChangeEvent<HTMLInputElement>) => validateAndSetBlood(e.target.files?.[0] ?? null)}
                className="hidden"
              />
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragBlood(true);
                }}
                onDragLeave={() => setDragBlood(false)}
                onDrop={(e) => handleDrop(e, 'blood')}
                className={`border border-dashed rounded-lg p-6 text-center transition-colors min-h-[200px] flex flex-col items-center justify-center ${
                  dragBlood ? 'border-[#0F766E] bg-[#EFF7F6]' : 'border-[#CBD5E1] bg-[#F6F8F9]'
                }`}
              >
                {bloodFile ? (
                  <div className="w-full space-y-3">
                    <div className="w-10 h-10 mx-auto rounded-md bg-[#EFF7F6] text-[#0F766E] flex items-center justify-center">
                      <Check className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-[#0F1C22] truncate px-2">{bloodFile.name}</p>
                      <p className="text-xs font-mono text-[#647680] mt-0.5 tabular-nums">{formatBytes(bloodFile.size)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => validateAndSetBlood(null)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#B91C1C] hover:underline cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      Remove file
                    </button>
                  </div>
                ) : (
                  <>
                    <Upload className="w-6 h-6 text-[#647680] mb-3" />
                    <p className="text-sm font-medium text-[#0F1C22] mb-1">Drop blood report here</p>
                    <p className="text-xs text-[#647680] mb-4">CBC, glucose, HbA1c, lipid, renal, liver panels</p>
                    <button
                      type="button"
                      onClick={() => bloodInputRef.current?.click()}
                      className="px-4 py-2 text-xs font-medium text-[#0F1C22] bg-white border border-[#DDE4E7] hover:bg-[#EEF2F4] rounded-md transition-colors cursor-pointer"
                    >
                      Choose Blood Report
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* X-ray Image Dropzone */}
            <div>
              <div className="flex items-center gap-2 mb-2">
                <ScanLine className="w-4 h-4 text-[#0F766E]" />
                <h2 className="text-sm font-semibold text-[#0F1C22]">Chest X-ray Image</h2>
                <span className="text-xs text-[#647680]">· Optional · JPG, PNG</span>
              </div>
              <input
                ref={xrayInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e: ChangeEvent<HTMLInputElement>) => validateAndSetXray(e.target.files?.[0] ?? null)}
                className="hidden"
              />
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragXray(true);
                }}
                onDragLeave={() => setDragXray(false)}
                onDrop={(e) => handleDrop(e, 'xray')}
                className={`border border-dashed rounded-lg p-4 text-center transition-colors min-h-[200px] flex flex-col items-center justify-center ${
                  dragXray ? 'border-[#0F766E] bg-[#EFF7F6]' : 'border-[#CBD5E1] bg-[#F6F8F9]'
                }`}
              >
                {xrayFile && xrayPreviewUrl ? (
                  <div className="w-full space-y-2.5">
                    <div className="h-28 w-full rounded-md overflow-hidden bg-[#0F1C22] border border-[#DDE4E7]">
                      <img src={xrayPreviewUrl} alt="Selected chest X-ray preview" className="w-full h-full object-contain" />
                    </div>
                    <p className="text-sm font-medium text-[#0F1C22] truncate px-2">{xrayFile.name}</p>
                    <p className="text-xs font-mono text-[#647680] tabular-nums">{formatBytes(xrayFile.size)}</p>
                    <button
                      type="button"
                      onClick={() => validateAndSetXray(null)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#B91C1C] hover:underline cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      Remove image
                    </button>
                  </div>
                ) : (
                  <>
                    <Upload className="w-6 h-6 text-[#647680] mb-3" />
                    <p className="text-sm font-medium text-[#0F1C22] mb-1">Drop chest X-ray here</p>
                    <p className="text-xs text-[#647680] mb-4">Image quality validated prior to review notes</p>
                    <button
                      type="button"
                      onClick={() => xrayInputRef.current?.click()}
                      className="px-4 py-2 text-xs font-medium text-[#0F1C22] bg-white border border-[#DDE4E7] hover:bg-[#EEF2F4] rounded-md transition-colors cursor-pointer"
                    >
                      Choose X-ray Image
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          <p className="text-xs text-[#647680] border-t border-[#DDE4E7] pt-4">
            Maximum file size: 10 MB per document. Raw medical images and PDFs are analyzed securely in transient memory and never saved permanently as unencrypted blobs.
          </p>

          <div className="flex items-center justify-between gap-4 pt-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#475A63] hover:text-[#0F1C22] border border-[#DDE4E7] bg-white rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>
            <button
              type="button"
              onClick={handleRunAnalysis}
              disabled={!bloodFile && !xrayFile}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-[#0F766E] text-white hover:bg-[#0D615B] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              Analyze Reports
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="bg-white border border-[#DDE4E7] rounded-lg p-10 text-center">
          <div className="w-12 h-12 mx-auto mb-5 rounded-full bg-[#EFF7F6] text-[#0F766E] flex items-center justify-center">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
          <h2 className="font-display text-xl font-bold text-[#0F1C22] mb-2">Analyzing your medical report</h2>
          <p className="text-sm text-[#475A63] mb-8">{progressStage}</p>

          <div className="max-w-sm mx-auto text-left space-y-3 border-t border-[#DDE4E7] pt-6">
            {[
              { idx: 1, label: 'Record patient consent & audit trail' },
              ...(bloodFile ? [{ idx: 2, label: 'Extract & validate blood test markers' }] : []),
              ...(xrayFile ? [{ idx: 3, label: 'Inspect chest X-ray image & quality' }] : []),
              { idx: 4, label: 'Synthesize combined summary & doctor questions' },
              { idx: 5, label: 'Save structured report to your account' },
            ].map((item) => {
              const done = stageIndex > item.idx;
              const active = stageIndex === item.idx;
              return (
                <div key={item.idx} className="flex items-center gap-3 text-sm">
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border text-[11px] font-mono ${
                      done
                        ? 'bg-[#0F766E] border-[#0F766E] text-white'
                        : active
                          ? 'border-[#0F766E] text-[#0F766E]'
                          : 'border-[#DDE4E7] text-[#647680]'
                    }`}
                  >
                    {done ? <Check className="w-3 h-3" /> : item.idx}
                  </span>
                  <span className={done || active ? 'text-[#0F1C22] font-medium' : 'text-[#647680]'}>
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
