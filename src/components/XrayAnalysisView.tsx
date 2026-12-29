import { useState } from 'react';
import { ZoomIn, ZoomOut, RotateCcw, Contrast, AlertTriangle, ScanLine } from 'lucide-react';
import type { XrayObservation } from '../lib/types.ts';

interface XrayAnalysisViewProps {
  fileName: string;
  sessionImageUrl: string | null;
  qualityStatus: string;
  observations: XrayObservation[];
  summary: string;
  limitations: string;
}

export function XrayAnalysisView({
  fileName,
  sessionImageUrl,
  qualityStatus,
  observations,
  summary,
  limitations,
}: XrayAnalysisViewProps) {
  const [zoom, setZoom] = useState(1);
  const [invert, setInvert] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);

  const resetViewer = () => {
    setZoom(1);
    setInvert(false);
    setBrightness(100);
    setContrast(100);
  };

  const qualityLabel =
    qualityStatus === 'adequate'
      ? 'Adequate for review'
      : qualityStatus === 'suboptimal'
        ? 'Suboptimal quality'
        : 'Unsuitable / non-standard image';

  const qualityTextClass =
    qualityStatus === 'adequate'
      ? 'text-[#15803D]'
      : qualityStatus === 'suboptimal'
        ? 'text-[#B45309]'
        : 'text-[#B91C1C]';

  return (
    <div className="space-y-6">
      {/* Mandatory non-diagnostic imaging warning */}
      <div className="p-4 bg-[#FEF9EB] border border-[#EBD39B] rounded-lg flex items-start gap-3">
        <AlertTriangle className="w-4 h-4 text-[#B45309] mt-0.5 shrink-0" />
        <div className="text-sm text-[#78350F] leading-relaxed">
          <strong className="font-semibold text-[#92400E]">Clinician Review Required:</strong>{' '}
          These observations highlight visual features for educational discussion only. This tool cannot confirm that a
          chest X-ray is normal or diagnose any medical condition. Always obtain formal interpretation from a qualified radiologist or physician.
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Interactive Radiograph Viewer */}
        <div className="lg:col-span-6 bg-white border border-[#DDE4E7] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#DDE4E7] flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-[#0F1C22]">Uploaded Image</p>
              <p className="text-xs font-mono text-[#647680] truncate max-w-[220px]">{fileName || 'Chest X-ray'}</p>
            </div>
            {sessionImageUrl && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))}
                  aria-label="Zoom out"
                  className="p-1.5 rounded border border-[#DDE4E7] text-[#475A63] hover:text-[#0F1C22] hover:bg-[#F6F8F9] cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs font-mono text-[#475A63] w-12 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
                  aria-label="Zoom in"
                  className="p-1.5 rounded border border-[#DDE4E7] text-[#475A63] hover:text-[#0F1C22] hover:bg-[#F6F8F9] cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setInvert((v) => !v)}
                  aria-label="Invert contrast"
                  className={`p-1.5 rounded border cursor-pointer ${
                    invert ? 'border-[#0F766E] bg-[#EFF7F6] text-[#0F766E]' : 'border-[#DDE4E7] text-[#475A63] hover:text-[#0F1C22]'
                  }`}
                >
                  <Contrast className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={resetViewer}
                  aria-label="Reset image controls"
                  className="p-1.5 rounded border border-[#DDE4E7] text-[#475A63] hover:text-[#0F1C22] hover:bg-[#F6F8F9] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="bg-[#0B1115] aspect-[4/3] overflow-auto flex items-center justify-center p-4">
            {sessionImageUrl ? (
              <img
                src={sessionImageUrl}
                alt="Uploaded chest radiograph for visual review"
                style={{
                  transform: `scale(${zoom})`,
                  filter: `${invert ? 'invert(1)' : ''} brightness(${brightness}%) contrast(${contrast}%)`,
                }}
                className="max-h-full max-w-full object-contain transition-transform duration-150"
              />
            ) : (
              <div className="text-center max-w-xs px-4">
                <ScanLine className="w-8 h-8 text-[#647680] mx-auto mb-3" />
                <p className="text-sm font-medium text-white/90 mb-1">Raw scan not stored after session</p>
                <p className="text-xs text-white/60 leading-relaxed">
                  For patient privacy, raw X-ray images are processed transiently and not retained in permanent storage. Structured observations remain available here.
                </p>
              </div>
            )}
          </div>

          {sessionImageUrl && (
            <div className="px-4 py-3 border-t border-[#DDE4E7] grid grid-cols-2 gap-4 bg-[#F6F8F9]">
              <label className="text-xs text-[#475A63]">
                <span className="flex justify-between mb-1">
                  <span>Brightness</span>
                  <span className="font-mono tabular-nums">{brightness}%</span>
                </span>
                <input
                  type="range"
                  min={50}
                  max={180}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="w-full accent-[#0F766E]"
                />
              </label>
              <label className="text-xs text-[#475A63]">
                <span className="flex justify-between mb-1">
                  <span>Contrast</span>
                  <span className="font-mono tabular-nums">{contrast}%</span>
                </span>
                <input
                  type="range"
                  min={50}
                  max={200}
                  value={contrast}
                  onChange={(e) => setContrast(Number(e.target.value))}
                  className="w-full accent-[#0F766E]"
                />
              </label>
            </div>
          )}
        </div>

        {/* Validation & Structured Observations */}
        <div className="lg:col-span-6 space-y-5">
          <div className="bg-white border border-[#DDE4E7] rounded-lg p-6">
            <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[#DDE4E7]">
              <h2 className="text-sm font-semibold text-[#0F1C22]">Image Quality & Summary</h2>
              <span className={`text-xs font-semibold ${qualityTextClass}`}>{qualityLabel}</span>
            </div>
            <p className="text-sm text-[#475A63] leading-relaxed">{summary}</p>
          </div>

          <div className="bg-white border border-[#DDE4E7] rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-[#DDE4E7]">
              <h3 className="text-sm font-semibold text-[#0F1C22]">Observations for Clinician Review</h3>
            </div>
            {observations.length === 0 ? (
              <div className="p-6 text-sm text-[#647680]">
                No specific thoracic observations were returned for this image. Please consult a qualified radiologist for interpretation.
              </div>
            ) : (
              <div className="divide-y divide-[#DDE4E7]">
                {observations.map((obs, idx) => {
                  const priorityColor =
                    obs.severity === 'attention'
                      ? 'text-[#B91C1C]'
                      : obs.severity === 'review'
                        ? 'text-[#B45309]'
                        : 'text-[#475A63]';
                  const priorityLabel =
                    obs.severity === 'attention' ? 'Attention' : obs.severity === 'review' ? 'Review' : 'Note';
                  return (
                    <div key={`${obs.region}-${idx}`} className="p-5 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#0F1C22]">{obs.region}</span>
                        <span className="text-xs text-[#647680]">
                          <span className={`font-semibold ${priorityColor}`}>{priorityLabel}</span>
                          <span className="mx-1.5">·</span>
                          <span>Confidence: {obs.confidence}</span>
                        </span>
                      </div>
                      <p className="text-sm font-medium text-[#0F1C22]">{obs.observation}</p>
                      <p className="text-sm text-[#475A63] leading-relaxed">{obs.explanation}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white border border-[#DDE4E7] rounded-lg p-5">
            <h3 className="text-xs font-semibold text-[#0F1C22] mb-1.5">Limitations & Uncertainty</h3>
            <p className="text-xs text-[#475A63] leading-relaxed">{limitations}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
