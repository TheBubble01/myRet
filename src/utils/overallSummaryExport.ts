import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  ImageRun,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import {
  OverallSummary,
  PreparedOverallSummaryData,
  ReportMetadataFieldId,
} from '../types';
import { formatNaira } from './currency';
import { downloadDocxBlob } from './docxGenerator';
import { formatSignedNaira } from './fundingCalculations';
import { OVERALL_SUMMARY_COLORS } from './overallSummaryCalculations';
import { loadPDFFonts } from './pdfFonts';
import { decodeImageDataUrl, formatDisplayDate } from './reportData';
import { DEFAULT_COMPANY_HEADER_CONFIG, storage } from './storage';

const NAVY_RGB: [number, number, number] = [27, 54, 93]; // #1B365D (company banner & headings)
const DARK_TEXT_RGB: [number, number, number] = [15, 23, 42]; // #0F172A
const WHITE_RGB: [number, number, number] = [255, 255, 255]; // #FFFFFF
const FUNDS_GREEN_RGB: [number, number, number] = [0, 176, 80]; // #00B050
const EXP_RED_RGB: [number, number, number] = [255, 0, 0]; // #FF0000
const BAL_BLUE_RGB: [number, number, number] = [0, 112, 192]; // #0070C0
const BORDER_RGB: [number, number, number] = [203, 213, 225]; // #CBD5E1
const TOTAL_BORDER_RGB: [number, number, number] = [100, 116, 139]; // #64748B

export interface OverallSummaryExportOptions {
  startDate?: string;
  endDate?: string;
  preparedData?: PreparedOverallSummaryData;
}

