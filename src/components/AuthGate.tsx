import { useState, useRef } from 'react';
import type { FormEvent } from 'react';
import { FileText, ScanLine, ClipboardCheck, Download, ShieldCheck, Eye, EyeOff, ArrowRight, CheckCircle2 } from 'lucide-react';

interface AuthGateProps {
  onRegister: (fullName: string, email: string, password: string) => Promise<void>;
  onLogin: (email: string, password: string) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  error: string | null;
  onClearError: () => void;
}

const HERO_IMAGE = '/src/assets/images/clinical_lab_hero_1798523752277.jpg';
const CONSULT_IMAGE = '/src/assets/images/radiology_workspace_calm_1798523753183.jpg';

export function AuthGate({ onRegister, onLogin, onResetPassword, error, onClearError }: AuthGateProps) {
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const emailInputRef = useRef<HTMLInputElement>(null);

  const switchMode = (nextMode: 'register' | 'login') => {
    setMode(nextMode);
    setLocalError(null);
    setResetMessage(null);
    onClearError();
  };

  const focusAuthForm = (targetMode: 'register' | 'login') => {
    switchMode(targetMode);
    const el = document.getElementById('account-form');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => emailInputRef.current?.focus(), 200);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setResetMessage(null);
    onClearError();

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setLocalError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setLocalError('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'register') {
      if (!fullName.trim()) {
        setLocalError('Please enter your full name.');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'register') {
        await onRegister(fullName.trim(), cleanEmail, password);
      } else {
        await onLogin(cleanEmail, password);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    setLocalError(null);
    setResetMessage(null);
    onClearError();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setLocalError('Enter your email address above first to receive a password reset link.');
      emailInputRef.current?.focus();
      return;
    }
    setSubmitting(true);
    try {
      await onResetPassword(cleanEmail);
      setResetMessage(`Password reset instructions sent to ${cleanEmail}.`);
    } finally {
      setSubmitting(false);
    }
  };

  const displayError = localError || error;

  return (
    <div className="min-h-screen bg-[#F6F8F9] text-[#0F1C22] flex flex-col">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm border-b border-[#DDE4E7]">
        <div className="max-w-[1200px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a href="#top" className="font-display text-lg font-bold tracking-tight text-[#0F1C22] whitespace-nowrap shrink-0">
            MedAI
          </a>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#475A63]">
            <a href="#workflow" className="hover:text-[#0F1C22] transition-colors whitespace-nowrap shrink-0">Workflow</a>
            <a href="#modules" className="hover:text-[#0F1C22] transition-colors whitespace-nowrap shrink-0">Modules</a>
            <a href="#privacy" className="hover:text-[#0F1C22] transition-colors whitespace-nowrap shrink-0">Privacy</a>
            <a href="#disclaimer" className="hover:text-[#0F1C22] transition-colors whitespace-nowrap shrink-0">Safety</a>
          </nav>
          <button
            type="button"
            onClick={() => focusAuthForm(mode === 'register' ? 'login' : 'register')}
            className="px-4 py-2 text-sm font-medium text-white bg-[#0F766E] hover:bg-[#0D615B] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {mode === 'register' ? 'Log In' : 'Create Account'}
          </button>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Split with Direct Create Account / Log In Card */}
        <section className="max-w-[1200px] mx-auto px-6 pt-10 pb-14 lg:pt-14 lg:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            {/* Left: Concise Value Proposition + Serene Clinical Visual */}
            <div className="lg:col-span-7 flex flex-col justify-between gap-6">
              <div>
                <p className="text-xs font-medium text-[#0F766E] mb-3 tracking-wide">
                  Patient Comprehension · Clinical Review Preparation
                </p>
                <h1 className="font-display text-4xl lg:text-[42px] font-bold leading-[1.12] tracking-tight text-[#0F1C22] mb-4">
                  Understand your blood tests and chest X-rays clearly
                </h1>
                <p className="text-base text-[#475A63] leading-relaxed max-w-[56ch]">
                  Create a private patient account to upload lab reports or chest radiographs and receive
                  plain-language explanations, reference-range flags, clinician-review highlights, and a structured PDF summary.
                </p>
              </div>

              <div className="relative h-64 lg:h-[260px] rounded-lg overflow-hidden border border-[#DDE4E7] bg-[#E5ECEF]">
                <img
                  src={HERO_IMAGE}
                  alt="Calm modern clinical laboratory interior with natural daylight"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0F1C22]/60 via-transparent to-transparent" />
                <div className="absolute bottom-0 left-0 right-0 p-5 text-white">
                  <p className="text-sm font-medium leading-snug">
                    Built strictly to assist medical understanding — never to replace your doctor.
                  </p>
                </div>
              </div>
            </div>

            {/* Right: Create Account / Log In Form */}
            <div id="account-form" className="lg:col-span-5 flex flex-col justify-center">
              <div className="bg-white border border-[#DDE4E7] rounded-lg p-6 sm:p-7">
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#EEF2F4] rounded-md mb-6">
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className={`py-2 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                      mode === 'register' ? 'bg-white text-[#0F1C22] shadow-sm' : 'text-[#475A63] hover:text-[#0F1C22]'
                    }`}
                  >
                    Create Account
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className={`py-2 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                      mode === 'login' ? 'bg-white text-[#0F1C22] shadow-sm' : 'text-[#475A63] hover:text-[#0F1C22]'
                    }`}
                  >
                    Log In
                  </button>
                </div>

                <h2 className="font-display text-xl font-bold text-[#0F1C22] mb-1">
                  {mode === 'register' ? 'Create your patient account' : 'Welcome back'}
                </h2>
                <p className="text-xs text-[#647680] mb-5">
                  {mode === 'register'
                    ? 'Register with your email and password to analyze and save reports privately.'
                    : 'Sign in with your account email and password to view your reports.'}
                </p>

                <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                  {mode === 'register' && (
                    <div>
                      <label htmlFor="auth-fullname" className="block text-xs font-medium text-[#0F1C22] mb-1.5">
                        Full Name
                      </label>
                      <input
                        id="auth-fullname"
                        type="text"
                        autoComplete="name"
                        maxLength={120}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Enter your full name"
                        className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DDE4E7] rounded-md text-[#0F1C22] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                      />
                    </div>
                  )}

                  <div>
                    <label htmlFor="auth-email" className="block text-xs font-medium text-[#0F1C22] mb-1.5">
                      Email Address
                    </label>
                    <input
                      ref={emailInputRef}
                      id="auth-email"
                      type="email"
                      autoComplete="email"
                      maxLength={254}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DDE4E7] rounded-md text-[#0F1C22] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="auth-password" className="block text-xs font-medium text-[#0F1C22]">
                        Password
                      </label>
                      {mode === 'login' && (
                        <button
                          type="button"
                          onClick={handleForgotPassword}
                          disabled={submitting}
                          className="text-xs font-medium text-[#0F766E] hover:underline cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter your password'}
                        className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white border border-[#DDE4E7] rounded-md text-[#0F1C22] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#647680] hover:text-[#0F1C22] p-1 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {mode === 'register' && (
                    <div>
                      <label htmlFor="auth-confirm-password" className="block text-xs font-medium text-[#0F1C22] mb-1.5">
                        Confirm Password
                      </label>
                      <input
                        id="auth-confirm-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter your password"
                        className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DDE4E7] rounded-md text-[#0F1C22] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                      />
                    </div>
                  )}

                  {displayError && (
                    <div role="alert" className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-md text-xs text-[#991B1B] leading-relaxed">
                      {displayError}
                    </div>
                  )}

                  {resetMessage && (
                    <div role="status" className="p-3 bg-[#F0FDF4] border border-[#BBF7D0] rounded-md text-xs text-[#166534] flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{resetMessage}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium bg-[#0F766E] text-white hover:bg-[#0D615B] disabled:opacity-60 rounded-md transition-colors cursor-pointer"
                  >
                    {submitting
                      ? mode === 'register'
                        ? 'Creating account...'
                        : 'Logging in...'
                      : mode === 'register'
                        ? 'Create Account'
                        : 'Log In'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>

                <p className="text-xs text-[#647680] text-center mt-5 pt-4 border-t border-[#EEF2F4]">
                  {mode === 'register' ? (
                    <>
                      Already have an account?{' '}
                      <button
                        type="button"
                        onClick={() => switchMode('login')}
                        className="font-semibold text-[#0F766E] hover:underline cursor-pointer"
                      >
                        Log in
                      </button>
                    </>
                  ) : (
                    <>
                      New to MedAI?{' '}
                      <button
                        type="button"
                        onClick={() => switchMode('register')}
                        className="font-semibold text-[#0F766E] hover:underline cursor-pointer"
                      >
                        Create an account
                      </button>
                    </>
                  )}
                </p>
              </div>
            </div>
          </div>

          {/* 4-column overview strip below split */}
          <div id="modules" className="mt-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-[#DDE4E7] rounded-lg bg-white divide-y sm:divide-y-0 sm:divide-x divide-[#DDE4E7]">
            <div className="p-6">
              <FileText className="w-5 h-5 text-[#0F766E] mb-3" />
              <h2 className="text-sm font-semibold text-[#0F1C22] mb-1.5">Blood Report Analyzer</h2>
              <p className="text-sm text-[#475A63] leading-relaxed">
                Extracts Hemoglobin, WBC, RBC, Platelets, glucose, HbA1c, lipids, creatinine, and liver markers from PDF or images.
              </p>
            </div>
            <div className="p-6">
              <ScanLine className="w-5 h-5 text-[#0F766E] mb-3" />
              <h2 className="text-sm font-semibold text-[#0F1C22] mb-1.5">Chest X-ray Review</h2>
              <p className="text-sm text-[#475A63] leading-relaxed">
                Validates image quality and highlights potentially notable observations with explicit uncertainty disclosures.
              </p>
            </div>
            <div className="p-6">
              <ClipboardCheck className="w-5 h-5 text-[#0F766E] mb-3" />
              <h2 className="text-sm font-semibold text-[#0F1C22] mb-1.5">Combined Summary</h2>
              <p className="text-sm text-[#475A63] leading-relaxed">
                Unifies out-of-range markers, imaging notes, priority review items, and practical questions to ask your physician.
              </p>
            </div>
            <div className="p-6">
              <Download className="w-5 h-5 text-[#0F766E] mb-3" />
              <h2 className="text-sm font-semibold text-[#0F1C22] mb-1.5">Structured PDF Export</h2>
              <p className="text-sm text-[#475A63] leading-relaxed">
                Generates a downloadable multi-page report complete with unique ID, findings tables, and AI disclaimers.
              </p>
            </div>
          </div>
        </section>

        {/* Workflow & Privacy Section */}
        <section id="workflow" className="border-t border-[#DDE4E7] bg-white">
          <div className="max-w-[1200px] mx-auto px-6 py-16 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-5">
              <div className="aspect-[4/3] rounded-lg overflow-hidden border border-[#DDE4E7] bg-[#E5ECEF]">
                <img
                  src={CONSULT_IMAGE}
                  alt="Clinician reviewing patient report documentation in a quiet consultation room"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
            <div className="lg:col-span-7">
              <p className="text-xs font-medium text-[#0F766E] mb-2">Guided Clinical Workflow</p>
              <h2 className="font-display text-2xl lg:text-3xl font-bold text-[#0F1C22] mb-6">
                From uploaded lab sheet to doctor-ready summary
              </h2>
              <ol className="space-y-4 border-t border-[#DDE4E7] pt-5">
                {[
                  ['01. Create account & confirm consent', 'Register with your email and acknowledge privacy terms prior to AI processing.'],
                  ['02. Upload blood report & optional X-ray', 'Supports PDF, JPG, and PNG files up to 10 MB. Raw scans stay in transient memory rather than permanent storage.'],
                  ['03. Structured extraction & clinical rules', 'AI extraction is verified against numeric reference bounds to categorize markers accurately as Low, Normal, or High.'],
                  ['04. Review, export PDF & request clinician review', 'Share the structured report with your doctor or flag it for review inside the platform.'],
                ].map(([title, desc]) => (
                  <li key={title} className="grid grid-cols-1 sm:grid-cols-12 gap-2 pb-4 border-b border-[#DDE4E7] last:border-b-0">
                    <span className="sm:col-span-5 text-sm font-semibold text-[#0F1C22]">{title}</span>
                    <span className="sm:col-span-7 text-sm text-[#475A63] leading-relaxed">{desc}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        {/* Privacy & Safety Section */}
        <section id="privacy" className="border-t border-[#DDE4E7] bg-[#F6F8F9]">
          <div id="disclaimer" className="max-w-[1200px] mx-auto px-6 py-12 grid grid-cols-1 md:grid-cols-2 gap-8">
            <div className="p-6 bg-white border border-[#DDE4E7] rounded-lg">
              <div className="flex items-center gap-2 mb-2">
                <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
                <h3 className="text-sm font-semibold text-[#0F1C22]">Privacy & Data Governance</h3>
              </div>
              <p className="text-sm text-[#475A63] leading-relaxed">
                Patient data is restricted through account authentication, owner-scoped access controls, explicit pre-processing consent, and immutable audit logging aligned with Indian healthcare data protection principles. Uploaded binaries are processed transiently and never used to train models.
              </p>
            </div>
            <div className="p-6 bg-[#FEF9EB] border border-[#EBD39B] rounded-lg">
              <h3 className="text-sm font-semibold text-[#92400E] mb-2">Important Medical Disclaimer</h3>
              <p className="text-sm text-[#78350F] leading-relaxed">
                MedAI Report Analyzer supports educational comprehension and preparation for clinician review. It does not independently diagnose diseases, claim that any X-ray is definitively normal, or replace examination by a qualified medical practitioner.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#DDE4E7] bg-white">
        <div className="max-w-[1200px] mx-auto px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#647680]">
          <span>MedAI Report Analyzer</span>
          <span>Educational assistance only · Always consult a qualified physician</span>
        </div>
      </footer>
    </div>
  );
}
