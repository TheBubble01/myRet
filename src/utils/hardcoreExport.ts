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
  PageOrientation,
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
import { HardcoreColumn, HardcoreTable } from '../types';
import { formatNaira } from './currency';
import { loadPDFFonts } from './pdfFonts';
import { DEFAULT_COMPANY_HEADER_CONFIG, storage } from './storage';
import { decodeImageDataUrl } from './reportData';
import { downloadDocxBlob } from './docxGenerator';
import {
  calculateHardcoreTableTotals,
  formatHardcoreCellDisplay,
  getHardcoreFooterSpans,
  isHardcoreFinancialTotalColumn,
  normalizeHardcoreColumns,
} from './hardcoreCalculations';

// Reference specification palette (matches corrected Artisan export layout)
const SPEC_NAVY_HEX = '1B365D';
const SPEC_NAVY_RGB: [number, number, number] = [27, 54, 93];
const SPEC_ALT_ROW_HEX = 'F8FAFC';
const SPEC_ALT_ROW_RGB: [number, number, number] = [248, 250, 252];
const SPEC_SUBTOTAL_BG_HEX = 'F1F5F9';
const SPEC_SUBTOTAL_BG_RGB: [number, number, number] = [241, 245, 249];
const SPEC_TOTAL_BG_HEX = 'E2E8F0';
const SPEC_TOTAL_BG_RGB: [number, number, number] = [226, 232, 240];
const SPEC_BORDER_HEX = 'CBD5E1';
const SPEC_BORDER_RGB: [number, number, number] = [203, 213, 225];

function shouldUseLandscape(columns: HardcoreColumn[]): boolean {
  // Automatically switch to landscape when S/N + configured columns exceed 6
  return columns.length > 5;
}

function getColumnWeight(col: HardcoreColumn): number {
  if (col.builtInRole === 'trips') return 1.0;
  if (col.builtInRole === 'rate') return 1.5;
  if (col.builtInRole === 'amount') return 1.65;
  switch (col.type) {
    case 'date':
      return 1.3;
    case 'number':
      return 1.0;
    case 'amount':
      return 1.5;
    case 'text':
    default:
      return 2.2;
  }
}

