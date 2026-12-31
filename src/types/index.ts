export type UserRole = 'OWNER' | 'REVIEWER';

export interface UserProfile {
  id: string;
  name: string;
  designation: string;
  phone: string;
  email: string;
  placement: string; // Current site / project placement
  avatarUrl?: string;
  role?: string; // 'admin' | 'tech-admin' | 'user'
}

export interface RetirementAccess {
  userId: string;
  userEmail: string;
  userName: string;
  role: UserRole;
  grantedAt: string;
}

export interface ExpenseItem {
  id: string;
  description: string;
  quantity: number;
  rate: number;
  amount: number; // quantity * rate
}

export interface Category {
  id: string;
  name: string;
  items: ExpenseItem[];
  subtotal: number; // sum of item amounts
}

export interface DailyRecord {
  id: string;
  retirementId: string;
  date: string; // YYYY-MM-DD
  categories: Category[];
  dailyTotal: number; // sum of category subtotals
  createdAt: string;
  updatedAt: string;
  baseUpdatedAt?: string; // Last synced cloud updatedAt timestamp
  deletedItemIds?: string[]; // Item IDs deleted locally while record syncStatus is pending
  hasSyncedToCloud?: boolean; // True once record has been synchronized with or hydrated from Supabase
  syncStatus: 'synced' | 'pending';
}

export interface SupplementaryEntry {
  id: string;
  retirementId: string;
  description: string;
  amount: number;
  createdAt: string;
  hasSyncedToCloud?: boolean;
  syncStatus: 'synced' | 'pending';
}

export interface ActivityLog {
  id: string;
  retirementId: string;
  userId: string;
  userName: string;
  action: string;
  details?: string;
  timestamp: string;
}

export interface Retirement {
  id: string; // Internal UUID
  code: string; // Human-friendly code: e.g. RET-7K4M2P
  title: string;
  project: string; // Project/Site name
  ownerId: string;
  ownerName: string;
  ownerDesignation: string;
  ownerPhone: string;
  createdAt: string;
  updatedAt: string;
  status: 'active' | 'in_trash';
  deletedAt?: string; // For 48-hour trash expiration
  access: RetirementAccess[];
  connectedRetirementIds: string[];
  isDemo?: boolean;
  hasSyncedToCloud?: boolean; // True once retirement has been synchronized with or hydrated from Supabase
  syncStatus: 'synced' | 'pending';
}

export interface RetirementTotals {
  dailyRetirementTotal: number;
  supplementaryTotal: number;
  generalTotal: number;
  categorySummaries: { category: string; total: number }[];
  dailySummaries: { date: string; total: number }[];
}

export type ActiveUtility =
  | 'retirement'
  | 'funds_received'
  | 'disbursements'
  | 'artisans'
  | 'central_expenditure'
  | 'hardcore'
  | 'overall_sites_retirement'
  | 'overall_summary'
  | 'project_report'
  | 'other_utilities'
  | 'user_management';

export type SyncOperationType =
  | 'UPSERT_RETIREMENT'
  | 'DELETE_RETIREMENT'
  | 'REMOVE_IMPORTED_RETIREMENT'
  | 'UPSERT_DAILY_RECORD'
  | 'DELETE_DAILY_RECORD'
  | 'UPSERT_SUPPLEMENTARY'
  | 'DELETE_SUPPLEMENTARY'
  | 'CONNECT_RETIREMENTS'
  | 'DISCONNECT_RETIREMENTS'
  | 'CLAIM_RETIREMENT'
  | 'UPDATE_PROFILE'
  | 'UPSERT_GLOBAL_SETTINGS'
  | 'UPSERT_FUNDING_BREAKDOWN'
  | 'DELETE_FUNDING_BREAKDOWN'
  | 'LINK_FUNDING_RETIREMENT'
  | 'UNLINK_FUNDING_RETIREMENT'
  | 'UPSERT_DISBURSEMENT'
  | 'DELETE_DISBURSEMENT'
  | 'UPSERT_ARTISAN_TABLE'
  | 'DELETE_ARTISAN_TABLE'
  | 'UPSERT_CENTRAL_EXPENDITURE'
  | 'DELETE_CENTRAL_EXPENDITURE'
  | 'UPSERT_HARDCORE_TABLE'
  | 'DELETE_HARDCORE_TABLE'
  | 'UPSERT_OVERALL_SITES_RETIREMENT'
  | 'DELETE_OVERALL_SITES_RETIREMENT'
  | 'UPSERT_OVERALL_SUMMARY'
  | 'DELETE_OVERALL_SUMMARY';

