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
  type ITableCellBorders,
  type TableVerticalAlign,
} from 'docx';
import { formatNaira } from './currency';
import {
  decodeImageDataUrl,
  formatDisplayDate,
  prepareReportData,
  PreparedReportData,
  ReportExportOptions,
} from './reportData';

// A4 portrait dimensions in twips (1 mm = 56.6929 twips; 1 inch = 1440 twips)
const A4_WIDTH_TWIPS = 11906; // 210 mm
const A4_HEIGHT_TWIPS = 16838; // 297 mm
const MARGIN_TOP_TWIPS = 794; // ~14 mm
const MARGIN_BOTTOM_TWIPS = 850; // ~15 mm
const MARGIN_LEFT_TWIPS = 794; // ~14 mm
const MARGIN_RIGHT_TWIPS = 794; // ~14 mm
const FOOTER_MARGIN_TWIPS = 454; // ~8 mm
const HEADER_MARGIN_TWIPS = 454; // ~8 mm

const CONTENT_WIDTH_TWIPS = A4_WIDTH_TWIPS - MARGIN_LEFT_TWIPS - MARGIN_RIGHT_TWIPS; // 10318 twips (~182 mm)

// Clean Unicode-capable corporate font supporting Nigerian Naira (₦ U+20A6)
const FONT_FAMILY = 'Calibri';

// Palette matching the official myRet PDF theme
const COLORS = {
  slate900: '0F172A',
  slate800: '1E293B',
  slate700: '334155',
  slate600: '475569',
  slate500: '64748B',
  slate400: '94A3B8',
  slate300: 'CBD5E1',
  slate200: 'E2E8F0',
  slate100: 'F1F5F9',
  slate50: 'F8FAFC',
  amber700: 'B45309',
  amber600: 'D97706',
  amber500: 'F59E0B',
  white: 'FFFFFF',
};

const NO_BORDER = {
  style: BorderStyle.NONE,
  size: 0,
  color: COLORS.white,
};

const NO_BORDERS = {
  top: NO_BORDER,
  bottom: NO_BORDER,
  left: NO_BORDER,
  right: NO_BORDER,
};

const GRID_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 4, color: COLORS.slate200 },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: COLORS.slate200 },
  left: { style: BorderStyle.SINGLE, size: 4, color: COLORS.slate200 },
  right: { style: BorderStyle.SINGLE, size: 4, color: COLORS.slate200 },
};

const TABLE_BORDERS_OUTER_SLATE200 = {
  top: { style: BorderStyle.SINGLE, size: 4, color: COLORS.slate200 },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: COLORS.slate200 },
  left: { style: BorderStyle.SINGLE, size: 4, color: COLORS.slate200 },
  right: { style: BorderStyle.SINGLE, size: 4, color: COLORS.slate200 },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: COLORS.slate200 },
  insideVertical: { style: BorderStyle.SINGLE, size: 4, color: COLORS.slate200 },
};

const TABLE_BORDERS_NONE = {
  top: NO_BORDER,
  bottom: NO_BORDER,
  left: NO_BORDER,
  right: NO_BORDER,
  insideHorizontal: NO_BORDER,
  insideVertical: NO_BORDER,
};

function makeFontSpec() {
  return {
    ascii: FONT_FAMILY,
    hAnsi: FONT_FAMILY,
    cs: FONT_FAMILY,
    eastAsia: FONT_FAMILY,
  };
}

function makeRun(
  text: string,
  options: {
    size?: number; // half-points (e.g. 16 = 8pt, 20 = 10pt)
    bold?: boolean;
    italics?: boolean;
    color?: string;
  } = {}
): TextRun {
  return new TextRun({
    text,
    font: makeFontSpec(),
    size: options.size ?? 24,
    bold: options.bold ?? false,
    italics: options.italics ?? false,
    color: options.color ?? COLORS.slate800,
  });
}

function spacerParagraph(spaceAfterTwips = 80, keepNext = false): Paragraph {
  return new Paragraph({
    spacing: { before: 0, after: spaceAfterTwips, line: 100 },
    keepNext,
    children: [],
  });
}

function makeCell(options: {
  children: Paragraph[];
  widthTwips: number;
  shading?: string;
  borders?: ITableCellBorders;
  margins?: { top?: number; bottom?: number; left?: number; right?: number };
  verticalAlign?: TableVerticalAlign;
  columnSpan?: number;
}): TableCell {
  return new TableCell({
    width: { size: options.widthTwips, type: WidthType.DXA },
    columnSpan: options.columnSpan,
    verticalAlign: options.verticalAlign ?? VerticalAlign.CENTER,
    shading: options.shading
      ? { fill: options.shading, type: ShadingType.CLEAR, color: 'auto' }
      : undefined,
    borders: options.borders ?? GRID_BORDERS,
    margins: {
      top: options.margins?.top ?? 75,
      bottom: options.margins?.bottom ?? 75,
      left: options.margins?.left ?? 100,
      right: options.margins?.right ?? 100,
    },
    children: options.children,
  });
}

