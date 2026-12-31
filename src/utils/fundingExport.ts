import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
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
import { FundingBreakdown, FundingBalanceSummary } from '../types';
import { formatNaira } from './currency';
import { loadPDFFonts } from './pdfFonts';
import { DEFAULT_COMPANY_HEADER_CONFIG, storage } from './storage';
import { formatDisplayDate } from './reportData';
import { formatSignedNaira, sortReceiptsChronologically } from './fundingCalculations';
import { downloadDocxBlob } from './docxGenerator';

function buildSafeFundingFileName(
  breakdown: Pick<FundingBreakdown, 'code' | 'name'>,
  extension: 'pdf' | 'docx'
): string {
  const safeCode = (breakdown.code || 'FND').trim().replace(/[\\/:*?"<>|]+/g, '_');
  const safeName = (breakdown.name || 'Funds_Received')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[\\/:*?"<>|]+/g, '_');
  return `${safeCode}_${safeName}_Funding_Breakdown.${extension}`;
}

export async function generateFundingBreakdownPDF(
  breakdown: FundingBreakdown,
  summary: FundingBalanceSummary
): Promise<jsPDF> {
  const companyHeader = storage.getCompanyHeaderConfig();
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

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
  const pageWidth = doc.internal.pageSize.getWidth();
  let currentY = 18;

  const companyName = (companyHeader.companyName || DEFAULT_COMPANY_HEADER_CONFIG.companyName).trim();
  const titleText =
    breakdown.scope === 'admin'
      ? 'ADMIN COMPANY FUNDS RECEIVED BREAKDOWN'
      : 'SITE FUNDS RECEIVED BREAKDOWN';

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(14, currentY, pageWidth - 28, 24, 'F');
  doc.setTextColor(245, 158, 11);
  doc.setFont(fontName, 'bold');
  doc.setFontSize(13);
  doc.text(companyName, 19, currentY + 9);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(8.5);
  doc.text(titleText, 19, currentY + 15.5);

  doc.setTextColor(148, 163, 184);
  doc.setFont(fontName, 'normal');
  doc.setFontSize(7.5);
  doc.text(
    breakdown.scope === 'admin' ? 'Company Funding Pool Ledger' : `Site: ${breakdown.siteName || 'N/A'}`,
    19,
    currentY + 20.5
  );

  // Code Badge
  doc.setFillColor(245, 158, 11);
  doc.roundedRect(pageWidth - 58, currentY + 5.5, 40, 12.5, 2, 2, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont(fontName, 'bold');
  doc.setFontSize(8.5);
  doc.text(breakdown.code, pageWidth - 38, currentY + 13.5, { align: 'center' });

  currentY += 30;

  // Metadata Summary Card
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(14, currentY, pageWidth - 28, 18, 2, 2, 'FD');

  doc.setFontSize(8);
  doc.setFont(fontName, 'bold');
  doc.setTextColor(100, 116, 139);
  doc.text('BREAKDOWN:', 18, currentY + 6.5);
  doc.text('SCOPE:', 18, currentY + 13);
  doc.text('RECORDED BY:', pageWidth / 2 + 6, currentY + 6.5);
  doc.text('DATE GENERATED:', pageWidth / 2 + 6, currentY + 13);

  doc.setFont(fontName, 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text(breakdown.name || 'Untitled Breakdown', 44, currentY + 6.5);
  doc.text(
    breakdown.scope === 'admin' ? 'Admin Company Funding' : `Site Funding (${breakdown.siteName})`,
    44,
    currentY + 13
  );
  doc.text(
    `${breakdown.ownerName || 'User'}${breakdown.ownerDesignation ? ` (${breakdown.ownerDesignation})` : ''}`,
    pageWidth / 2 + 38,
    currentY + 6.5
  );
  doc.text(new Date().toLocaleDateString('en-GB'), pageWidth / 2 + 38, currentY + 13);

  currentY += 25;

  // Receipts Table: S/N | Date | Amount | Comment
  const sortedReceipts = sortReceiptsChronologically(breakdown.receipts);
  const receiptTotal = sortedReceipts.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  const tableBody: any[] =
    sortedReceipts.length > 0
      ? sortedReceipts.map((r, idx) => [
          String(idx + 1),
          formatDisplayDate(r.date),
          formatNaira(r.amount),
          r.comment || '—',
        ])
      : [['—', '—', '₦0', 'No receipt entries recorded']];

  tableBody.push([
    { content: '', styles: { font: fontName } },
    { content: 'TOTAL', styles: { fontStyle: 'bold', font: fontName, halign: 'right' } },
    { content: formatNaira(receiptTotal), styles: { fontStyle: 'bold', font: fontName, halign: 'right', textColor: [15, 23, 42] } },
    { content: '', styles: { font: fontName } },
  ]);

  doc.setFont(fontName, 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Funds Received Entries', 14, currentY);
  currentY += 3;

  autoTable(doc, {
    startY: currentY,
    margin: { left: 14, right: 14, bottom: 20 },
    head: [['S/N', 'Date', 'Amount', 'Comment']],
    body: tableBody,
    theme: 'grid',
    styles: {
      font: fontName,
      fontSize: 8,
      cellPadding: 2.5,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.1,
    },
    headStyles: {
      font: fontName,
      fillColor: [51, 65, 85],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8,
    },
    columnStyles: {
      0: { cellWidth: 14, halign: 'center' },
      1: { cellWidth: 28, halign: 'center' },
      2: { cellWidth: 38, halign: 'right' },
      3: { cellWidth: 'auto' },
    },
  });

  currentY = ((doc as any).lastAutoTable?.finalY || currentY) + 8;

  // Linked Retirements & Balance Summary (for site scope with links)
  if (breakdown.scope === 'site' && summary.linkedRetirements.length > 0) {
    if (currentY > 220) {
      doc.addPage();
      currentY = 20;
    }

    doc.setFont(fontName, 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Linked Retirements & Shared Balance', 14, currentY);
    currentY += 3;

    const linkedRows = summary.linkedRetirements.map((ret) => {
      const retExp = storage.calculateTotals(ret.id).generalTotal;
      return [ret.code, ret.title, ret.project, formatNaira(retExp)];
    });

    autoTable(doc, {
      startY: currentY,
      margin: { left: 14, right: 14, bottom: 20 },
      head: [['Code', 'Retirement Title', 'Site', 'Expenditure']],
      body: linkedRows,
      theme: 'grid',
      styles: {
        font: fontName,
        fontSize: 8,
        cellPadding: 2.2,
        textColor: [30, 41, 59],
        lineColor: [226, 232, 240],
        lineWidth: 0.1,
      },
      headStyles: {
        font: fontName,
        fillColor: [51, 65, 85],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { cellWidth: 28 },
        1: { cellWidth: 'auto' },
        2: { cellWidth: 42 },
        3: { cellWidth: 36, halign: 'right' },
      },
    });

    currentY = ((doc as any).lastAutoTable?.finalY || currentY) + 6;

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(14, currentY, pageWidth - 28, 24, 2, 2, 'FD');
    doc.setFillColor(245, 158, 11);
    doc.rect(14, currentY, 3, 24, 'F');

    doc.setFont(fontName, 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Total Shared Funds Received (${summary.linkedBreakdowns.length} breakdown(s)):`,
      22,
      currentY + 6.5
    );
    doc.text(
      `Combined Linked Expenditure (${summary.linkedRetirements.length} retirement(s)):`,
      22,
      currentY + 13
    );
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(9);
    doc.text('Difference (Balance):', 22, currentY + 20);

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(8.5);
    doc.text(formatNaira(summary.cumulativeFundsReceived), pageWidth - 20, currentY + 6.5, {
      align: 'right',
    });
    doc.text(
      formatNaira(summary.cumulativeCombinedLinkedExpenditure),
      pageWidth - 20,
      currentY + 13,
      { align: 'right' }
    );
    doc.setTextColor(summary.cumulativeDifferenceBalance < 0 ? 185 : 16, summary.cumulativeDifferenceBalance < 0 ? 28 : 122, summary.cumulativeDifferenceBalance < 0 ? 28 : 87);
    doc.setFontSize(10);
    doc.text(formatSignedNaira(summary.cumulativeDifferenceBalance), pageWidth - 20, currentY + 20, {
      align: 'right',
    });
  }

  // Footer
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(14, 285, pageWidth - 14, 285);
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.setFont(fontName, 'normal');
    doc.text(`myRet | Funds Received Breakdown | ${breakdown.code}`, 14, 290);
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - 14, 290, { align: 'right' });
  }

  return doc;
}

export async function exportFundingBreakdownPDF(
  breakdown: FundingBreakdown,
  summary: FundingBalanceSummary
): Promise<string> {
  const doc = await generateFundingBreakdownPDF(breakdown, summary);
  const fileName = buildSafeFundingFileName(breakdown, 'pdf');
  doc.save(fileName);
  return fileName;
}

export async function generateFundingBreakdownDOCX(
  breakdown: FundingBreakdown,
  summary: FundingBalanceSummary
): Promise<Blob> {
  const companyHeader = storage.getCompanyHeaderConfig();
  const companyName = (companyHeader.companyName || DEFAULT_COMPANY_HEADER_CONFIG.companyName).trim();
  const sortedReceipts = sortReceiptsChronologically(breakdown.receipts);
  const receiptTotal = sortedReceipts.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const titleText =
    breakdown.scope === 'admin'
      ? 'ADMIN COMPANY FUNDS RECEIVED BREAKDOWN'
      : 'SITE FUNDS RECEIVED BREAKDOWN';

  const contentW = 10318;
  const gridBorder = {
    top: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
    left: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
    right: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
  };
  const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const font = { ascii: 'Calibri', hAnsi: 'Calibri', cs: 'Calibri', eastAsia: 'Calibri' };

  const headerTable = new Table({
    width: { size: contentW, type: WidthType.DXA },
    columnWidths: [7918, 2400],
    layout: TableLayoutType.FIXED,
    borders: {
      top: { style: BorderStyle.SINGLE, size: 6, color: '0F172A' },
      bottom: { style: BorderStyle.SINGLE, size: 12, color: 'F59E0B' },
      left: { style: BorderStyle.SINGLE, size: 6, color: '0F172A' },
      right: { style: BorderStyle.SINGLE, size: 6, color: '0F172A' },
      insideHorizontal: noBorder,
      insideVertical: noBorder,
    },
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 7918, type: WidthType.DXA },
            shading: { fill: '0F172A', type: ShadingType.CLEAR, color: 'auto' },
            borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
            margins: { top: 150, bottom: 150, left: 180, right: 120 },
            children: [
              new Paragraph({
                spacing: { after: 30 },
                children: [new TextRun({ text: companyName, font, size: 26, bold: true, color: 'F59E0B' })],
              }),
              new Paragraph({
                spacing: { after: 20 },
                children: [new TextRun({ text: titleText, font, size: 16, bold: true, color: 'FFFFFF' })],
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text: `${breakdown.name}  |  ${breakdown.scope === 'admin' ? 'Admin Company Funding Pool' : `Site: ${breakdown.siteName}`}`,
                    font,
                    size: 15,
                    color: '94A3B8',
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: 2400, type: WidthType.DXA },
            verticalAlign: VerticalAlign.CENTER,
            shading: { fill: '0F172A', type: ShadingType.CLEAR, color: 'auto' },
            borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
            margins: { top: 120, bottom: 120, left: 100, right: 160 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                shading: { fill: 'F59E0B', type: ShadingType.CLEAR, color: 'auto' },
                spacing: { before: 80, after: 80 },
                children: [new TextRun({ text: breakdown.code, font, size: 17, bold: true, color: '0F172A' })],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const colWidths = [900, 1900, 2400, 5118];
  const receiptRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: ['S/N', 'Date', 'Amount', 'Comment'].map((h, i) =>
        new TableCell({
          width: { size: colWidths[i], type: WidthType.DXA },
          shading: { fill: '334155', type: ShadingType.CLEAR, color: 'auto' },
          borders: gridBorder,
          margins: { top: 80, bottom: 80, left: 90, right: 90 },
          children: [
            new Paragraph({
              alignment: i === 2 ? AlignmentType.RIGHT : i < 2 ? AlignmentType.CENTER : AlignmentType.LEFT,
              children: [new TextRun({ text: h, font, size: 16, bold: true, color: 'FFFFFF' })],
            }),
          ],
        })
      ),
    }),
    ...(sortedReceipts.length > 0
      ? sortedReceipts.map((r, idx) =>
          new TableRow({
            cantSplit: true,
            children: [
              String(idx + 1),
              formatDisplayDate(r.date),
              formatNaira(r.amount),
              r.comment || '—',
            ].map((val, i) =>
              new TableCell({
                width: { size: colWidths[i], type: WidthType.DXA },
                shading: idx % 2 === 1 ? { fill: 'F8FAFC', type: ShadingType.CLEAR, color: 'auto' } : undefined,
                borders: gridBorder,
                margins: { top: 70, bottom: 70, left: 90, right: 90 },
                children: [
                  new Paragraph({
                    alignment: i === 2 ? AlignmentType.RIGHT : i < 2 ? AlignmentType.CENTER : AlignmentType.LEFT,
                    children: [new TextRun({ text: val, font, size: 15, color: '1E293B' })],
                  }),
                ],
              })
            ),
          })
        )
      : []),
    new TableRow({
      cantSplit: true,
      children: ['', 'TOTAL', formatNaira(receiptTotal), ''].map((val, i) =>
        new TableCell({
          width: { size: colWidths[i], type: WidthType.DXA },
          shading: { fill: 'F1F5F9', type: ShadingType.CLEAR, color: 'auto' },
          borders: gridBorder,
          margins: { top: 80, bottom: 80, left: 90, right: 90 },
          children: [
            new Paragraph({
              alignment: i === 1 || i === 2 ? AlignmentType.RIGHT : AlignmentType.LEFT,
              children: [new TextRun({ text: val, font, size: 16, bold: true, color: '0F172A' })],
            }),
          ],
        })
      ),
    }),
  ];

  const receiptsTable = new Table({
    width: { size: contentW, type: WidthType.DXA },
    columnWidths: colWidths,
    layout: TableLayoutType.FIXED,
    rows: receiptRows,
  });

  const children: (Paragraph | Table)[] = [
    headerTable,
    new Paragraph({ spacing: { after: 140 }, children: [] }),
    new Paragraph({
      spacing: { after: 80 },
      children: [new TextRun({ text: 'Funds Received Entries', font, size: 20, bold: true, color: '0F172A' })],
    }),
    receiptsTable,
  ];

  if (breakdown.scope === 'site' && summary.linkedRetirements.length > 0) {
    children.push(
      new Paragraph({
        spacing: { before: 180, after: 80 },
        children: [
          new TextRun({
            text: 'Shared Linked Balance Summary',
            font,
            size: 19,
            bold: true,
            color: '0F172A',
          }),
        ],
      })
    );

    children.push(
      new Table({
        width: { size: contentW, type: WidthType.DXA },
        columnWidths: [7218, 3100],
        layout: TableLayoutType.FIXED,
        rows: [
          [
            `Total Shared Funds Received (${summary.linkedBreakdowns.length} breakdown(s)):`,
            formatNaira(summary.cumulativeFundsReceived),
            '0F172A',
          ],
          [
            `Combined Linked Expenditure (${summary.linkedRetirements.length} retirement(s)):`,
            formatNaira(summary.cumulativeCombinedLinkedExpenditure),
            '0F172A',
          ],
          [
            'Difference (Balance):',
            formatSignedNaira(summary.cumulativeDifferenceBalance),
            summary.cumulativeDifferenceBalance < 0 ? 'B91C1C' : '047857',
          ],
        ].map(([label, val, color], idx) =>
          new TableRow({
            cantSplit: true,
            children: [
              new TableCell({
                width: { size: 7218, type: WidthType.DXA },
                shading: { fill: idx === 2 ? 'F1F5F9' : 'F8FAFC', type: ShadingType.CLEAR, color: 'auto' },
                borders: gridBorder,
                margins: { top: 80, bottom: 80, left: 120, right: 90 },
                children: [new Paragraph({ children: [new TextRun({ text: label, font, size: 16, bold: true, color: '334155' })] })],
              }),
              new TableCell({
                width: { size: 3100, type: WidthType.DXA },
                shading: { fill: idx === 2 ? 'F1F5F9' : 'F8FAFC', type: ShadingType.CLEAR, color: 'auto' },
                borders: gridBorder,
                margins: { top: 80, bottom: 80, left: 90, right: 120 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    children: [new TextRun({ text: val, font, size: idx === 2 ? 19 : 16, bold: true, color })],
                  }),
                ],
              }),
            ],
          })
        ),
      })
    );
  }

  const doc = new Document({
    creator: companyName,
    title: `${breakdown.code} - ${breakdown.name}`,
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 794, bottom: 850, left: 794, right: 794, header: 454, footer: 454 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({ text: `myRet | Funds Received Breakdown | ${breakdown.code}   —   Page `, font, size: 14, color: '94A3B8' }),
                  new TextRun({ font, size: 14, color: '94A3B8', children: [PageNumber.CURRENT] }),
                  new TextRun({ text: ' of ', font, size: 14, color: '94A3B8' }),
                  new TextRun({ font, size: 14, color: '94A3B8', children: [PageNumber.TOTAL_PAGES] }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return Packer.toBlob(doc);
}

export async function exportFundingBreakdownDOCX(
  breakdown: FundingBreakdown,
  summary: FundingBalanceSummary
): Promise<string> {
  const blob = await generateFundingBreakdownDOCX(breakdown, summary);
  const fileName = buildSafeFundingFileName(breakdown, 'docx');
  downloadDocxBlob(blob, fileName);
  return fileName;
}
