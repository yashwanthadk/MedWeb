import { useState } from 'react';
import { Download, Copy, Check, Stethoscope, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { MedicalReportRecord } from '../lib/types.ts';
import { formatDisplayDate } from '../lib/firestoreService.ts';

interface CombinedSummaryViewProps {
  report: MedicalReportRecord;
  onDownloadPdf: () => void;
  onRequestReview: () => Promise<void>;
  reviewPending: boolean;
}

export function CombinedSummaryView({
  report,
  onDownloadPdf,
  onRequestReview,
  reviewPending,
}: CombinedSummaryViewProps) {
  const [copiedQuestions, setCopiedQuestions] = useState(false);

  const handleCopyQuestions = async () => {
    const text = report.questionsForDoctor.map((q, i) => `${i + 1}. ${q}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedQuestions(true);
      setTimeout(() => setCopiedQuestions(false), 2000);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const statusLabel =
    report.status === 'reviewed'
      ? 'Clinician Reviewed'
      : report.status === 'review_requested'
        ? 'Review Requested'
        : 'AI Analyzed';

  const statusColor =
    report.status === 'reviewed'
      ? 'text-[#15803D]'
      : report.status === 'review_requested'
        ? 'text-[#B45309]'
        : 'text-[#0F766E]';

  return (
    <div className="space-y-6">
      {/* Header dossier card */}
      <div className="bg-white border border-[#DDE4E7] rounded-lg p-6 sm:p-8">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 pb-6 border-b border-[#DDE4E7]">
          <div>
            <p className="text-xs font-mono text-[#647680] mb-1.5">
              {report.reportCode} · {formatDisplayDate(report.createdAt)} ·{' '}
              <span className={`font-semibold ${statusColor}`}>{statusLabel}</span>
            </p>
            <h2 className="font-display text-2xl font-bold text-[#0F1C22]">
              Consolidated Medical Summary
            </h2>
            <p className="text-sm text-[#475A63] mt-1">
              {report.patientName} · {report.patientAge} years · {report.patientSex}
            </p>
            {report.clinicalContext && (
              <p className="text-sm text-[#647680] mt-2 max-w-[65ch]">
                Context: {report.clinicalContext}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {report.status === 'analyzed' && (
              <button
                type="button"
                onClick={onRequestReview}
                disabled={reviewPending}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#0F1C22] bg-white border border-[#DDE4E7] hover:bg-[#F6F8F9] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <Stethoscope className="w-4 h-4 text-[#0F766E]" />
                {reviewPending ? 'Submitting...' : 'Request Clinician Review'}
              </button>
            )}
            <button
              type="button"
              onClick={onDownloadPdf}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#0F766E] text-white hover:bg-[#0D615B] rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Download PDF
            </button>
          </div>
        </div>

        {/* Executive narrative */}
        <div className="pt-6 space-y-3">
          <h3 className="text-sm font-semibold text-[#0F1C22]">Overall Summary</h3>
          <p className="text-sm text-[#475A63] leading-relaxed whitespace-pre-line max-w-[75ch]">
            {report.overallSummary}
          </p>
        </div>

        {/* Quick included highlights */}
        <div className="mt-6 pt-6 border-t border-[#DDE4E7] grid grid-cols-1 sm:grid-cols-3 gap-6">
          <div>
            <p className="text-xs text-[#647680] mb-1">Blood Report</p>
            <p className="text-sm font-semibold text-[#0F1C22] font-mono tabular-nums">
              {report.hasBloodReport
                ? `${report.bloodParameterCount} markers (${report.abnormalCount} out of range)`
                : 'Not included'}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#647680] mb-1">Chest X-ray</p>
            <p className="text-sm font-semibold text-[#0F1C22]">
              {report.hasXrayReport
                ? `${report.xrayObservations.length} observations · ${report.xrayQualityStatus || 'reviewed'}`
                : 'Not included'}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#647680] mb-1">Consent & Privacy</p>
            <p className="text-sm font-semibold text-[#15803D]">Verified before analysis</p>
          </div>
        </div>
      </div>

      {/* Priority review & questions two-column split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#DDE4E7] rounded-lg p-6">
          <div className="flex items-center gap-2 mb-4 pb-3 border-b border-[#DDE4E7]">
            <AlertTriangle className="w-4 h-4 text-[#B45309]" />
            <h3 className="text-sm font-semibold text-[#0F1C22]">Findings Requiring Medical Review</h3>
          </div>
          {report.priorityReviewItems.length === 0 ? (
            <p className="text-sm text-[#647680]">
              No priority flagged items were highlighted automatically. Still review your complete report with a physician.
            </p>
          ) : (
            <ul className="space-y-3">
              {report.priorityReviewItems.map((item, i) => (
                <li key={i} className="text-sm text-[#0F1C22] leading-relaxed pb-3 border-b border-[#EEF2F4] last:border-b-0 last:pb-0">
                  {item}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-white border border-[#DDE4E7] rounded-lg p-6">
          <div className="flex items-center justify-between gap-2 mb-4 pb-3 border-b border-[#DDE4E7]">
            <h3 className="text-sm font-semibold text-[#0F1C22]">Suggested Questions for Your Doctor</h3>
            {report.questionsForDoctor.length > 0 && (
              <button
                type="button"
                onClick={handleCopyQuestions}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F766E] hover:text-[#0D615B] cursor-pointer"
              >
                {copiedQuestions ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedQuestions ? 'Copied' : 'Copy list'}
              </button>
            )}
          </div>
          {report.questionsForDoctor.length === 0 ? (
            <p className="text-sm text-[#647680]">No specific follow-up questions were generated for this report.</p>
          ) : (
            <ol className="space-y-3 list-decimal list-inside">
              {report.questionsForDoctor.map((q, i) => (
                <li key={i} className="text-sm text-[#475A63] leading-relaxed">
                  <span className="text-[#0F1C22]">{q}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      {/* Clinician Review Notes (when completed by admin/clinician) */}
      {report.status === 'reviewed' && report.clinicianNotes && (
        <div className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg p-6">
          <div className="flex items-center gap-2 mb-2">
            <CheckCircle2 className="w-4 h-4 text-[#15803D]" />
            <h3 className="text-sm font-semibold text-[#166534]">Clinician Review Note</h3>
            {report.reviewedBy && <span className="text-xs font-mono text-[#15803D]">· {report.reviewedBy}</span>}
          </div>
          <p className="text-sm text-[#14532D] leading-relaxed whitespace-pre-line">{report.clinicianNotes}</p>
        </div>
      )}

      {/* Mandatory Medical Disclaimer */}
      <div className="bg-[#FEF9EB] border border-[#EBD39B] rounded-lg p-5">
        <h3 className="text-xs font-semibold text-[#92400E] mb-1">Medical Disclaimer</h3>
        <p className="text-xs text-[#78350F] leading-relaxed">{report.disclaimer}</p>
      </div>
    </div>
  );
}
