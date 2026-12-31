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
  VerticalMergeType,
  WidthType,
} from 'docx';
import { OverallSitesRetirementTable, OverallSitesSiteEntry } from '../types';
import { formatNaira } from './currency';
import { loadPDFFonts } from './pdfFonts';
import { DEFAULT_COMPANY_HEADER_CONFIG, storage } from './storage';
import { decodeImageDataUrl } from './reportData';
import { downloadDocxBlob } from './docxGenerator';
import {
  OVERALL_SITES_HEADER_HEX,
  OVERALL_SITES_TOTAL_BG_HEX,
  calculateOverallSiteTotal,
  calculateOverallSitesRetirementSummary,
  getOverallSiteGroupShadeHex,
} from './overallSitesCalculations';

const SPEC_NAVY_RGB: [number, number, number] = [27, 54, 93];
const SPEC_TOTAL_BG_RGB: [number, number, number] = [226, 232, 240];
const SPEC_BORDER_HEX = 'CBD5E1';
const SPEC_BORDER_RGB: [number, number, number] = [148, 163, 184];

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

function buildSafeFileName(
  table: Pick<OverallSitesRetirementTable, 'code' | 'name'>,
  extension: 'pdf' | 'docx'
): string {
  const safeCode = (table.code || 'OSR').trim().replace(/[\\/:*?"<>|]+/g, '_');
  const safeName = (table.name || 'Overall_Sites_Retirement')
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
    logoWidth: companyHeader.logoWidth && companyHeader.logoWidth > 0 ? companyHeader.logoWidth : 180,
    logoHeight: companyHeader.logoHeight && companyHeader.logoHeight > 0 ? companyHeader.logoHeight : 60,
  };
}

/**
 * Generates an Overall Sites Retirement PDF matching the Word specification:
 * - Landscape A4 so 14pt bold headers and 12pt body text breathe cleanly
 * - Navy header (#1B365D)
 * - Alternating site-group shading (#FDEADA / #DBEEF3) by site, NOT by row
 * - Vertically merged S/N, Sites, and Total cells per site group
 * - Keeps site groups together where practical; splits oversized single sites
 *   cleanly with "(cont.)" site identity and prints each site total EXACTLY once
 * - Merged TOTAL row inside main table (#E2E8F0) with no redundant summary table
 */
export async function generateOverallSitesRetirementPDF(
  table: OverallSitesRetirementTable
): Promise<jsPDF> {
  const header = getHeaderFields();
  const summary = calculateOverallSitesRetirementSummary(table);
  const sites = table.sites || [];

  const doc = new jsPDF({
    orientation: 'landscape',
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
  const usableW = pageWidth - marginX * 2; // 269mm
  let currentY = 14;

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
  const textMaxW = pageWidth - textStartX - 54;

  doc.setFontSize(8);
  const addressLines: string[] = header.address
    ? doc.splitTextToSize(header.address, textMaxW)
    : [];
  const contactLines: string[] = header.contactLine
    ? doc.splitTextToSize(header.contactLine, textMaxW)
    : [];
  const detailHeight = (addressLines.length + contactLines.length) * 3.6;
  const bannerHeight = Math.max(24, 15.5 + detailHeight + (detailHeight > 0 ? 3 : 0));

  doc.setFillColor(...SPEC_NAVY_RGB);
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
      // Gracefully skip invalid logo data
    }
  }

  let ty = currentY + 7.5;
  doc.setTextColor(255, 255, 255);
  doc.setFont(fontName, 'bold');
  doc.setFontSize(13.5);
  doc.text(header.companyName, textStartX, ty);
  ty += 5.2;

  doc.setTextColor(245, 158, 11);
  doc.setFont(fontName, 'bold');
  doc.setFontSize(10);
  doc.text('OVERALL SITES RETIREMENT', textStartX, ty);
  ty += 4;

  doc.setTextColor(226, 232, 240);
  doc.setFont(fontName, 'normal');
  doc.setFontSize(8);
  if (addressLines.length > 0) {
    doc.text(addressLines, textStartX, ty);
    ty += addressLines.length * 3.6;
  }
  if (contactLines.length > 0) {
    doc.text(contactLines, textStartX, ty);
  }

  // Right code badge
  doc.setFillColor(245, 158, 11);
  doc.roundedRect(
    pageWidth - marginX - 42,
    currentY + (bannerHeight - 12) / 2,
    38,
    12,
    2,
    2,
    'F'
  );
  doc.setTextColor(15, 23, 42);
  doc.setFont(fontName, 'bold');
  doc.setFontSize(8.5);
  doc.text(table.code, pageWidth - marginX - 23, currentY + bannerHeight / 2 + 1.5, {
    align: 'center',
  });

  currentY += bannerHeight + 5;

  // --- Metadata Card ---
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(...SPEC_BORDER_RGB);
  doc.roundedRect(marginX, currentY, usableW, 17, 2, 2, 'FD');

  doc.setFontSize(8);
  doc.setFont(fontName, 'bold');
  doc.setTextColor(71, 85, 105);
  doc.text('TABLE NAME:', marginX + 4, currentY + 6.5);
  doc.text('SITES COUNT:', marginX + 4, currentY + 12.8);
  doc.text('PREPARED BY:', pageWidth / 2 + 4, currentY + 6.5);
  doc.text('DATE GENERATED:', pageWidth / 2 + 4, currentY + 12.8);

  doc.setFont(fontName, 'normal');
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9);
  doc.text(table.name || 'Overall Sites Retirement', marginX + 32, currentY + 6.5);
  doc.text(`${summary.siteCount} site(s) · ${summary.categoryCount} category row(s)`, marginX + 32, currentY + 12.8);
  doc.text(table.ownerName || 'Admin', pageWidth / 2 + 38, currentY + 6.5);
  doc.text(new Date().toLocaleDateString('en-GB'), pageWidth / 2 + 38, currentY + 12.8);

  currentY += 22;

  // --- Column Widths (269mm usable on landscape A4) ---
  const colWidths = {
    sn: 18,
    sites: 58,
    categories: 93,
    subtotal: 50,
    total: 50,
  };

  const headRow = [
    [
      { content: 'S/N', styles: { halign: 'center' as const } },
      { content: 'Sites', styles: { halign: 'left' as const } },
      { content: 'Categories of Works', styles: { halign: 'left' as const } },
      { content: 'Sub-Total', styles: { halign: 'right' as const } },
      { content: 'Total', styles: { halign: 'right' as const } },
    ],
  ];

  // Build grouped rows. To keep site groups together cleanly on PDF pages and
  // prevent oversized single-site groups from clipping or repeating totals,
  // chunk any site with > MAX_ROWS_PER_CHUNK rows into continuation blocks.
  const MAX_ROWS_PER_CHUNK = 14;
  const headerBottomY = pageHeight - 19; // Bottom margin guard
  const rowHeightEst = 9.5;
  const headHeightEst = 11.5;

  const drawSingleTableBlock = (
    bodyRows: any[],
    includeHead: boolean,
    startY: number
  ): number => {
    autoTable(doc, {
      startY,
      margin: { left: marginX, right: marginX, top: 14, bottom: 19 },
      showHead: includeHead ? 'everyPage' : 'never',
      rowPageBreak: 'avoid',
      head: headRow,
      body: bodyRows,
      theme: 'grid',
      styles: {
        font: fontName,
        fontSize: 12,
        cellPadding: { top: 2.8, bottom: 2.8, left: 3.2, right: 3.2 },
        textColor: [15, 23, 42],
        lineColor: SPEC_BORDER_RGB,
        lineWidth: 0.25,
        overflow: 'linebreak',
        valign: 'middle',
      },
      headStyles: {
        font: fontName,
        fillColor: SPEC_NAVY_RGB,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 14,
        cellPadding: { top: 3.2, bottom: 3.2, left: 3.2, right: 3.2 },
      },
      columnStyles: {
        0: { cellWidth: colWidths.sn, halign: 'center' },
        1: { cellWidth: colWidths.sites, halign: 'left' },
        2: { cellWidth: colWidths.categories, halign: 'left' },
        3: { cellWidth: colWidths.subtotal, halign: 'right' },
        4: { cellWidth: colWidths.total, halign: 'right' },
      },
    });
    return (doc as any).lastAutoTable?.finalY || startY;
  };

  const buildSiteChunkBody = (
    site: OverallSitesSiteEntry,
    siteIndex: number,
    categoriesChunk: Array<{ name: string; subtotal: number }>,
    isContinuation: boolean,
    isFirstChunk: boolean
  ): any[] => {
    const shadeRgb = hexToRgb(getOverallSiteGroupShadeHex(siteIndex));
    const serialNumber = siteIndex + 1;
    const siteName = site.siteName || `Site ${serialNumber}`;
    const siteTotal = calculateOverallSiteTotal(site.categories);
    const span = categoriesChunk.length;

    return categoriesChunk.map((cat, idx) => {
      const catCell = {
        content: cat.name || 'Unnamed category',
        styles: {
          fillColor: shadeRgb,
          font: fontName,
          fontStyle: 'normal' as const,
          halign: 'left' as const,
          textColor: [30, 41, 59] as [number, number, number],
        },
      };
      const subCell = {
        content: formatNaira(cat.subtotal || 0),
        styles: {
          fillColor: shadeRgb,
          font: fontName,
          fontStyle: 'normal' as const,
          halign: 'right' as const,
          textColor: [30, 41, 59] as [number, number, number],
        },
      };

      if (idx === 0) {
        return [
          {
            content: isContinuation ? `${serialNumber}` : String(serialNumber),
            rowSpan: span,
            styles: {
              fillColor: shadeRgb,
              font: fontName,
              fontStyle: 'bold' as const,
              halign: 'center' as const,
              valign: 'middle' as const,
              textColor: [15, 23, 42] as [number, number, number],
            },
          },
          {
            content: isContinuation ? `${siteName} (cont.)` : siteName,
            rowSpan: span,
            styles: {
              fillColor: shadeRgb,
              font: fontName,
              fontStyle: 'bold' as const,
              halign: 'left' as const,
              valign: 'middle' as const,
              textColor: [15, 23, 42] as [number, number, number],
            },
          },
          catCell,
          subCell,
          {
            // Print each site total EXACTLY once (on the primary chunk only)
            content: isFirstChunk ? formatNaira(siteTotal) : '',
            rowSpan: span,
            styles: {
              fillColor: shadeRgb,
              font: fontName,
              fontStyle: 'bold' as const,
              halign: 'right' as const,
              valign: 'middle' as const,
              textColor: [15, 23, 42] as [number, number, number],
            },
          },
        ];
      }

      return [catCell, subCell];
    });
  };

  if (sites.length === 0) {
    const emptyBody: any[] = [
      [
        {
          content: 'No sites or categories added yet.',
          colSpan: 5,
          styles: {
            fillColor: [255, 255, 255] as [number, number, number],
            font: fontName,
            fontStyle: 'normal' as const,
            halign: 'center' as const,
            textColor: [100, 116, 139] as [number, number, number],
          },
        },
      ],
      [
        {
          content: 'TOTAL',
          colSpan: 4,
          styles: {
            fillColor: SPEC_TOTAL_BG_RGB,
            font: fontName,
            fontStyle: 'bold' as const,
            fontSize: 13,
            halign: 'right' as const,
            textColor: [15, 23, 42] as [number, number, number],
            lineColor: [71, 85, 105] as [number, number, number],
            lineWidth: { top: 0.7, right: 0.25, bottom: 0.5, left: 0.25 },
          },
        },
        {
          content: formatNaira(0),
          styles: {
            fillColor: SPEC_TOTAL_BG_RGB,
            font: fontName,
            fontStyle: 'bold' as const,
            fontSize: 13,
            halign: 'right' as const,
            textColor: [15, 23, 42] as [number, number, number],
            lineColor: [71, 85, 105] as [number, number, number],
            lineWidth: { top: 0.7, right: 0.25, bottom: 0.5, left: 0.25 },
          },
        },
      ],
    ];
    drawSingleTableBlock(emptyBody, true, currentY);
  } else {
    let pageHasTableHeader = false;
    let firstBlock = true;

    for (let sIdx = 0; sIdx < sites.length; sIdx++) {
      const site = sites[sIdx];
      const categories =
        (site.categories || []).length > 0
          ? site.categories
          : [{ id: 'empty', name: 'No categories added yet', subtotal: 0, createdAt: '', updatedAt: '' }];

      for (let offset = 0; offset < categories.length; offset += MAX_ROWS_PER_CHUNK) {
        const chunk = categories.slice(offset, offset + MAX_ROWS_PER_CHUNK);
        const isFirstChunk = offset === 0;
        const isContinuation = offset > 0;
        const estimatedChunkH =
          (pageHasTableHeader ? 0 : headHeightEst) + chunk.length * rowHeightEst + 4;

        if (!firstBlock && currentY + estimatedChunkH > headerBottomY) {
          doc.addPage();
          currentY = 14;
          pageHasTableHeader = false;
        }

        const chunkRows = buildSiteChunkBody(site, sIdx, chunk, isContinuation, isFirstChunk);
        const isLastBlockOverall =
          sIdx === sites.length - 1 && offset + MAX_ROWS_PER_CHUNK >= categories.length;

        // Attach TOTAL row directly to the last block if it fits, so it stays joined seamlessly
        if (isLastBlockOverall && currentY + estimatedChunkH + 12 <= headerBottomY) {
          chunkRows.push([
            {
              content: 'TOTAL',
              colSpan: 4,
              styles: {
                fillColor: SPEC_TOTAL_BG_RGB,
                font: fontName,
                fontStyle: 'bold' as const,
                fontSize: 13.5,
                halign: 'right' as const,
                textColor: [15, 23, 42] as [number, number, number],
                lineColor: [71, 85, 105] as [number, number, number],
                lineWidth: { top: 0.7, right: 0.25, bottom: 0.6, left: 0.25 },
              },
            },
            {
              content: formatNaira(summary.overallTotal),
              styles: {
                fillColor: SPEC_TOTAL_BG_RGB,
                font: fontName,
                fontStyle: 'bold' as const,
                fontSize: 13.5,
                halign: 'right' as const,
                textColor: [15, 23, 42] as [number, number, number],
                lineColor: [71, 85, 105] as [number, number, number],
                lineWidth: { top: 0.7, right: 0.25, bottom: 0.6, left: 0.25 },
              },
            },
          ]);
          currentY = drawSingleTableBlock(chunkRows, !pageHasTableHeader, currentY);
          pageHasTableHeader = true;
          firstBlock = false;
        } else {
          currentY = drawSingleTableBlock(chunkRows, !pageHasTableHeader, currentY);
          pageHasTableHeader = true;
          firstBlock = false;

          if (isLastBlockOverall) {
            if (currentY + headHeightEst + 12 > headerBottomY) {
              doc.addPage();
              currentY = 14;
              pageHasTableHeader = false;
            }
            const totalOnlyRows: any[] = [
              [
                {
                  content: 'TOTAL',
                  colSpan: 4,
                  styles: {
                    fillColor: SPEC_TOTAL_BG_RGB,
                    font: fontName,
                    fontStyle: 'bold' as const,
                    fontSize: 13.5,
                    halign: 'right' as const,
                    textColor: [15, 23, 42] as [number, number, number],
                    lineColor: [71, 85, 105] as [number, number, number],
                    lineWidth: { top: 0.7, right: 0.25, bottom: 0.6, left: 0.25 },
                  },
                },
                {
                  content: formatNaira(summary.overallTotal),
                  styles: {
                    fillColor: SPEC_TOTAL_BG_RGB,
                    font: fontName,
                    fontStyle: 'bold' as const,
                    fontSize: 13.5,
                    halign: 'right' as const,
                    textColor: [15, 23, 42] as [number, number, number],
                    lineColor: [71, 85, 105] as [number, number, number],
                    lineWidth: { top: 0.7, right: 0.25, bottom: 0.6, left: 0.25 },
                  },
                },
              ],
            ];
            currentY = drawSingleTableBlock(totalOnlyRows, !pageHasTableHeader, currentY);
            pageHasTableHeader = true;
          }
        }
      }
    }
  }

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
      `${header.companyName} | OVERALL SITES RETIREMENT: ${table.name} | ${table.code}`,
      marginX,
      pageHeight - 7
    );
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - marginX, pageHeight - 7, {
      align: 'right',
    });
  }

  return doc;
}