export interface CompanyHeaderConfig {
  companyName: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  subtitle?: string;
  logoDataUrl?: string;
  logoMimeType?: 'image/png' | 'image/jpeg';
  logoWidth?: number;
  logoHeight?: number;
  updatedAt: string;
  updatedBy?: string;
}

export type ReportMetadataFieldId =
  | 'retirement'
  | 'project_site'
  | 'period'
  | 'site_engineer_owner'
  | 'designation'
  | 'date_generated';

export interface ReportMetadataFieldConfig {
  id: ReportMetadataFieldId;
  label: string;
  enabled: boolean;
}

export interface ReportMetadataConfig {
  fields: ReportMetadataFieldConfig[];
  updatedAt: string;
  updatedBy?: string;
}

export interface SyncQueueItem {
  id: string; // Operation UUID
  type: SyncOperationType;
  entityId: string;
  retirementId?: string;
  payload: any;
  createdAt: string;
  retryCount: number;
  lastError?: string;
  status: 'pending' | 'syncing' | 'failed';
}

export interface SyncState {
  status: 'idle' | 'syncing' | 'synced' | 'pending' | 'offline' | 'error' | 'tables_missing';
  pendingCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
  tablesReady: boolean;
}

export interface OfflineAuthMeta {
  userId: string;
  email: string;
  lastValidatedAt: number; // Unix timestamp (ms) of last confirmed online Supabase validation
  accessToken?: string;
  refreshToken?: string;
  persistedSessionKey?: string;
  persistedSessionRaw?: string;
}

export type OfflineAccessEvaluation =
  | {
      status: 'valid';
      user: UserProfile;
      lastValidatedAt: number;
      remainingMs: number;
    }
  | {
      status: 'expired';
      user: UserProfile;
      lastValidatedAt: number;
      expiredAgoMs: number;
    }
  | {
      status: 'none';
    };

// --- Stage 1: Funds Received Breakdown ---

export type FundingBreakdownScope = 'admin' | 'site';

export interface FundingReceipt {
  id: string;
  date: string; // YYYY-MM-DD
  amount: number; // Non-negative amount in Naira
  comment: string;
  createdAt: string;
  updatedAt: string;
}

export interface FundingBreakdown {
  id: string; // Internal UUID
  code: string; // Human-friendly identifier: e.g. FND-7K4M2P
  name: string; // User-given breakdown name for clear identification when linking
  siteName: string; // Site/project name (matches Retirement.project for site scope)
  scope: FundingBreakdownScope; // 'admin' (company pool) or 'site' (site engineer)
  ownerId: string;
  ownerName: string;
  ownerDesignation: string;
  ownerEmail: string;
  receipts: FundingReceipt[];
  linkedRetirementIds: string[]; // Deduplicated stable Retirement IDs (site scope only)
  createdAt: string;
  updatedAt: string;
  isDemo?: boolean;
  hasSyncedToCloud?: boolean;
  syncStatus: 'synced' | 'pending';
}

export interface FundingBalanceSummary {
  scope: FundingBreakdownScope | 'mixed';
  siteName: string;
  hasDateRange: boolean;
  startDate?: string;
  endDate?: string;
  // Period figures (within [startDate, endDate] when range given, else all linked records)
  periodFundsReceived: number;
  periodSelectedRetirementExpenditure: number;
  periodCombinedLinkedExpenditure: number;
  periodDifferenceBalance: number;
  // Cumulative figures (up to endDate when endDate given, else all linked records)
  cumulativeFundsReceived: number;
  cumulativeSelectedRetirementExpenditure: number;
  cumulativeCombinedLinkedExpenditure: number;
  cumulativeDifferenceBalance: number;
  // Deduplicated linked entities included in calculation
  linkedBreakdowns: FundingBreakdown[];
  linkedRetirements: Retirement[];
  selectedRetirementId?: string;
}

// --- Stage 2: Admin Disbursement ---