function buildCompanyHeaderBanner(data: PreparedReportData): Table {
  const { header } = data;
  const decodedLogo = header.hasLogo && header.logoDataUrl
    ? decodeImageDataUrl(header.logoDataUrl)
    : null;

  const badgeColW = 2400;
  const logoColW = decodedLogo ? 1650 : 0;
  const mainColW = CONTENT_WIDTH_TWIPS - badgeColW - logoColW;

  // Compute proportional pixel dimensions at 96 DPI (approx 24mm x 15mm max)
  let imageParagraph: Paragraph | null = null;
  if (decodedLogo) {
    const maxPxW = 90;
    const maxPxH = 54;
    const scale = Math.min(maxPxW / header.logoWidth, maxPxH / header.logoHeight);
    const drawW = Math.max(24, Math.round(header.logoWidth * scale));
    const drawH = Math.max(18, Math.round(header.logoHeight * scale));

    try {
      imageParagraph = new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 0 },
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
      imageParagraph = null;
    }
  }

  const effectiveLogoColW = imageParagraph ? logoColW : 0;
  const effectiveMainColW = CONTENT_WIDTH_TWIPS - badgeColW - effectiveLogoColW;

  const headerTextParagraphs: Paragraph[] = [
    new Paragraph({
      spacing: { before: 0, after: 35 },
      children: [
        makeRun(header.companyName, {
          size: header.hasLogo || header.address || header.contactLine ? 26 : 30,
          bold: true,
          color: COLORS.amber500,
        }),
      ],
    }),
    new Paragraph({
      spacing: { before: 0, after: header.address || header.contactLine || header.subtitle ? 35 : 0 },
      children: [
        makeRun(header.reportTitle, {
          size: 16,
          bold: true,
          color: COLORS.white,
        }),
      ],
    }),
  ];

  if (header.address) {
    headerTextParagraphs.push(
      new Paragraph({
        spacing: { before: 0, after: 25 },
        children: [
          makeRun(header.address, {
            size: 15,
            color: COLORS.slate300,
          }),
        ],
      })
    );
  }

  if (header.contactLine) {
    headerTextParagraphs.push(
      new Paragraph({
        spacing: { before: 0, after: 25 },
        children: [
          makeRun(header.contactLine, {
            size: 15,
            color: COLORS.slate300,
          }),
        ],
      })
    );
  }

  if (header.subtitle) {
    headerTextParagraphs.push(
      new Paragraph({
        spacing: { before: 15, after: 0 },
        children: [
          makeRun(header.subtitle, {
            size: 15,
            color: COLORS.slate400,
          }),
        ],
      })
    );
  }

  const codeBadgeInnerTable = new Table({
    width: { size: 2040, type: WidthType.DXA },
    columnWidths: [2040],
    layout: TableLayoutType.FIXED,
    borders: TABLE_BORDERS_NONE,
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          makeCell({
            widthTwips: 2040,
            shading: COLORS.amber500,
            borders: {
              top: { style: BorderStyle.SINGLE, size: 6, color: COLORS.amber500 },
              bottom: { style: BorderStyle.SINGLE, size: 6, color: COLORS.amber500 },
              left: { style: BorderStyle.SINGLE, size: 6, color: COLORS.amber500 },
              right: { style: BorderStyle.SINGLE, size: 6, color: COLORS.amber500 },
            },
            margins: { top: 100, bottom: 100, left: 100, right: 100 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 0 },
                children: [
                  makeRun(header.codeBadge, {
                    size: 17,
                    bold: true,
                    color: COLORS.slate900,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const cells: TableCell[] = [];
  if (imageParagraph) {
    cells.push(
      makeCell({
        widthTwips: effectiveLogoColW,
        shading: COLORS.slate900,
        borders: NO_BORDERS,
        margins: { top: 160, bottom: 160, left: 180, right: 60 },
        verticalAlign: VerticalAlign.CENTER,
        children: [imageParagraph],
      })
    );
  }

  cells.push(
    makeCell({
      widthTwips: effectiveMainColW,
      shading: COLORS.slate900,
      borders: NO_BORDERS,
      margins: {
        top: 170,
        bottom: 170,
        left: imageParagraph ? 90 : 200,
        right: 120,
      },
      verticalAlign: VerticalAlign.CENTER,
      children: headerTextParagraphs,
    })
  );

  cells.push(
    new TableCell({
      width: { size: badgeColW, type: WidthType.DXA },
      verticalAlign: VerticalAlign.CENTER,
      shading: { fill: COLORS.slate900, type: ShadingType.CLEAR, color: 'auto' },
      borders: NO_BORDERS,
      margins: { top: 140, bottom: 140, left: 80, right: 180 },
      children: [codeBadgeInnerTable],
    })
  );

  return new Table({
    width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
    columnWidths: imageParagraph
      ? [effectiveLogoColW, effectiveMainColW, badgeColW]
      : [effectiveMainColW, badgeColW],
    layout: TableLayoutType.FIXED,
    borders: {
      top: { style: BorderStyle.SINGLE, size: 6, color: COLORS.slate900 },
      bottom: { style: BorderStyle.SINGLE, size: 12, color: COLORS.amber500 },
      left: { style: BorderStyle.SINGLE, size: 6, color: COLORS.slate900 },
      right: { style: BorderStyle.SINGLE, size: 6, color: COLORS.slate900 },
      insideHorizontal: NO_BORDER,
      insideVertical: NO_BORDER,
    },
    rows: [
      new TableRow({
        cantSplit: true,
        children: cells,
      }),
    ],
  });
}

function buildMetadataTable(data: PreparedReportData): Table | null {
  const items = data.metadataItems;
  if (items.length === 0) return null;

  const leftCount = Math.ceil(items.length / 2);
  const leftItems = items.slice(0, leftCount);
  const rightItems = items.slice(leftCount);

  const leftLabelW = 1950;
  const leftValueW = 3209;
  const rightLabelW = 2150;
  const rightValueW = 3009; // sum = 10318

  const rows: TableRow[] = [];
  for (let i = 0; i < leftCount; i++) {
    const left = leftItems[i];
    const right = rightItems[i];

    rows.push(
      new TableRow({
        cantSplit: true,
        children: [
          makeCell({
            widthTwips: leftLabelW,
            shading: COLORS.slate50,
            borders: NO_BORDERS,
            margins: { top: i === 0 ? 110 : 55, bottom: i === leftCount - 1 ? 110 : 55, left: 160, right: 60 },
            verticalAlign: VerticalAlign.TOP,
            children: [
              new Paragraph({
                spacing: { before: 0, after: 0 },
                children: [makeRun(left.label, { size: 16, bold: true, color: COLORS.slate500 })],
              }),
            ],
          }),
          makeCell({
            widthTwips: leftValueW,
            shading: COLORS.slate50,
            borders: NO_BORDERS,
            margins: { top: i === 0 ? 110 : 55, bottom: i === leftCount - 1 ? 110 : 55, left: 40, right: 120 },
            verticalAlign: VerticalAlign.TOP,
            children: [
              new Paragraph({
                spacing: { before: 0, after: 0 },
                children: [makeRun(left.value, { size: 16, color: COLORS.slate900 })],
              }),
            ],
          }),
          makeCell({
            widthTwips: rightLabelW,
            shading: COLORS.slate50,
            borders: NO_BORDERS,
            margins: { top: i === 0 ? 110 : 55, bottom: i === leftCount - 1 ? 110 : 55, left: 120, right: 60 },
            verticalAlign: VerticalAlign.TOP,
            children: [
              new Paragraph({
                spacing: { before: 0, after: 0 },
                children: right
                  ? [makeRun(right.label, { size: 16, bold: true, color: COLORS.slate500 })]
                  : [],
              }),
            ],
          }),
          makeCell({
            widthTwips: rightValueW,
            shading: COLORS.slate50,
            borders: NO_BORDERS,
            margins: { top: i === 0 ? 110 : 55, bottom: i === leftCount - 1 ? 110 : 55, left: 40, right: 160 },
            verticalAlign: VerticalAlign.TOP,
            children: [
              new Paragraph({
                spacing: { before: 0, after: 0 },
                children: right ? [makeRun(right.value, { size: 16, color: COLORS.slate900 })] : [],
              }),
            ],
          }),
        ],
      })
    );
  }

  return new Table({
    width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
    columnWidths: [leftLabelW, leftValueW, rightLabelW, rightValueW],
    layout: TableLayoutType.FIXED,
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: COLORS.slate300 },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: COLORS.slate300 },
      left: { style: BorderStyle.SINGLE, size: 4, color: COLORS.slate300 },
      right: { style: BorderStyle.SINGLE, size: 4, color: COLORS.slate300 },
      insideHorizontal: NO_BORDER,
      insideVertical: NO_BORDER,
    },
    rows,
  });
}

function buildSectionHeading(title: string, color = COLORS.slate900, sizeHalfPt = 19): Paragraph {
  return new Paragraph({
    keepNext: true,
    spacing: { before: 140, after: 80 },
    border: {
      bottom: {
        color: COLORS.slate300,
        size: 6,
        style: BorderStyle.SINGLE,
        space: 4,
      },
    },
    children: [
      makeRun(title, {
        size: sizeHalfPt,
        bold: true,
        color,
      }),
    ],
  });
}

function buildDateBanner(dateStr: string): Table {
  return new Table({
    width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
    columnWidths: [CONTENT_WIDTH_TWIPS],
    layout: TableLayoutType.FIXED,
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: COLORS.slate200 },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: COLORS.slate200 },
      left: { style: BorderStyle.SINGLE, size: 12, color: COLORS.slate700 },
      right: { style: BorderStyle.SINGLE, size: 4, color: COLORS.slate200 },
      insideHorizontal: NO_BORDER,
      insideVertical: NO_BORDER,
    },
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          makeCell({
            widthTwips: CONTENT_WIDTH_TWIPS,
            shading: COLORS.slate50,
            borders: NO_BORDERS,
            margins: { top: 75, bottom: 75, left: 140, right: 120 },
            children: [
              new Paragraph({
                keepNext: true,
                spacing: { before: 0, after: 0 },
                children: [
                  makeRun(`Date: ${formatDisplayDate(dateStr)}`, {
                    size: 16,
                    bold: true,
                    color: COLORS.slate800,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function buildCategoryTable(
  categoryName: string,
  items: { description: string; quantity: number; rate: number; amount: number }[],
  subtotal: number
): Table {
  const descW = 5318;
  const qtyW = 1200;
  const rateW = 1800;
  const amtW = 2000; // sum = 10318

  const headerRow = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: [
      makeCell({
        widthTwips: descW,
        shading: COLORS.slate700,
        borders: GRID_BORDERS,
        margins: { top: 80, bottom: 80, left: 100, right: 100 },
        children: [
          new Paragraph({
            spacing: { before: 0, after: 0 },
            children: [makeRun('Description', { size: 15, bold: true, color: COLORS.white })],
          }),
        ],
      }),
      makeCell({
        widthTwips: qtyW,
        shading: COLORS.slate700,
        borders: GRID_BORDERS,
        margins: { top: 80, bottom: 80, left: 80, right: 80 },
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 0 },
            children: [makeRun('Quantity', { size: 15, bold: true, color: COLORS.white })],
          }),
        ],
      }),
      makeCell({
        widthTwips: rateW,
        shading: COLORS.slate700,
        borders: GRID_BORDERS,
        margins: { top: 80, bottom: 80, left: 80, right: 100 },
        children: [
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            spacing: { before: 0, after: 0 },
            children: [makeRun('Rate', { size: 15, bold: true, color: COLORS.white })],
          }),
        ],
      }),
      makeCell({
        widthTwips: amtW,
        shading: COLORS.slate700,
        borders: GRID_BORDERS,
        margins: { top: 80, bottom: 80, left: 80, right: 100 },
        children: [
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            spacing: { before: 0, after: 0 },
            children: [makeRun('Amount', { size: 15, bold: true, color: COLORS.white })],
          }),
        ],
      }),
    ],
  });

  const itemRows = items.map((item, idx) => {
    const rowBg = idx % 2 === 1 ? COLORS.slate50 : COLORS.white;
    return new TableRow({
      cantSplit: true,
      children: [
        makeCell({
          widthTwips: descW,
          shading: rowBg,
          borders: GRID_BORDERS,
          margins: { top: 68, bottom: 68, left: 100, right: 100 },
          children: [
            new Paragraph({
              spacing: { before: 0, after: 0 },
              children: [makeRun(item.description || '', { size: 15, color: COLORS.slate800 })],
            }),
          ],
        }),
        makeCell({
          widthTwips: qtyW,
          shading: rowBg,
          borders: GRID_BORDERS,
          margins: { top: 68, bottom: 68, left: 80, right: 80 },
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 0, after: 0 },
              children: [makeRun(item.quantity.toString(), { size: 15, color: COLORS.slate800 })],
            }),
          ],
        }),
        makeCell({
          widthTwips: rateW,
          shading: rowBg,
          borders: GRID_BORDERS,
          margins: { top: 68, bottom: 68, left: 80, right: 100 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              spacing: { before: 0, after: 0 },
              children: [makeRun(formatNaira(item.rate), { size: 15, color: COLORS.slate800 })],
            }),
          ],
        }),
        makeCell({
          widthTwips: amtW,
          shading: rowBg,
          borders: GRID_BORDERS,
          margins: { top: 68, bottom: 68, left: 80, right: 100 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              spacing: { before: 0, after: 0 },
              children: [makeRun(formatNaira(item.amount), { size: 15, color: COLORS.slate800 })],
            }),
          ],
        }),
      ],
    });
  });

  const subtotalRow = new TableRow({
    cantSplit: true,
    children: [
      makeCell({
        widthTwips: descW + qtyW + rateW,
        columnSpan: 3,
        shading: COLORS.slate100,
        borders: GRID_BORDERS,
        margins: { top: 75, bottom: 75, left: 100, right: 100 },
        children: [
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            spacing: { before: 0, after: 0 },
            children: [
              makeRun(`${categoryName} Subtotal:`, {
                size: 15,
                bold: true,
                color: COLORS.slate700,
              }),
            ],
          }),
        ],
      }),
      makeCell({
        widthTwips: amtW,
        shading: COLORS.slate100,
        borders: GRID_BORDERS,
        margins: { top: 75, bottom: 75, left: 80, right: 100 },
        children: [
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            spacing: { before: 0, after: 0 },
            children: [
              makeRun(formatNaira(subtotal), {
                size: 15,
                bold: true,
                color: COLORS.slate900,
              }),
            ],
          }),
        ],
      }),
    ],
  });

  return new Table({
    width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
    columnWidths: [descW, qtyW, rateW, amtW],
    layout: TableLayoutType.FIXED,
    borders: TABLE_BORDERS_OUTER_SLATE200,
    rows: [headerRow, ...itemRows, subtotalRow],
  });
}

