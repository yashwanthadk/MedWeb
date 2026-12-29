import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { MedicalReportRecord } from './types.ts';
import { MEDICAL_DISCLAIMER } from './types.ts';

function formatReportDate(value: unknown): string {
  if (!value) return new Date().toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' });
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toLocaleDateString('en-IN', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) {
    return new Date().toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' });
  }
  return d.toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function generateReportPdf(report: MedicalReportRecord): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 42;
  const contentWidth = pageWidth - margin * 2;
  let y = 48;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 56) {
      doc.addPage();
      y = 48;
    }
  };

  // Header band
  doc.setFillColor(15, 28, 34);
  doc.rect(0, 0, pageWidth, 84, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('MedAI Report Analyzer', margin, 36);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(200, 214, 220);
  doc.text('Consolidated Patient-Friendly Medical Summary', margin, 56);

  doc.setFont('courier', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(255, 255, 255);
  doc.text(`ID: ${report.reportCode}`, pageWidth - margin, 36, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(200, 214, 220);
  doc.text(`Date: ${formatReportDate(report.createdAt)}`, pageWidth - margin, 56, { align: 'right' });

  y = 108;

  // Patient metadata box
  doc.setFillColor(246, 248, 249);
  doc.setDrawColor(221, 228, 231);
  doc.roundedRect(margin, y, contentWidth, 62, 4, 4, 'FD');

  doc.setTextColor(100, 118, 128);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('PATIENT', margin + 14, y + 20);
  doc.text('AGE / SEX', margin + 210, y + 20);
  doc.text('STATUS', margin + 320, y + 20);
  doc.text('DOCUMENTS', margin + 420, y + 20);

  doc.setTextColor(15, 28, 34);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.text(report.patientName.slice(0, 34), margin + 14, y + 38);
  doc.text(`${report.patientAge} yrs · ${report.patientSex}`, margin + 210, y + 38);
  const statusLabel =
    report.status === 'reviewed'
      ? 'Clinician Reviewed'
      : report.status === 'review_requested'
        ? 'Review Requested'
        : 'AI Analyzed';
  doc.text(statusLabel, margin + 320, y + 38);
  const docsIncluded = [report.hasBloodReport ? 'Blood' : '', report.hasXrayReport ? 'X-ray' : '']
    .filter(Boolean)
    .join(' + ');
  doc.text(docsIncluded || 'None', margin + 420, y + 38);

  if (report.clinicalContext) {
    doc.setFontSize(8.5);
    doc.setTextColor(71, 90, 99);
    doc.text(`Context: ${report.clinicalContext.slice(0, 110)}`, margin + 14, y + 53);
  }

  y += 84;

  // Prominent AI Disclaimer notice
  doc.setFillColor(254, 249, 235);
  doc.setDrawColor(235, 211, 155);
  const disclaimerLines = doc.splitTextToSize(report.disclaimer || MEDICAL_DISCLAIMER, contentWidth - 24);
  const disclaimerHeight = disclaimerLines.length * 12 + 22;
  doc.roundedRect(margin, y, contentWidth, disclaimerHeight, 4, 4, 'FD');
  doc.setTextColor(146, 64, 14);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('IMPORTANT — AI-GENERATED EDUCATIONAL CONTENT', margin + 12, y + 15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(disclaimerLines, margin + 12, y + 29);

  y += disclaimerHeight + 22;

  // Overall Summary
  ensureSpace(80);
  doc.setTextColor(15, 118, 110);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('1. Combined Medical Summary', margin, y);
  y += 16;

  doc.setTextColor(15, 28, 34);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  const summaryLines = doc.splitTextToSize(report.overallSummary || 'No combined summary available.', contentWidth);
  doc.text(summaryLines, margin, y);
  y += summaryLines.length * 14 + 18;

  // Priority Review Items
  if (report.priorityReviewItems.length > 0) {
    ensureSpace(60);
    doc.setTextColor(15, 118, 110);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Findings Warranting Clinician Review', margin, y);
    y += 14;
    doc.setTextColor(15, 28, 34);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    for (const item of report.priorityReviewItems) {
      const wrapped = doc.splitTextToSize(`• ${item}`, contentWidth - 8);
      ensureSpace(wrapped.length * 13 + 4);
      doc.text(wrapped, margin + 4, y);
      y += wrapped.length * 13 + 3;
    }
    y += 12;
  }

  // Blood Report Findings Table
  if (report.hasBloodReport) {
    ensureSpace(100);
    doc.setTextColor(15, 118, 110);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('2. Blood Test Report Findings', margin, y);
    y += 14;

    if (report.bloodFileName) {
      doc.setTextColor(100, 118, 128);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.text(`Source file: ${report.bloodFileName} · ${report.bloodParameterCount} parameters extracted (${report.abnormalCount} outside reference range)`, margin, y);
      y += 12;
    }

    if (report.bloodParameters.length > 0) {
      autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        head: [['Parameter', 'Result', 'Reference Range', 'Status', 'Explanation']],
        body: report.bloodParameters.map((p) => [
          `${p.name}\n(${p.category})`,
          `${p.value} ${p.unit}`.trim(),
          p.referenceRange || '—',
          p.status.toUpperCase(),
          p.explanation,
        ]),
        styles: {
          fontSize: 8,
          cellPadding: 6,
          textColor: [15, 28, 34],
          lineColor: [221, 228, 231],
          lineWidth: 0.5,
          valign: 'top',
        },
        headStyles: {
          fillColor: [15, 28, 34],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 8,
        },
        columnStyles: {
          0: { cellWidth: 105 },
          1: { cellWidth: 68, fontStyle: 'bold' },
          2: { cellWidth: 82 },
          3: { cellWidth: 50, halign: 'center' },
          4: { cellWidth: contentWidth - 305 },
        },
        didParseCell: (hookData) => {
          if (hookData.section === 'body' && hookData.column.index === 3) {
            const val = String(hookData.cell.raw || '');
            if (val === 'HIGH') hookData.cell.styles.textColor = [185, 28, 28];
            else if (val === 'LOW') hookData.cell.styles.textColor = [180, 83, 9];
            else hookData.cell.styles.textColor = [21, 128, 61];
          }
        },
      });
      const lastTableY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY;
      y = (lastTableY ?? y) + 18;
    }

    if (report.bloodSummary) {
      ensureSpace(50);
      doc.setTextColor(71, 90, 99);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      const bLines = doc.splitTextToSize(`Blood Summary: ${report.bloodSummary}`, contentWidth);
      doc.text(bLines, margin, y);
      y += bLines.length * 13 + 16;
    }
  }

  // X-ray Observations
  if (report.hasXrayReport) {
    ensureSpace(100);
    doc.setTextColor(15, 118, 110);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('3. Chest X-ray Observations (For Clinician Review)', margin, y);
    y += 14;

    doc.setTextColor(100, 118, 128);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(`Source file: ${report.xrayFileName || 'Uploaded image'} · Quality status: ${report.xrayQualityStatus || 'reviewed'}`, margin, y);
    y += 14;

    if (report.xrayObservations.length > 0) {
      autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        head: [['Region', 'Observation', 'Priority', 'Confidence', 'Patient Explanation']],
        body: report.xrayObservations.map((o) => [
          o.region,
          o.observation,
          o.severity.toUpperCase(),
          o.confidence,
          o.explanation,
        ]),
        styles: {
          fontSize: 8,
          cellPadding: 6,
          textColor: [15, 28, 34],
          lineColor: [221, 228, 231],
          lineWidth: 0.5,
          valign: 'top',
        },
        headStyles: {
          fillColor: [15, 28, 34],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 8,
        },
        columnStyles: {
          0: { cellWidth: 80 },
          1: { cellWidth: 120 },
          2: { cellWidth: 55 },
          3: { cellWidth: 55 },
          4: { cellWidth: contentWidth - 310 },
        },
      });
      const lastTableY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY;
      y = (lastTableY ?? y) + 16;
    }

    if (report.xraySummary) {
      ensureSpace(50);
      doc.setTextColor(15, 28, 34);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      const xLines = doc.splitTextToSize(report.xraySummary, contentWidth);
      doc.text(xLines, margin, y);
      y += xLines.length * 13 + 10;
    }

    if (report.xrayLimitations) {
      ensureSpace(46);
      doc.setTextColor(146, 64, 14);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8.5);
      const limLines = doc.splitTextToSize(`Limitations & Uncertainty: ${report.xrayLimitations}`, contentWidth);
      doc.text(limLines, margin, y);
      y += limLines.length * 12 + 16;
    }
  }

  // Questions to Ask a Doctor
  if (report.questionsForDoctor.length > 0) {
    ensureSpace(80);
    doc.setTextColor(15, 118, 110);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('4. Suggested Questions to Ask Your Doctor', margin, y);
    y += 16;
    doc.setTextColor(15, 28, 34);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    report.questionsForDoctor.forEach((q, idx) => {
      const wrapped = doc.splitTextToSize(`${idx + 1}. ${q}`, contentWidth - 8);
      ensureSpace(wrapped.length * 13 + 4);
      doc.text(wrapped, margin + 4, y);
      y += wrapped.length * 13 + 4;
    });
    y += 12;
  }

  // Clinician Review Notes (if present)
  if (report.clinicianNotes) {
    ensureSpace(60);
    doc.setTextColor(15, 118, 110);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Clinician Review Note', margin, y);
    y += 14;
    doc.setTextColor(15, 28, 34);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    const noteLines = doc.splitTextToSize(report.clinicianNotes, contentWidth);
    doc.text(noteLines, margin, y);
  }

  // Page footer on every page
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(221, 228, 231);
    doc.line(margin, pageHeight - 36, pageWidth - margin, pageHeight - 36);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 118, 128);
    doc.text(`MedAI Report Analyzer · ${report.reportCode} · Not a medical diagnosis`, margin, pageHeight - 22);
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - margin, pageHeight - 22, { align: 'right' });
  }

  doc.save(`MedAI_${report.reportCode}.pdf`);
}
