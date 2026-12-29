import { useState, useEffect, useCallback } from 'react';
import type { User } from 'firebase/auth';
import { RefreshCw, CheckCircle2, FileText, ShieldCheck, AlertCircle } from 'lucide-react';
import type { MedicalReportRecord, AuditLogRecord } from '../lib/types.ts';
import {
  fetchAllReportsAdmin,
  fetchAuditLogsAdmin,
  completeClinicianReview,
  formatDisplayDate,
  formatDisplayDateTime,
} from '../lib/firestoreService.ts';

interface AdminConsoleProps {
  user: User;
  onOpenReport: (report: MedicalReportRecord) => void;
}

type AdminTab = 'reports' | 'audit';

export function AdminConsole({ user, onOpenReport }: AdminConsoleProps) {
  const [tab, setTab] = useState<AdminTab>('reports');
  const [reports, setReports] = useState<MedicalReportRecord[]>([]);
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState('ALL');
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingReview, setSavingReview] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [allReports, allLogs] = await Promise.all([
        fetchAllReportsAdmin(),
        fetchAuditLogsAdmin(),
      ]);
      setReports(allReports);
      setLogs(allLogs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load administrator records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveReview = async (reportId: string) => {
    setSavingReview(true);
    setError(null);
    try {
      await completeClinicianReview(
        user,
        reportId,
        noteDraft.trim() || 'Reviewed and verified for patient follow-up.'
      );
      setReviewingId(null);
      setNoteDraft('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update clinician review.');
    } finally {
      setSavingReview(false);
    }
  };

  const pendingReviews = reports.filter((r) => r.status === 'review_requested').length;
  const completedReviews = reports.filter((r) => r.status === 'reviewed').length;
  const filteredLogs = logs.filter((l) => (actionFilter === 'ALL' ? true : l.action === actionFilter));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0F1C22]">Administrator Console</h1>
          <p className="text-sm text-[#475A63] mt-1">
            Clinician-review queue and immutable system audit trail.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[#0F1C22] bg-white border border-[#DDE4E7] hover:bg-[#F6F8F9] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Overview KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#DDE4E7] rounded-lg bg-white divide-y lg:divide-y-0 lg:divide-x divide-[#DDE4E7]">
        <div className="p-5">
          <p className="text-xs font-medium text-[#647680] mb-1">Total Reports</p>
          <p className="text-2xl font-mono font-semibold text-[#0F1C22] tabular-nums">{reports.length}</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-[#647680] mb-1">Review Requested</p>
          <p className="text-2xl font-mono font-semibold text-[#B45309] tabular-nums">{pendingReviews}</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-[#647680] mb-1">Clinician Reviewed</p>
          <p className="text-2xl font-mono font-semibold text-[#15803D] tabular-nums">{completedReviews}</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-[#647680] mb-1">Audit Events</p>
          <p className="text-2xl font-mono font-semibold text-[#0F1C22] tabular-nums">{logs.length}</p>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-lg flex items-start gap-2.5 text-sm text-[#991B1B]">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Segmented tabs */}
      <div className="flex items-center gap-1 p-1 bg-[#EEF2F4] rounded-md w-fit">
        <button
          type="button"
          onClick={() => setTab('reports')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
            tab === 'reports' ? 'bg-white text-[#0F1C22] shadow-sm' : 'text-[#475A63] hover:text-[#0F1C22]'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          Reports Queue
        </button>
        <button
          type="button"
          onClick={() => setTab('audit')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
            tab === 'audit' ? 'bg-white text-[#0F1C22] shadow-sm' : 'text-[#475A63] hover:text-[#0F1C22]'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          Audit Logs
        </button>
      </div>

      {tab === 'reports' && (
        <div className="bg-white border border-[#DDE4E7] rounded-lg overflow-hidden">
          {loading ? (
            <div className="p-8 text-sm text-[#647680]">Loading reports...</div>
          ) : reports.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#647680]">No medical reports have been submitted yet.</div>
          ) : (
            <div className="divide-y divide-[#DDE4E7]">
              {reports.map((report) => {
                const isEditing = reviewingId === report.id;
                const statusColor =
                  report.status === 'reviewed'
                    ? 'text-[#15803D]'
                    : report.status === 'review_requested'
                      ? 'text-[#B45309]'
                      : 'text-[#475A63]';
                const statusText =
                  report.status === 'reviewed'
                    ? 'Reviewed'
                    : report.status === 'review_requested'
                      ? 'Review Requested'
                      : 'Analyzed';

                return (
                  <div key={report.id} className="p-5 space-y-3">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#647680] mb-1">
                          <span className="font-mono font-medium text-[#0F1C22]">{report.reportCode}</span>
                          <span>·</span>
                          <span>{formatDisplayDate(report.createdAt)}</span>
                          <span>·</span>
                          <span className={`font-semibold ${statusColor}`}>{statusText}</span>
                        </div>
                        <p className="text-sm font-semibold text-[#0F1C22]">
                          {report.patientName}{' '}
                          <span className="font-normal text-[#475A63]">
                            ({report.patientAge} yrs · {report.patientSex})
                          </span>
                        </p>
                        <p className="text-xs text-[#647680] mt-0.5">
                          {report.hasBloodReport ? `Blood: ${report.bloodParameterCount} markers (${report.abnormalCount} out of range)` : 'No blood report'}
                          {' · '}
                          {report.hasXrayReport ? `X-ray: ${report.xrayQualityStatus || 'uploaded'}` : 'No X-ray'}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenReport(report)}
                          className="px-3 py-1.5 text-xs font-medium text-[#0F1C22] bg-white border border-[#DDE4E7] hover:bg-[#F6F8F9] rounded-md cursor-pointer"
                        >
                          View Report
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditing) {
                              setReviewingId(null);
                              setNoteDraft('');
                            } else {
                              setReviewingId(report.id);
                              setNoteDraft(report.clinicianNotes || '');
                            }
                          }}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-[#0F766E] hover:bg-[#0D615B] rounded-md cursor-pointer"
                        >
                          {isEditing ? 'Cancel' : report.status === 'reviewed' ? 'Edit Note' : 'Mark Reviewed'}
                        </button>
                      </div>
                    </div>

                    {isEditing && (
                      <div className="pt-3 border-t border-[#EEF2F4] space-y-2.5">
                        <label className="block text-xs font-medium text-[#0F1C22]">
                          Clinician review annotation
                        </label>
                        <textarea
                          rows={3}
                          maxLength={2000}
                          value={noteDraft}
                          onChange={(e) => setNoteDraft(e.target.value)}
                          placeholder="Add clinician observations or follow-up guidance for the patient..."
                          className="w-full px-3 py-2 text-sm border border-[#DDE4E7] rounded-md bg-white text-[#0F1C22] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                        />
                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={savingReview}
                            onClick={() => handleSaveReview(report.id)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#0F766E] text-white hover:bg-[#0D615B] disabled:opacity-50 rounded-md cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {savingReview ? 'Saving...' : 'Complete Review'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'audit' && (
        <div className="bg-white border border-[#DDE4E7] rounded-lg overflow-hidden">
          <div className="p-4 border-b border-[#DDE4E7] flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-[#0F1C22]">Immutable Audit Trail</h2>
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white border border-[#DDE4E7] rounded-md text-[#0F1C22] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
            >
              <option value="ALL">All events ({logs.length})</option>
              <option value="CONSENT_ACCEPTED">Consent Accepted</option>
              <option value="REPORT_CREATED">Report Created</option>
              <option value="REPORT_VIEWED">Report Viewed</option>
              <option value="PDF_DOWNLOADED">PDF Downloaded</option>
              <option value="REVIEW_REQUESTED">Review Requested</option>
              <option value="REVIEW_COMPLETED">Review Completed</option>
              <option value="REPORT_DELETED">Report Deleted</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#DDE4E7] bg-[#F6F8F9] text-xs font-medium text-[#647680]">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDE4E7] text-xs">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#F9FBFC]">
                    <td className="py-2.5 px-4 font-mono text-[#475A63] whitespace-nowrap tabular-nums">
                      {formatDisplayDateTime(log.timestamp)}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-medium text-[#0F1C22] whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-2.5 px-4 text-[#475A63] whitespace-nowrap">{log.actorEmail}</td>
                    <td className="py-2.5 px-4 text-[#475A63]">{log.details}</td>
                  </tr>
                ))}
                {filteredLogs.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-[#647680]">
                      No audit events match this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
