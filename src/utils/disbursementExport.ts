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
import { DisbursementTable } from '../types';
import { formatNaira } from './currency';
import { loadPDFFonts } from './pdfFonts';
import { DEFAULT_COMPANY_HEADER_CONFIG, storage } from './storage';
import { decodeImageDataUrl, formatDisplayDate } from './reportData';
import { downloadDocxBlob } from './docxGenerator';
import {
  calculateDisbursementTotal,
  sortDisbursementEntries,
} from './disbursementCalculations';

// Reference specification palette for Stage 2 Disbursement exports
const SPEC_NAVY_HEX = '1B365D';
const SPEC_NAVY_RGB: [number, number, number] = [27, 54, 93];
const SPEC_ALT_ROW_HEX = 'F8FAFC';
const SPEC_ALT_ROW_RGB: [number, number, number] = [248, 250, 252];
const SPEC_TOTAL_BG_HEX = 'E2E8F0';
const SPEC_TOTAL_BG_RGB: [number, number, number] = [226, 232, 240];
const SPEC_BORDER_HEX = 'CBD5E1';
const SPEC_BORDER_RGB: [number, number, number] = [203, 213, 225];

function buildSafeDisbursementFileName(
  table: Pick<DisbursementTable, 'code' | 'siteName'>,
  extension: 'pdf' | 'docx'
): string {
  const safeCode = (table.code || 'DSB').trim().replace(/[\\/:*?"<>|]+/g, '_');
  const safeSite = (table.siteName || 'Site')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[\\/:*?"<>|]+/g, '_');
  return `${safeCode}_${safeSite}_Disbursement.${extension}`;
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

export async function generateDisbursementPDF(table: DisbursementTable): Promise<jsPDF> {
  const header = getHeaderFields();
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
  const marginX = 14;
  let currentY = 16;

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
  const textMaxW = pageWidth - textStartX - 50;

  doc.setFont(fontName, 'normal');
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
      // Ignore malformed logo image gracefully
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
  doc.setFontSize(9);
  doc.text('DISBURSEMENT', textStartX, ty);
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

  // Right Code Badge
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
  doc.text('SITE:', marginX + 4, currentY + 6.5);
  doc.text('ENGINEER:', marginX + 4, currentY + 13);
  doc.text('RECORDED BY:', pageWidth / 2 + 4, currentY + 6.5);
  doc.text('DATE GENERATED:', pageWidth / 2 + 4, currentY + 13);

  doc.setFont(fontName, 'normal');
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(8.5);
  doc.text(table.siteName || '—', marginX + 26, currentY + 6.5);
  doc.text(table.engineerName || '—', marginX + 26, currentY + 13);
  doc.text(table.ownerName || 'Admin', pageWidth / 2 + 34, currentY + 6.5);
  doc.text(new Date().toLocaleDateString('en-GB'), pageWidth / 2 + 34, currentY + 13);

  currentY += 25;

  // --- Disbursement Table ---
  const sortedEntries = sortDisbursementEntries(table.entries);
  const totalDisbursed = calculateDisbursementTotal(sortedEntries);

  const bodyRows: any[] =
    sortedEntries.length > 0
      ? sortedEntries.map((entry, idx) => [
          String(idx + 1),
          entry.dateOfRetirement ? formatDisplayDate(entry.dateOfRetirement) : '—',
          formatDisplayDate(entry.dateOfTransfer),
          formatNaira(entry.amount),
          entry.comment || '—',
        ])
      : [['—', '—', '—', formatNaira(0), 'No disbursement transfers recorded']];

  bodyRows.push([
    { content: '', styles: { fillColor: SPEC_TOTAL_BG_RGB, font: fontName } },
    { content: '', styles: { fillColor: SPEC_TOTAL_BG_RGB, font: fontName } },
    {
      content: 'TOTAL',
      styles: {
        fillColor: SPEC_TOTAL_BG_RGB,
        font: fontName,
        fontStyle: 'bold',
        halign: 'right',
        textColor: [15, 23, 42],
      },
    },
    {
      content: formatNaira(totalDisbursed),
      styles: {
        fillColor: SPEC_TOTAL_BG_RGB,
        font: fontName,
        fontStyle: 'bold',
        halign: 'right',
        textColor: [15, 23, 42],
      },
    },
    { content: '', styles: { fillColor: SPEC_TOTAL_BG_RGB, font: fontName } },
  ]);

  autoTable(doc, {
    startY: currentY,
    margin: { left: marginX, right: marginX, top: 16, bottom: 20 },
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    head: [['S/N', 'Date of Retirement', 'Date of Transfer', 'Amount', 'Comment']],
    body: bodyRows,
    theme: 'grid',
    styles: {
      font: fontName,
      fontSize: 8.5,
      cellPadding: 3,
      textColor: [30, 41, 59],
      lineColor: SPEC_BORDER_RGB,
      lineWidth: 0.15,
    },
    headStyles: {
      font: fontName,
      fillColor: SPEC_NAVY_RGB,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
      halign: 'center',
    },
    alternateRowStyles: {
      fillColor: SPEC_ALT_ROW_RGB,
    },
    bodyStyles: {
      fillColor: [255, 255, 255],
    },
    columnStyles: {
      0: { cellWidth: 13, halign: 'center' },
      1: { cellWidth: 32, halign: 'center' },
      2: { cellWidth: 30, halign: 'center' },
      3: { cellWidth: 35, halign: 'right' },
      4: { cellWidth: 'auto', halign: 'left' },
    },
  });

  // Footer
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...SPEC_BORDER_RGB);
    doc.setLineWidth(0.2);
    doc.line(marginX, 285, pageWidth - marginX, 285);
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.setFont(fontName, 'normal');
    doc.text(
      `${header.companyName} | DISBURSEMENT | ${table.siteName} | ${table.code}`,
      marginX,
      290
    );
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - marginX, 290, { align: 'right' });
  }

  return doc;
}

export async function exportDisbursementPDF(table: DisbursementTable): Promise<string> {
  const doc = await generateDisbursementPDF(table);
  const fileName = buildSafeDisbursementFileName(table, 'pdf');
  doc.save(fileName);
  return fileName;
}

export async function generateDisbursementDOCX(table: DisbursementTable): Promise<Blob> {
  const header = getHeaderFields();
  const sortedEntries = sortDisbursementEntries(table.entries);
  const totalDisbursed = calculateDisbursementTotal(sortedEntries);

  const contentW = 10318; // A4 width minus 14mm margins left & right
  const font = { ascii: 'Calibri', hAnsi: 'Calibri', cs: 'Calibri', eastAsia: 'Calibri' };
  const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const gridBorders = {
    top: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
    left: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
    right: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
  };

  // Optional Logo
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
      children: [new TextRun({ text: 'DISBURSEMENT', font, size: 19, bold: true, color: 'F59E0B' })],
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
    })
  );

  bannerCells.push(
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

  // Metadata summary table
  const metaTable = new Table({
    width: { size: contentW, type: WidthType.DXA },
    columnWidths: [5159, 5159],
    layout: TableLayoutType.FIXED,
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 5159, type: WidthType.DXA },
            shading: { fill: SPEC_ALT_ROW_HEX, type: ShadingType.CLEAR, color: 'auto' },
            borders: gridBorders,
            margins: { top: 80, bottom: 80, left: 120, right: 100 },
            children: [
              new Paragraph({
                spacing: { after: 30 },
                children: [
                  new TextRun({ text: 'SITE: ', font, size: 16, bold: true, color: '475569' }),
                  new TextRun({ text: table.siteName || '—', font, size: 17, bold: true, color: '0F172A' }),
                ],
              }),
              new Paragraph({
                children: [
                  new TextRun({ text: 'ENGINEER: ', font, size: 16, bold: true, color: '475569' }),
                  new TextRun({ text: table.engineerName || '—', font, size: 16, color: '0F172A' }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: 5159, type: WidthType.DXA },
            shading: { fill: SPEC_ALT_ROW_HEX, type: ShadingType.CLEAR, color: 'auto' },
            borders: gridBorders,
            margins: { top: 80, bottom: 80, left: 120, right: 100 },
            children: [
              new Paragraph({
                spacing: { after: 30 },
                children: [
                  new TextRun({ text: 'RECORDED BY: ', font, size: 16, bold: true, color: '475569' }),
                  new TextRun({ text: table.ownerName || 'Admin', font, size: 16, color: '0F172A' }),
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

  // Main Disbursement Table: S/N | Date of Retirement | Date of Transfer | Amount | Comment
  const colWidths = [760, 1900, 1850, 2100, 3708];
  const headers = ['S/N', 'Date of Retirement', 'Date of Transfer', 'Amount', 'Comment'];

  const dataRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: headers.map((text, idx) =>
        new TableCell({
          width: { size: colWidths[idx], type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: { fill: SPEC_NAVY_HEX, type: ShadingType.CLEAR, color: 'auto' },
          borders: gridBorders,
          margins: { top: 90, bottom: 90, left: 80, right: 80 },
          children: [
            new Paragraph({
              alignment: idx === 3 ? AlignmentType.RIGHT : idx === 4 ? AlignmentType.LEFT : AlignmentType.CENTER,
              children: [new TextRun({ text, font, size: 16, bold: true, color: 'FFFFFF' })],
            }),
          ],
        })
      ),
    }),
    ...(sortedEntries.length > 0
      ? sortedEntries.map((entry, rowIdx) => {
          const fill = rowIdx % 2 === 1 ? SPEC_ALT_ROW_HEX : 'FFFFFF';
          const vals = [
            String(rowIdx + 1),
            entry.dateOfRetirement ? formatDisplayDate(entry.dateOfRetirement) : '—',
            formatDisplayDate(entry.dateOfTransfer),
            formatNaira(entry.amount),
            entry.comment || '—',
          ];
          return new TableRow({
            cantSplit: true,
            children: vals.map((val, colIdx) =>
              new TableCell({
                width: { size: colWidths[colIdx], type: WidthType.DXA },
                verticalAlign: VerticalAlign.CENTER,
                shading: { fill, type: ShadingType.CLEAR, color: 'auto' },
                borders: gridBorders,
                margins: { top: 75, bottom: 75, left: 80, right: 80 },
                children: [
                  new Paragraph({
                    alignment:
                      colIdx === 3
                        ? AlignmentType.RIGHT
                        : colIdx === 4
                          ? AlignmentType.LEFT
                          : AlignmentType.CENTER,
                    children: [new TextRun({ text: val, font, size: 16, color: '1E293B' })],
                  }),
                ],
              })
            ),
          });
        })
      : [
          new TableRow({
            cantSplit: true,
            children: ['—', '—', '—', formatNaira(0), 'No disbursement transfers recorded'].map(
              (val, colIdx) =>
                new TableCell({
                  width: { size: colWidths[colIdx], type: WidthType.DXA },
                  shading: { fill: 'FFFFFF', type: ShadingType.CLEAR, color: 'auto' },
                  borders: gridBorders,
                  margins: { top: 80, bottom: 80, left: 80, right: 80 },
                  children: [
                    new Paragraph({
                      alignment: colIdx === 3 ? AlignmentType.RIGHT : AlignmentType.LEFT,
                      children: [new TextRun({ text: val, font, size: 16, color: '64748B' })],
                    }),
                  ],
                })
            ),
          }),
        ]),
    new TableRow({
      cantSplit: true,
      children: ['', '', 'TOTAL', formatNaira(totalDisbursed), ''].map((val, colIdx) =>
        new TableCell({
          width: { size: colWidths[colIdx], type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: { fill: SPEC_TOTAL_BG_HEX, type: ShadingType.CLEAR, color: 'auto' },
          borders: gridBorders,
          margins: { top: 90, bottom: 90, left: 80, right: 80 },
          children: [
            new Paragraph({
              alignment: colIdx === 2 || colIdx === 3 ? AlignmentType.RIGHT : AlignmentType.LEFT,
              children: [
                new TextRun({
                  text: val,
                  font,
                  size: 17,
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

  const doc = new Document({
    creator: header.companyName,
    title: `${table.code} - ${table.siteName} Disbursement`,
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
                  new TextRun({
                    text: `${header.companyName} | DISBURSEMENT | ${table.siteName} | ${table.code}   —   Page `,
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

export async function exportDisbursementDOCX(table: DisbursementTable): Promise<string> {
  const blob = await generateDisbursementDOCX(table);
  const fileName = buildSafeDisbursementFileName(table, 'docx');
  downloadDocxBlob(blob, fileName);
  return fileName;
}