export interface DisbursementEntry {
  id: string;
  dateOfRetirement?: string; // Optional YYYY-MM-DD
  dateOfTransfer: string; // Required YYYY-MM-DD
  amount: number; // Non-negative amount in Naira
  comment: string;
  createdAt: string;
  updatedAt: string;
}

export interface DisbursementTable {
  id: string; // Internal UUID
  code: string; // Human-friendly identifier: e.g. DSB-7K4M2P
  siteName: string; // Target site/project name
  engineerId?: string; // Optional stable auth/user ID of the site engineer
  engineerName: string; // Display name of the site engineer
  engineerEmail?: string; // Optional email for reliable matching when ID is unavailable
  entries: DisbursementEntry[];
  ownerId: string; // Admin user ID who owns/records this table
  ownerName: string;
  ownerDesignation: string;
  ownerEmail: string;
  createdAt: string;
  updatedAt: string;
  isDemo?: boolean;
  hasSyncedToCloud?: boolean;
  syncStatus: 'synced' | 'pending';
}

// --- Stage 3: Independent Artisan Tables ---

export type ArtisanColumnType = 'text' | 'date' | 'number' | 'amount';

export interface ArtisanColumn {
  id: string; // Stable column identifier (preserved across renames & type edits)
  label: string; // User-defined column header title
  type: ArtisanColumnType; // Only 'amount' columns contribute to financial totals
}

export interface ArtisanRow {
  id: string; // Stable row identifier
  values: Record<string, string | number>; // Keyed by ArtisanColumn.id
  createdAt: string;
  updatedAt: string;
}

export interface ArtisanTable {
  id: string; // Stable table identifier (preserved when renaming)
  code: string; // Human-friendly identifier: e.g. ART-7K4M2P
  name: string; // Default 'Artisan', user-renamable (e.g. 'Carpenter', 'Ironworker')
  siteName: string; // Optional site/project association
  columns: ArtisanColumn[]; // Ordered configurable columns (S/N is always auto-generated)
  rows: ArtisanRow[];
  ownerId: string;
  ownerName: string;
  ownerDesignation: string;
  ownerEmail: string;
  createdAt: string;
  updatedAt: string;
  isDemo?: boolean;
  hasSyncedToCloud?: boolean;
  syncStatus: 'synced' | 'pending';
}

export interface ArtisanTableTotals {
  tableId: string;
  tableCode: string;
  tableName: string;
  siteName: string;
  amountColumnTotals: Array<{
    columnId: string;
    label: string;
    total: number;
    incompatibleCount: number;
  }>;
  overallTotal: number;
  rowCount: number;
}

// --- Stage 4: Central Expenditure ---

export interface CentralExpenditureEntry {
  id: string;
  date: string; // YYYY-MM-DD
  description: string;
  amount: number; // Non-negative amount in Naira
  createdAt: string;
  updatedAt: string;
}

export interface CentralExpenditureTable {
  id: string; // Stable table identifier
  code: string; // Human-friendly identifier: e.g. CEN-7K4M2P
  name: string; // Default 'Central Expenditure'
  siteName: string; // Optional site/project association
  entries: CentralExpenditureEntry[];
  ownerId: string;
  ownerName: string;
  ownerDesignation: string;
  ownerEmail: string;
  createdAt: string;
  updatedAt: string;
  isDemo?: boolean;
  hasSyncedToCloud?: boolean;
  syncStatus: 'synced' | 'pending';
}

export interface CentralExpenditureSummary {
  tableId: string;
  tableCode: string;
  tableName: string;
  siteName: string;
  entryCount: number;
  total: number;
}

// --- Stage 4: Supply (internal identifiers retained for compatibility with existing HARDCORE records) ---

export type HardcoreBuiltInColumnRole = 'rate' | 'trips' | 'amount';

export interface HardcoreColumn {
  id: string; // Stable column ID ('hardcore_rate' | 'hardcore_trips' | 'hardcore_amount' for built-in, UUID for custom)
  label: string; // User-defined column header title (defaults: Rate, Quantity, Amount)
  type: ArtisanColumnType; // Built-in Rate/Amount are 'amount', Quantity is 'number'; custom columns allow text/date/number/amount
  builtInRole?: HardcoreBuiltInColumnRole; // Locks calculation role & prevents deletion/incompatible type change
}