function buildDailyTotalCallout(dailyTotal: number): Table {
  const spacerW = 6318;
  const labelW = 1600;
  const valueW = 2400; // sum = 10318

  return new Table({
    width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
    columnWidths: [spacerW, labelW, valueW],
    layout: TableLayoutType.FIXED,
    borders: TABLE_BORDERS_NONE,
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          makeCell({
            widthTwips: spacerW,
            borders: NO_BORDERS,
            margins: { top: 0, bottom: 0, left: 0, right: 0 },
            children: [new Paragraph({ spacing: { before: 0, after: 0 }, children: [] })],
          }),
          makeCell({
            widthTwips: labelW,
            shading: COLORS.slate100,
            borders: {
              top: { style: BorderStyle.SINGLE, size: 6, color: COLORS.slate300 },
              bottom: { style: BorderStyle.SINGLE, size: 6, color: COLORS.slate300 },
              left: { style: BorderStyle.SINGLE, size: 6, color: COLORS.slate300 },
              right: NO_BORDER,
            },
            margins: { top: 70, bottom: 70, left: 120, right: 40 },
            children: [
              new Paragraph({
                spacing: { before: 0, after: 0 },
                children: [makeRun('Total:', { size: 16, bold: true, color: COLORS.slate900 })],
              }),
            ],
          }),
          makeCell({
            widthTwips: valueW,
            shading: COLORS.slate100,
            borders: {
              top: { style: BorderStyle.SINGLE, size: 6, color: COLORS.slate300 },
              bottom: { style: BorderStyle.SINGLE, size: 6, color: COLORS.slate300 },
              left: NO_BORDER,
              right: { style: BorderStyle.SINGLE, size: 6, color: COLORS.slate300 },
            },
            margins: { top: 70, bottom: 70, left: 40, right: 120 },
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { before: 0, after: 0 },
                children: [
                  makeRun(formatNaira(dailyTotal), {
                    size: 16,
                    bold: true,
                    color: COLORS.slate900,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function buildSupplementaryTable(
  entries: { description: string; amount: number }[],
  retirementCode: string,
  showSubtotal: boolean,
  subtotal: number
): Table {
  const descW = 7818;
  const amtW = 2500; // sum = 10318

  const headerRow = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: [
      makeCell({
        widthTwips: descW,
        shading: COLORS.slate700,
        borders: GRID_BORDERS,
        margins: { top: 80, bottom: 80, left: 100, right: 100 },
        children: [
          new Paragraph({
            spacing: { before: 0, after: 0 },
            children: [makeRun('Description', { size: 15, bold: true, color: COLORS.white })],
          }),
        ],
      }),
      makeCell({
        widthTwips: amtW,
        shading: COLORS.slate700,
        borders: GRID_BORDERS,
        margins: { top: 80, bottom: 80, left: 80, right: 100 },
        children: [
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            spacing: { before: 0, after: 0 },
            children: [makeRun('Amount', { size: 15, bold: true, color: COLORS.white })],
          }),
        ],
      }),
    ],
  });

  const dataRows = entries.map((entry, idx) => {
    const rowBg = idx % 2 === 1 ? COLORS.slate50 : COLORS.white;
    return new TableRow({
      cantSplit: true,
      children: [
        makeCell({
          widthTwips: descW,
          shading: rowBg,
          borders: GRID_BORDERS,
          margins: { top: 68, bottom: 68, left: 100, right: 100 },
          children: [
            new Paragraph({
              spacing: { before: 0, after: 0 },
              children: [makeRun(entry.description || '', { size: 15, color: COLORS.slate800 })],
            }),
          ],
        }),
        makeCell({
          widthTwips: amtW,
          shading: rowBg,
          borders: GRID_BORDERS,
          margins: { top: 68, bottom: 68, left: 80, right: 100 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              spacing: { before: 0, after: 0 },
              children: [makeRun(formatNaira(entry.amount), { size: 15, color: COLORS.slate800 })],
            }),
          ],
        }),
      ],
    });
  });

  const rows: TableRow[] = [headerRow, ...dataRows];

  if (showSubtotal) {
    rows.push(
      new TableRow({
        cantSplit: true,
        children: [
          makeCell({
            widthTwips: descW,
            shading: COLORS.slate100,
            borders: GRID_BORDERS,
            margins: { top: 75, bottom: 75, left: 100, right: 100 },
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { before: 0, after: 0 },
                children: [
                  makeRun(`Subtotal (${retirementCode}):`, {
                    size: 15,
                    bold: true,
                    color: COLORS.slate700,
                  }),
                ],
              }),
            ],
          }),
          makeCell({
            widthTwips: amtW,
            shading: COLORS.slate100,
            borders: GRID_BORDERS,
            margins: { top: 75, bottom: 75, left: 80, right: 100 },
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { before: 0, after: 0 },
                children: [
                  makeRun(formatNaira(subtotal), {
                    size: 15,
                    bold: true,
                    color: COLORS.slate900,
                  }),
                ],
              }),
            ],
          }),
        ],
      })
    );
  }

  return new Table({
    width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
    columnWidths: [descW, amtW],
    layout: TableLayoutType.FIXED,
    borders: TABLE_BORDERS_OUTER_SLATE200,
    rows,
  });
}

