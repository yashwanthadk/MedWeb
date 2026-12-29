import { useState } from 'react';
import { FileText, ScanLine, ClipboardCheck, Download, ArrowRight, ShieldCheck } from 'lucide-react';

interface AuthGateProps {
  onSignIn: () => Promise<void>;
  error: string | null;
}

const HERO_IMAGE = '/src/assets/images/clinical_lab_hero_1798523752277.jpg';
const CONSULT_IMAGE = '/src/assets/images/radiology_workspace_calm_1798523753183.jpg';

export function AuthGate({ onSignIn, error }: AuthGateProps) {
  const [signingIn, setSigningIn] = useState(false);

  const handleLogin = async () => {
    setSigningIn(true);
    try {
      await onSignIn();
    } finally {
      setSigningIn(false);
    }
  };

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
            onClick={handleLogin}
            disabled={signingIn}
            className="px-4 py-2 text-sm font-medium text-white bg-[#0F766E] hover:bg-[#0D615B] disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {signingIn ? 'Signing in...' : 'Sign In'}
          </button>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Split */}
        <section className="max-w-[1200px] mx-auto px-6 pt-12 pb-16 lg:pt-16 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-medium text-[#0F766E] mb-3 tracking-wide">
                Patient Comprehension · Clinical Review Preparation
              </p>
              <h1 className="font-display text-4xl lg:text-[44px] font-bold leading-[1.12] tracking-tight text-[#0F1C22] mb-5">
                Understand your blood tests and chest X-rays clearly
              </h1>
              <p className="text-base text-[#475A63] leading-relaxed max-w-[54ch] mb-8">
                Upload laboratory reports or chest radiographs to receive plain-language explanations,
                reference-range flags, clinician-review highlights, and a structured PDF summary for your next appointment.
              </p>

              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={handleLogin}
                  disabled={signingIn}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-[#0F766E] text-white hover:bg-[#0D615B] disabled:opacity-60 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  {signingIn ? 'Connecting Google...' : 'Continue with Google'}
                  <ArrowRight className="w-4 h-4" />
                </button>
                <span className="text-xs text-[#647680]">
                  Verified sign-in · Consent required before analysis
                </span>
              </div>

              {error && (
                <div role="alert" className="mt-5 p-3.5 bg-[#FEF2F2] border border-[#FECACA] rounded-md text-sm text-[#991B1B]">
                  {error}
                </div>
              )}
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[280px] lg:min-h-[380px] rounded-lg overflow-hidden border border-[#DDE4E7] bg-[#E5ECEF]">
                <img
                  src={HERO_IMAGE}
                  alt="Calm modern clinical laboratory interior with natural daylight"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0F1C22]/55 via-transparent to-transparent" />
                <div className="absolute bottom-0 left-0 right-0 p-6 text-white">
                  <p className="text-sm font-medium leading-snug">
                    Built strictly to assist medical understanding — never to replace your doctor.
                  </p>
                </div>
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
                  ['01. Enter patient details & consent', 'Confirm minimal patient context and acknowledge data-handling terms prior to AI processing.'],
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
                Patient data is restricted through verified authentication, owner-scoped access controls, explicit pre-processing consent, and immutable audit logging aligned with Indian healthcare data protection principles. Uploaded binaries are processed transiently and never used to train models.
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