export interface HardcoreEntry {
  id: string;
  rate: number; // Non-negative monetary value in Naira
  trips: number; // Quantity (non-negative whole or decimal value; field name retained for compatibility)
  amount: number; // Calculated: Rate × Quantity
  customValues?: Record<string, string | number>; // Optional custom column values keyed by HardcoreColumn.id
  createdAt: string;
  updatedAt: string;
}

export interface HardcoreTable {
  id: string; // Stable table identifier
  code: string; // Human-friendly identifier: e.g. HDC-7K4M2P
  name: string; // Default 'Supply' (existing HARDCORE & custom names preserved)
  siteName: string; // Optional site/project association
  columns?: HardcoreColumn[]; // Optional configurable column layout (defaults to Rate, Quantity, Amount)
  entries: HardcoreEntry[];
  ownerId: string;
  ownerName: string;
  ownerDesignation: string;
  ownerEmail: string;
  createdAt: string;
  updatedAt: string;
  isDemo?: boolean;
  hasSyncedToCloud?: boolean;
  syncStatus: 'synced' | 'pending';
}

export interface HardcoreAmountColumnTotal {
  columnId: string;
  label: string;
  total: number;
  incompatibleCount: number;
  isBuiltInAmount: boolean;
}

export interface HardcoreTableTotals {
  tableId: string;
  tableCode: string;
  tableName: string;
  siteName: string;
  entryCount: number;
  totalTrips: number;
  baseAmountTotal: number;
  customAmountTotals: HardcoreAmountColumnTotal[];
  amountColumnTotals: HardcoreAmountColumnTotal[];
  hasMultipleAmountColumns: boolean;
  overallTotal: number;
}

export interface HardcoreSummary {
  tableId: string;
  tableCode: string;
  tableName: string;
  siteName: string;
  entryCount: number;
  totalTrips: number;
  baseAmountTotal?: number;
  customAmountTotals?: HardcoreAmountColumnTotal[];
  amountColumnCount?: number;
  total: number;
}

// --- Stage 5: Overall Sites Retirement (Admin-only, independent manual consolidation) ---

export interface OverallSitesCategory {
  id: string; // Stable category identifier
  name: string; // Category of Works label (e.g. Excavation, Blockwork)
  subtotal: number; // Manually entered non-negative amount in Naira
  createdAt: string;
  updatedAt: string;
}

export interface OverallSitesSiteEntry {
  id: string; // Stable site identifier within the table
  siteName: string; // e.g. Maraku, Darmawa
  categories: OverallSitesCategory[]; // Ordered categories belonging to this site
  createdAt: string;
  updatedAt: string;
}

export interface OverallSitesRetirementTable {
  id: string; // Stable table identifier
  code: string; // Human-friendly identifier: e.g. OSR-7K4M2P
  name: string; // Default 'Overall Sites Retirement'
  sites: OverallSitesSiteEntry[]; // Ordered site groups
  ownerId: string; // Admin user ID
  ownerName: string;
  ownerDesignation: string;
  ownerEmail: string;
  createdAt: string;
  updatedAt: string;
  isDemo?: boolean;
  hasSyncedToCloud?: boolean;
  syncStatus: 'synced' | 'pending';
}

export interface OverallSitesSiteTotal {
  siteId: string;
  serialNumber: number;
  siteName: string;
  categoryCount: number;
  siteTotal: number;
}

export interface OverallSitesRetirementSummary {
  tableId: string;
  tableCode: string;
  tableName: string;
  siteCount: number;
  categoryCount: number;
  siteTotals: OverallSitesSiteTotal[];
  overallTotal: number;
}

export interface OverallSitesFlatRow {
  siteId: string;
  siteIndex: number; // 0-based group index for alternating #FDEADA / #DBEEF3 shading
  serialNumber: number; // 1-based serial number
  siteName: string;
  categoryId: string | null; // null only when a site has 0 categories yet
  categoryName: string;
  categorySubtotal: number;
  siteTotal: number;
  isFirstInSite: boolean;
  isLastInSite: boolean;
  siteRowSpan: number; // Number of rows belonging to this site group
  shadeHex: string; // 'FDEADA' (even siteIndex) or 'DBEEF3' (odd siteIndex)
}