export async function exportOverallSitesRetirementPDF(
  table: OverallSitesRetirementTable
): Promise<string> {
  const doc = await generateOverallSitesRetirementPDF(table);
  const fileName = buildSafeFileName(table, 'pdf');
  doc.save(fileName);
  return fileName;
}

/**
 * Generates an Overall Sites Retirement Word (.docx) document matching the specification:
 * - Landscape A4 for generous 14pt bold headers & 12pt body typography
 * - Native OOXML VerticalMergeType (RESTART / CONTINUE) for S/N, Sites, and Total
 * - Alternating site-group shading (#FDEADA / #DBEEF3) by site, NOT by row
 * - keepNext keeps site groups together across pages where practical
 * - Merged TOTAL row (#E2E8F0) inside main table; no redundant summary table
 */
export async function generateOverallSitesRetirementDOCX(
  table: OverallSitesRetirementTable
): Promise<Blob> {
  const header = getHeaderFields();
  const summary = calculateOverallSitesRetirementSummary(table);
  const sites = table.sites || [];

  const pageWidthTwips = 16838; // A4 landscape width
  const pageHeightTwips = 11906; // A4 landscape height
  const marginTwips = 794; // 14mm
  const contentW = pageWidthTwips - marginTwips * 2; // 15250 twips
  const font = { ascii: 'Calibri', hAnsi: 'Calibri', cs: 'Calibri', eastAsia: 'Calibri' };
  const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const gridBorders = {
    top: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
    left: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
    right: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
  };
  const groupTopBorder = { style: BorderStyle.SINGLE, size: 8, color: '64748B' };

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
        shading: { fill: OVERALL_SITES_HEADER_HEX, type: ShadingType.CLEAR, color: 'auto' },
        borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
        margins: { top: 120, bottom: 120, left: 140, right: 60 },
        children: [logoParagraph],
      })
    );
  }

  const headerLines: Paragraph[] = [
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
          text: 'OVERALL SITES RETIREMENT',
          font,
          size: 20,
          bold: true,
          color: 'F59E0B',
        }),
      ],
    }),
  ];
  if (header.address) {
    headerLines.push(
      new Paragraph({
        spacing: { after: 15 },
        children: [new TextRun({ text: header.address, font, size: 16, color: 'E2E8F0' })],
      })
    );
  }
  if (header.contactLine) {
    headerLines.push(
      new Paragraph({
        children: [new TextRun({ text: header.contactLine, font, size: 16, color: 'E2E8F0' })],
      })
    );
  }

  bannerCells.push(
    new TableCell({
      width: { size: mainColW, type: WidthType.DXA },
      verticalAlign: VerticalAlign.CENTER,
      shading: { fill: OVERALL_SITES_HEADER_HEX, type: ShadingType.CLEAR, color: 'auto' },
      borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
      margins: { top: 140, bottom: 140, left: logoParagraph ? 80 : 180, right: 120 },
      children: headerLines,
    }),
    new TableCell({
      width: { size: badgeColW, type: WidthType.DXA },
      verticalAlign: VerticalAlign.CENTER,
      shading: { fill: OVERALL_SITES_HEADER_HEX, type: ShadingType.CLEAR, color: 'auto' },
      borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
      margins: { top: 120, bottom: 120, left: 80, right: 160 },
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          shading: { fill: 'F59E0B', type: ShadingType.CLEAR, color: 'auto' },
          spacing: { before: 70, after: 70 },
          children: [new TextRun({ text: table.code, font, size: 18, bold: true, color: '0F172A' })],
        }),
      ],
    })
  );

  const bannerTable = new Table({
    width: { size: contentW, type: WidthType.DXA },
    columnWidths: logoParagraph ? [logoColW, mainColW, badgeColW] : [mainColW, badgeColW],
    layout: TableLayoutType.FIXED,
    borders: {
      top: { style: BorderStyle.SINGLE, size: 6, color: OVERALL_SITES_HEADER_HEX },
      bottom: { style: BorderStyle.SINGLE, size: 12, color: 'F59E0B' },
      left: { style: BorderStyle.SINGLE, size: 6, color: OVERALL_SITES_HEADER_HEX },
      right: { style: BorderStyle.SINGLE, size: 6, color: OVERALL_SITES_HEADER_HEX },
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
            shading: { fill: 'F8FAFC', type: ShadingType.CLEAR, color: 'auto' },
            borders: gridBorders,
            margins: { top: 80, bottom: 80, left: 120, right: 100 },
            children: [
              new Paragraph({
                spacing: { after: 30 },
                children: [
                  new TextRun({ text: 'TABLE NAME: ', font, size: 17, bold: true, color: '475569' }),
                  new TextRun({
                    text: table.name || 'Overall Sites Retirement',
                    font,
                    size: 18,
                    bold: true,
                    color: '0F172A',
                  }),
                ],
              }),
              new Paragraph({
                children: [
                  new TextRun({ text: 'SITES: ', font, size: 17, bold: true, color: '475569' }),
                  new TextRun({
                    text: `${summary.siteCount} site(s) · ${summary.categoryCount} category row(s)`,
                    font,
                    size: 17,
                    color: '0F172A',
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: contentW - metaHalf, type: WidthType.DXA },
            shading: { fill: 'F8FAFC', type: ShadingType.CLEAR, color: 'auto' },
            borders: gridBorders,
            margins: { top: 80, bottom: 80, left: 120, right: 100 },
            children: [
              new Paragraph({
                spacing: { after: 30 },
                children: [
                  new TextRun({ text: 'PREPARED BY: ', font, size: 17, bold: true, color: '475569' }),
                  new TextRun({ text: table.ownerName || 'Admin', font, size: 17, color: '0F172A' }),
                ],
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text: 'DATE GENERATED: ',
                    font,
                    size: 17,
                    bold: true,
                    color: '475569',
                  }),
                  new TextRun({
                    text: new Date().toLocaleDateString('en-GB'),
                    font,
                    size: 17,
                    color: '0F172A',
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  // 5 columns totaling 15250 twips: S/N | Sites | Categories of Works | Sub-Total | Total
  const colWidths = [1000, 3250, 5200, 2900, 2900];
  const mergedTotalLabelW = colWidths[0] + colWidths[1] + colWidths[2] + colWidths[3];

  const dataRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: [
        { label: 'S/N', align: AlignmentType.CENTER },
        { label: 'Sites', align: AlignmentType.LEFT },
        { label: 'Categories of Works', align: AlignmentType.LEFT },
        { label: 'Sub-Total', align: AlignmentType.RIGHT },
        { label: 'Total', align: AlignmentType.RIGHT },
      ].map(
        (col, idx) =>
          new TableCell({
            width: { size: colWidths[idx], type: WidthType.DXA },
            verticalAlign: VerticalAlign.CENTER,
            shading: { fill: OVERALL_SITES_HEADER_HEX, type: ShadingType.CLEAR, color: 'auto' },
            borders: gridBorders,
            margins: { top: 100, bottom: 100, left: 100, right: 100 },
            children: [
              new Paragraph({
                alignment: col.align,
                children: [
                  new TextRun({
                    text: col.label,
                    font,
                    size: 28, // 14pt bold header per specification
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

  if (sites.length === 0) {
    dataRows.push(
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            columnSpan: 5,
            width: { size: contentW, type: WidthType.DXA },
            shading: { fill: 'FFFFFF', type: ShadingType.CLEAR, color: 'auto' },
            borders: gridBorders,
            margins: { top: 120, bottom: 120, left: 100, right: 100 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: 'No sites or categories added yet.',
                    font,
                    size: 24, // 12pt body
                    italics: true,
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
    sites.forEach((site, sIdx) => {
      const shadeHex = getOverallSiteGroupShadeHex(sIdx);
      const serialNumber = sIdx + 1;
      const siteName = site.siteName || `Site ${serialNumber}`;
      const siteTotal = calculateOverallSiteTotal(site.categories);
      const categories =
        (site.categories || []).length > 0
          ? site.categories
          : [
              {
                id: 'empty',
                name: 'No categories added yet',
                subtotal: 0,
                createdAt: '',
                updatedAt: '',
              },
            ];

      // Keep small-to-medium site groups together on one page where practical
      const keepGroupTogether = categories.length <= 14;

      categories.forEach((cat, cIdx) => {
        const isFirst = cIdx === 0;
        const isLast = cIdx === categories.length - 1;
        const vMerge =
          categories.length > 1
            ? isFirst
              ? VerticalMergeType.RESTART
              : VerticalMergeType.CONTINUE
            : undefined;
        const topBorder = isFirst ? groupTopBorder : gridBorders.top;
        const rowBorders = { ...gridBorders, top: topBorder };

        dataRows.push(
          new TableRow({
            cantSplit: true,
            children: [
              // 1. S/N (merged vertically across site's category rows, bold)
              new TableCell({
                width: { size: colWidths[0], type: WidthType.DXA },
                verticalAlign: VerticalAlign.CENTER,
                verticalMerge: vMerge,
                shading: { fill: shadeHex, type: ShadingType.CLEAR, color: 'auto' },
                borders: rowBorders,
                margins: { top: 85, bottom: 85, left: 80, right: 80 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    keepNext: keepGroupTogether && !isLast,
                    children: isFirst
                      ? [
                          new TextRun({
                            text: String(serialNumber),
                            font,
                            size: 24, // 12pt
                            bold: true,
                            color: '0F172A',
                          }),
                        ]
                      : [],
                  }),
                ],
              }),
              // 2. Sites (merged vertically across site's category rows, bold)
              new TableCell({
                width: { size: colWidths[1], type: WidthType.DXA },
                verticalAlign: VerticalAlign.CENTER,
                verticalMerge: vMerge,
                shading: { fill: shadeHex, type: ShadingType.CLEAR, color: 'auto' },
                borders: rowBorders,
                margins: { top: 85, bottom: 85, left: 100, right: 100 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.LEFT,
                    keepNext: keepGroupTogether && !isLast,
                    children: isFirst
                      ? [
                          new TextRun({
                            text: siteName,
                            font,
                            size: 24, // 12pt
                            bold: true,
                            color: '0F172A',
                          }),
                        ]
                      : [],
                  }),
                ],
              }),
              // 3. Categories of Works (individual row, regular weight)
              new TableCell({
                width: { size: colWidths[2], type: WidthType.DXA },
                verticalAlign: VerticalAlign.CENTER,
                shading: { fill: shadeHex, type: ShadingType.CLEAR, color: 'auto' },
                borders: rowBorders,
                margins: { top: 85, bottom: 85, left: 100, right: 100 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.LEFT,
                    keepNext: keepGroupTogether && !isLast,
                    children: [
                      new TextRun({
                        text: cat.name || 'Unnamed category',
                        font,
                        size: 24, // 12pt
                        color: '1E293B',
                      }),
                    ],
                  }),
                ],
              }),
              // 4. Sub-Total (individual row, right-aligned)
              new TableCell({
                width: { size: colWidths[3], type: WidthType.DXA },
                verticalAlign: VerticalAlign.CENTER,
                shading: { fill: shadeHex, type: ShadingType.CLEAR, color: 'auto' },
                borders: rowBorders,
                margins: { top: 85, bottom: 85, left: 100, right: 100 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    keepNext: keepGroupTogether && !isLast,
                    children: [
                      new TextRun({
                        text: formatNaira(cat.subtotal || 0),
                        font,
                        size: 24, // 12pt
                        color: '1E293B',
                      }),
                    ],
                  }),
                ],
              }),
              // 5. Total (merged vertically across site's category rows, bold & right-aligned, counted once)
              new TableCell({
                width: { size: colWidths[4], type: WidthType.DXA },
                verticalAlign: VerticalAlign.CENTER,
                verticalMerge: vMerge,
                shading: { fill: shadeHex, type: ShadingType.CLEAR, color: 'auto' },
                borders: rowBorders,
                margins: { top: 85, bottom: 85, left: 100, right: 100 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    keepNext: keepGroupTogether && !isLast,
                    children: isFirst
                      ? [
                          new TextRun({
                            text: formatNaira(siteTotal),
                            font,
                            size: 24, // 12pt
                            bold: true,
                            color: '0F172A',
                          }),
                        ]
                      : [],
                  }),
                ],
              }),
            ],
          })
        );
      });
    });
  }

  // Overall TOTAL Row (merged first 4 columns + total in 5th column)
  dataRows.push(
    new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          columnSpan: 4,
          width: { size: mergedTotalLabelW, type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: { fill: OVERALL_SITES_TOTAL_BG_HEX, type: ShadingType.CLEAR, color: 'auto' },
          borders: {
            top: { style: BorderStyle.SINGLE, size: 12, color: '475569' },
            bottom: { style: BorderStyle.SINGLE, size: 10, color: '475569' },
            left: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
            right: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
          },
          margins: { top: 110, bottom: 110, left: 100, right: 110 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({
                  text: 'TOTAL',
                  font,
                  size: 28, // 14pt bold prominent total
                  bold: true,
                  color: '0F172A',
                }),
              ],
            }),
          ],
        }),
        new TableCell({
          width: { size: colWidths[4], type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: { fill: OVERALL_SITES_TOTAL_BG_HEX, type: ShadingType.CLEAR, color: 'auto' },
          borders: {
            top: { style: BorderStyle.SINGLE, size: 12, color: '475569' },
            bottom: { style: BorderStyle.SINGLE, size: 10, color: '475569' },
            left: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
            right: { style: BorderStyle.SINGLE, size: 4, color: SPEC_BORDER_HEX },
          },
          margins: { top: 110, bottom: 110, left: 100, right: 100 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({
                  text: formatNaira(summary.overallTotal),
                  font,
                  size: 28, // 14pt bold prominent total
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

  const doc = new Document({
    creator: header.companyName,
    title: `${table.code} - ${table.name}`,
    sections: [
      {
        properties: {
          page: {
            size: {
              // docx swaps width/height internally when orientation is LANDSCAPE
              width: pageHeightTwips,
              height: pageWidthTwips,
              orientation: PageOrientation.LANDSCAPE,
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
                    text: `${header.companyName} | OVERALL SITES RETIREMENT: ${table.name} | ${table.code}   —   Page `,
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

export async function exportOverallSitesRetirementDOCX(
  table: OverallSitesRetirementTable
): Promise<string> {
  const blob = await generateOverallSitesRetirementDOCX(table);
  const fileName = buildSafeFileName(table, 'docx');
  downloadDocxBlob(blob, fileName);
  return fileName;
}