function buildSafeFileName(
  summary: Pick<OverallSummary, 'code' | 'name'>,
  extension: 'pdf' | 'docx'
): string {
  const safeCode = (summary.code || 'OSM').trim().replace(/[\\/:*?"<>|]+/g, '_');
  const safeName = (summary.name || 'Overall_Summary')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[\\/:*?"<>|]+/g, '_');
  return `${safeCode}_${safeName}.${extension}`;
}

function getHeaderFields() {
  const companyHeader = storage.getCompanyHeaderConfig();
  const companyName = (
    companyHeader.companyName || DEFAULT_COMPANY_HEADER_CONFIG.companyName
  ).trim();
  const address = (companyHeader.address || '').trim();
  const contactParts: string[] = [];
  if (companyHeader.phone?.trim()) contactParts.push(`Tel: ${companyHeader.phone.trim()}`);
  if (companyHeader.email?.trim()) contactParts.push(`Email: ${companyHeader.email.trim()}`);
  if (companyHeader.website?.trim()) contactParts.push(`Web: ${companyHeader.website.trim()}`);
  const contactLine = contactParts.join('  |  ');
  const hasLogo = Boolean(
    companyHeader.logoDataUrl && companyHeader.logoDataUrl.startsWith('data:image/')
  );
  return {
    companyHeader,
    companyName,
    address,
    contactLine,
    hasLogo,
    logoWidth:
      companyHeader.logoWidth && companyHeader.logoWidth > 0 ? companyHeader.logoWidth : 180,
    logoHeight:
      companyHeader.logoHeight && companyHeader.logoHeight > 0 ? companyHeader.logoHeight : 60,
  };
}

function getEnabledMetadataPairs(
  data: PreparedOverallSummaryData
): Array<{ label: string; value: string }> {
  const metaConfig = storage.getReportMetadataConfig();
  const dateGenerated = new Date().toLocaleDateString('en-GB');
  const resolvedExpCount = data.expenditureRows.filter((r) => r.status === 'resolved').length;
  const resolvedFndCount = data.fundingSources.filter((f) => f.status === 'resolved').length;

  const valueById: Record<ReportMetadataFieldId, string> = {
    retirement: `${data.summary.name} (${data.summary.code})`,
    project_site: `${resolvedExpCount} expenditure source(s) · ${resolvedFndCount} funding breakdown(s)`,
    period: data.periodLabel,
    site_engineer_owner: data.summary.ownerName || 'Admin / Project Manager',
    designation: data.summary.ownerDesignation || 'Project Manager',
    date_generated: dateGenerated,
  };

  const enabled = (metaConfig.fields || []).filter((f) => f && f.enabled);
  if (enabled.length === 0) {
    return [
      { label: 'SUMMARY:', value: valueById.retirement },
      { label: 'PERIOD:', value: valueById.period },
      { label: 'PREPARED BY:', value: valueById.site_engineer_owner },
      { label: 'DATE GENERATED:', value: valueById.date_generated },
    ];
  }

  return enabled.map((field) => {
    const clean = (field.label || '').trim() || field.id.toUpperCase();
    return {
      label: clean.endsWith(':') ? clean : `${clean}:`,
      value: valueById[field.id] || '',
    };
  });
}

function resolvePreparedData(
  summary: OverallSummary,
  options?: OverallSummaryExportOptions
): PreparedOverallSummaryData {
  if (options?.preparedData) {
    return options.preparedData;
  }
  const prepared = storage.prepareOverallSummary(summary, {
    startDate: options?.startDate,
    endDate: options?.endDate,
  });
  if (!prepared) {
    throw new Error('Unable to prepare Overall Summary data for export.');
  }
  return prepared;
}

/**
 * Generates an Overall Summary & Executive Summary PDF using the single shared
 * PreparedOverallSummaryData source:
 * 1. Cached company header & report title
 * 2. Enabled & renamed report metadata
 * 3. EXECUTIVE SUMMARY (centered heading, crisp white table, retained green/red/blue amounts)
 * 4. Plain-text Admin comment immediately below Executive Summary (omitted when blank)
 * 5. DISBURSEMENT RECEIVED (centered heading, crisp white table of linked Admin funding breakdowns)
 * 6. TOTAL EXPENDITURE (centered heading, crisp white 3-column table with clean table names & merged TOTALS row)
 * - Ends cleanly after TOTAL EXPENDITURE with page numbering footer (no sign-off block)
 * - Offline NotoSans Unicode font for ₦ rendering
 */
export async function generateOverallSummaryPDF(
  summary: OverallSummary,
  options?: OverallSummaryExportOptions
): Promise<jsPDF> {
  const data = resolvePreparedData(summary, options);
  const header = getHeaderFields();
  const metadataPairs = getEnabledMetadataPairs(data);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const fonts = await loadPDFFonts();
  let fontName = 'helvetica';
  if (fonts) {
    try {
      doc.addFileToVFS('NotoSans-Regular.ttf', fonts.regular);
      doc.addFileToVFS('NotoSans-Bold.ttf', fonts.bold);
      doc.addFont('NotoSans-Regular.ttf', 'NotoSans-Regular.ttf', 'normal');
      doc.addFont('NotoSans-Bold.ttf', 'NotoSans-Regular.ttf', 'bold');
      fontName = 'NotoSans-Regular.ttf';
    } catch {
      fontName = 'helvetica';
    }
  }

  doc.setFont(fontName, 'normal');
  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const marginX = 14;
  const usableW = pageWidth - marginX * 2; // 182mm
  const centerX = pageWidth / 2;
  let currentY = 14;

  const ensureSpace = (neededMm: number) => {
    if (currentY + neededMm > pageHeight - 19) {
      doc.addPage();
      currentY = 16;
    }
  };

  const drawCenteredSectionTitle = (title: string, minTableBlockMm = 40) => {
    ensureSpace(minTableBlockMm);
    doc.setFont(fontName, 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...DARK_TEXT_RGB);
    doc.text(title, centerX, currentY, { align: 'center' });
    currentY += 3.2; // comfortable gap (~9pt) between heading and table
  };

  // --- 1. Company Header Banner with Logo ---
  const maxLogoW = 24;
  const maxLogoH = 15;
  let drawLogoW = 0;
  let drawLogoH = 0;
  if (header.hasLogo) {
    const scale = Math.min(maxLogoW / header.logoWidth, maxLogoH / header.logoHeight);
    drawLogoW = Math.max(8, Math.round(header.logoWidth * scale * 10) / 10);
    drawLogoH = Math.max(6, Math.round(header.logoHeight * scale * 10) / 10);
  }

  const textStartX = header.hasLogo ? marginX + 4 + drawLogoW + 4 : marginX + 5;
  const textMaxW = pageWidth - textStartX - 48;

  doc.setFontSize(8);
  const addressLines: string[] = header.address
    ? doc.splitTextToSize(header.address, textMaxW)
    : [];
  const contactLines: string[] = header.contactLine
    ? doc.splitTextToSize(header.contactLine, textMaxW)
    : [];
  const detailHeight = (addressLines.length + contactLines.length) * 3.6;
  const bannerHeight = Math.max(24, 16 + detailHeight + (detailHeight > 0 ? 3 : 0));

  doc.setFillColor(...NAVY_RGB);
  doc.rect(marginX, currentY, usableW, bannerHeight, 'F');

  if (header.hasLogo && header.companyHeader.logoDataUrl) {
    try {
      const format =
        header.companyHeader.logoDataUrl.startsWith('data:image/jpeg') ||
        header.companyHeader.logoDataUrl.startsWith('data:image/jpg')
          ? 'JPEG'
          : 'PNG';
      const logoY = currentY + (bannerHeight - drawLogoH) / 2;
      doc.addImage(
        header.companyHeader.logoDataUrl,
        format,
        marginX + 4,
        logoY,
        drawLogoW,
        drawLogoH
      );
    } catch {
      // Gracefully skip invalid logo
    }
  }

  let ty = currentY + 7.5;
  doc.setTextColor(255, 255, 255);
  doc.setFont(fontName, 'bold');
  doc.setFontSize(13);
  doc.text(header.companyName, textStartX, ty);
  ty += 5;

  doc.setTextColor(245, 158, 11);
  doc.setFont(fontName, 'bold');
  doc.setFontSize(9.5);
  doc.text('OVERALL SUMMARY & EXECUTIVE SUMMARY', textStartX, ty);
  ty += 4;

  doc.setTextColor(226, 232, 240);
  doc.setFont(fontName, 'normal');
  doc.setFontSize(7.8);
  if (addressLines.length > 0) {
    doc.text(addressLines, textStartX, ty);
    ty += addressLines.length * 3.6;
  }
  if (contactLines.length > 0) {
    doc.text(contactLines, textStartX, ty);
  }

  // Right Code Badge
  doc.setFillColor(245, 158, 11);
  doc.roundedRect(
    pageWidth - marginX - 38,
    currentY + (bannerHeight - 11) / 2,
    34,
    11,
    2,
    2,
    'F'
  );
  doc.setTextColor(15, 23, 42);
  doc.setFont(fontName, 'bold');
  doc.setFontSize(8.2);
  doc.text(data.summary.code, pageWidth - marginX - 21, currentY + bannerHeight / 2 + 1.4, {
    align: 'center',
  });

  currentY += bannerHeight + 5;

  // --- 2. Enabled & Renamed Metadata Card ---
  const metaRows: Array<
    Array<{ content: string; styles?: Record<string, any> }>
  > = [];
  for (let i = 0; i < metadataPairs.length; i += 2) {
    const left = metadataPairs[i];
    const right = metadataPairs[i + 1];
    metaRows.push([
      {
        content: `${left.label} ${left.value}`,
        styles: {
          fillColor: [248, 250, 252],
          textColor: DARK_TEXT_RGB,
          fontSize: 8.5,
          fontStyle: 'normal',
        },
      },
      {
        content: right ? `${right.label} ${right.value}` : '',
        styles: {
          fillColor: [248, 250, 252],
          textColor: DARK_TEXT_RGB,
          fontSize: 8.5,
          fontStyle: 'normal',
        },
      },
    ]);
  }

  autoTable(doc, {
    startY: currentY,
    margin: { left: marginX, right: marginX },
    body: metaRows,
    theme: 'grid',
    styles: {
      font: fontName,
      fontSize: 8.5,
      cellPadding: { top: 2.2, bottom: 2.2, left: 3, right: 3 },
      lineColor: BORDER_RGB,
      lineWidth: 0.2,
    },
    columnStyles: {
      0: { cellWidth: usableW / 2 },
      1: { cellWidth: usableW / 2 },
    },
  });
  currentY = ((doc as any).lastAutoTable?.finalY || currentY) + 6.5;

  // --- 3. EXECUTIVE SUMMARY ---
  drawCenteredSectionTitle('EXECUTIVE SUMMARY', 44);

  const execBody: any[] = [
    [
      {
        content: 'Total Funds Received',
        styles: {
          fillColor: WHITE_RGB,
          textColor: DARK_TEXT_RGB,
          fontStyle: 'bold',
          fontSize: 12,
          halign: 'left',
        },
      },
      {
        content: formatNaira(data.activeFundsReceived),
        styles: {
          fillColor: WHITE_RGB,
          textColor: FUNDS_GREEN_RGB,
          fontStyle: 'bold',
          fontSize: 14,
          halign: 'right',
        },
      },
    ],
    [
      {
        content: 'Total Expenditure',
        styles: {
          fillColor: WHITE_RGB,
          textColor: DARK_TEXT_RGB,
          fontStyle: 'bold',
          fontSize: 12,
          halign: 'left',
        },
      },
      {
        content: formatNaira(data.activeExpenditure),
        styles: {
          fillColor: WHITE_RGB,
          textColor: EXP_RED_RGB,
          fontStyle: 'bold',
          fontSize: 16,
          halign: 'right',
        },
      },
    ],
    [
      {
        content: 'Difference (Balance)',
        styles: {
          fillColor: WHITE_RGB,
          textColor: DARK_TEXT_RGB,
          fontStyle: 'bold',
          fontSize: 12,
          halign: 'left',
        },
      },
      {
        content: formatSignedNaira(data.activeDifferenceBalance),
        styles: {
          fillColor: WHITE_RGB,
          textColor: BAL_BLUE_RGB,
          fontStyle: 'bold',
          fontSize: 16,
          halign: 'right',
        },
      },
    ],
  ];

  autoTable(doc, {
    startY: currentY,
    margin: { left: marginX, right: marginX },
    head: [
      [
        { content: 'Item', styles: { halign: 'left' } },
        { content: 'Amount', styles: { halign: 'right' } },
      ],
    ],
    body: execBody,
    theme: 'grid',
    styles: {
      font: fontName,
      fillColor: WHITE_RGB,
      textColor: DARK_TEXT_RGB,
      cellPadding: { top: 2.6, bottom: 2.6, left: 3.8, right: 3.8 },
      lineColor: BORDER_RGB,
      lineWidth: 0.25,
      valign: 'middle',
    },
    headStyles: {
      font: fontName,
      fillColor: WHITE_RGB,
      textColor: DARK_TEXT_RGB,
      fontStyle: 'bold',
      fontSize: 12.5,
      lineColor: BORDER_RGB,
      lineWidth: 0.25,
      cellPadding: { top: 2.6, bottom: 2.6, left: 3.8, right: 3.8 },
    },
    columnStyles: {
      0: { cellWidth: usableW * 0.56 },
      1: { cellWidth: usableW * 0.44 },
    },
  });
  currentY = (doc as any).lastAutoTable?.finalY || currentY;

  // --- 4. Admin's Comment as Italic Blue (#0070C0) Plain Text Immediately Below Executive Summary ---
  const trimmedComment = (data.summary.comment || '').trim();
  const hasExtendedUnicode = /[^\t\r\n\x20-\xFF]/.test(trimmedComment);
  let commentRendered = false;
  if (trimmedComment) {
    commentRendered = true;
    currentY += 5.0; // small comfortable gap below Executive Summary table
    // Use native Helvetica-Oblique for standard text; use NotoSans + 12deg PDF oblique matrix when text includes Unicode like ₦
    if (hasExtendedUnicode) {
      doc.setFont(fontName, 'normal');
    } else {
      doc.setFont('helvetica', 'italic');
    }
    doc.setFontSize(10.5);
    doc.setTextColor(...BAL_BLUE_RGB);
    const commentLines: string[] = doc.splitTextToSize(trimmedComment, usableW);
    const lineHeightMm = 4.6;
    const scaleK = (doc.internal as any).scaleFactor || 72 / 25.4;
    const pageHeightPt = pageHeight * scaleK;
    for (const line of commentLines) {
      ensureSpace(lineHeightMm + 2);
      if (hasExtendedUnicode) {
        const yPt = pageHeightPt - currentY * scaleK;
        const slant = 0.2126; // ~12deg italic slant preserving baseline origin
        (doc.internal as any).write(`q 1 0 ${slant} 1 ${(-slant * yPt).toFixed(2)} 0 cm`);
        doc.text(line, marginX, currentY);
        (doc.internal as any).write('Q');
      } else {
        doc.text(line, marginX, currentY);
      }
      currentY += lineHeightMm;
    }
    doc.setFont(fontName, 'normal');
  }

  // Optional Period vs Cumulative Breakdown when a reporting period filter is active
  if (data.hasDateRange) {
    currentY += 5;
    ensureSpace(26);
    const periodSummaryBody: any[] = [
      [
        { content: 'Period Figures', styles: { fontStyle: 'bold', fillColor: WHITE_RGB, textColor: DARK_TEXT_RGB } },
        { content: formatNaira(data.periodFundsReceived), styles: { halign: 'right', fillColor: WHITE_RGB, textColor: FUNDS_GREEN_RGB, fontStyle: 'bold' } },
        {
          content:
            data.periodTotalExpenditure !== null
              ? formatNaira(data.periodTotalExpenditure)
              : `${formatNaira(data.periodDatedExpenditure)} (dated only)`,
          styles: { halign: 'right', fillColor: WHITE_RGB, textColor: EXP_RED_RGB, fontStyle: 'bold' },
        },
        {
          content:
            data.periodDifferenceBalance !== null
              ? formatSignedNaira(data.periodDifferenceBalance)
              : 'Incomplete (undated sources)',
          styles: { halign: 'right', fillColor: WHITE_RGB, textColor: BAL_BLUE_RGB, fontStyle: 'bold' },
        },
      ],
      [
        { content: 'Cumulative (Up to End Date)', styles: { fontStyle: 'bold', fillColor: WHITE_RGB, textColor: DARK_TEXT_RGB } },
        { content: formatNaira(data.cumulativeFundsReceived), styles: { halign: 'right', fillColor: WHITE_RGB, textColor: FUNDS_GREEN_RGB, fontStyle: 'bold' } },
        {
          content:
            data.cumulativeTotalExpenditure !== null
              ? formatNaira(data.cumulativeTotalExpenditure)
              : `${formatNaira(data.cumulativeDatedExpenditure)} (dated only)`,
          styles: { halign: 'right', fillColor: WHITE_RGB, textColor: EXP_RED_RGB, fontStyle: 'bold' },
        },
        {
          content:
            data.cumulativeDifferenceBalance !== null
              ? formatSignedNaira(data.cumulativeDifferenceBalance)
              : 'Incomplete (undated sources)',
          styles: { halign: 'right', fillColor: WHITE_RGB, textColor: BAL_BLUE_RGB, fontStyle: 'bold' },
        },
      ],
    ];

    autoTable(doc, {
      startY: currentY,
      margin: { left: marginX, right: marginX },
      head: [
        [
          { content: 'Reporting Basis', styles: { halign: 'left' } },
          { content: 'Funds Received', styles: { halign: 'right' } },
          { content: 'Expenditure', styles: { halign: 'right' } },
          { content: 'Balance', styles: { halign: 'right' } },
        ],
      ],
      body: periodSummaryBody,
      theme: 'grid',
      styles: {
        font: fontName,
        fontSize: 9,
        fillColor: WHITE_RGB,
        textColor: DARK_TEXT_RGB,
        cellPadding: { top: 2.4, bottom: 2.4, left: 3, right: 3 },
        lineColor: BORDER_RGB,
        lineWidth: 0.25,
      },
      headStyles: {
        font: fontName,
        fillColor: WHITE_RGB,
        textColor: DARK_TEXT_RGB,
        fontStyle: 'bold',
        fontSize: 9.5,
        lineColor: BORDER_RGB,
        lineWidth: 0.25,
      },
    });
    currentY = (doc as any).lastAutoTable?.finalY || currentY;
  }

  // Undated-source / missing-source notices
  if (data.dateLimitationNotice) {
    currentY += 5;
    ensureSpace(16);
    const noticeLines = doc.splitTextToSize(`DATE FILTER NOTE: ${data.dateLimitationNotice}`, usableW - 8);
    const boxH = Math.max(10, noticeLines.length * 4 + 4);
    doc.setFillColor(255, 251, 235);
    doc.setDrawColor(217, 119, 6);
    doc.roundedRect(marginX, currentY, usableW, boxH, 1.5, 1.5, 'FD');
    doc.setFont(fontName, 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(146, 64, 14);
    doc.text(noticeLines, marginX + 4, currentY + 5);
    currentY += boxH;
  }

  if (data.missingExpenditureCount > 0 || data.missingFundingCount > 0) {
    currentY += 5;
    ensureSpace(14);
    const warnMsg = `LINK ATTENTION REQUIRED: ${data.missingExpenditureCount} linked expenditure table(s) and ${data.missingFundingCount} linked funding breakdown(s) are currently missing or deleted. Missing links are NOT counted as confirmed zero values.`;
    const warnLines = doc.splitTextToSize(warnMsg, usableW - 8);
    const boxH = Math.max(10, warnLines.length * 4 + 4);
    doc.setFillColor(254, 242, 242);
    doc.setDrawColor(220, 38, 38);
    doc.roundedRect(marginX, currentY, usableW, boxH, 1.5, 1.5, 'FD');
    doc.setFont(fontName, 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(153, 27, 27);
    doc.text(warnLines, marginX + 4, currentY + 5);
    currentY += boxH;
  }

  // Full blank line of visual spacing (~5.2mm clear gap) before DISBURSEMENT RECEIVED heading
  currentY += commentRendered && !data.hasDateRange && !data.dateLimitationNotice && data.missingExpenditureCount === 0 && data.missingFundingCount === 0 ? 4.8 : 8.4;

  // --- 5. DISBURSEMENT RECEIVED (Admin's manually linked company Funds Received Breakdowns) ---
  drawCenteredSectionTitle('DISBURSEMENT RECEIVED', 40);

  const fundingBody: any[] = [];
  if (data.fundingSources.length === 0) {
    fundingBody.push([
      {
        content: 'No Admin Funds Received Breakdowns linked to this Overall Summary.',
        colSpan: 4,
        styles: {
          fillColor: WHITE_RGB,
          textColor: [100, 116, 139],
          halign: 'center',
          fontSize: 10.5,
        },
      },
    ]);
  } else {
    data.fundingSources.forEach((f, idx) => {
      const isActivePeriod = data.hasDateRange && data.canCalculateReliablePeriodBalance;
      const displayAmt = isActivePeriod ? f.periodTotal : f.allTimeTotal;
      const receiptList = isActivePeriod ? f.periodReceipts : f.receipts;

      if (f.status === 'missing') {
        fundingBody.push([
          { content: String(idx + 1), styles: { fillColor: WHITE_RGB, halign: 'center' } },
          {
            content: `${f.name} — LINK MISSING / UNAVAILABLE`,
            styles: { fillColor: WHITE_RGB, textColor: [185, 28, 28], fontStyle: 'bold' },
          },
          { content: 'Needs attention', styles: { fillColor: WHITE_RGB, textColor: [185, 28, 28] } },
          { content: 'Unavailable', styles: { fillColor: WHITE_RGB, halign: 'right', textColor: [185, 28, 28], fontStyle: 'bold' } },
        ]);
      } else if (f.status === 'non_admin_excluded') {
        fundingBody.push([
          { content: String(idx + 1), styles: { fillColor: WHITE_RGB, halign: 'center' } },
          {
            content: `${f.name} — Excluded (Non-Admin Funding)`,
            styles: { fillColor: WHITE_RGB, textColor: [146, 64, 14] },
          },
          { content: 'Excluded', styles: { fillColor: WHITE_RGB, textColor: [146, 64, 14] } },
          { content: 'Excluded', styles: { fillColor: WHITE_RGB, halign: 'right', textColor: [146, 64, 14] } },
        ]);
      } else {
        const receiptPreview =
          receiptList.length > 0
            ? receiptList
                .slice(0, 6)
                .map(
                  (r) =>
                    `${formatDisplayDate(r.date)}: ${formatNaira(r.amount)}${r.comment ? ` (${r.comment})` : ''}`
                )
                .join('\n') +
              (receiptList.length > 6 ? `\n+ ${receiptList.length - 6} more receipt(s)` : '')
            : 'No receipts recorded in scope';
        fundingBody.push([
          { content: String(idx + 1), styles: { fillColor: WHITE_RGB, halign: 'center', fontStyle: 'bold' } },
          { content: f.name, styles: { fillColor: WHITE_RGB, fontStyle: 'bold' } },
          { content: receiptPreview, styles: { fillColor: WHITE_RGB, fontSize: 9.5 } },
          {
            content: formatNaira(displayAmt),
            styles: { fillColor: WHITE_RGB, halign: 'right', fontStyle: 'bold', textColor: FUNDS_GREEN_RGB },
          },
        ]);
      }
    });
  }

  // Merged TOTAL row inside DISBURSEMENT RECEIVED table (white background, bold green #00B050)
  fundingBody.push([
    {
      content: 'TOTAL FUNDS RECEIVED',
      colSpan: 3,
      styles: {
        fillColor: WHITE_RGB,
        fontStyle: 'bold',
        fontSize: 12,
        halign: 'right',
        textColor: FUNDS_GREEN_RGB,
        lineColor: TOTAL_BORDER_RGB,
        lineWidth: { top: 0.45, right: 0.25, bottom: 0.35, left: 0.25 },
      },
    },
    {
      content: formatNaira(data.activeFundsReceived),
      styles: {
        fillColor: WHITE_RGB,
        fontStyle: 'bold',
        fontSize: 12.5,
        halign: 'right',
        textColor: FUNDS_GREEN_RGB,
        lineColor: TOTAL_BORDER_RGB,
        lineWidth: { top: 0.45, right: 0.25, bottom: 0.35, left: 0.25 },
      },
    },
  ]);

  autoTable(doc, {
    startY: currentY,
    margin: { left: marginX, right: marginX, top: 14, bottom: 18 },
    showHead: 'everyPage',
    head: [
      [
        { content: 'S/N', styles: { halign: 'center' } },
        { content: 'Funding Breakdown', styles: { halign: 'left' } },
        { content: 'Receipts Detail', styles: { halign: 'left' } },
        { content: 'Amount', styles: { halign: 'right' } },
      ],
    ],
    body: fundingBody,
    theme: 'grid',
    styles: {
      font: fontName,
      fontSize: 10.5,
      fillColor: WHITE_RGB,
      cellPadding: { top: 2.3, bottom: 2.3, left: 3, right: 3 },
      textColor: DARK_TEXT_RGB,
      lineColor: BORDER_RGB,
      lineWidth: 0.25,
      valign: 'middle',
    },
    headStyles: {
      font: fontName,
      fillColor: WHITE_RGB,
      textColor: DARK_TEXT_RGB,
      fontStyle: 'bold',
      fontSize: 11.5,
      lineColor: BORDER_RGB,
      lineWidth: 0.25,
    },
    columnStyles: {
      0: { cellWidth: 14, halign: 'center' },
      1: { cellWidth: 50, halign: 'left' },
      2: { cellWidth: 78, halign: 'left' },
      3: { cellWidth: 40, halign: 'right' },
    },
  });
  // Full blank line of visual spacing (~5.2mm clear gap above 12pt cap-height) before TOTAL EXPENDITURE
  currentY = ((doc as any).lastAutoTable?.finalY || currentY) + 8.4;

  // --- 6. TOTAL EXPENDITURE (3 columns: S/N | Sites / Items | Amounts) ---
  drawCenteredSectionTitle('TOTAL EXPENDITURE', 40);

  const grandBody: any[] = [];
  if (data.expenditureRows.length === 0) {
    grandBody.push([
      {
        content: 'No expenditure tables linked to this Overall Summary yet.',
        colSpan: 3,
        styles: {
          fillColor: WHITE_RGB,
          textColor: [100, 116, 139],
          halign: 'center',
          fontSize: 11,
        },
      },
    ]);
  } else {
    const usePeriod = data.hasDateRange && data.canCalculateReliablePeriodBalance;
    data.expenditureRows.forEach((row, idx) => {
      if (row.status === 'missing') {
        grandBody.push([
          { content: String(idx + 1), styles: { fillColor: WHITE_RGB, halign: 'center', fontStyle: 'bold' } },
          {
            content: row.name,
            styles: { fillColor: WHITE_RGB, textColor: [185, 28, 28], fontStyle: 'bold', halign: 'left' },
          },
          {
            content: 'Unavailable',
            styles: { fillColor: WHITE_RGB, halign: 'right', textColor: [185, 28, 28], fontStyle: 'bold' },
          },
        ]);
      } else {
        const displayAmount = usePeriod
          ? (row.periodTotal ?? 0)
          : row.allTimeTotal;

        grandBody.push([
          { content: String(idx + 1), styles: { fillColor: WHITE_RGB, halign: 'center', fontStyle: 'bold' } },
          { content: row.name, styles: { fillColor: WHITE_RGB, halign: 'left', textColor: DARK_TEXT_RGB } },
          {
            content: formatNaira(displayAmount),
            styles: { fillColor: WHITE_RGB, halign: 'right', fontStyle: 'bold', textColor: DARK_TEXT_RGB },
          },
        ]);
      }
    });
  }

  // Merged TOTALS row inside the main table (first 2 cells merged, white background, bold red #FF0000)
  grandBody.push([
    {
      content: 'TOTALS',
      colSpan: 2,
      styles: {
        fillColor: WHITE_RGB,
        fontStyle: 'bold',
        fontSize: 13,
        halign: 'right',
        textColor: EXP_RED_RGB,
        lineColor: TOTAL_BORDER_RGB,
        lineWidth: { top: 0.45, right: 0.25, bottom: 0.35, left: 0.25 },
      },
    },
    {
      content: formatNaira(data.activeExpenditure),
      styles: {
        fillColor: WHITE_RGB,
        fontStyle: 'bold',
        fontSize: 13,
        halign: 'right',
        textColor: EXP_RED_RGB,
        lineColor: TOTAL_BORDER_RGB,
        lineWidth: { top: 0.45, right: 0.25, bottom: 0.35, left: 0.25 },
      },
    },
  ]);

  autoTable(doc, {
    startY: currentY,
    margin: { left: marginX, right: marginX, top: 14, bottom: 18 },
    showHead: 'everyPage',
    head: [
      [
        { content: 'S/N', styles: { halign: 'center' } },
        { content: 'Sites / Items', styles: { halign: 'left' } },
        { content: 'Amounts', styles: { halign: 'right' } },
      ],
    ],
    body: grandBody,
    theme: 'grid',
    styles: {
      font: fontName,
      fontSize: 11.5,
      fillColor: WHITE_RGB,
      cellPadding: { top: 2.4, bottom: 2.4, left: 3.4, right: 3.4 },
      textColor: DARK_TEXT_RGB,
      lineColor: BORDER_RGB,
      lineWidth: 0.25,
      valign: 'middle',
    },
    headStyles: {
      font: fontName,
      fillColor: WHITE_RGB,
      textColor: DARK_TEXT_RGB,
      fontStyle: 'bold',
      fontSize: 12.5,
      lineColor: BORDER_RGB,
      lineWidth: 0.25,
      cellPadding: { top: 2.6, bottom: 2.6, left: 3.4, right: 3.4 },
    },
    columnStyles: {
      0: { cellWidth: 18, halign: 'center' },
      1: { cellWidth: 114, halign: 'left' },
      2: { cellWidth: 50, halign: 'right' },
    },
  });

  // --- 7. Page Footer & Page Numbering (report ends cleanly after TOTAL EXPENDITURE) ---
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...BORDER_RGB);
    doc.setLineWidth(0.2);
    doc.line(marginX, pageHeight - 13, pageWidth - marginX, pageHeight - 13);
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.setFont(fontName, 'normal');
    doc.text(
      `${header.companyName} | OVERALL SUMMARY: ${data.summary.name} | ${data.summary.code}`,
      marginX,
      pageHeight - 8
    );
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - marginX, pageHeight - 8, {
      align: 'right',
    });
  }

  return doc;
}

export async function exportOverallSummaryPDF(
  summary: OverallSummary,
  options?: OverallSummaryExportOptions
): Promise<string> {
  const doc = await generateOverallSummaryPDF(summary, options);
  const fileName = buildSafeFileName(summary, 'pdf');
  doc.save(fileName);
  return fileName;
}

/**
 * Generates an Overall Summary & Executive Summary Word (.docx) document using the
 * exact same PreparedOverallSummaryData with crisp white tables, centered headings
 * kept with their tables, comfortable section spacing, plain-text comment below
 * Executive Summary, clean table names, and no signatory block.
 */
export async function generateOverallSummaryDOCX(
  summary: OverallSummary,
  options?: OverallSummaryExportOptions
): Promise<Blob> {
  const data = resolvePreparedData(summary, options);
  const header = getHeaderFields();
  const metadataPairs = getEnabledMetadataPairs(data);

  const pageWidthTwips = 11906; // A4 portrait width
  const pageHeightTwips = 16838; // A4 portrait height
  const marginTwips = 794; // 14mm
  const contentW = pageWidthTwips - marginTwips * 2; // 10318 twips
  const font = { ascii: 'Calibri', hAnsi: 'Calibri', cs: 'Calibri', eastAsia: 'Calibri' };
  const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const whiteShading = {
    fill: OVERALL_SUMMARY_COLORS.tableBg,
    type: ShadingType.CLEAR,
    color: 'auto',
  } as const;
  const gridBorders = {
    top: { style: BorderStyle.SINGLE, size: 4, color: OVERALL_SUMMARY_COLORS.borderHex },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: OVERALL_SUMMARY_COLORS.borderHex },
    left: { style: BorderStyle.SINGLE, size: 4, color: OVERALL_SUMMARY_COLORS.borderHex },
    right: { style: BorderStyle.SINGLE, size: 4, color: OVERALL_SUMMARY_COLORS.borderHex },
  };
  const totalBorders = {
    top: { style: BorderStyle.SINGLE, size: 8, color: OVERALL_SUMMARY_COLORS.totalBorderHex },
    bottom: { style: BorderStyle.SINGLE, size: 6, color: OVERALL_SUMMARY_COLORS.totalBorderHex },
    left: { style: BorderStyle.SINGLE, size: 4, color: OVERALL_SUMMARY_COLORS.borderHex },
    right: { style: BorderStyle.SINGLE, size: 4, color: OVERALL_SUMMARY_COLORS.borderHex },
  };

  const makeCenteredSectionHeading = (title: string, spaceBeforeTwips = 320) =>
    new Paragraph({
      alignment: AlignmentType.CENTER,
      keepNext: true,
      keepLines: true,
      spacing: { before: spaceBeforeTwips, after: 140 },
      children: [
        new TextRun({
          text: title,
          font,
          size: 24, // 12pt bold
          bold: true,
          color: '0F172A',
        }),
      ],
    });

  // --- 1. Company Header Banner with Logo ---
  const decodedLogo =
    header.hasLogo && header.companyHeader.logoDataUrl
      ? decodeImageDataUrl(header.companyHeader.logoDataUrl)
      : null;

  let logoParagraph: Paragraph | null = null;
  if (decodedLogo) {
    const scale = Math.min(84 / header.logoWidth, 50 / header.logoHeight);
    const drawW = Math.max(24, Math.round(header.logoWidth * scale));
    const drawH = Math.max(18, Math.round(header.logoHeight * scale));
    try {
      logoParagraph = new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new ImageRun({
            type: decodedLogo.type,
            data: decodedLogo.bytes,
            transformation: { width: drawW, height: drawH },
            altText: {
              name: 'Company Logo',
              description: `${header.companyName} logo`,
              title: header.companyName,
            },
          }),
        ],
      });
    } catch {
      logoParagraph = null;
    }
  }

  const badgeColW = 1950;
  const logoColW = logoParagraph ? 1450 : 0;
  const mainColW = contentW - badgeColW - logoColW;

  const bannerCells: TableCell[] = [];
  if (logoParagraph) {
    bannerCells.push(
      new TableCell({
        width: { size: logoColW, type: WidthType.DXA },
        verticalAlign: VerticalAlign.CENTER,
        shading: { fill: OVERALL_SUMMARY_COLORS.bannerBg, type: ShadingType.CLEAR, color: 'auto' },
        borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
        margins: { top: 120, bottom: 120, left: 120, right: 60 },
        children: [logoParagraph],
      })
    );
  }

  const bannerLines: Paragraph[] = [
    new Paragraph({
      spacing: { after: 30 },
      children: [
        new TextRun({ text: header.companyName, font, size: 28, bold: true, color: 'FFFFFF' }),
      ],
    }),
    new Paragraph({
      spacing: { after: 25 },
      children: [
        new TextRun({
          text: 'OVERALL SUMMARY & EXECUTIVE SUMMARY',
          font,
          size: 19,
          bold: true,
          color: 'F59E0B',
        }),
      ],
    }),
  ];
  if (header.address) {
    bannerLines.push(
      new Paragraph({
        spacing: { after: 15 },
        children: [new TextRun({ text: header.address, font, size: 16, color: 'E2E8F0' })],
      })
    );
  }
  if (header.contactLine) {
    bannerLines.push(
      new Paragraph({
        children: [new TextRun({ text: header.contactLine, font, size: 16, color: 'E2E8F0' })],
      })
    );
  }

  bannerCells.push(
    new TableCell({
      width: { size: mainColW, type: WidthType.DXA },
      verticalAlign: VerticalAlign.CENTER,
      shading: { fill: OVERALL_SUMMARY_COLORS.bannerBg, type: ShadingType.CLEAR, color: 'auto' },
      borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
      margins: { top: 130, bottom: 130, left: logoParagraph ? 80 : 160, right: 100 },
      children: bannerLines,
    }),
    new TableCell({
      width: { size: badgeColW, type: WidthType.DXA },
      verticalAlign: VerticalAlign.CENTER,
      shading: { fill: OVERALL_SUMMARY_COLORS.bannerBg, type: ShadingType.CLEAR, color: 'auto' },
      borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
      margins: { top: 110, bottom: 110, left: 60, right: 140 },
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          shading: { fill: 'F59E0B', type: ShadingType.CLEAR, color: 'auto' },
          spacing: { before: 70, after: 70 },
          children: [
            new TextRun({ text: data.summary.code, font, size: 18, bold: true, color: '0F172A' }),
          ],
        }),
      ],
    })
  );

  const bannerTable = new Table({
    width: { size: contentW, type: WidthType.DXA },
    columnWidths: logoParagraph ? [logoColW, mainColW, badgeColW] : [mainColW, badgeColW],
    layout: TableLayoutType.FIXED,
    borders: {
      top: { style: BorderStyle.SINGLE, size: 6, color: OVERALL_SUMMARY_COLORS.bannerBg },
      bottom: { style: BorderStyle.SINGLE, size: 12, color: 'F59E0B' },
      left: { style: BorderStyle.SINGLE, size: 6, color: OVERALL_SUMMARY_COLORS.bannerBg },
      right: { style: BorderStyle.SINGLE, size: 6, color: OVERALL_SUMMARY_COLORS.bannerBg },
      insideHorizontal: noBorder,
      insideVertical: noBorder,
    },
    rows: [new TableRow({ cantSplit: true, children: bannerCells })],
  });

  // --- 2. Enabled & Renamed Metadata Table ---
  const metaHalf = Math.floor(contentW / 2);
  const metaTableRows: TableRow[] = [];
  for (let i = 0; i < metadataPairs.length; i += 2) {
    const left = metadataPairs[i];
    const right = metadataPairs[i + 1];
    metaTableRows.push(
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: metaHalf, type: WidthType.DXA },
            shading: { fill: 'F8FAFC', type: ShadingType.CLEAR, color: 'auto' },
            borders: gridBorders,
            margins: { top: 65, bottom: 65, left: 100, right: 80 },
            children: [
              new Paragraph({
                children: [
                  new TextRun({ text: `${left.label} `, font, size: 17, bold: true, color: '475569' }),
                  new TextRun({ text: left.value, font, size: 17, color: '0F172A' }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: contentW - metaHalf, type: WidthType.DXA },
            shading: { fill: 'F8FAFC', type: ShadingType.CLEAR, color: 'auto' },
            borders: gridBorders,
            margins: { top: 65, bottom: 65, left: 100, right: 80 },
            children: [
              new Paragraph({
                children: right
                  ? [
                      new TextRun({ text: `${right.label} `, font, size: 17, bold: true, color: '475569' }),
                      new TextRun({ text: right.value, font, size: 17, color: '0F172A' }),
                    ]
                  : [],
              }),
            ],
          }),
        ],
      })
    );
  }

  const metaTable = new Table({
    width: { size: contentW, type: WidthType.DXA },
    columnWidths: [metaHalf, contentW - metaHalf],
    layout: TableLayoutType.FIXED,
    rows: metaTableRows,
  });

  // --- 3. EXECUTIVE SUMMARY Table (white backgrounds, thin borders, retained green/red/blue amounts) ---
  const execLabelW = 5800;
  const execValW = contentW - execLabelW;
  const execRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: [
        new TableCell({
          width: { size: execLabelW, type: WidthType.DXA },
          shading: whiteShading,
          borders: gridBorders,
          margins: { top: 95, bottom: 95, left: 110, right: 110 },
          children: [
            new Paragraph({
              children: [new TextRun({ text: 'Item', font, size: 26, bold: true, color: '0F172A' })],
            }),
          ],
        }),
        new TableCell({
          width: { size: execValW, type: WidthType.DXA },
          shading: whiteShading,
          borders: gridBorders,
          margins: { top: 95, bottom: 95, left: 110, right: 110 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [new TextRun({ text: 'Amount', font, size: 26, bold: true, color: '0F172A' })],
            }),
          ],
        }),
      ],
    }),
    // Row 1: Total Funds Received (12pt bold label on white, 14pt bold #00B050 value on white)
    new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          width: { size: execLabelW, type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: whiteShading,
          borders: gridBorders,
          margins: { top: 95, bottom: 95, left: 110, right: 110 },
          children: [
            new Paragraph({
              children: [
                new TextRun({ text: 'Total Funds Received', font, size: 24, bold: true, color: '0F172A' }),
              ],
            }),
          ],
        }),
        new TableCell({
          width: { size: execValW, type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: whiteShading,
          borders: gridBorders,
          margins: { top: 95, bottom: 95, left: 110, right: 110 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({
                  text: formatNaira(data.activeFundsReceived),
                  font,
                  size: 28, // 14pt bold
                  bold: true,
                  color: OVERALL_SUMMARY_COLORS.fundsReceivedText, // #00B050
                }),
              ],
            }),
          ],
        }),
      ],
    }),
    // Row 2: Total Expenditure (12pt bold label on white, 16pt bold #FF0000 value on white)
    new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          width: { size: execLabelW, type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: whiteShading,
          borders: gridBorders,
          margins: { top: 95, bottom: 95, left: 110, right: 110 },
          children: [
            new Paragraph({
              children: [
                new TextRun({ text: 'Total Expenditure', font, size: 24, bold: true, color: '0F172A' }),
              ],
            }),
          ],
        }),
        new TableCell({
          width: { size: execValW, type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: whiteShading,
          borders: gridBorders,
          margins: { top: 95, bottom: 95, left: 110, right: 110 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({
                  text: formatNaira(data.activeExpenditure),
                  font,
                  size: 32, // 16pt bold
                  bold: true,
                  color: OVERALL_SUMMARY_COLORS.expenditureText, // #FF0000
                }),
              ],
            }),
          ],
        }),
      ],
    }),
    // Row 3: Difference (Balance) (12pt bold label on white, 16pt bold #0070C0 signed value on white)
    new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          width: { size: execLabelW, type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: whiteShading,
          borders: gridBorders,
          margins: { top: 95, bottom: 95, left: 110, right: 110 },
          children: [
            new Paragraph({
              children: [
                new TextRun({ text: 'Difference (Balance)', font, size: 24, bold: true, color: '0F172A' }),
              ],
            }),
          ],
        }),
        new TableCell({
          width: { size: execValW, type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: whiteShading,
          borders: gridBorders,
          margins: { top: 95, bottom: 95, left: 110, right: 110 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({
                  text: formatSignedNaira(data.activeDifferenceBalance),
                  font,
                  size: 32, // 16pt bold
                  bold: true,
                  color: OVERALL_SUMMARY_COLORS.balanceText, // #0070C0
                }),
              ],
            }),
          ],
        }),
      ],
    }),
  ];

  const execTable = new Table({
    width: { size: contentW, type: WidthType.DXA },
    columnWidths: [execLabelW, execValW],
    layout: TableLayoutType.FIXED,
    rows: execRows,
  });

  // --- Optional Period vs Cumulative Table (white backgrounds when active) ---
  let periodTable: Table | null = null;
  if (data.hasDateRange) {
    const pCols = [3318, 2200, 2400, 2400];
    periodTable = new Table({
      width: { size: contentW, type: WidthType.DXA },
      columnWidths: pCols,
      layout: TableLayoutType.FIXED,
      rows: [
        new TableRow({
          tableHeader: true,
          cantSplit: true,
          children: [
            { label: 'Reporting Basis', align: AlignmentType.LEFT },
            { label: 'Funds Received', align: AlignmentType.RIGHT },
            { label: 'Expenditure', align: AlignmentType.RIGHT },
            { label: 'Balance', align: AlignmentType.RIGHT },
          ].map(
            (col, idx) =>
              new TableCell({
                width: { size: pCols[idx], type: WidthType.DXA },
                shading: whiteShading,
                borders: gridBorders,
                margins: { top: 75, bottom: 75, left: 90, right: 90 },
                children: [
                  new Paragraph({
                    alignment: col.align,
                    children: [new TextRun({ text: col.label, font, size: 20, bold: true, color: '0F172A' })],
                  }),
                ],
              })
          ),
        }),
        ...[
          {
            basis: 'Period Figures',
            funds: formatNaira(data.periodFundsReceived),
            exp:
              data.periodTotalExpenditure !== null
                ? formatNaira(data.periodTotalExpenditure)
                : `${formatNaira(data.periodDatedExpenditure)} (dated only)`,
            bal:
              data.periodDifferenceBalance !== null
                ? formatSignedNaira(data.periodDifferenceBalance)
                : 'Incomplete (undated sources)',
          },
          {
            basis: 'Cumulative (Up to End Date)',
            funds: formatNaira(data.cumulativeFundsReceived),
            exp:
              data.cumulativeTotalExpenditure !== null
                ? formatNaira(data.cumulativeTotalExpenditure)
                : `${formatNaira(data.cumulativeDatedExpenditure)} (dated only)`,
            bal:
              data.cumulativeDifferenceBalance !== null
                ? formatSignedNaira(data.cumulativeDifferenceBalance)
                : 'Incomplete (undated sources)',
          },
        ].map(
          (row) =>
            new TableRow({
              cantSplit: true,
              children: [
                new TableCell({
                  width: { size: pCols[0], type: WidthType.DXA },
                  shading: whiteShading,
                  borders: gridBorders,
                  margins: { top: 75, bottom: 75, left: 90, right: 90 },
                  children: [
                    new Paragraph({
                      children: [new TextRun({ text: row.basis, font, size: 19, bold: true, color: '0F172A' })],
                    }),
                  ],
                }),
                new TableCell({
                  width: { size: pCols[1], type: WidthType.DXA },
                  shading: whiteShading,
                  borders: gridBorders,
                  margins: { top: 75, bottom: 75, left: 90, right: 90 },
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.RIGHT,
                      children: [
                        new TextRun({
                          text: row.funds,
                          font,
                          size: 19,
                          bold: true,
                          color: OVERALL_SUMMARY_COLORS.fundsReceivedText,
                        }),
                      ],
                    }),
                  ],
                }),
                new TableCell({
                  width: { size: pCols[2], type: WidthType.DXA },
                  shading: whiteShading,
                  borders: gridBorders,
                  margins: { top: 75, bottom: 75, left: 90, right: 90 },
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.RIGHT,
                      children: [
                        new TextRun({
                          text: row.exp,
                          font,
                          size: 19,
                          bold: true,
                          color: OVERALL_SUMMARY_COLORS.expenditureText,
                        }),
                      ],
                    }),
                  ],
                }),
                new TableCell({
                  width: { size: pCols[3], type: WidthType.DXA },
                  shading: whiteShading,
                  borders: gridBorders,
                  margins: { top: 75, bottom: 75, left: 90, right: 90 },
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.RIGHT,
                      children: [
                        new TextRun({
                          text: row.bal,
                          font,
                          size: 19,
                          bold: true,
                          color: OVERALL_SUMMARY_COLORS.balanceText,
                        }),
                      ],
                    }),
                  ],
                }),
              ],
            })
        ),
      ],
    });
  }

  // --- 5. DISBURSEMENT RECEIVED Table (Admin's manually linked Funds Received Breakdowns) ---
  const fndCols = [850, 2900, 4268, 2300];
  const fndRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: [
        { label: 'S/N', align: AlignmentType.CENTER },
        { label: 'Funding Breakdown', align: AlignmentType.LEFT },
        { label: 'Receipts Detail', align: AlignmentType.LEFT },
        { label: 'Amount', align: AlignmentType.RIGHT },
      ].map(
        (col, idx) =>
          new TableCell({
            width: { size: fndCols[idx], type: WidthType.DXA },
            verticalAlign: VerticalAlign.CENTER,
            shading: whiteShading,
            borders: gridBorders,
            margins: { top: 90, bottom: 90, left: 95, right: 95 },
            children: [
              new Paragraph({
                alignment: col.align,
                children: [
                  new TextRun({ text: col.label, font, size: 24, bold: true, color: '0F172A' }),
                ],
              }),
            ],
          })
      ),
    }),
  ];

  if (data.fundingSources.length === 0) {
    fndRows.push(
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            columnSpan: 4,
            width: { size: contentW, type: WidthType.DXA },
            shading: whiteShading,
            borders: gridBorders,
            margins: { top: 100, bottom: 100, left: 100, right: 100 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: 'No Admin Funds Received Breakdowns linked to this Overall Summary.',
                    font,
                    size: 22,
                    color: '64748B',
                  }),
                ],
              }),
            ],
          }),
        ],
      })
    );
  } else {
    const usePeriod = data.hasDateRange && data.canCalculateReliablePeriodBalance;
    data.fundingSources.forEach((f, idx) => {
      const amt = usePeriod ? f.periodTotal : f.allTimeTotal;
      const receiptList = usePeriod ? f.periodReceipts : f.receipts;

      const detailParagraphs: Paragraph[] =
        f.status === 'missing'
          ? [
              new Paragraph({
                children: [
                  new TextRun({
                    text: 'Link missing / source unavailable — needs attention',
                    font,
                    size: 20,
                    bold: true,
                    color: 'B91C1C',
                  }),
                ],
              }),
            ]
          : f.status === 'non_admin_excluded'
            ? [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: 'Excluded (Non-Admin site funding)',
                      font,
                      size: 20,
                      color: '92400E',
                    }),
                  ],
                }),
              ]
            : receiptList.length > 0
              ? receiptList.slice(0, 8).map(
                  (r) =>
                    new Paragraph({
                      spacing: { after: 20 },
                      children: [
                        new TextRun({
                          text: `${formatDisplayDate(r.date)}: ${formatNaira(r.amount)}${r.comment ? ` — ${r.comment}` : ''}`,
                          font,
                          size: 19,
                          color: '334155',
                        }),
                      ],
                    })
                )
              : [
                  new Paragraph({
                    children: [
                      new TextRun({ text: 'No receipts in selected scope', font, size: 19, color: '64748B' }),
                    ],
                  }),
                ];

      fndRows.push(
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: fndCols[0], type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              shading: whiteShading,
              borders: gridBorders,
              margins: { top: 80, bottom: 80, left: 70, right: 70 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [new TextRun({ text: String(idx + 1), font, size: 22, bold: true, color: '0F172A' })],
                }),
              ],
            }),
            new TableCell({
              width: { size: fndCols[1], type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              shading: whiteShading,
              borders: gridBorders,
              margins: { top: 80, bottom: 80, left: 95, right: 95 },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: f.name,
                      font,
                      size: 22,
                      bold: true,
                      color: f.status === 'missing' ? 'B91C1C' : '0F172A',
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: fndCols[2], type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              shading: whiteShading,
              borders: gridBorders,
              margins: { top: 80, bottom: 80, left: 95, right: 95 },
              children: detailParagraphs,
            }),
            new TableCell({
              width: { size: fndCols[3], type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              shading: whiteShading,
              borders: gridBorders,
              margins: { top: 80, bottom: 80, left: 95, right: 95 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  children: [
                    new TextRun({
                      text: f.status === 'resolved' ? formatNaira(amt) : 'Unavailable',
                      font,
                      size: 22,
                      bold: true,
                      color:
                        f.status === 'resolved'
                          ? OVERALL_SUMMARY_COLORS.fundsReceivedText
                          : 'B91C1C',
                    }),
                  ],
                }),
              ],
            }),
          ],
        })
      );
    });
  }

  fndRows.push(
    new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          columnSpan: 3,
          width: { size: fndCols[0] + fndCols[1] + fndCols[2], type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: whiteShading,
          borders: totalBorders,
          margins: { top: 95, bottom: 95, left: 95, right: 100 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({
                  text: 'TOTAL FUNDS RECEIVED',
                  font,
                  size: 24,
                  bold: true,
                  color: OVERALL_SUMMARY_COLORS.fundsReceivedText, // #00B050
                }),
              ],
            }),
          ],
        }),
        new TableCell({
          width: { size: fndCols[3], type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: whiteShading,
          borders: totalBorders,
          margins: { top: 95, bottom: 95, left: 95, right: 95 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({
                  text: formatNaira(data.activeFundsReceived),
                  font,
                  size: 24,
                  bold: true,
                  color: OVERALL_SUMMARY_COLORS.fundsReceivedText,
                }),
              ],
            }),
          ],
        }),
      ],
    })
  );

  const fundingTable = new Table({
    width: { size: contentW, type: WidthType.DXA },
    columnWidths: fndCols,
    layout: TableLayoutType.FIXED,
    rows: fndRows,
  });

  // --- 6. TOTAL EXPENDITURE (3 columns: S/N | Sites / Items | Amounts, clean names, white merged TOTALS row) ---
  const gtsCols = [1000, 6518, 2800];
  const gtsRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: [
        { label: 'S/N', align: AlignmentType.CENTER },
        { label: 'Sites / Items', align: AlignmentType.LEFT },
        { label: 'Amounts', align: AlignmentType.RIGHT },
      ].map(
        (col, idx) =>
          new TableCell({
            width: { size: gtsCols[idx], type: WidthType.DXA },
            verticalAlign: VerticalAlign.CENTER,
            shading: whiteShading,
            borders: gridBorders,
            margins: { top: 95, bottom: 95, left: 100, right: 100 },
            children: [
              new Paragraph({
                alignment: col.align,
                children: [
                  new TextRun({
                    text: col.label,
                    font,
                    size: 26, // 13pt bold header on white
                    bold: true,
                    color: '0F172A',
                  }),
                ],
              }),
            ],
          })
      ),
    }),
  ];

  if (data.expenditureRows.length === 0) {
    gtsRows.push(
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            columnSpan: 3,
            width: { size: contentW, type: WidthType.DXA },
            shading: whiteShading,
            borders: gridBorders,
            margins: { top: 100, bottom: 100, left: 100, right: 100 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: 'No expenditure tables linked to this Overall Summary yet.',
                    font,
                    size: 24,
                    color: '64748B',
                  }),
                ],
              }),
            ],
          }),
        ],
      })
    );
  } else {
    const usePeriod = data.hasDateRange && data.canCalculateReliablePeriodBalance;
    data.expenditureRows.forEach((row, idx) => {
      const displayAmount = usePeriod ? (row.periodTotal ?? 0) : row.allTimeTotal;

      gtsRows.push(
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: gtsCols[0], type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              shading: whiteShading,
              borders: gridBorders,
              margins: { top: 85, bottom: 85, left: 80, right: 80 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    new TextRun({ text: String(idx + 1), font, size: 24, bold: true, color: '0F172A' }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: gtsCols[1], type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              shading: whiteShading,
              borders: gridBorders,
              margins: { top: 85, bottom: 85, left: 100, right: 100 },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: row.name,
                      font,
                      size: 24, // 12pt body
                      bold: row.status === 'missing',
                      color: row.status === 'missing' ? 'B91C1C' : '0F172A',
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: gtsCols[2], type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              shading: whiteShading,
              borders: gridBorders,
              margins: { top: 85, bottom: 85, left: 100, right: 100 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  children: [
                    new TextRun({
                      text: row.status === 'resolved' ? formatNaira(displayAmount) : 'Unavailable',
                      font,
                      size: 24, // 12pt body
                      bold: true,
                      color: row.status === 'missing' ? 'B91C1C' : '0F172A',
                    }),
                  ],
                }),
              ],
            }),
          ],
        })
      );
    });
  }

  // Merged TOTALS row inside main table (merge first 2 cells -> columnSpan: 2, white background, bold red #FF0000)
  gtsRows.push(
    new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          columnSpan: 2,
          width: { size: gtsCols[0] + gtsCols[1], type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: whiteShading,
          borders: totalBorders,
          margins: { top: 105, bottom: 105, left: 100, right: 110 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({
                  text: 'TOTALS',
                  font,
                  size: 26,
                  bold: true,
                  color: OVERALL_SUMMARY_COLORS.expenditureText, // #FF0000
                }),
              ],
            }),
          ],
        }),
        new TableCell({
          width: { size: gtsCols[2], type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: whiteShading,
          borders: totalBorders,
          margins: { top: 105, bottom: 105, left: 100, right: 100 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({
                  text: formatNaira(data.activeExpenditure),
                  font,
                  size: 26,
                  bold: true,
                  color: OVERALL_SUMMARY_COLORS.expenditureText, // #FF0000
                }),
              ],
            }),
          ],
        }),
      ],
    })
  );

  const totalExpenditureTable = new Table({
    width: { size: contentW, type: WidthType.DXA },
    columnWidths: gtsCols,
    layout: TableLayoutType.FIXED,
    rows: gtsRows,
  });

  // --- Assemble Report in Exact Section Order (no sign-off block) ---
  const bodyChildren: Array<Paragraph | Table> = [
    bannerTable,
    new Paragraph({ spacing: { before: 0, after: 120 }, children: [] }),
    metaTable,
    makeCenteredSectionHeading('EXECUTIVE SUMMARY', 320),
    execTable,
  ];

  // Admin's comment as italic blue (#0070C0) plain text immediately below the Executive Summary table (omitted when blank)
  const trimmedComment = (data.summary.comment || '').trim();
  if (trimmedComment) {
    const commentParagraphLines = trimmedComment.split(/\r?\n/);
    commentParagraphLines.forEach((line, idx) => {
      bodyChildren.push(
        new Paragraph({
          spacing: {
            before: idx === 0 ? 140 : 40,
            after: idx === commentParagraphLines.length - 1 ? 0 : 40,
          },
          children: [
            new TextRun({
              text: line,
              font,
              size: 22, // 11pt normal body-text size
              italics: true,
              color: OVERALL_SUMMARY_COLORS.balanceText, // #0070C0
            }),
          ],
        })
      );
    });
  }

  if (periodTable) {
    bodyChildren.push(
      new Paragraph({ spacing: { before: 120, after: 60 }, children: [] }),
      periodTable
    );
  }

  if (data.dateLimitationNotice) {
    bodyChildren.push(
      new Paragraph({
        spacing: { before: 160, after: 60 },
        shading: { fill: 'FFFBEB', type: ShadingType.CLEAR, color: 'auto' },
        children: [
          new TextRun({ text: 'DATE FILTER NOTE: ', font, size: 18, bold: true, color: '92400E' }),
          new TextRun({ text: data.dateLimitationNotice, font, size: 18, color: '92400E' }),
        ],
      })
    );
  }

  if (data.missingExpenditureCount > 0 || data.missingFundingCount > 0) {
    bodyChildren.push(
      new Paragraph({
        spacing: { before: 140, after: 60 },
        shading: { fill: 'FEF2F2', type: ShadingType.CLEAR, color: 'auto' },
        children: [
          new TextRun({
            text: `LINK ATTENTION REQUIRED: ${data.missingExpenditureCount} linked expenditure table(s) and ${data.missingFundingCount} linked funding breakdown(s) are missing or deleted. Missing links are NOT counted as confirmed zero values.`,
            font,
            size: 18,
            bold: true,
            color: '991B1B',
          }),
        ],
      })
    );
  }

  // One full normal body-text line (~16pt / 320 twips) of clean spacing before each next centered heading
  bodyChildren.push(
    makeCenteredSectionHeading('DISBURSEMENT RECEIVED', 320),
    fundingTable,
    makeCenteredSectionHeading('TOTAL EXPENDITURE', 320),
    totalExpenditureTable
  );

  const doc = new Document({
    creator: header.companyName,
    title: `${data.summary.code} - ${data.summary.name}`,
    sections: [
      {
        properties: {
          page: {
            size: {
              width: pageWidthTwips,
              height: pageHeightTwips,
            },
            margin: {
              top: marginTwips,
              bottom: 850,
              left: marginTwips,
              right: marginTwips,
              header: 454,
              footer: 454,
            },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `${header.companyName} | OVERALL SUMMARY: ${data.summary.name} | ${data.summary.code}   —   Page `,
                    font,
                    size: 14,
                    color: '64748B',
                  }),
                  new TextRun({ font, size: 14, color: '64748B', children: [PageNumber.CURRENT] }),
                  new TextRun({ text: ' of ', font, size: 14, color: '64748B' }),
                  new TextRun({ font, size: 14, color: '64748B', children: [PageNumber.TOTAL_PAGES] }),
                ],
              }),
            ],
          }),
        },
        children: bodyChildren,
      },
    ],
  });

  return Packer.toBlob(doc);
}

export async function exportOverallSummaryDOCX(
  summary: OverallSummary,
  options?: OverallSummaryExportOptions
): Promise<string> {
  const blob = await generateOverallSummaryDOCX(summary, options);
  const fileName = buildSafeFileName(summary, 'docx');
  downloadDocxBlob(blob, fileName);
  return fileName;
}