function buildTwoColumnSummaryTable(
  heading: string,
  headers: [string, string],
  bodyRows: [string, string][],
  totalWidth: number
): Table {
  const valueW = 1900;
  const labelW = totalWidth - valueW;

  const titleRow = new TableRow({
    cantSplit: true,
    children: [
      makeCell({
        widthTwips: totalWidth,
        columnSpan: 2,
        borders: NO_BORDERS,
        margins: { top: 0, bottom: 60, left: 0, right: 0 },
        children: [
          new Paragraph({
            keepNext: true,
            spacing: { before: 0, after: 0 },
            children: [makeRun(heading, { size: 16, bold: true, color: COLORS.slate900 })],
          }),
        ],
      }),
    ],
  });

  const headerRow = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: [
      makeCell({
        widthTwips: labelW,
        shading: COLORS.slate700,
        borders: GRID_BORDERS,
        margins: { top: 75, bottom: 75, left: 100, right: 80 },
        children: [
          new Paragraph({
            spacing: { before: 0, after: 0 },
            children: [makeRun(headers[0], { size: 15, bold: true, color: COLORS.white })],
          }),
        ],
      }),
      makeCell({
        widthTwips: valueW,
        shading: COLORS.slate700,
        borders: GRID_BORDERS,
        margins: { top: 75, bottom: 75, left: 80, right: 100 },
        children: [
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            spacing: { before: 0, after: 0 },
            children: [makeRun(headers[1], { size: 15, bold: true, color: COLORS.white })],
          }),
        ],
      }),
    ],
  });

  const rows = bodyRows.map((row, idx) => {
    const rowBg = idx % 2 === 1 ? COLORS.slate50 : COLORS.white;
    return new TableRow({
      cantSplit: true,
      children: [
        makeCell({
          widthTwips: labelW,
          shading: rowBg,
          borders: GRID_BORDERS,
          margins: { top: 65, bottom: 65, left: 100, right: 80 },
          children: [
            new Paragraph({
              spacing: { before: 0, after: 0 },
              children: [makeRun(row[0], { size: 15, color: COLORS.slate800 })],
            }),
          ],
        }),
        makeCell({
          widthTwips: valueW,
          shading: rowBg,
          borders: GRID_BORDERS,
          margins: { top: 65, bottom: 65, left: 80, right: 100 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              spacing: { before: 0, after: 0 },
              children: [makeRun(row[1], { size: 15, color: COLORS.slate800 })],
            }),
          ],
        }),
      ],
    });
  });

  return new Table({
    width: { size: totalWidth, type: WidthType.DXA },
    columnWidths: [labelW, valueW],
    layout: TableLayoutType.FIXED,
    borders: TABLE_BORDERS_NONE,
    rows: [titleRow, headerRow, ...rows],
  });
}

