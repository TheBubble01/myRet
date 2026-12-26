import {
  CompanyHeaderConfig,
  DailyRecord,
  ReportMetadataConfig,
  ReportMetadataFieldId,
  Retirement,
  SupplementaryEntry,
} from '../types';
import { formatNaira } from './currency';
import {
  DEFAULT_COMPANY_HEADER_CONFIG,
  storage,
} from './storage';

export interface ReportExportOptions {
  retirement: Retirement;
  dailyRecords: DailyRecord[];
  supplementary: SupplementaryEntry[];
  startDate?: string;
  endDate?: string;
  connectedRetirements?: {
    retirement: Retirement;
    dailyRecords: DailyRecord[];
    supplementary: SupplementaryEntry[];
  }[];
  companyHeader?: CompanyHeaderConfig;
  reportMetadata?: ReportMetadataConfig;
}

export interface ReportGroup {
  retirement: Retirement;
  dailyRecords: DailyRecord[];
  supplementary: SupplementaryEntry[];
  supplementarySubtotal: number;
  isMain: boolean;
}

export interface PreparedHeaderInfo {
  hasLogo: boolean;
  logoDataUrl?: string;
  logoMimeType?: 'image/png' | 'image/jpeg';
  logoWidth: number;
  logoHeight: number;
  companyName: string;
  reportTitle: string;
  address: string;
  contactLine: string;
  subtitle: string;
  codeBadge: string;
}

export interface PreparedMetadataItem {
  id: ReportMetadataFieldId;
  label: string;
  value: string;
}

export interface PreparedCategorySummary {
  displayName: string;
  total: number;
}

export interface PreparedDailySummary {
  date: string;
  displayDate: string;
  total: number;
}

export interface PreparedReportData {
  retirement: Retirement;
  hasConnected: boolean;
  reportGroups: ReportGroup[];
  header: PreparedHeaderInfo;
  metadataItems: PreparedMetadataItem[];
  periodText: string;
  categorySummaries: PreparedCategorySummary[];
  dailySummaries: PreparedDailySummary[];
  totalDailyExpenditure: number;
  totalSupplementary: number;
  hasAnySupplementary: boolean;
  generalTotal: number;
  categorySummaryRows: [string, string][];
  dailySummaryRows: [string, string][];
  footerLabel: string;
  dateGenerated: string;
}

/**
 * Formats an ISO date string (YYYY-MM-DD) as DD/MM/YYYY matching the existing PDF output.
 */
export function formatDisplayDate(dateStr: string): string {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dateStr;
}

/**
 * Builds a clean, safe report file name matching myRet's export convention.
 */