function buildSafeFileName(
  table: Pick<HardcoreTable, 'code' | 'name'>,
  extension: 'pdf' | 'docx'
): string {
  const safeCode = (table.code || 'HDC').trim().replace(/[\\/:*?"<>|]+/g, '_');
  const safeName = (table.name || 'HARDCORE')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[\\/:*?"<>|]+/g, '_');
  return `${safeCode}_${safeName}_HARDCORE.${extension}`;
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
    logoWidth: companyHeader.logoWidth && companyHeader.logoWidth > 0 ? companyHeader.logoWidth : 180,
    logoHeight: companyHeader.logoHeight && companyHeader.logoHeight > 0 ? companyHeader.logoHeight : 60,
  };
}

export async function generateHardcorePDF(table: HardcoreTable): Promise<jsPDF> {
  const header = getHeaderFields();
  const columns = normalizeHardcoreColumns(table.columns);
  const entries = table.entries || [];
  const totals = calculateHardcoreTableTotals({ ...table, columns });
  const isLandscape = shouldUseLandscape(columns);

  const doc = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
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
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  let currentY = 15;

  // --- Company Header Banner with Logo ---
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
  const textMaxW = pageWidth - textStartX - 52;

  doc.setFontSize(7.5);
  const addressLines: string[] = header.address
    ? doc.splitTextToSize(header.address, textMaxW)
    : [];
  const contactLines: string[] = header.contactLine
    ? doc.splitTextToSize(header.contactLine, textMaxW)
    : [];
  const detailHeight = (addressLines.length + contactLines.length) * 3.4;
  const bannerHeight = Math.max(24, 15.5 + detailHeight + (detailHeight > 0 ? 3 : 0));

  doc.setFillColor(...SPEC_NAVY_RGB);
  doc.rect(marginX, currentY, pageWidth - marginX * 2, bannerHeight, 'F');

  if (header.hasLogo && header.companyHeader.logoDataUrl) {
    try {
      const format =
        header.companyHeader.logoDataUrl.startsWith('data:image/jpeg') ||
        header.companyHeader.logoDataUrl.startsWith('data:image/jpg')
          ? 'JPEG'
          : 'PNG';
      const logoY = currentY + (bannerHeight - drawLogoH) / 2;
      doc.addImage(header.companyHeader.logoDataUrl, format, marginX + 4, logoY, drawLogoW, drawLogoH);
    } catch {
      // Gracefully skip invalid logo data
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
  doc.text('HARDCORE', textStartX, ty);
  ty += 4;

  doc.setTextColor(226, 232, 240);
  doc.setFont(fontName, 'normal');
  doc.setFontSize(7.5);
  if (addressLines.length > 0) {
    doc.text(addressLines, textStartX, ty);
    ty += addressLines.length * 3.4;
  }
  if (contactLines.length > 0) {
    doc.text(contactLines, textStartX, ty);
  }

  // Right code badge
  doc.setFillColor(245, 158, 11);
  doc.roundedRect(pageWidth - marginX - 42, currentY + (bannerHeight - 12) / 2, 38, 12, 2, 2, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont(fontName, 'bold');
  doc.setFontSize(8.5);
  doc.text(table.code, pageWidth - marginX - 23, currentY + bannerHeight / 2 + 1.5, {
    align: 'center',
  });

  currentY += bannerHeight + 6;

  // --- Metadata Card ---
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(...SPEC_BORDER_RGB);
  doc.roundedRect(marginX, currentY, pageWidth - marginX * 2, 18, 2, 2, 'FD');

  doc.setFontSize(7.5);
  doc.setFont(fontName, 'bold');
  doc.setTextColor(71, 85, 105);
  doc.text('TABLE NAME:', marginX + 4, currentY + 6.5);
  doc.text('SITE:', marginX + 4, currentY + 13);
  doc.text('PREPARED BY:', pageWidth / 2 + 4, currentY + 6.5);
  doc.text('DATE GENERATED:', pageWidth / 2 + 4, currentY + 13);

  doc.setFont(fontName, 'normal');
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(8.5);
  doc.text(table.name || 'HARDCORE', marginX + 30, currentY + 6.5);
  doc.text(table.siteName || '—', marginX + 30, currentY + 13);
  doc.text(table.ownerName || 'User', pageWidth / 2 + 36, currentY + 6.5);
  doc.text(new Date().toLocaleDateString('en-GB'), pageWidth / 2 + 36, currentY + 13);

  currentY += 24;

  // --- Dynamic Configured Table ---
  const usableW = pageWidth - marginX * 2;
  const snW = 12;
  const remainingW = usableW - snW;
  const totalWeight = columns.reduce((s, c) => s + getColumnWeight(c), 0) || 1;

  const columnStyles: Record<number, any> = {
    0: { cellWidth: snW, halign: 'center' },
  };
  columns.forEach((col, i) => {
    const colW = Math.max(16, (remainingW * getColumnWeight(col)) / totalWeight);
    columnStyles[i + 1] = {
      cellWidth: colW,
      halign:
        col.type === 'amount' || col.type === 'number'
          ? 'right'
          : col.type === 'date'
            ? 'center'
            : 'left',
    };
  });

  const headRow = ['S/N', ...columns.map((c) => c.label)];
  const bodyRows: any[] =
    entries.length > 0
      ? entries.map((entry, idx) => [
          String(idx + 1),
          ...columns.map((col) => formatHardcoreCellDisplay(entry, col)),
        ])
      : [['—', ...columns.map((_, i) => (i === 0 ? 'No entries recorded' : '—'))]];

  const amountMap = new Map(totals.amountColumnTotals.map((t) => [t.columnId, t.total]));
  const { subtotalsLabelColSpan, subtotalsStartColumnIndex, totalLabelColSpan } =
    getHardcoreFooterSpans(columns);

  if (totals.hasMultipleAmountColumns) {
    const subtotalsRow: any[] = [
      {
        content: 'Subtotals',
        colSpan: subtotalsLabelColSpan,
        styles: {
          fillColor: SPEC_SUBTOTAL_BG_RGB,
          font: fontName,
          fontStyle: 'bold' as const,
          halign: 'right' as const,
          textColor: [30, 41, 59] as [number, number, number],
        },
      },
      ...columns.slice(subtotalsStartColumnIndex).map((col) => {
        const isTotalCol = isHardcoreFinancialTotalColumn(col);
        return {
          content: isTotalCol ? formatNaira(amountMap.get(col.id) || 0) : '',
          styles: {
            fillColor: SPEC_SUBTOTAL_BG_RGB,
            font: fontName,
            fontStyle: 'bold' as const,
            halign: (isTotalCol ? 'right' : 'left') as 'right' | 'left',
            textColor: [15, 23, 42] as [number, number, number],
          },
        };
      }),
    ];
    bodyRows.push(subtotalsRow);
  }

  bodyRows.push([
    {
      content: 'TOTAL',
      colSpan: totalLabelColSpan,
      styles: {
        fillColor: SPEC_TOTAL_BG_RGB,
        font: fontName,
        fontStyle: 'bold' as const,
        halign: 'right' as const,
        textColor: [15, 23, 42] as [number, number, number],
      },
    },
    {
      content: formatNaira(totals.overallTotal),
      styles: {
        fillColor: SPEC_TOTAL_BG_RGB,
        font: fontName,
        fontStyle: 'bold' as const,
        halign: 'right' as const,
        textColor: [15, 23, 42] as [number, number, number],
      },
    },
  ]);

  const tableFontSize = columns.length > 7 ? 7 : columns.length > 5 ? 7.5 : 8.5;

  autoTable(doc, {
    startY: currentY,
    margin: { left: marginX, right: marginX, top: 15, bottom: 20 },
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    head: [headRow],
    body: bodyRows,
    theme: 'grid',
    styles: {
      font: fontName,
      fontSize: tableFontSize,
      cellPadding: columns.length > 7 ? 2 : 2.6,
      textColor: [30, 41, 59],
      lineColor: SPEC_BORDER_RGB,
      lineWidth: 0.15,
      overflow: 'linebreak',
    },
    headStyles: {
      font: fontName,
      fillColor: SPEC_NAVY_RGB,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: tableFontSize,
      halign: 'center',
    },
    alternateRowStyles: {
      fillColor: SPEC_ALT_ROW_RGB,
    },
    bodyStyles: {
      fillColor: [255, 255, 255],
    },
    columnStyles,
  });

  // Footer on every page
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...SPEC_BORDER_RGB);
    doc.setLineWidth(0.2);
    doc.line(marginX, pageHeight - 12, pageWidth - marginX, pageHeight - 12);
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.setFont(fontName, 'normal');
    doc.text(
      `${header.companyName} | HARDCORE: ${table.name}${table.siteName ? ` | ${table.siteName}` : ''} | ${table.code}`,
      marginX,
      pageHeight - 7
    );
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - marginX, pageHeight - 7, {
      align: 'right',
    });
  }

  return doc;
}

export async function exportHardcorePDF(table: HardcoreTable): Promise<string> {
  const doc = await generateHardcorePDF(table);
  const fileName = buildSafeFileName(table, 'pdf');
  doc.save(fileName);
  return fileName;
}

export async function generateHardcoreDOCX(table: HardcoreTable): Promise<Blob> {
  const header = getHeaderFields();
  const columns = normalizeHardcoreColumns(table.columns);
  const entries = table.entries || [];
  const totals = calculateHardcoreTableTotals({ ...table, columns });
  const isLandscape = shouldUseLandscape(columns);

  const pageWidthTwips = isLandscape ? 16838 : 11906;
  const pageHeightTwips = isLandscape ? 11906 : 16838;
  const marginTwips = 794; // 14mm
  const contentW = pageWidthTwips - marginTwips * 2;
  const font = { ascii: 'Calibri', hAnsi: 'Calibri', cs: 'Calibri', eastAsia: 'Calibri' };
  const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const gridBorders = {
    top: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
    left: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
    right: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
  };

  const decodedLogo =
    header.hasLogo && header.companyHeader.logoDataUrl
      ? decodeImageDataUrl(header.companyHeader.logoDataUrl)
      : null;

  let logoParagraph: Paragraph | null = null;
  if (decodedLogo) {
    const scale = Math.min(90 / header.logoWidth, 54 / header.logoHeight);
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

  const badgeColW = 2200;
  const logoColW = logoParagraph ? 1550 : 0;
  const mainColW = contentW - badgeColW - logoColW;

  const bannerCells: TableCell[] = [];
  if (logoParagraph) {
    bannerCells.push(
      new TableCell({
        width: { size: logoColW, type: WidthType.DXA },
        verticalAlign: VerticalAlign.CENTER,
        shading: { fill: SPEC_NAVY_HEX, type: ShadingType.CLEAR, color: 'auto' },
        borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
        margins: { top: 120, bottom: 120, left: 140, right: 60 },
        children: [logoParagraph],
      })
    );
  }

  const headerLines: Paragraph[] = [
    new Paragraph({
      spacing: { after: 30 },
      children: [new TextRun({ text: header.companyName, font, size: 26, bold: true, color: 'FFFFFF' })],
    }),
    new Paragraph({
      spacing: { after: 25 },
      children: [new TextRun({ text: 'HARDCORE', font, size: 19, bold: true, color: 'F59E0B' })],
    }),
  ];
  if (header.address) {
    headerLines.push(
      new Paragraph({
        spacing: { after: 15 },
        children: [new TextRun({ text: header.address, font, size: 15, color: 'E2E8F0' })],
      })
    );
  }
  if (header.contactLine) {
    headerLines.push(
      new Paragraph({
        children: [new TextRun({ text: header.contactLine, font, size: 15, color: 'E2E8F0' })],
      })
    );
  }

  bannerCells.push(
    new TableCell({
      width: { size: mainColW, type: WidthType.DXA },
      verticalAlign: VerticalAlign.CENTER,
      shading: { fill: SPEC_NAVY_HEX, type: ShadingType.CLEAR, color: 'auto' },
      borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
      margins: { top: 140, bottom: 140, left: logoParagraph ? 80 : 180, right: 120 },
      children: headerLines,
    }),
    new TableCell({
      width: { size: badgeColW, type: WidthType.DXA },
      verticalAlign: VerticalAlign.CENTER,
      shading: { fill: SPEC_NAVY_HEX, type: ShadingType.CLEAR, color: 'auto' },
      borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
      margins: { top: 120, bottom: 120, left: 80, right: 160 },
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          shading: { fill: 'F59E0B', type: ShadingType.CLEAR, color: 'auto' },
          spacing: { before: 70, after: 70 },
          children: [new TextRun({ text: table.code, font, size: 17, bold: true, color: '0F172A' })],
        }),
      ],
    })
  );

  const bannerTable = new Table({
    width: { size: contentW, type: WidthType.DXA },
    columnWidths: logoParagraph ? [logoColW, mainColW, badgeColW] : [mainColW, badgeColW],
    layout: TableLayoutType.FIXED,
    borders: {
      top: { style: BorderStyle.SINGLE, size: 6, color: SPEC_NAVY_HEX },
      bottom: { style: BorderStyle.SINGLE, size: 12, color: 'F59E0B' },
      left: { style: BorderStyle.SINGLE, size: 6, color: SPEC_NAVY_HEX },
      right: { style: BorderStyle.SINGLE, size: 6, color: SPEC_NAVY_HEX },
      insideHorizontal: noBorder,
      insideVertical: noBorder,
    },
    rows: [new TableRow({ cantSplit: true, children: bannerCells })],
  });

  const metaHalf = Math.floor(contentW / 2);
  const metaTable = new Table({
    width: { size: contentW, type: WidthType.DXA },
    columnWidths: [metaHalf, contentW - metaHalf],
    layout: TableLayoutType.FIXED,
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: metaHalf, type: WidthType.DXA },
            shading: { fill: SPEC_ALT_ROW_HEX, type: ShadingType.CLEAR, color: 'auto' },
            borders: gridBorders,
            margins: { top: 80, bottom: 80, left: 120, right: 100 },
            children: [
              new Paragraph({
                spacing: { after: 30 },
                children: [
                  new TextRun({ text: 'TABLE NAME: ', font, size: 16, bold: true, color: '475569' }),
                  new TextRun({ text: table.name || 'HARDCORE', font, size: 17, bold: true, color: '0F172A' }),
                ],
              }),
              new Paragraph({
                children: [
                  new TextRun({ text: 'SITE: ', font, size: 16, bold: true, color: '475569' }),
                  new TextRun({ text: table.siteName || '—', font, size: 16, color: '0F172A' }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: contentW - metaHalf, type: WidthType.DXA },
            shading: { fill: SPEC_ALT_ROW_HEX, type: ShadingType.CLEAR, color: 'auto' },
            borders: gridBorders,
            margins: { top: 80, bottom: 80, left: 120, right: 100 },
            children: [
              new Paragraph({
                spacing: { after: 30 },
                children: [
                  new TextRun({ text: 'PREPARED BY: ', font, size: 16, bold: true, color: '475569' }),
                  new TextRun({ text: table.ownerName || 'User', font, size: 16, color: '0F172A' }),
                ],
              }),
              new Paragraph({
                children: [
                  new TextRun({ text: 'DATE GENERATED: ', font, size: 16, bold: true, color: '475569' }),
                  new TextRun({ text: new Date().toLocaleDateString('en-GB'), font, size: 16, color: '0F172A' }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  // Dynamic Column Widths in Twips
  const snW = 700;
  const remainingTwips = contentW - snW;
  const totalWeight = columns.reduce((s, c) => s + getColumnWeight(c), 0) || 1;
  const dynamicWidths = columns.map((c) =>
    Math.floor((remainingTwips * getColumnWeight(c)) / totalWeight)
  );
  const usedDynamic = dynamicWidths.reduce((s, w) => s + w, 0);
  if (dynamicWidths.length > 0) {
    dynamicWidths[dynamicWidths.length - 1] += remainingTwips - usedDynamic;
  }
  const colWidths = [snW, ...dynamicWidths];
  const cellFontSize = columns.length > 7 ? 14 : 16;

  const amountMap = new Map(totals.amountColumnTotals.map((t) => [t.columnId, t.total]));
  const { subtotalsLabelColSpan, subtotalsStartColumnIndex, totalLabelColSpan } =
    getHardcoreFooterSpans(columns);

  const subtotalsLabelWidth = colWidths
    .slice(0, subtotalsLabelColSpan)
    .reduce((s, w) => s + w, 0);
  const totalLabelWidth = colWidths
    .slice(0, totalLabelColSpan)
    .reduce((s, w) => s + w, 0);
  const totalValueWidth = colWidths.slice(totalLabelColSpan).reduce((s, w) => s + w, 0);

  const dataRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: ['S/N', ...columns.map((c) => c.label)].map((label, idx) => {
        const colType = idx > 0 ? columns[idx - 1].type : 'text';
        const align =
          idx === 0 || colType === 'date'
            ? AlignmentType.CENTER
            : colType === 'amount' || colType === 'number'
              ? AlignmentType.RIGHT
              : AlignmentType.LEFT;
        return new TableCell({
          width: { size: colWidths[idx], type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: { fill: SPEC_NAVY_HEX, type: ShadingType.CLEAR, color: 'auto' },
          borders: gridBorders,
          margins: { top: 85, bottom: 85, left: 75, right: 75 },
          children: [
            new Paragraph({
              alignment: align,
              children: [new TextRun({ text: label, font, size: cellFontSize, bold: true, color: 'FFFFFF' })],
            }),
          ],
        });
      }),
    }),
    ...(entries.length > 0
      ? entries.map((entry, rowIdx) => {
          const fill = rowIdx % 2 === 1 ? SPEC_ALT_ROW_HEX : 'FFFFFF';
          return new TableRow({
            cantSplit: true,
            children: [
              new TableCell({
                width: { size: colWidths[0], type: WidthType.DXA },
                verticalAlign: VerticalAlign.CENTER,
                shading: { fill, type: ShadingType.CLEAR, color: 'auto' },
                borders: gridBorders,
                margins: { top: 70, bottom: 70, left: 70, right: 70 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [new TextRun({ text: String(rowIdx + 1), font, size: cellFontSize, color: '1E293B' })],
                  }),
                ],
              }),
              ...columns.map((col, colIdx) => {
                const align =
                  col.type === 'amount' || col.type === 'number'
                    ? AlignmentType.RIGHT
                    : col.type === 'date'
                      ? AlignmentType.CENTER
                      : AlignmentType.LEFT;
                return new TableCell({
                  width: { size: colWidths[colIdx + 1], type: WidthType.DXA },
                  verticalAlign: VerticalAlign.CENTER,
                  shading: { fill, type: ShadingType.CLEAR, color: 'auto' },
                  borders: gridBorders,
                  margins: { top: 70, bottom: 70, left: 75, right: 75 },
                  children: [
                    new Paragraph({
                      alignment: align,
                      children: [
                        new TextRun({
                          text: formatHardcoreCellDisplay(entry, col),
                          font,
                          size: cellFontSize,
                          bold: isHardcoreFinancialTotalColumn(col),
                          color: '1E293B',
                        }),
                      ],
                    }),
                  ],
                });
              }),
            ],
          });
        })
      : [
          new TableRow({
            cantSplit: true,
            children: ['—', ...columns.map((_, i) => (i === 0 ? 'No entries recorded' : '—'))].map(
              (val, idx) =>
                new TableCell({
                  width: { size: colWidths[idx], type: WidthType.DXA },
                  shading: { fill: 'FFFFFF', type: ShadingType.CLEAR, color: 'auto' },
                  borders: gridBorders,
                  margins: { top: 75, bottom: 75, left: 75, right: 75 },
                  children: [
                    new Paragraph({
                      alignment: idx === 0 ? AlignmentType.CENTER : AlignmentType.LEFT,
                      children: [new TextRun({ text: val, font, size: cellFontSize, color: '64748B' })],
                    }),
                  ],
                })
            ),
          }),
        ]),
    ...(totals.hasMultipleAmountColumns
      ? [
          new TableRow({
            cantSplit: true,
            children: [
              new TableCell({
                columnSpan: subtotalsLabelColSpan,
                width: { size: subtotalsLabelWidth, type: WidthType.DXA },
                verticalAlign: VerticalAlign.CENTER,
                shading: { fill: SPEC_SUBTOTAL_BG_HEX, type: ShadingType.CLEAR, color: 'auto' },
                borders: gridBorders,
                margins: { top: 80, bottom: 80, left: 75, right: 85 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    children: [new TextRun({ text: 'Subtotals', font, size: cellFontSize, bold: true, color: '1E293B' })],
                  }),
                ],
              }),
              ...columns.slice(subtotalsStartColumnIndex).map((col, offset) => {
                const actualIdx = subtotalsStartColumnIndex + offset;
                const isTotalCol = isHardcoreFinancialTotalColumn(col);
                return new TableCell({
                  width: { size: colWidths[actualIdx + 1], type: WidthType.DXA },
                  verticalAlign: VerticalAlign.CENTER,
                  shading: { fill: SPEC_SUBTOTAL_BG_HEX, type: ShadingType.CLEAR, color: 'auto' },
                  borders: gridBorders,
                  margins: { top: 80, bottom: 80, left: 75, right: 75 },
                  children: [
                    new Paragraph({
                      alignment: isTotalCol ? AlignmentType.RIGHT : AlignmentType.LEFT,
                      children: [
                        new TextRun({
                          text: isTotalCol ? formatNaira(amountMap.get(col.id) || 0) : '',
                          font,
                          size: cellFontSize,
                          bold: true,
                          color: '0F172A',
                        }),
                      ],
                    }),
                  ],
                });
              }),
            ],
          }),
        ]
      : []),
    new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          columnSpan: totalLabelColSpan,
          width: { size: totalLabelWidth, type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: { fill: SPEC_TOTAL_BG_HEX, type: ShadingType.CLEAR, color: 'auto' },
          borders: {
            top: { style: BorderStyle.SINGLE, size: 8, color: '64748B' },
            bottom: { style: BorderStyle.SINGLE, size: 8, color: '64748B' },
            left: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
            right: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
          },
          margins: { top: 90, bottom: 90, left: 75, right: 85 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [new TextRun({ text: 'TOTAL', font, size: cellFontSize + 1, bold: true, color: '0F172A' })],
            }),
          ],
        }),
        new TableCell({
          width: { size: totalValueWidth, type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: { fill: SPEC_TOTAL_BG_HEX, type: ShadingType.CLEAR, color: 'auto' },
          borders: {
            top: { style: BorderStyle.SINGLE, size: 8, color: '64748B' },
            bottom: { style: BorderStyle.SINGLE, size: 8, color: '64748B' },
            left: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
            right: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
          },
          margins: { top: 90, bottom: 90, left: 75, right: 75 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({
                  text: formatNaira(totals.overallTotal),
                  font,
                  size: cellFontSize + 1,
                  bold: true,
                  color: '0F172A',
                }),
              ],
            }),
          ],
        }),
      ],
    }),
  ];

  const doc = new Document({
    creator: header.companyName,
    title: `${table.code} - ${table.name}`,
    sections: [
      {
        properties: {
          page: {
            size: {
              width: pageWidthTwips,
              height: pageHeightTwips,
              orientation: isLandscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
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
                    text: `${header.companyName} | HARDCORE: ${table.name}${table.siteName ? ` | ${table.siteName}` : ''} | ${table.code}   —   Page `,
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
        children: [
          bannerTable,
          new Paragraph({ spacing: { after: 140 }, children: [] }),
          metaTable,
          new Paragraph({ spacing: { after: 160 }, children: [] }),
          new Table({
            width: { size: contentW, type: WidthType.DXA },
            columnWidths: colWidths,
            layout: TableLayoutType.FIXED,
            rows: dataRows,
          }),
        ],
      },
    ],
  });

  return Packer.toBlob(doc);
}

export async function exportHardcoreDOCX(table: HardcoreTable): Promise<string> {
  const blob = await generateHardcoreDOCX(table);
  const fileName = buildSafeFileName(table, 'docx');
  downloadDocxBlob(blob, fileName);
  return fileName;
}