function buildReconciliationSideBySide(data: PreparedReportData): Table {
  const gapW = 360;
  const colW = (CONTENT_WIDTH_TWIPS - gapW) / 2; // 4979 each

  const categoryRows: [string, string][] =
    data.categorySummaryRows.length > 0 ? data.categorySummaryRows : [['No categories', '₦0']];
  const dailyRows: [string, string][] =
    data.dailySummaryRows.length > 0 ? data.dailySummaryRows : [['No records', '₦0']];

  const categoriesTable = buildTwoColumnSummaryTable(
    'Categories Summary',
    ['Category', 'Total'],
    categoryRows,
    colW
  );

  const dailyTable = buildTwoColumnSummaryTable(
    'Daily Summary',
    ['Date', 'Daily Total'],
    dailyRows,
    colW
  );

  return new Table({
    width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
    columnWidths: [colW, gapW, colW],
    layout: TableLayoutType.FIXED,
    borders: TABLE_BORDERS_NONE,
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: colW, type: WidthType.DXA },
            verticalAlign: VerticalAlign.TOP,
            borders: NO_BORDERS,
            margins: { top: 0, bottom: 0, left: 0, right: 0 },
            children: [categoriesTable],
          }),
          new TableCell({
            width: { size: gapW, type: WidthType.DXA },
            borders: NO_BORDERS,
            margins: { top: 0, bottom: 0, left: 0, right: 0 },
            children: [new Paragraph({ spacing: { before: 0, after: 0 }, children: [] })],
          }),
          new TableCell({
            width: { size: colW, type: WidthType.DXA },
            verticalAlign: VerticalAlign.TOP,
            borders: NO_BORDERS,
            margins: { top: 0, bottom: 0, left: 0, right: 0 },
            children: [dailyTable],
          }),
        ],
      }),
    ],
  });
}