export function buildReportFileName(
  retirement: Pick<Retirement, 'code' | 'title'>,
  extension: 'pdf' | 'docx'
): string {
  const safeCode = (retirement.code || 'REPORT').trim().replace(/[\\/:*?"<>|]+/g, '_');
  const safeTitle = (retirement.title || 'Retirement')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[\\/:*?"<>|]+/g, '_');
  return `${safeCode}_${safeTitle}_Report.${extension}`;
}

/**
 * Decodes a base64 image data URL offline without performing any network request.
 */
export function decodeImageDataUrl(dataUrl: string): {
  bytes: Uint8Array;
  type: 'png' | 'jpg';
} | null {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) {
    return null;
  }

  const match = /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/s.exec(dataUrl.trim());
  if (!match) {
    return null;
  }

  const mime = match[1].toLowerCase();
  const base64 = match[2].replace(/\s+/g, '');

  let type: 'png' | 'jpg';
  if (mime === 'image/jpeg' || mime === 'image/jpg') {
    type = 'jpg';
  } else if (mime === 'image/png') {
    type = 'png';
  } else {
    return null;
  }

  try {
    let binary: string;
    if (typeof atob === 'function') {
      binary = atob(base64);
    } else if (typeof Buffer !== 'undefined') {
      return {
        bytes: new Uint8Array(Buffer.from(base64, 'base64')),
        type,
      };
    } else {
      return null;
    }

    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { bytes, type };
  } catch {
    return null;
  }
}

/**
 * Prepares normalized report data using the exact same business rules,
 * date-range filtering, metadata visibility/renaming, supplementary handling,
 * and reconciliation totals as generateRetirementPDF.
 */
export function prepareReportData(options: ReportExportOptions): PreparedReportData {
  const {
    retirement,
    dailyRecords,
    supplementary,
    startDate,
    endDate,
    connectedRetirements,
    companyHeader: customHeaderOption,
    reportMetadata: customMetadataOption,
  } = options;

  const companyHeader: CompanyHeaderConfig =
    customHeaderOption || storage.getCompanyHeaderConfig();
  const reportMetadata: ReportMetadataConfig =
    customMetadataOption || storage.getReportMetadataConfig();

  const filterRecords = (records: DailyRecord[]): DailyRecord[] => {
    let result = records;
    if (startDate) {
      result = result.filter((r) => r.date >= startDate);
    }
    if (endDate) {
      result = result.filter((r) => r.date <= endDate);
    }
    return result;
  };

  const hasConnected = !!(connectedRetirements && connectedRetirements.length > 0);

  const reportGroups: ReportGroup[] = [
    {
      retirement,
      dailyRecords: filterRecords(dailyRecords),
      supplementary,
      supplementarySubtotal: supplementary.reduce(
        (acc, s) => acc + (Number(s.amount) || 0),
        0
      ),
      isMain: true,
    },
    ...(hasConnected
      ? connectedRetirements!.map((c) => ({
          retirement: c.retirement,
          dailyRecords: filterRecords(c.dailyRecords),
          supplementary: c.supplementary,
          supplementarySubtotal: c.supplementary.reduce(
            (acc, s) => acc + (Number(s.amount) || 0),
            0
          ),
          isMain: false,
        }))
      : []),
  ];

  // --- Company Header ---
  const hasLogo = Boolean(
    companyHeader.logoDataUrl && companyHeader.logoDataUrl.startsWith('data:image/')
  );
  const logoWidth =
    companyHeader.logoWidth && companyHeader.logoWidth > 0 ? companyHeader.logoWidth : 180;
  const logoHeight =
    companyHeader.logoHeight && companyHeader.logoHeight > 0 ? companyHeader.logoHeight : 60;

  const companyName = (
    companyHeader.companyName || DEFAULT_COMPANY_HEADER_CONFIG.companyName
  ).trim();
  const address = (companyHeader.address || '').trim();

  const contactParts: string[] = [];
  if (companyHeader.phone && companyHeader.phone.trim()) {
    contactParts.push(`Tel: ${companyHeader.phone.trim()}`);
  }
  if (companyHeader.email && companyHeader.email.trim()) {
    contactParts.push(`Email: ${companyHeader.email.trim()}`);
  }
  if (companyHeader.website && companyHeader.website.trim()) {
    contactParts.push(`Web: ${companyHeader.website.trim()}`);
  }
  const contactLine = contactParts.join('  |  ');

  const reportTitle = hasConnected
    ? 'COMBINED SITE EXPENDITURE & RETIREMENT REPORT'
    : 'CONSTRUCTION SITE EXPENDITURE & RETIREMENT REPORT';

  const configuredSubtitle =
    typeof companyHeader.subtitle === 'string' && companyHeader.subtitle.trim().length > 0
      ? companyHeader.subtitle.trim()
      : DEFAULT_COMPANY_HEADER_CONFIG.subtitle ||
        'Your Site Expenditure, Digitized. | Official Audit Record';

  const subtitle = hasConnected
    ? configuredSubtitle === DEFAULT_COMPANY_HEADER_CONFIG.subtitle
      ? `Consolidated Statement (${reportGroups.length} Connected Milestones) | Official Audit Record`
      : `${configuredSubtitle} (${reportGroups.length} Connected Milestones)`
    : configuredSubtitle;

  const logoMimeType: 'image/png' | 'image/jpeg' | undefined = hasLogo
    ? companyHeader.logoMimeType === 'image/jpeg' ||
      companyHeader.logoDataUrl?.startsWith('data:image/jpeg') ||
      companyHeader.logoDataUrl?.startsWith('data:image/jpg')
      ? 'image/jpeg'
      : 'image/png'
    : undefined;

  const header: PreparedHeaderInfo = {
    hasLogo,
    logoDataUrl: hasLogo ? companyHeader.logoDataUrl : undefined,
    logoMimeType,
    logoWidth,
    logoHeight,
    companyName,
    reportTitle,
    address,
    contactLine,
    subtitle,
    codeBadge: retirement.code,
  };

  // --- Metadata ---
  const allDates = reportGroups.flatMap((g) => g.dailyRecords.map((r) => r.date)).sort();
  let periodText = 'Entire Retirement Duration';
  if (startDate && endDate) {
    periodText = `${formatDisplayDate(startDate)} to ${formatDisplayDate(endDate)}`;
  } else if (startDate) {
    periodText = `From ${formatDisplayDate(startDate)}`;
  } else if (endDate) {
    periodText = `Up to ${formatDisplayDate(endDate)}`;
  } else if (allDates.length > 0) {
    periodText = `${formatDisplayDate(allDates[0])} to ${formatDisplayDate(
      allDates[allDates.length - 1]
    )}`;
  }

  const dateGenerated = new Date().toLocaleDateString('en-GB');

  const metadataValuesById: Record<ReportMetadataFieldId, string> = {
    retirement: retirement.title || 'Untitled Retirement',
    project_site: retirement.project || 'N/A',
    period: periodText,
    site_engineer_owner: retirement.ownerName || 'Site Engineer',
    designation: retirement.ownerDesignation || 'Field Engineer',
    date_generated: dateGenerated,
  };

  const enabledFields = (reportMetadata.fields || []).filter((f) => f && f.enabled);
  const metadataItems: PreparedMetadataItem[] = enabledFields.map((field) => {
    const cleanLabel = (field.label || '').trim() || field.id.toUpperCase();
    const labelWithColon = cleanLabel.endsWith(':') ? cleanLabel : `${cleanLabel}:`;
    return {
      id: field.id,
      label: labelWithColon,
      value: metadataValuesById[field.id] || '',
    };
  });

  // --- Aggregations matching PDF exactly ---
  let totalDailyExpenditure = 0;
  const categorySummaryMap = new Map<string, PreparedCategorySummary>();
  const dailyDateMap = new Map<string, number>();

  reportGroups.forEach((group) => {
    group.dailyRecords.forEach((record) => {
      record.categories.forEach((cat) => {
        const catKey = cat.name.trim().toLowerCase();
        const existingCat = categorySummaryMap.get(catKey);
        if (existingCat) {
          existingCat.total += cat.subtotal;
        } else {
          categorySummaryMap.set(catKey, {
            displayName: cat.name.trim(),
            total: cat.subtotal,
          });
        }
      });

      totalDailyExpenditure += record.dailyTotal;
      const currentDailySum = dailyDateMap.get(record.date) || 0;
      dailyDateMap.set(record.date, currentDailySum + record.dailyTotal);
    });
  });

  let totalSupplementary = 0;
  let hasAnySupplementary = false;

  reportGroups.forEach((g) => {
    if (g.supplementary.length > 0) {
      hasAnySupplementary = true;
      totalSupplementary += g.supplementarySubtotal;
    }
  });

  const categorySummaries = Array.from(categorySummaryMap.values());
  const categorySummaryRows: [string, string][] = categorySummaries.map((c) => [
    c.displayName,
    formatNaira(c.total),
  ]);
  if (totalSupplementary > 0) {
    categorySummaryRows.push(['Supplementary', formatNaira(totalSupplementary)]);
  }

  const sortedSummaryDates = Array.from(dailyDateMap.keys()).sort();
  const dailySummaries: PreparedDailySummary[] = sortedSummaryDates.map((date) => ({
    date,
    displayDate: formatDisplayDate(date),
    total: dailyDateMap.get(date) || 0,
  }));
  const dailySummaryRows: [string, string][] = dailySummaries.map((d) => [
    d.displayDate,
    formatNaira(d.total),
  ]);

  const generalTotal = totalDailyExpenditure + totalSupplementary;
  const footerLabel = `myRet | Official Construction Expenditure Report | ${retirement.code}${
    hasConnected ? ' [Combined]' : ''
  }`;

  return {
    retirement,
    hasConnected,
    reportGroups,
    header,
    metadataItems,
    periodText,
    categorySummaries,
    dailySummaries,
    totalDailyExpenditure,
    totalSupplementary,
    hasAnySupplementary,
    generalTotal,
    categorySummaryRows,
    dailySummaryRows,
    footerLabel,
    dateGenerated,
  };
}