// --- Stage 6: Overall Summary and Executive Summary (Admin-only) ---

export type OverallSummaryExpenditureSourceType =
  | 'overall_sites_retirement'
  | 'artisan'
  | 'central_expenditure'
  | 'supply';

export interface OverallSummaryExpenditureLink {
  sourceType: OverallSummaryExpenditureSourceType;
  sourceId: string; // Stable source table UUID
  addedAt: string;
  cachedName?: string; // Last-known name for missing-source warning clarity
  cachedCode?: string; // Last-known code for missing-source warning clarity
}

export interface OverallSummaryFundingLink {
  fundingId: string; // Stable Admin FundingBreakdown UUID
  addedAt: string;
  cachedName?: string;
  cachedCode?: string;
}

export interface OverallSummary {
  id: string; // Stable summary UUID
  code: string; // Human-friendly identifier: OSM-XXXXXX
  name: string; // e.g. 'December Project Summary'
  expenditureLinks: OverallSummaryExpenditureLink[]; // Ordered, deduplicated by (sourceType, sourceId)
  fundingLinks: OverallSummaryFundingLink[]; // Ordered, deduplicated by fundingId (Admin scope only)
  comment: string; // Executive Summary comment entered by Admin
  ownerId: string; // Admin user ID
  ownerName: string;
  ownerDesignation: string;
  ownerEmail: string;
  createdAt: string;
  updatedAt: string;
  isDemo?: boolean;
  hasSyncedToCloud?: boolean;
  syncStatus: 'synced' | 'pending';
}

export type OverallSummaryDateSupport = 'dated' | 'undated' | 'partial';

export interface ResolvedExpenditureSource {
  key: string; // Canonical `${sourceType}:${sourceId}`
  sourceType: OverallSummaryExpenditureSourceType;
  sourceTypeLabel: string;
  sourceId: string;
  code: string;
  name: string;
  siteName?: string;
  status: 'resolved' | 'missing';
  allTimeTotal: number; // Reused Stage 3-5 total accessor result (0 only when missing & flagged separately)
  dateSupport: OverallSummaryDateSupport;
  dateNote?: string;
  periodTotal: number | null; // Null when a date range is active and source is undated/partial
  cumulativeTotal: number | null; // Null when an endDate is active and source is undated/partial
}

export interface ResolvedFundingSource {
  fundingId: string;
  code: string;
  name: string;
  siteName?: string;
  status: 'resolved' | 'missing' | 'non_admin_excluded';
  receipts: FundingReceipt[];
  periodReceipts: FundingReceipt[];
  cumulativeReceipts: FundingReceipt[];
  allTimeTotal: number;
  periodTotal: number;
  cumulativeTotal: number;
}

export interface PreparedOverallSummaryData {
  summary: OverallSummary;
  hasDateRange: boolean;
  startDate?: string;
  endDate?: string;
  periodLabel: string;
  expenditureRows: ResolvedExpenditureSource[];
  fundingSources: ResolvedFundingSource[];
  missingExpenditureCount: number;
  missingFundingCount: number;
  excludedNonAdminFundingCount: number;
  undatedExpenditureSources: ResolvedExpenditureSource[];
  canCalculateReliablePeriodBalance: boolean;
  canCalculateReliableCumulativeBalance: boolean;
  dateLimitationNotice: string | null;
  // All-time (complete) Executive Summary figures
  totalFundsReceived: number;
  totalExpenditure: number; // Grand Total Summary (all linked resolved expenditure sources)
  differenceBalance: number; // Signed: totalFundsReceived - totalExpenditure
  // Period figures (bounded by [startDate, endDate] when date range provided)
  periodFundsReceived: number;
  periodDatedExpenditure: number;
  periodTotalExpenditure: number | null;
  periodDifferenceBalance: number | null;
  // Cumulative figures (up to endDate when provided; else all linked records)
  cumulativeFundsReceived: number;
  cumulativeDatedExpenditure: number;
  cumulativeTotalExpenditure: number | null;
  cumulativeDifferenceBalance: number | null;
  // Authoritative display figures consumed identically by UI, PDF, and DOCX
  activeFundsReceived: number;
  activeExpenditure: number;
  activeDifferenceBalance: number;
  activeScopeLabel: string;
}