function buildGrandTotalsBox(data: PreparedReportData): Table {
  const accentW = 140;
  const labelW = 6878;
  const valueW = 3300; // sum = 10318

  const dailyLabel = data.hasConnected
    ? 'Combined Daily Retirement Total:'
    : 'Daily Retirement Total:';
  const suppLabel = data.hasConnected
    ? 'Combined Supplementary Total:'
    : 'Supplementary Total:';

  return new Table({
    width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
    columnWidths: [accentW, labelW, valueW],
    layout: TableLayoutType.FIXED,
    borders: {
      top: { style: BorderStyle.SINGLE, size: 6, color: COLORS.slate300 },
      bottom: { style: BorderStyle.SINGLE, size: 6, color: COLORS.slate300 },
      left: { style: BorderStyle.SINGLE, size: 6, color: COLORS.amber500 },
      right: { style: BorderStyle.SINGLE, size: 6, color: COLORS.slate300 },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: COLORS.slate200 },
      insideVertical: NO_BORDER,
    },
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          makeCell({
            widthTwips: accentW,
            shading: COLORS.amber500,
            borders: NO_BORDERS,
            margins: { top: 0, bottom: 0, left: 0, right: 0 },
            children: [new Paragraph({ keepNext: true, spacing: { before: 0, after: 0 }, children: [] })],
          }),
          makeCell({
            widthTwips: labelW,
            shading: COLORS.slate50,
            borders: NO_BORDERS,
            margins: { top: 95, bottom: 75, left: 160, right: 80 },
            children: [
              new Paragraph({
                keepNext: true,
                spacing: { before: 0, after: 0 },
                children: [makeRun(dailyLabel, { size: 17, bold: true, color: COLORS.slate600 })],
              }),
            ],
          }),
          makeCell({
            widthTwips: valueW,
            shading: COLORS.slate50,
            borders: NO_BORDERS,
            margins: { top: 95, bottom: 75, left: 80, right: 160 },
            children: [
              new Paragraph({
                keepNext: true,
                alignment: AlignmentType.RIGHT,
                spacing: { before: 0, after: 0 },
                children: [
                  makeRun(formatNaira(data.totalDailyExpenditure), {
                    size: 17,
                    bold: true,
                    color: COLORS.slate900,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        cantSplit: true,
        children: [
          makeCell({
            widthTwips: accentW,
            shading: COLORS.amber500,
            borders: NO_BORDERS,
            margins: { top: 0, bottom: 0, left: 0, right: 0 },
            children: [new Paragraph({ keepNext: true, spacing: { before: 0, after: 0 }, children: [] })],
          }),
          makeCell({
            widthTwips: labelW,
            shading: COLORS.slate50,
            borders: NO_BORDERS,
            margins: { top: 75, bottom: 75, left: 160, right: 80 },
            children: [
              new Paragraph({
                keepNext: true,
                spacing: { before: 0, after: 0 },
                children: [makeRun(suppLabel, { size: 17, bold: true, color: COLORS.slate600 })],
              }),
            ],
          }),
          makeCell({
            widthTwips: valueW,
            shading: COLORS.slate50,
            borders: NO_BORDERS,
            margins: { top: 75, bottom: 75, left: 80, right: 160 },
            children: [
              new Paragraph({
                keepNext: true,
                alignment: AlignmentType.RIGHT,
                spacing: { before: 0, after: 0 },
                children: [
                  makeRun(formatNaira(data.totalSupplementary), {
                    size: 17,
                    bold: true,
                    color: COLORS.slate900,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        cantSplit: true,
        children: [
          makeCell({
            widthTwips: accentW,
            shading: COLORS.amber500,
            borders: NO_BORDERS,
            margins: { top: 0, bottom: 0, left: 0, right: 0 },
            children: [new Paragraph({ spacing: { before: 0, after: 0 }, children: [] })],
          }),
          makeCell({
            widthTwips: labelW,
            shading: COLORS.slate100,
            borders: {
              top: { style: BorderStyle.SINGLE, size: 6, color: COLORS.slate300 },
              bottom: NO_BORDER,
              left: NO_BORDER,
              right: NO_BORDER,
            },
            margins: { top: 100, bottom: 100, left: 160, right: 80 },
            children: [
              new Paragraph({
                spacing: { before: 0, after: 0 },
                children: [
                  makeRun('General Total Expenditure:', {
                    size: 18,
                    bold: true,
                    color: COLORS.slate900,
                  }),
                ],
              }),
            ],
          }),
          makeCell({
            widthTwips: valueW,
            shading: COLORS.slate100,
            borders: {
              top: { style: BorderStyle.SINGLE, size: 6, color: COLORS.slate300 },
              bottom: NO_BORDER,
              left: NO_BORDER,
              right: NO_BORDER,
            },
            margins: { top: 100, bottom: 100, left: 80, right: 160 },
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { before: 0, after: 0 },
                children: [
                  makeRun(formatNaira(data.generalTotal), {
                    size: 21,
                    bold: true,
                    color: COLORS.amber600,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function buildSignOffBlock(data: PreparedReportData): Table {
  const gapW = 700;
  const colW = (CONTENT_WIDTH_TWIPS - gapW) / 2; // 4809 each
  const ownerName = data.retirement.ownerName || 'Site Engineer';
  const ownerDesignation = data.retirement.ownerDesignation || 'Engineer';

  return new Table({
    width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
    columnWidths: [colW, gapW, colW],
    layout: TableLayoutType.FIXED,
    borders: TABLE_BORDERS_NONE,
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          makeCell({
            widthTwips: colW,
            borders: NO_BORDERS,
            verticalAlign: VerticalAlign.TOP,
            margins: { top: 40, bottom: 40, left: 0, right: 0 },
            children: [
              new Paragraph({
                spacing: { before: 0, after: 420 },
                border: {
                  bottom: {
                    color: COLORS.slate400,
                    size: 6,
                    style: BorderStyle.SINGLE,
                    space: 6,
                  },
                },
                children: [
                  makeRun('PREPARED & SUBMITTED BY (SITE ENGINEER):', {
                    size: 16,
                    bold: true,
                    color: COLORS.slate600,
                  }),
                ],
              }),
              new Paragraph({
                spacing: { before: 90, after: 45 },
                children: [
                  makeRun(`Name: ${ownerName} (${ownerDesignation})`, {
                    size: 15,
                    color: COLORS.slate900,
                  }),
                ],
              }),
              new Paragraph({
                spacing: { before: 0, after: 0 },
                children: [
                  makeRun('Sign & Date: ____________________', {
                    size: 15,
                    color: COLORS.slate500,
                  }),
                ],
              }),
            ],
          }),
          makeCell({
            widthTwips: gapW,
            borders: NO_BORDERS,
            margins: { top: 0, bottom: 0, left: 0, right: 0 },
            children: [new Paragraph({ spacing: { before: 0, after: 0 }, children: [] })],
          }),
          makeCell({
            widthTwips: colW,
            borders: NO_BORDERS,
            verticalAlign: VerticalAlign.TOP,
            margins: { top: 40, bottom: 40, left: 0, right: 0 },
            children: [
              new Paragraph({
                spacing: { before: 0, after: 420 },
                border: {
                  bottom: {
                    color: COLORS.slate400,
                    size: 6,
                    style: BorderStyle.SINGLE,
                    space: 6,
                  },
                },
                children: [
                  makeRun('REVIEWED & APPROVED BY (SUPERVISOR / AUDITOR):', {
                    size: 16,
                    bold: true,
                    color: COLORS.slate600,
                  }),
                ],
              }),
              new Paragraph({
                spacing: { before: 90, after: 45 },
                children: [
                  makeRun('Name / Designation / Stamp:', {
                    size: 15,
                    color: COLORS.slate900,
                  }),
                ],
              }),
              new Paragraph({
                spacing: { before: 0, after: 0 },
                children: [
                  makeRun('Sign & Date: ____________________', {
                    size: 15,
                    color: COLORS.slate500,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function buildFooter(footerLabel: string): Footer {
  const leftW = 8118;
  const rightW = 2200; // sum = 10318

  return new Footer({
    children: [
      new Table({
        width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
        columnWidths: [leftW, rightW],
        layout: TableLayoutType.FIXED,
        borders: {
          top: { style: BorderStyle.SINGLE, size: 4, color: COLORS.slate200 },
          bottom: NO_BORDER,
          left: NO_BORDER,
          right: NO_BORDER,
          insideHorizontal: NO_BORDER,
          insideVertical: NO_BORDER,
        },
        rows: [
          new TableRow({
            cantSplit: true,
            children: [
              makeCell({
                widthTwips: leftW,
                borders: NO_BORDERS,
                margins: { top: 80, bottom: 0, left: 0, right: 80 },
                children: [
                  new Paragraph({
                    spacing: { before: 0, after: 0 },
                    children: [makeRun(footerLabel, { size: 14, color: COLORS.slate400 })],
                  }),
                ],
              }),
              makeCell({
                widthTwips: rightW,
                borders: NO_BORDERS,
                margins: { top: 80, bottom: 0, left: 80, right: 0 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    spacing: { before: 0, after: 0 },
                    children: [
                      makeRun('Page ', { size: 14, color: COLORS.slate400 }),
                      new TextRun({
                        font: makeFontSpec(),
                        size: 14,
                        color: COLORS.slate400,
                        children: [PageNumber.CURRENT],
                      }),
                      makeRun(' of ', { size: 14, color: COLORS.slate400 }),
                      new TextRun({
                        font: makeFontSpec(),
                        size: 14,
                        color: COLORS.slate400,
                        children: [PageNumber.TOTAL_PAGES],
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

/**
 * Generates the editable Microsoft Word (.docx) Document object completely offline
 * using locally cached company header, logo, and report metadata settings.
 */
export function generateRetirementDocxDocument(options: ReportExportOptions): {
  document: Document;
  data: PreparedReportData;
} {
  const data = prepareReportData(options);
  const children: (Paragraph | Table)[] = [];

  // 1. Company Header Banner
  children.push(buildCompanyHeaderBanner(data));
  children.push(spacerParagraph(120));

  // 2. Global Report Metadata Box (omitted cleanly if all metadata fields are disabled)
  const metadataTable = buildMetadataTable(data);
  if (metadataTable) {
    children.push(metadataTable);
    children.push(spacerParagraph(100));
  }

  // 3. Detailed Daily Expenditure Breakdown
  data.reportGroups.forEach((group) => {
    children.push(
      buildSectionHeading(`${group.retirement.title} - ${group.retirement.code}`, COLORS.slate900, 20)
    );

    if (group.dailyRecords.length === 0) {
      children.push(
        new Paragraph({
          spacing: { before: 40, after: 100 },
          children: [
            makeRun('No daily expense entries recorded for this retirement.', {
              size: 15,
              italics: true,
              color: COLORS.slate500,
            }),
          ],
        })
      );
      return;
    }

    group.dailyRecords.forEach((record) => {
      children.push(buildDateBanner(record.date));
      children.push(spacerParagraph(50, true));

      record.categories.forEach((cat) => {
        children.push(
          new Paragraph({
            keepNext: true,
            spacing: { before: 70, after: 45 },
            children: [
              makeRun(`Category: ${cat.name}`, {
                size: 15,
                bold: true,
                color: COLORS.amber700,
              }),
            ],
          })
        );

        children.push(buildCategoryTable(cat.name, cat.items, cat.subtotal));
        children.push(spacerParagraph(60));
      });

      children.push(buildDailyTotalCallout(record.dailyTotal));
      children.push(spacerParagraph(120));
    });
  });

  // 4. Supplementary Payments Section (only when present)
  if (data.hasAnySupplementary) {
    children.push(buildSectionHeading('Supplementary', COLORS.slate900, 19));

    data.reportGroups.forEach((group) => {
      if (group.supplementary.length === 0) return;

      if (data.hasConnected) {
        children.push(
          new Paragraph({
            keepNext: true,
            spacing: { before: 60, after: 45 },
            children: [
              makeRun(`${group.retirement.title} - ${group.retirement.code}`, {
                size: 16,
                bold: true,
                color: COLORS.slate600,
              }),
            ],
          })
        );
      }

      children.push(
        buildSupplementaryTable(
          group.supplementary,
          group.retirement.code,
          data.hasConnected,
          group.supplementarySubtotal
        )
      );
      children.push(spacerParagraph(100));
    });
  }

  // 5. Retirement Summary & Reconciliation Section
  children.push(
    buildSectionHeading(
      data.hasConnected
        ? 'COMBINED RETIREMENT SUMMARY & RECONCILIATION'
        : 'RETIREMENT SUMMARY & RECONCILIATION',
      COLORS.slate900,
      19
    )
  );
  children.push(spacerParagraph(40, true));
  children.push(buildReconciliationSideBySide(data));
  children.push(spacerParagraph(160));

  // 6. Grand Totals Callout Box
  children.push(buildGrandTotalsBox(data));
  children.push(spacerParagraph(220));

  // 7. Sign-Off / Signature Blocks
  children.push(buildSignOffBlock(data));

  const document = new Document({
    creator: data.header.companyName || 'myRet',
    title: `${data.retirement.code} - ${data.retirement.title}`,
    subject: data.header.reportTitle,
    description: `${data.header.reportTitle} generated offline by myRet`,
    styles: {
      default: {
        document: {
          run: {
            font: makeFontSpec(),
            size: 16,
            color: COLORS.slate800,
          },
          paragraph: {
            spacing: {
              line: 240,
            },
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: {
              width: A4_WIDTH_TWIPS,
              height: A4_HEIGHT_TWIPS,
            },
            margin: {
              top: MARGIN_TOP_TWIPS,
              bottom: MARGIN_BOTTOM_TWIPS,
              left: MARGIN_LEFT_TWIPS,
              right: MARGIN_RIGHT_TWIPS,
              header: HEADER_MARGIN_TWIPS,
              footer: FOOTER_MARGIN_TWIPS,
            },
          },
        },
        footers: {
          default: buildFooter(data.footerLabel),
        },
        children,
      },
    ],
  });

  return { document, data };
}

/**
 * Generates a downloadable Blob representing the standalone .docx report.
 */
export async function generateRetirementDOCX(options: ReportExportOptions): Promise<Blob> {
  const { document } = generateRetirementDocxDocument(options);
  return Packer.toBlob(document);
}

/**
 * Triggers a client-side browser download for a generated DOCX Blob without network requests.
 */
export function downloadDocxBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
