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

const NAVY_RGB: [number, number, number] = [27, 54, 93]; // #1B365D
const EXEC_LABEL_BG_RGB: [number, number, number] = [238, 242, 247]; // #EEF2F7
const FUNDS_GREEN_RGB: [number, number, number] = [0, 176, 80]; // #00B050
const EXP_RED_RGB: [number, number, number] = [255, 0, 0]; // #FF0000
const BAL_BLUE_RGB: [number, number, number] = [0, 112, 192]; // #0070C0
const ROW_EVEN_RGB: [number, number, number] = [255, 255, 255]; // #FFFFFF
const ROW_ODD_RGB: [number, number, number] = [248, 250, 252]; // #F8FAFC
const TOTAL_BG_RGB: [number, number, number] = [226, 232, 240]; // #E2E8F0
const BORDER_RGB: [number, number, number] = [203, 213, 225]; // #CBD5E1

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
 * - Cached company header & logo
 * - Enabled & renamed report metadata
 * - Styled Executive Summary (#EEF2F7 labels, #00B050 14pt Funds, #FF0000 16pt Expenditure, #0070C0 16pt signed Balance)
 * - Admin Funds Received Breakdown details
 * - GRAND TOTAL SUMMARY (3 columns, #1B365D 14pt bold header, #FFFFFF/#F8FAFC rows, merged TOTALS row in #E2E8F0)
 * - Executive Summary Comment & Audit Sign-off block
 * - Offline NotoSans Unicode font for ₦ rendering & page numbering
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
  let currentY = 14;

  const ensureSpace = (neededMm: number) => {
    if (currentY + neededMm > pageHeight - 20) {
      doc.addPage();
      currentY = 16;
    }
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
          textColor: [15, 23, 42],
          fontSize: 8.5,
          fontStyle: 'normal',
        },
      },
      {
        content: right ? `${right.label} ${right.value}` : '',
        styles: {
          fillColor: [248, 250, 252],
          textColor: [15, 23, 42],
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
  currentY = ((doc as any).lastAutoTable?.finalY || currentY) + 6;

  // --- 3. EXECUTIVE SUMMARY ---
  ensureSpace(45);
  doc.setFont(fontName, 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...NAVY_RGB);
  doc.text('EXECUTIVE SUMMARY', marginX, currentY);
  doc.setFont(fontName, 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);
  doc.text(data.activeScopeLabel, pageWidth - marginX, currentY, { align: 'right' });
  currentY += 3;

  const execBody: any[] = [
    [
      {
        content: 'Total Funds Received',
        styles: {
          fillColor: EXEC_LABEL_BG_RGB,
          textColor: [15, 23, 42],
          fontStyle: 'bold',
          fontSize: 12,
          halign: 'left',
        },
      },
      {
        content: formatNaira(data.activeFundsReceived),
        styles: {
          fillColor: ROW_EVEN_RGB,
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
          fillColor: EXEC_LABEL_BG_RGB,
          textColor: [15, 23, 42],
          fontStyle: 'bold',
          fontSize: 12,
          halign: 'left',
        },
      },
      {
        content: formatNaira(data.activeExpenditure),
        styles: {
          fillColor: ROW_EVEN_RGB,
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
          fillColor: EXEC_LABEL_BG_RGB,
          textColor: [15, 23, 42],
          fontStyle: 'bold',
          fontSize: 12,
          halign: 'left',
        },
      },
      {
        content: formatSignedNaira(data.activeDifferenceBalance),
        styles: {
          fillColor: ROW_EVEN_RGB,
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
      cellPadding: { top: 3.2, bottom: 3.2, left: 3.8, right: 3.8 },
      lineColor: BORDER_RGB,
      lineWidth: 0.25,
      valign: 'middle',
    },
    headStyles: {
      font: fontName,
      fillColor: NAVY_RGB,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 14,
      cellPadding: { top: 3.2, bottom: 3.2, left: 3.8, right: 3.8 },
    },
    columnStyles: {
      0: { cellWidth: usableW * 0.56 },
      1: { cellWidth: usableW * 0.44 },
    },
  });
  currentY = ((doc as any).lastAutoTable?.finalY || currentY) + 4;

  // Period vs Cumulative Breakdown when a reporting period filter is active
  if (data.hasDateRange) {
    ensureSpace(26);
    const periodSummaryBody: any[] = [
      [
        { content: 'Period Figures', styles: { fontStyle: 'bold', fillColor: EXEC_LABEL_BG_RGB } },
        { content: formatNaira(data.periodFundsReceived), styles: { halign: 'right', textColor: FUNDS_GREEN_RGB, fontStyle: 'bold' } },
        {
          content:
            data.periodTotalExpenditure !== null
              ? formatNaira(data.periodTotalExpenditure)
              : `${formatNaira(data.periodDatedExpenditure)} (dated only)`,
          styles: { halign: 'right', textColor: EXP_RED_RGB, fontStyle: 'bold' },
        },
        {
          content:
            data.periodDifferenceBalance !== null
              ? formatSignedNaira(data.periodDifferenceBalance)
              : 'Incomplete (undated sources)',
          styles: { halign: 'right', textColor: BAL_BLUE_RGB, fontStyle: 'bold' },
        },
      ],
      [
        { content: 'Cumulative (Up to End Date)', styles: { fontStyle: 'bold', fillColor: EXEC_LABEL_BG_RGB } },
        { content: formatNaira(data.cumulativeFundsReceived), styles: { halign: 'right', textColor: FUNDS_GREEN_RGB, fontStyle: 'bold' } },
        {
          content:
            data.cumulativeTotalExpenditure !== null
              ? formatNaira(data.cumulativeTotalExpenditure)
              : `${formatNaira(data.cumulativeDatedExpenditure)} (dated only)`,
          styles: { halign: 'right', textColor: EXP_RED_RGB, fontStyle: 'bold' },
        },
        {
          content:
            data.cumulativeDifferenceBalance !== null
              ? formatSignedNaira(data.cumulativeDifferenceBalance)
              : 'Incomplete (undated sources)',
          styles: { halign: 'right', textColor: BAL_BLUE_RGB, fontStyle: 'bold' },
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
        cellPadding: { top: 2.2, bottom: 2.2, left: 2.8, right: 2.8 },
        lineColor: BORDER_RGB,
        lineWidth: 0.2,
      },
      headStyles: {
        font: fontName,
        fillColor: [51, 65, 85],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 9.5,
      },
    });
    currentY = ((doc as any).lastAutoTable?.finalY || currentY) + 3.5;
  }

  // Undated-source / missing-source notices
  if (data.dateLimitationNotice) {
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
    currentY += boxH + 4;
  }

  if (data.missingExpenditureCount > 0 || data.missingFundingCount > 0) {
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
    currentY += boxH + 4;
  }

  // Executive Summary Comment
  ensureSpace(18);
  const commentText =
    data.summary.comment.trim() || 'No Executive Summary comment entered.';
  const commentLines = doc.splitTextToSize(commentText, usableW - 8);
  const commentH = Math.max(14, commentLines.length * 4.4 + 9);
  doc.setFillColor(...EXEC_LABEL_BG_RGB);
  doc.setDrawColor(...BORDER_RGB);
  doc.roundedRect(marginX, currentY, usableW, commentH, 1.5, 1.5, 'FD');
  doc.setFont(fontName, 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...NAVY_RGB);
  doc.text('EXECUTIVE SUMMARY COMMENT:', marginX + 4, currentY + 5.2);
  doc.setFont(fontName, 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  doc.text(commentLines, marginX + 4, currentY + 10.2);
  currentY += commentH + 6;

  // --- 4. ADMIN FUNDS RECEIVED BREAKDOWN DETAILS ---
  ensureSpace(34);
  doc.setFont(fontName, 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...NAVY_RGB);
  doc.text('ADMIN FUNDS RECEIVED BREAKDOWN', marginX, currentY);
  currentY += 3;

  const fundingBody: any[] = [];
  if (data.fundingSources.length === 0) {
    fundingBody.push([
      {
        content: 'No Admin Funds Received Breakdowns linked to this Overall Summary.',
        colSpan: 4,
        styles: {
          fillColor: ROW_EVEN_RGB,
          textColor: [100, 116, 139],
          halign: 'center',
          fontSize: 10.5,
        },
      },
    ]);
  } else {
    data.fundingSources.forEach((f, idx) => {
      const bg = idx % 2 === 0 ? ROW_EVEN_RGB : ROW_ODD_RGB;
      const isActivePeriod = data.hasDateRange && data.canCalculateReliablePeriodBalance;
      const displayAmt = isActivePeriod ? f.periodTotal : f.allTimeTotal;
      const receiptList = isActivePeriod ? f.periodReceipts : f.receipts;

      if (f.status === 'missing') {
        fundingBody.push([
          { content: String(idx + 1), styles: { fillColor: [254, 242, 242], halign: 'center' } },
          {
            content: `${f.name} (${f.code}) — LINK MISSING / UNAVAILABLE`,
            styles: { fillColor: [254, 242, 242], textColor: [185, 28, 28], fontStyle: 'bold' },
          },
          { content: 'Needs attention', styles: { fillColor: [254, 242, 242], textColor: [185, 28, 28] } },
          { content: 'Unavailable', styles: { fillColor: [254, 242, 242], halign: 'right', textColor: [185, 28, 28] } },
        ]);
      } else if (f.status === 'non_admin_excluded') {
        fundingBody.push([
          { content: String(idx + 1), styles: { fillColor: [255, 251, 235], halign: 'center' } },
          {
            content: `${f.name} (${f.code}) — Excluded (Non-Admin Funding)`,
            styles: { fillColor: [255, 251, 235], textColor: [146, 64, 14] },
          },
          { content: 'Excluded', styles: { fillColor: [255, 251, 235], textColor: [146, 64, 14] } },
          { content: 'Excluded', styles: { fillColor: [255, 251, 235], halign: 'right', textColor: [146, 64, 14] } },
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
          { content: String(idx + 1), styles: { fillColor: bg, halign: 'center', fontStyle: 'bold' } },
          { content: `${f.name}\n[${f.code}]`, styles: { fillColor: bg, fontStyle: 'bold' } },
          { content: receiptPreview, styles: { fillColor: bg, fontSize: 9.5 } },
          {
            content: formatNaira(displayAmt),
            styles: { fillColor: bg, halign: 'right', fontStyle: 'bold', textColor: FUNDS_GREEN_RGB },
          },
        ]);
      }
    });
  }

  // Merged TOTAL row inside Admin Funds Received Breakdown table
  fundingBody.push([
    {
      content: 'TOTAL FUNDS RECEIVED',
      colSpan: 3,
      styles: {
        fillColor: TOTAL_BG_RGB,
        fontStyle: 'bold',
        fontSize: 12,
        halign: 'right',
        textColor: [15, 23, 42],
        lineColor: [71, 85, 105],
        lineWidth: { top: 0.6, right: 0.25, bottom: 0.5, left: 0.25 },
      },
    },
    {
      content: formatNaira(data.activeFundsReceived),
      styles: {
        fillColor: TOTAL_BG_RGB,
        fontStyle: 'bold',
        fontSize: 12.5,
        halign: 'right',
        textColor: FUNDS_GREEN_RGB,
        lineColor: [71, 85, 105],
        lineWidth: { top: 0.6, right: 0.25, bottom: 0.5, left: 0.25 },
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
      fontSize: 11,
      cellPadding: { top: 2.6, bottom: 2.6, left: 3, right: 3 },
      textColor: [15, 23, 42],
      lineColor: BORDER_RGB,
      lineWidth: 0.25,
      valign: 'middle',
    },
    headStyles: {
      font: fontName,
      fillColor: NAVY_RGB,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 12,
    },
    columnStyles: {
      0: { cellWidth: 14, halign: 'center' },
      1: { cellWidth: 50, halign: 'left' },
      2: { cellWidth: 78, halign: 'left' },
      3: { cellWidth: 40, halign: 'right' },
    },
  });
  currentY = ((doc as any).lastAutoTable?.finalY || currentY) + 7;

  // --- 5. GRAND TOTAL SUMMARY (3 columns: S/N | Sites / Items | Amounts) ---
  ensureSpace(36);
  doc.setFont(fontName, 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...NAVY_RGB);
  doc.text('GRAND TOTAL SUMMARY', marginX, currentY);
  currentY += 3;

  const grandBody: any[] = [];
  if (data.expenditureRows.length === 0) {
    grandBody.push([
      {
        content: 'No expenditure tables linked to this Overall Summary yet.',
        colSpan: 3,
        styles: {
          fillColor: ROW_EVEN_RGB,
          textColor: [100, 116, 139],
          halign: 'center',
          fontSize: 11,
        },
      },
    ]);
  } else {
    const usePeriod = data.hasDateRange && data.canCalculateReliablePeriodBalance;
    data.expenditureRows.forEach((row, idx) => {
      const bg = idx % 2 === 0 ? ROW_EVEN_RGB : ROW_ODD_RGB;
      if (row.status === 'missing') {
        grandBody.push([
          { content: String(idx + 1), styles: { fillColor: [254, 242, 242], halign: 'center', fontStyle: 'bold' } },
          {
            content: `${row.name} [${row.sourceTypeLabel} · ${row.code}] — LINK MISSING / NEEDS ATTENTION`,
            styles: { fillColor: [254, 242, 242], textColor: [185, 28, 28], fontStyle: 'bold' },
          },
          {
            content: 'Unavailable',
            styles: { fillColor: [254, 242, 242], halign: 'right', textColor: [185, 28, 28], fontStyle: 'bold' },
          },
        ]);
      } else {
        const displayAmount = usePeriod
          ? (row.periodTotal ?? 0)
          : row.allTimeTotal;
        const undatedTag =
          data.hasDateRange && row.dateSupport !== 'dated'
            ? ' [Undated — full total shown]'
            : '';
        const itemLabel =
          row.sourceType === 'overall_sites_retirement'
            ? `${row.name}${undatedTag}`
            : `${row.name} (${row.sourceTypeLabel} · ${row.code})${undatedTag}`;

        grandBody.push([
          { content: String(idx + 1), styles: { fillColor: bg, halign: 'center', fontStyle: 'bold' } },
          { content: itemLabel, styles: { fillColor: bg, halign: 'left' } },
          {
            content: formatNaira(displayAmount),
            styles: { fillColor: bg, halign: 'right', fontStyle: 'bold' },
          },
        ]);
      }
    });
  }

  // Merged TOTALS row inside the main table (first 2 cells merged, right-aligned TOTALS)
  grandBody.push([
    {
      content: 'TOTALS',
      colSpan: 2,
      styles: {
        fillColor: TOTAL_BG_RGB,
        fontStyle: 'bold',
        fontSize: 13.5,
        halign: 'right',
        textColor: [15, 23, 42],
        lineColor: [71, 85, 105],
        lineWidth: { top: 0.7, right: 0.25, bottom: 0.6, left: 0.25 },
      },
    },
    {
      content: formatNaira(data.activeExpenditure),
      styles: {
        fillColor: TOTAL_BG_RGB,
        fontStyle: 'bold',
        fontSize: 13.5,
        halign: 'right',
        textColor: [15, 23, 42],
        lineColor: [71, 85, 105],
        lineWidth: { top: 0.7, right: 0.25, bottom: 0.6, left: 0.25 },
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
      fontSize: 12,
      cellPadding: { top: 3, bottom: 3, left: 3.4, right: 3.4 },
      textColor: [15, 23, 42],
      lineColor: BORDER_RGB,
      lineWidth: 0.25,
      valign: 'middle',
    },
    headStyles: {
      font: fontName,
      fillColor: NAVY_RGB,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 14,
      cellPadding: { top: 3.4, bottom: 3.4, left: 3.4, right: 3.4 },
    },
    columnStyles: {
      0: { cellWidth: 18, halign: 'center' },
      1: { cellWidth: 114, halign: 'left' },
      2: { cellWidth: 50, halign: 'right' },
    },
  });
  currentY = ((doc as any).lastAutoTable?.finalY || currentY) + 12;

  // --- 6. SIGN-OFF / SIGNATURE BLOCK (matching existing myRet convention) ---
  ensureSpace(34);
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.setFont(fontName, 'bold');
  doc.text('PREPARED & SUBMITTED BY (PROJECT MANAGER / ADMIN):', marginX, currentY);
  doc.text('REVIEWED & APPROVED BY (MANAGEMENT / AUDITOR):', pageWidth / 2 + 6, currentY);

  currentY += 13;
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(marginX, currentY, pageWidth / 2 - 6, currentY);
  doc.line(pageWidth / 2 + 6, currentY, pageWidth - marginX, currentY);

  currentY += 5;
  doc.setFont(fontName, 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Name: ${data.summary.ownerName || 'Admin'} (${data.summary.ownerDesignation || 'Project Manager'})`,
    marginX,
    currentY
  );
  doc.text('Name / Designation / Stamp:', pageWidth / 2 + 6, currentY);

  currentY += 5;
  doc.setTextColor(100, 116, 139);
  doc.text('Sign & Date: ____________________', marginX, currentY);
  doc.text('Sign & Date: ____________________', pageWidth / 2 + 6, currentY);

  // --- 7. Page Footer & Page Numbering ---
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
 * exact same PreparedOverallSummaryData and reference Word specification palette & typography.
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
  const gridBorders = {
    top: { style: BorderStyle.SINGLE, size: 4, color: OVERALL_SUMMARY_COLORS.borderHex },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: OVERALL_SUMMARY_COLORS.borderHex },
    left: { style: BorderStyle.SINGLE, size: 4, color: OVERALL_SUMMARY_COLORS.borderHex },
    right: { style: BorderStyle.SINGLE, size: 4, color: OVERALL_SUMMARY_COLORS.borderHex },
  };
  const totalBorders = {
    top: { style: BorderStyle.SINGLE, size: 12, color: '475569' },
    bottom: { style: BorderStyle.SINGLE, size: 10, color: '475569' },
    left: { style: BorderStyle.SINGLE, size: 4, color: OVERALL_SUMMARY_COLORS.borderHex },
    right: { style: BorderStyle.SINGLE, size: 4, color: OVERALL_SUMMARY_COLORS.borderHex },
  };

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
        shading: { fill: OVERALL_SUMMARY_COLORS.tableHeaderBg, type: ShadingType.CLEAR, color: 'auto' },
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
      shading: { fill: OVERALL_SUMMARY_COLORS.tableHeaderBg, type: ShadingType.CLEAR, color: 'auto' },
      borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
      margins: { top: 130, bottom: 130, left: logoParagraph ? 80 : 160, right: 100 },
      children: bannerLines,
    }),
    new TableCell({
      width: { size: badgeColW, type: WidthType.DXA },
      verticalAlign: VerticalAlign.CENTER,
      shading: { fill: OVERALL_SUMMARY_COLORS.tableHeaderBg, type: ShadingType.CLEAR, color: 'auto' },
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
      top: { style: BorderStyle.SINGLE, size: 6, color: OVERALL_SUMMARY_COLORS.tableHeaderBg },
      bottom: { style: BorderStyle.SINGLE, size: 12, color: 'F59E0B' },
      left: { style: BorderStyle.SINGLE, size: 6, color: OVERALL_SUMMARY_COLORS.tableHeaderBg },
      right: { style: BorderStyle.SINGLE, size: 6, color: OVERALL_SUMMARY_COLORS.tableHeaderBg },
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

  // --- 3. EXECUTIVE SUMMARY Table (Exact Word specification colours & typography) ---
  const execLabelW = 5800;
  const execValW = contentW - execLabelW;
  const execRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: [
        new TableCell({
          width: { size: execLabelW, type: WidthType.DXA },
          shading: { fill: OVERALL_SUMMARY_COLORS.tableHeaderBg, type: ShadingType.CLEAR, color: 'auto' },
          borders: gridBorders,
          margins: { top: 90, bottom: 90, left: 110, right: 110 },
          children: [
            new Paragraph({
              children: [new TextRun({ text: 'Item', font, size: 28, bold: true, color: 'FFFFFF' })],
            }),
          ],
        }),
        new TableCell({
          width: { size: execValW, type: WidthType.DXA },
          shading: { fill: OVERALL_SUMMARY_COLORS.tableHeaderBg, type: ShadingType.CLEAR, color: 'auto' },
          borders: gridBorders,
          margins: { top: 90, bottom: 90, left: 110, right: 110 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [new TextRun({ text: 'Amount', font, size: 28, bold: true, color: 'FFFFFF' })],
            }),
          ],
        }),
      ],
    }),
    // Row 1: Total Funds Received (Label 12pt bold on #EEF2F7, Value 14pt bold #00B050)
    new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          width: { size: execLabelW, type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: { fill: OVERALL_SUMMARY_COLORS.execLabelBg, type: ShadingType.CLEAR, color: 'auto' },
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
          shading: { fill: OVERALL_SUMMARY_COLORS.rowEvenBg, type: ShadingType.CLEAR, color: 'auto' },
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
    // Row 2: Total Expenditure (Label 12pt bold on #EEF2F7, Value 16pt bold #FF0000)
    new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          width: { size: execLabelW, type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: { fill: OVERALL_SUMMARY_COLORS.execLabelBg, type: ShadingType.CLEAR, color: 'auto' },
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
          shading: { fill: OVERALL_SUMMARY_COLORS.rowEvenBg, type: ShadingType.CLEAR, color: 'auto' },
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
    // Row 3: Difference (Balance) (Label 12pt bold on #EEF2F7, Value 16pt bold #0070C0, signed!)
    new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          width: { size: execLabelW, type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: { fill: OVERALL_SUMMARY_COLORS.execLabelBg, type: ShadingType.CLEAR, color: 'auto' },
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
          shading: { fill: OVERALL_SUMMARY_COLORS.rowEvenBg, type: ShadingType.CLEAR, color: 'auto' },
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

  // --- 4. Admin Funds Received Breakdown Table ---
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
            shading: { fill: OVERALL_SUMMARY_COLORS.tableHeaderBg, type: ShadingType.CLEAR, color: 'auto' },
            borders: gridBorders,
            margins: { top: 85, bottom: 85, left: 90, right: 90 },
            children: [
              new Paragraph({
                alignment: col.align,
                children: [
                  new TextRun({ text: col.label, font, size: 24, bold: true, color: 'FFFFFF' }),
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
            shading: { fill: OVERALL_SUMMARY_COLORS.rowEvenBg, type: ShadingType.CLEAR, color: 'auto' },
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
      const bg =
        f.status === 'missing'
          ? 'FEF2F2'
          : f.status === 'non_admin_excluded'
            ? 'FFFBEB'
            : idx % 2 === 0
              ? OVERALL_SUMMARY_COLORS.rowEvenBg
              : OVERALL_SUMMARY_COLORS.rowOddBg;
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
              shading: { fill: bg, type: ShadingType.CLEAR, color: 'auto' },
              borders: gridBorders,
              margins: { top: 75, bottom: 75, left: 70, right: 70 },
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
              shading: { fill: bg, type: ShadingType.CLEAR, color: 'auto' },
              borders: gridBorders,
              margins: { top: 75, bottom: 75, left: 90, right: 90 },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({ text: f.name, font, size: 22, bold: true, color: '0F172A' }),
                  ],
                }),
                new Paragraph({
                  children: [
                    new TextRun({ text: f.code, font, size: 18, color: '64748B' }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: fndCols[2], type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              shading: { fill: bg, type: ShadingType.CLEAR, color: 'auto' },
              borders: gridBorders,
              margins: { top: 75, bottom: 75, left: 90, right: 90 },
              children: detailParagraphs,
            }),
            new TableCell({
              width: { size: fndCols[3], type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              shading: { fill: bg, type: ShadingType.CLEAR, color: 'auto' },
              borders: gridBorders,
              margins: { top: 75, bottom: 75, left: 90, right: 90 },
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
          shading: { fill: OVERALL_SUMMARY_COLORS.totalRowBg, type: ShadingType.CLEAR, color: 'auto' },
          borders: totalBorders,
          margins: { top: 90, bottom: 90, left: 90, right: 100 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({ text: 'TOTAL FUNDS RECEIVED', font, size: 24, bold: true, color: '0F172A' }),
              ],
            }),
          ],
        }),
        new TableCell({
          width: { size: fndCols[3], type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: { fill: OVERALL_SUMMARY_COLORS.totalRowBg, type: ShadingType.CLEAR, color: 'auto' },
          borders: totalBorders,
          margins: { top: 90, bottom: 90, left: 90, right: 90 },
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

  // --- 5. GRAND TOTAL SUMMARY (3 columns: S/N | Sites / Items | Amounts) ---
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
            shading: { fill: OVERALL_SUMMARY_COLORS.tableHeaderBg, type: ShadingType.CLEAR, color: 'auto' },
            borders: gridBorders,
            margins: { top: 95, bottom: 95, left: 100, right: 100 },
            children: [
              new Paragraph({
                alignment: col.align,
                children: [
                  new TextRun({
                    text: col.label,
                    font,
                    size: 28, // 14pt bold header per spec
                    bold: true,
                    color: 'FFFFFF',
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
            shading: { fill: OVERALL_SUMMARY_COLORS.rowEvenBg, type: ShadingType.CLEAR, color: 'auto' },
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
      const bg =
        row.status === 'missing'
          ? 'FEF2F2'
          : idx % 2 === 0
            ? OVERALL_SUMMARY_COLORS.rowEvenBg
            : OVERALL_SUMMARY_COLORS.rowOddBg;

      const displayAmount = usePeriod ? (row.periodTotal ?? 0) : row.allTimeTotal;
      const undatedTag =
        data.hasDateRange && row.dateSupport !== 'dated'
          ? ' [Undated — full total shown]'
          : '';
      const label =
        row.status === 'missing'
          ? `${row.name} [${row.sourceTypeLabel} · ${row.code}] — LINK MISSING / NEEDS ATTENTION`
          : row.sourceType === 'overall_sites_retirement'
            ? `${row.name}${undatedTag}`
            : `${row.name} (${row.sourceTypeLabel} · ${row.code})${undatedTag}`;

      gtsRows.push(
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: gtsCols[0], type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              shading: { fill: bg, type: ShadingType.CLEAR, color: 'auto' },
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
              shading: { fill: bg, type: ShadingType.CLEAR, color: 'auto' },
              borders: gridBorders,
              margins: { top: 85, bottom: 85, left: 100, right: 100 },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: label,
                      font,
                      size: 24, // 12pt body
                      bold: row.status === 'missing',
                      color: row.status === 'missing' ? 'B91C1C' : '1E293B',
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: gtsCols[2], type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              shading: { fill: bg, type: ShadingType.CLEAR, color: 'auto' },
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

  // Merged TOTALS row inside main table (merge first 2 cells -> columnSpan: 2, background #E2E8F0)
  gtsRows.push(
    new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          columnSpan: 2,
          width: { size: gtsCols[0] + gtsCols[1], type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: { fill: OVERALL_SUMMARY_COLORS.totalRowBg, type: ShadingType.CLEAR, color: 'auto' },
          borders: totalBorders,
          margins: { top: 105, bottom: 105, left: 100, right: 110 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({ text: 'TOTALS', font, size: 28, bold: true, color: '0F172A' }),
              ],
            }),
          ],
        }),
        new TableCell({
          width: { size: gtsCols[2], type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: { fill: OVERALL_SUMMARY_COLORS.totalRowBg, type: ShadingType.CLEAR, color: 'auto' },
          borders: totalBorders,
          margins: { top: 105, bottom: 105, left: 100, right: 100 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({
                  text: formatNaira(data.activeExpenditure),
                  font,
                  size: 28,
                  bold: true,
                  color: '0F172A',
                }),
              ],
            }),
          ],
        }),
      ],
    })
  );

  const grandTotalTable = new Table({
    width: { size: contentW, type: WidthType.DXA },
    columnWidths: gtsCols,
    layout: TableLayoutType.FIXED,
    rows: gtsRows,
  });

  // --- 6. Executive Summary Comment Box ---
  const commentTable = new Table({
    width: { size: contentW, type: WidthType.DXA },
    columnWidths: [contentW],
    layout: TableLayoutType.FIXED,
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: contentW, type: WidthType.DXA },
            shading: { fill: OVERALL_SUMMARY_COLORS.execLabelBg, type: ShadingType.CLEAR, color: 'auto' },
            borders: gridBorders,
            margins: { top: 100, bottom: 100, left: 120, right: 120 },
            children: [
              new Paragraph({
                spacing: { after: 50 },
                children: [
                  new TextRun({
                    text: 'EXECUTIVE SUMMARY COMMENT',
                    font,
                    size: 22,
                    bold: true,
                    color: OVERALL_SUMMARY_COLORS.tableHeaderBg,
                  }),
                ],
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text: data.summary.comment.trim() || 'No Executive Summary comment entered.',
                    font,
                    size: 22,
                    color: '1E293B',
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  // --- 7. Sign-Off Block (matching existing myRet DOCX convention) ---
  const gapW = 700;
  const sigColW = Math.floor((contentW - gapW) / 2);
  const signOffTable = new Table({
    width: { size: contentW, type: WidthType.DXA },
    columnWidths: [sigColW, gapW, contentW - sigColW - gapW],
    layout: TableLayoutType.FIXED,
    borders: {
      top: noBorder,
      bottom: noBorder,
      left: noBorder,
      right: noBorder,
      insideHorizontal: noBorder,
      insideVertical: noBorder,
    },
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: sigColW, type: WidthType.DXA },
            borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
            children: [
              new Paragraph({
                spacing: { after: 420 },
                border: { bottom: { color: '94A3B8', size: 6, style: BorderStyle.SINGLE, space: 6 } },
                children: [
                  new TextRun({
                    text: 'PREPARED & SUBMITTED BY (PROJECT MANAGER / ADMIN):',
                    font,
                    size: 16,
                    bold: true,
                    color: '475569',
                  }),
                ],
              }),
              new Paragraph({
                spacing: { before: 80, after: 40 },
                children: [
                  new TextRun({
                    text: `Name: ${data.summary.ownerName || 'Admin'} (${data.summary.ownerDesignation || 'Project Manager'})`,
                    font,
                    size: 16,
                    color: '0F172A',
                  }),
                ],
              }),
              new Paragraph({
                children: [
                  new TextRun({ text: 'Sign & Date: ____________________', font, size: 16, color: '64748B' }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: gapW, type: WidthType.DXA },
            borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
            children: [new Paragraph({ children: [] })],
          }),
          new TableCell({
            width: { size: contentW - sigColW - gapW, type: WidthType.DXA },
            borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
            children: [
              new Paragraph({
                spacing: { after: 420 },
                border: { bottom: { color: '94A3B8', size: 6, style: BorderStyle.SINGLE, space: 6 } },
                children: [
                  new TextRun({
                    text: 'REVIEWED & APPROVED BY (MANAGEMENT / AUDITOR):',
                    font,
                    size: 16,
                    bold: true,
                    color: '475569',
                  }),
                ],
              }),
              new Paragraph({
                spacing: { before: 80, after: 40 },
                children: [
                  new TextRun({ text: 'Name / Designation / Stamp:', font, size: 16, color: '0F172A' }),
                ],
              }),
              new Paragraph({
                children: [
                  new TextRun({ text: 'Sign & Date: ____________________', font, size: 16, color: '64748B' }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const bodyChildren: Array<Paragraph | Table> = [
    bannerTable,
    new Paragraph({ spacing: { after: 140 }, children: [] }),
    metaTable,
    new Paragraph({ spacing: { after: 160 }, children: [] }),
    new Paragraph({
      spacing: { after: 70 },
      children: [
        new TextRun({
          text: `EXECUTIVE SUMMARY  (${data.activeScopeLabel})`,
          font,
          size: 24,
          bold: true,
          color: OVERALL_SUMMARY_COLORS.tableHeaderBg,
        }),
      ],
    }),
    execTable,
  ];

  if (data.dateLimitationNotice) {
    bodyChildren.push(
      new Paragraph({
        spacing: { before: 120, after: 80 },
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
        spacing: { before: 100, after: 80 },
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

  bodyChildren.push(
    new Paragraph({ spacing: { after: 140 }, children: [] }),
    commentTable,
    new Paragraph({ spacing: { after: 180 }, children: [] }),
    new Paragraph({
      spacing: { after: 70 },
      children: [
        new TextRun({
          text: 'ADMIN FUNDS RECEIVED BREAKDOWN',
          font,
          size: 24,
          bold: true,
          color: OVERALL_SUMMARY_COLORS.tableHeaderBg,
        }),
      ],
    }),
    fundingTable,
    new Paragraph({ spacing: { after: 180 }, children: [] }),
    new Paragraph({
      spacing: { after: 70 },
      children: [
        new TextRun({
          text: 'GRAND TOTAL SUMMARY',
          font,
          size: 24,
          bold: true,
          color: OVERALL_SUMMARY_COLORS.tableHeaderBg,
        }),
      ],
    }),
    grandTotalTable,
    new Paragraph({ spacing: { after: 260 }, children: [] }),
    signOffTable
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
