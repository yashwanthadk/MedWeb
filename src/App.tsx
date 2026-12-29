import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut,
} from 'firebase/auth';
import type { User } from 'firebase/auth';
import {
  Plus,
  FileText,
  ScanLine,
  Download,
  Trash2,
  ArrowLeft,
  Search,
  AlertCircle,
  LogOut,
  CheckCircle2,
} from 'lucide-react';
import { auth, testFirestoreConnection } from './lib/firebase.ts';
import type { MedicalReportRecord } from './lib/types.ts';
import {
  ensureUserProfile,
  checkIsAdmin,
  fetchPatientReports,
  requestClinicianReview,
  deleteReportRecord,
  logAuditEvent,
  formatDisplayDate,
} from './lib/firestoreService.ts';
import { generateReportPdf } from './lib/pdfGenerator.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AuthGate } from './components/AuthGate.tsx';
import { UploadWizard } from './components/UploadWizard.tsx';
import { BloodAnalysisView } from './components/BloodAnalysisView.tsx';
import { XrayAnalysisView } from './components/XrayAnalysisView.tsx';
import { CombinedSummaryView } from './components/CombinedSummaryView.tsx';
import { AdminConsole } from './components/AdminConsole.tsx';

type ViewMode = 'dashboard' | 'upload' | 'report' | 'admin';
type ReportTab = 'summary' | 'blood' | 'xray';

function MedAIApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [view, setView] = useState<ViewMode>('dashboard');
  const [reportTab, setReportTab] = useState<ReportTab>('summary');
  const [reports, setReports] = useState<MedicalReportRecord[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'analyzed' | 'review_requested' | 'reviewed'>('all');

  const [activeReport, setActiveReport] = useState<MedicalReportRecord | null>(null);
  // Keep uploaded X-ray images transiently in memory during the current session only
  const [sessionXrayImages, setSessionXrayImages] = useState<Record<string, string>>({});
  const [reviewPending, setReviewPending] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((curr) => (curr === message ? null : curr)), 3200);
  }, []);

  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthError(null);
      if (nextUser) {
        try {
          await ensureUserProfile(nextUser);
          const adminStatus = await checkIsAdmin(nextUser);
          setIsAdmin(adminStatus);
        } catch (err) {
          console.error('Profile initialization issue:', err);
        }
      } else {
        setIsAdmin(false);
        setReports([]);
        setActiveReport(null);
        setView('dashboard');
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const loadPatientReports = useCallback(async (currentUser: User) => {
    setLoadingReports(true);
    setDashboardError(null);
    try {
      const items = await fetchPatientReports(currentUser);
      setReports(items);
    } catch (err) {
      setDashboardError(err instanceof Error ? err.message : 'Unable to load your saved reports.');
    } finally {
      setLoadingReports(false);
    }
  }, []);

  useEffect(() => {
    if (authReady && user) {
      loadPatientReports(user);
    }
  }, [authReady, user, loadPatientReports]);

  const formatAuthError = (err: unknown): string => {
    const code = (err as { code?: string } | null)?.code || '';
    if (code === 'auth/operation-not-allowed') {
      return 'Email/Password sign-in is not yet enabled. In Firebase Console, open Authentication -> Sign-in method -> Email/Password and enable it.';
    }
    if (code === 'auth/email-already-in-use') {
      return 'An account with this email already exists. Switch to Log In instead.';
    }
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      return 'Incorrect email or password. Please check your details and try again.';
    }
    if (code === 'auth/weak-password') {
      return 'Password is too weak. Please use at least 6 characters.';
    }
    if (code === 'auth/invalid-email') {
      return 'Please enter a valid email address.';
    }
    if (code === 'auth/too-many-requests') {
      return 'Too many attempts. Please wait a moment and try again.';
    }
    return err instanceof Error ? err.message : 'Unable to complete authentication.';
  };

  const handleRegister = async (fullName: string, email: string, password: string) => {
    setAuthError(null);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName: fullName });
      await ensureUserProfile(cred.user, fullName);
      sendEmailVerification(cred.user).catch(() => {});
      showToast('Account created');
    } catch (err) {
      setAuthError(formatAuthError(err));
    }
  };

  const handleLogin = async (email: string, password: string) => {
    setAuthError(null);
    try {
      await signInWithEmailAndPassword(auth, email, password);
      showToast('Logged in');
    } catch (err) {
      setAuthError(formatAuthError(err));
    }
  };

  const handleResetPassword = async (email: string) => {
    setAuthError(null);
    try {
      await sendPasswordResetEmail(auth, email);
    } catch (err) {
      setAuthError(formatAuthError(err));
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setSessionXrayImages({});
    showToast('Signed out securely');
  };

  const openReport = async (report: MedicalReportRecord, initialTab: ReportTab = 'summary') => {
    setActiveReport(report);
    setReportTab(initialTab);
    setView('report');
    if (user) {
      try {
        await logAuditEvent(user, 'REPORT_VIEWED', report.id, `Viewed report ${report.reportCode}`);
      } catch {
        // Non-blocking audit note
      }
    }
  };

  const handleReportCreated = (report: MedicalReportRecord, sessionXrayUrl: string | null) => {
    setReports((prev) => [report, ...prev]);
    if (sessionXrayUrl) {
      setSessionXrayImages((prev) => ({ ...prev, [report.id]: sessionXrayUrl }));
    }
    setActiveReport(report);
    setReportTab('summary');
    setView('report');
    showToast(`Report ${report.reportCode} saved`);
  };

  const handleDownloadPdf = async (report: MedicalReportRecord) => {
    generateReportPdf(report);
    showToast(`Downloaded MedAI_${report.reportCode}.pdf`);
    if (user) {
      try {
        await logAuditEvent(user, 'PDF_DOWNLOADED', report.id, `Downloaded PDF for ${report.reportCode}`);
      } catch {
        // Non-blocking audit note
      }
    }
  };

  const handleRequestReview = async () => {
    if (!user || !activeReport) return;
    setReviewPending(true);
    try {
      await requestClinicianReview(user, activeReport.id);
      const updated: MedicalReportRecord = { ...activeReport, status: 'review_requested' };
      setActiveReport(updated);
      setReports((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      showToast('Clinician review requested');
    } catch (err) {
      setDashboardError(err instanceof Error ? err.message : 'Unable to request review.');
    } finally {
      setReviewPending(false);
    }
  };

  const handleDeleteReport = async (report: MedicalReportRecord) => {
    if (!user) return;
    try {
      await deleteReportRecord(user, report.id, report.reportCode);
      setReports((prev) => prev.filter((r) => r.id !== report.id));
      if (activeReport?.id === report.id) {
        setActiveReport(null);
        setView('dashboard');
      }
      showToast(`Deleted ${report.reportCode}`);
    } catch (err) {
      setDashboardError(err instanceof Error ? err.message : 'Unable to delete report.');
    }
  };

  const filteredReports = useMemo(() => {
    return reports.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          r.patientName.toLowerCase().includes(q) ||
          r.reportCode.toLowerCase().includes(q) ||
          r.bloodFileName.toLowerCase().includes(q) ||
          r.xrayFileName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [reports, statusFilter, searchQuery]);

  const stats = useMemo(() => {
    const abnormalTotal = reports.reduce((sum, r) => sum + (r.abnormalCount || 0), 0);
    const bloodCount = reports.filter((r) => r.hasBloodReport).length;
    const xrayCount = reports.filter((r) => r.hasXrayReport).length;
    return { total: reports.length, bloodCount, xrayCount, abnormalTotal };
  }, [reports]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F6F8F9] flex items-center justify-center">
        <p className="text-sm text-[#475A63]">Loading MedAI...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        onRegister={handleRegister}
        onLogin={handleLogin}
        onResetPassword={handleResetPassword}
        error={authError}
        onClearError={() => setAuthError(null)}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F8F9] text-[#0F1C22] flex flex-col">
      {/* Top Bar Contract: exactly 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm border-b border-[#DDE4E7] no-print">
        <div className="max-w-[1200px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setView('dashboard')}
            className="font-display text-lg font-bold tracking-tight text-[#0F1C22] whitespace-nowrap shrink-0 cursor-pointer"
          >
            MedAI
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setView('dashboard')}
              className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'dashboard' ? 'text-[#0F766E] font-semibold' : 'text-[#475A63] hover:text-[#0F1C22]'
              }`}
            >
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => setView('upload')}
              className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'upload' ? 'text-[#0F766E] font-semibold' : 'text-[#475A63] hover:text-[#0F1C22]'
              }`}
            >
              Upload Reports
            </button>
            {activeReport && (
              <button
                type="button"
                onClick={() => setView('report')}
                className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  view === 'report' ? 'text-[#0F766E] font-semibold' : 'text-[#475A63] hover:text-[#0F1C22]'
                }`}
              >
                Active Report
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={() => setView('admin')}
                className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  view === 'admin' ? 'text-[#0F766E] font-semibold' : 'text-[#475A63] hover:text-[#0F1C22]'
                }`}
              >
                Admin Console
              </button>
            )}
          </nav>

          <button
            type="button"
            onClick={() => setView('upload')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#0F766E] hover:bg-[#0D615B] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Analysis
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-[1200px] w-full mx-auto px-6 py-8">
        {view === 'dashboard' && (
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl lg:text-3xl font-bold text-[#0F1C22]">
                  Patient Dashboard
                </h1>
                <p className="text-sm text-[#475A63] mt-1">
                  Signed in as {user.displayName || user.email} · Private reports & summaries
                </p>
              </div>
              <div className="flex items-center gap-3">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setView('admin')}
                    className="md:hidden px-3 py-1.5 text-xs font-medium text-[#0F1C22] bg-white border border-[#DDE4E7] rounded-md whitespace-nowrap cursor-pointer"
                  >
                    Admin Console
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#475A63] hover:text-[#0F1C22] border border-[#DDE4E7] bg-white rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>
            </div>

            {/* 4-column summary metrics */}
            <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#DDE4E7] rounded-lg bg-white divide-y lg:divide-y-0 lg:divide-x divide-[#DDE4E7]">
              <div className="p-5">
                <p className="text-xs font-medium text-[#647680] mb-1">Saved Reports</p>
                <p className="text-2xl font-mono font-semibold text-[#0F1C22] tabular-nums">{stats.total}</p>
              </div>
              <div className="p-5">
                <p className="text-xs font-medium text-[#647680] mb-1">Blood Analyses</p>
                <p className="text-2xl font-mono font-semibold text-[#0F1C22] tabular-nums">{stats.bloodCount}</p>
              </div>
              <div className="p-5">
                <p className="text-xs font-medium text-[#647680] mb-1">X-ray Reviews</p>
                <p className="text-2xl font-mono font-semibold text-[#0F1C22] tabular-nums">{stats.xrayCount}</p>
              </div>
              <div className="p-5">
                <p className="text-xs font-medium text-[#647680] mb-1">Out-of-Range Markers</p>
                <p className="text-2xl font-mono font-semibold text-[#B45309] tabular-nums">{stats.abnormalTotal}</p>
              </div>
            </div>

            {dashboardError && (
              <div role="alert" className="p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-lg flex items-start gap-2.5 text-sm text-[#991B1B]">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{dashboardError}</span>
              </div>
            )}

            {/* Report history list */}
            <div className="bg-white border border-[#DDE4E7] rounded-lg overflow-hidden">
              <div className="p-4 border-b border-[#DDE4E7] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 bg-[#EEF2F4] rounded-md overflow-x-auto">
                  {([
                    ['all', 'All Reports'],
                    ['analyzed', 'Analyzed'],
                    ['review_requested', 'Review Requested'],
                    ['reviewed', 'Reviewed'],
                  ] as const).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setStatusFilter(key)}
                      className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        statusFilter === key ? 'bg-white text-[#0F1C22] shadow-sm' : 'text-[#475A63] hover:text-[#0F1C22]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="relative w-full sm:w-56">
                  <Search className="w-3.5 h-3.5 text-[#647680] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search patient or ID..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#DDE4E7] rounded-md text-[#0F1C22] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                  />
                </div>
              </div>

              {loadingReports ? (
                <div className="p-8 space-y-3">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-14 bg-[#F6F8F9] rounded animate-pulse" />
                  ))}
                </div>
              ) : filteredReports.length === 0 ? (
                <div className="py-16 px-6 text-center">
                  <FileText className="w-8 h-8 text-[#94A3B8] mx-auto mb-3" />
                  <h2 className="text-base font-semibold text-[#0F1C22] mb-1">
                    {reports.length === 0 ? 'No medical reports analyzed yet' : 'No reports match your filter'}
                  </h2>
                  <p className="text-sm text-[#475A63] max-w-md mx-auto mb-6">
                    {reports.length === 0
                      ? 'Upload a blood test report (PDF, JPG, PNG) and an optional chest X-ray to generate your first plain-language summary and downloadable PDF.'
                      : 'Adjust your search query or status filter to view saved reports.'}
                  </p>
                  {reports.length === 0 && (
                    <button
                      type="button"
                      onClick={() => setView('upload')}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-[#0F766E] text-white hover:bg-[#0D615B] rounded-md transition-colors cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Upload First Report
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-[#DDE4E7]">
                  {filteredReports.map((report) => {
                    const statusText =
                      report.status === 'reviewed'
                        ? 'Reviewed'
                        : report.status === 'review_requested'
                          ? 'Review Requested'
                          : 'Analyzed';
                    const statusColor =
                      report.status === 'reviewed'
                        ? 'text-[#15803D]'
                        : report.status === 'review_requested'
                          ? 'text-[#B45309]'
                          : 'text-[#0F766E]';

                    return (
                      <div
                        key={report.id}
                        className="p-5 hover:bg-[#F9FBFC] transition-colors flex flex-col md:flex-row md:items-center justify-between gap-4"
                      >
                        <div className="min-w-0 cursor-pointer" onClick={() => openReport(report, 'summary')}>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#647680] mb-1">
                            <span className="font-mono font-medium text-[#0F1C22]">{report.reportCode}</span>
                            <span>·</span>
                            <span>{formatDisplayDate(report.createdAt)}</span>
                            <span>·</span>
                            <span className={`font-semibold ${statusColor}`}>{statusText}</span>
                          </div>
                          <h3 className="text-sm font-semibold text-[#0F1C22] truncate">
                            {report.patientName}
                            <span className="font-normal text-[#475A63] ml-2">
                              {report.patientAge} yrs · {report.patientSex}
                            </span>
                          </h3>
                          <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-[#647680]">
                            {report.hasBloodReport && (
                              <span className="inline-flex items-center gap-1">
                                <FileText className="w-3.5 h-3.5 text-[#0F766E]" />
                                {report.bloodParameterCount} markers
                                {report.abnormalCount > 0 ? ` (${report.abnormalCount} out of range)` : ''}
                              </span>
                            )}
                            {report.hasXrayReport && (
                              <span className="inline-flex items-center gap-1">
                                <ScanLine className="w-3.5 h-3.5 text-[#0F766E]" />
                                Chest X-ray ({report.xrayQualityStatus || 'reviewed'})
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => openReport(report, 'summary')}
                            className="px-3.5 py-1.5 text-xs font-medium text-[#0F1C22] bg-white border border-[#DDE4E7] hover:bg-[#F6F8F9] rounded-md whitespace-nowrap cursor-pointer"
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadPdf(report)}
                            aria-label={`Download PDF for ${report.reportCode}`}
                            className="p-1.5 text-[#475A63] hover:text-[#0F766E] border border-[#DDE4E7] bg-white rounded-md cursor-pointer"
                          >
                            <Download className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteReport(report)}
                            aria-label={`Delete report ${report.reportCode}`}
                            className="p-1.5 text-[#475A63] hover:text-[#B91C1C] border border-[#DDE4E7] bg-white rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {view === 'upload' && (
          <UploadWizard
            user={user}
            onCancel={() => setView('dashboard')}
            onReportCreated={handleReportCreated}
          />
        )}

        {view === 'report' && activeReport && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setView('dashboard')}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#475A63] hover:text-[#0F1C22] cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Dashboard
                </button>
                <span className="text-[#CBD5E1]">/</span>
                <span className="text-sm font-mono font-medium text-[#0F1C22]">{activeReport.reportCode}</span>
              </div>

              <div className="flex items-center gap-1 p-1 bg-[#EEF2F4] rounded-md w-fit">
                <button
                  type="button"
                  onClick={() => setReportTab('summary')}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    reportTab === 'summary' ? 'bg-white text-[#0F1C22] shadow-sm' : 'text-[#475A63] hover:text-[#0F1C22]'
                  }`}
                >
                  Combined Summary
                </button>
                {activeReport.hasBloodReport && (
                  <button
                    type="button"
                    onClick={() => setReportTab('blood')}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                      reportTab === 'blood' ? 'bg-white text-[#0F1C22] shadow-sm' : 'text-[#475A63] hover:text-[#0F1C22]'
                    }`}
                  >
                    Blood Report
                  </button>
                )}
                {activeReport.hasXrayReport && (
                  <button
                    type="button"
                    onClick={() => setReportTab('xray')}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                      reportTab === 'xray' ? 'bg-white text-[#0F1C22] shadow-sm' : 'text-[#475A63] hover:text-[#0F1C22]'
                    }`}
                  >
                    X-ray Analysis
                  </button>
                )}
              </div>
            </div>

            {reportTab === 'summary' && (
              <CombinedSummaryView
                report={activeReport}
                onDownloadPdf={() => handleDownloadPdf(activeReport)}
                onRequestReview={handleRequestReview}
                reviewPending={reviewPending}
              />
            )}

            {reportTab === 'blood' && activeReport.hasBloodReport && (
              <BloodAnalysisView
                fileName={activeReport.bloodFileName}
                parameters={activeReport.bloodParameters}
                summary={activeReport.bloodSummary}
              />
            )}

            {reportTab === 'xray' && activeReport.hasXrayReport && (
              <XrayAnalysisView
                fileName={activeReport.xrayFileName}
                sessionImageUrl={sessionXrayImages[activeReport.id] ?? null}
                qualityStatus={activeReport.xrayQualityStatus}
                observations={activeReport.xrayObservations}
                summary={activeReport.xraySummary}
                limitations={activeReport.xrayLimitations}
              />
            )}
          </div>
        )}

        {view === 'admin' && isAdmin && (
          <AdminConsole user={user} onOpenReport={(rpt) => openReport(rpt, 'summary')} />
        )}
      </main>

      <footer className="border-t border-[#DDE4E7] bg-white no-print">
        <div className="max-w-[1200px] mx-auto px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#647680]">
          <span>MedAI Report Analyzer</span>
          <span>Educational support only · Not a substitute for qualified medical diagnosis</span>
        </div>
      </footer>

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 px-4 py-2.5 bg-[#0F1C22] text-white text-sm rounded-md shadow-lg no-print"
        >
          <CheckCircle2 className="w-4 h-4 text-[#5EEAD4]" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MedAIApp />
    </ErrorBoundary>
  );
}
