/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// Minimal offline browser environment shim for Node execution
const lsData = new Map<string, string>();
const mockLocalStorage = {
  getItem: (k: string) => (lsData.has(k) ? lsData.get(k)! : null),
  setItem: (k: string, v: string) => {
    lsData.set(k, String(v));
  },
  removeItem: (k: string) => {
    lsData.delete(k);
  },
  clear: () => {
    lsData.clear();
  },
  key: (i: number) => Array.from(lsData.keys())[i] ?? null,
  get length() {
    return lsData.size;
  },
};

Object.defineProperty(globalThis, 'localStorage', { value: mockLocalStorage, configurable: true });
Object.defineProperty(globalThis, 'window', {
  value: {
    localStorage: mockLocalStorage,
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  },
  configurable: true,
});
Object.defineProperty(globalThis, 'navigator', {
  value: { onLine: false },
  configurable: true,
});

if (typeof globalThis.CustomEvent === 'undefined') {
  (globalThis as any).CustomEvent = class CustomEvent {
    type: string;
    detail: any;
    constructor(type: string, opts?: any) {
      this.type = type;
      this.detail = opts?.detail;
    }
  };
}

import { jsPDF } from 'jspdf';
import type {
  ArtisanTable,
  CentralExpenditureTable,
  DisbursementTable,
  FundingBreakdown,
  HardcoreTable,
  OverallSitesRetirementTable,
  OverallSummary,
} from '../src/types';
import { formatNaira } from '../src/utils/currency';
import { calculateReceiptTotal, formatSignedNaira } from '../src/utils/fundingCalculations';
import {
  HARDCORE_AMOUNT_COL_ID,
  HARDCORE_RATE_COL_ID,
  HARDCORE_TRIPS_COL_ID,
  calculateHardcoreRowAmount,
  getHardcoreTableTotal,
} from '../src/utils/hardcoreCalculations';
import { getOverallSitesRetirementTotal } from '../src/utils/overallSitesCalculations';
import {
  OVERALL_SUMMARY_COLORS,
  deduplicateExpenditureLinks,
  deduplicateFundingLinks,
  generateOverallSummaryCode,
  prepareOverallSummaryData,
} from '../src/utils/overallSummaryCalculations';
import {
  generateOverallSummaryDOCX,
  generateOverallSummaryPDF,
} from '../src/utils/overallSummaryExport';
import { storage } from '../src/utils/storage';
import { syncService } from '../src/utils/syncService';

// Hook jsPDF instance text calls to verify exact drawn strings, page numbers, and alignment
const activePdfCapture: { list: Array<{ page: number; text: string; align?: string }> | null } = { list: null };
(jsPDF as any).API.events.push([
  'initialized',
  function (this: any) {
    const origText = this.text;
    this.text = function (text: any, x?: any, y?: any, opts?: any, ...rest: any[]) {
      if (activePdfCapture.list) {
        const page =
          typeof this.internal?.getCurrentPageInfo === 'function'
            ? this.internal.getCurrentPageInfo().pageNumber
            : 1;
        const align = opts && typeof opts === 'object' ? opts.align : undefined;
        const pushStr = (s: any) => {
          if (typeof s === 'string') activePdfCapture.list!.push({ page, text: s, align });
        };
        if (Array.isArray(text)) text.forEach(pushStr);
        else pushStr(text);
      }
      return origText.call(this, text, x, y, opts, ...rest);
    };
  },
]);

function spyPdfText() {
  const captured: Array<{ page: number; text: string; align?: string }> = [];
  activePdfCapture.list = captured;
  return {
    captured,
    restore: () => {
      activePdfCapture.list = null;
    },
  };
}

function extractDocxXml(blobBytes: Uint8Array): { docXml: string; footerXml: string } {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osm-docx-'));
  const tmpFile = path.join(tmpDir, 'out.docx');
  try {
    fs.writeFileSync(tmpFile, blobBytes);
    const docXml = execFileSync('unzip', ['-p', tmpFile, 'word/document.xml'], { encoding: 'utf8' });
    const entries = execFileSync('unzip', ['-Z1', tmpFile], { encoding: 'utf8' }).split('\n');
    const ftr = entries.find((e) => e.startsWith('word/footer') && e.endsWith('.xml'));
    const footerXml = ftr
      ? execFileSync('unzip', ['-p', tmpFile, ftr.trim()], { encoding: 'utf8' })
      : '';
    return { docXml, footerXml };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const now = '2026-12-20T10:00:00.000Z';
const ADMIN_ID = 'admin-001';
const ENGINEER_ID = 'eng-002';

function seedReferenceSources() {
  lsData.clear();

  // Cached Company Header + Customised Metadata
  storage.saveCompanyHeaderConfig({
    companyName: 'Apex Civil Engineering Ltd',
    address: 'Plot 12 Ahmadu Bello Way, Abuja',
    phone: '+234 800 123 4567',
    email: 'accounts@apexcivil.ng',
    website: 'apexcivil.ng',
    logoDataUrl: '',
    logoWidth: 180,
    logoHeight: 60,
    updatedAt: now,
  });

  // 1. Overall Sites Retirement = ₦9,145,717 (Maraku 4,320,840 + Darmawa 4,824,877)
  const osr: OverallSitesRetirementTable = {
    id: 'osr-1',
    code: 'OSR-M4RK23',
    name: 'Overall Sites Retirement',
    ownerId: ADMIN_ID,
    ownerName: 'Project Director',
    ownerDesignation: 'Admin',
    ownerEmail: 'admin@example.com',
    createdAt: now,
    updatedAt: now,
    syncStatus: 'pending',
    sites: [
      {
        id: 's-maraku',
        siteName: 'Maraku',
        createdAt: now,
        updatedAt: now,
        categories: [
          { id: 'c1', name: 'Substructure', subtotal: 1417820, createdAt: now, updatedAt: now },
          { id: 'c2', name: 'Superstructure', subtotal: 1639520, createdAt: now, updatedAt: now },
          { id: 'c3', name: 'Finishing', subtotal: 1263500, createdAt: now, updatedAt: now },
        ],
      },
      {
        id: 's-darmawa',
        siteName: 'Darmawa',
        createdAt: now,
        updatedAt: now,
        categories: [
          { id: 'c4', name: 'Foundation', subtotal: 1782377, createdAt: now, updatedAt: now },
          { id: 'c5', name: 'MEP Works', subtotal: 3042500, createdAt: now, updatedAt: now },
        ],
      },
    ],
  };
  storage.saveOverallSitesRetirementTable(osr);

  // 2. Artisan 1: Carpenter with multiple custom Amount columns = ₦4,850,000
  const carpenter: ArtisanTable = {
    id: 'art-carpenter',
    code: 'ART-CRP234',
    name: 'Carpenter',
    siteName: 'All Sites',
    ownerId: ADMIN_ID,
    ownerName: 'Project Director',
    ownerDesignation: 'Admin',
    ownerEmail: 'admin@example.com',
    createdAt: now,
    updatedAt: now,
    syncStatus: 'pending',
    columns: [
      { id: 'col_date', label: 'Date', type: 'date' },
      { id: 'col_desc', label: 'Work', type: 'text' },
      { id: 'col_amt1', label: 'Labour Amount', type: 'amount' },
      { id: 'col_amt2', label: 'Bonus Amount', type: 'amount' },
    ],
    rows: [
      {
        id: 'r1',
        values: {
          col_date: '2026-12-05',
          col_desc: 'Formwork',
          col_amt1: 2500000,
          col_amt2: 350000,
        },
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'r2',
        values: {
          col_date: '2026-12-18',
          col_desc: 'Roof Timber',
          col_amt1: 1800000,
          col_amt2: 200000,
        },
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
  storage.saveArtisanTable(carpenter);

  // 3. Artisan 2: Ironworker = ₦5,072,890
  const ironworker: ArtisanTable = {
    id: 'art-ironworker',
    code: 'ART-IRN567',
    name: 'Ironworker',
    siteName: 'All Sites',
    ownerId: ADMIN_ID,
    ownerName: 'Project Director',
    ownerDesignation: 'Admin',
    ownerEmail: 'admin@example.com',
    createdAt: now,
    updatedAt: now,
    syncStatus: 'pending',
    columns: [
      { id: 'col_date', label: 'Date', type: 'date' },
      { id: 'col_amt', label: 'Amount', type: 'amount' },
    ],
    rows: [
      {
        id: 'r3',
        values: { col_date: '2026-12-10', col_amt: 3000000 },
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'r4',
        values: { col_date: '2026-12-22', col_amt: 2072890 },
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
  storage.saveArtisanTable(ironworker);

  // 4. Central Expenditure = ₦350,000
  const central: CentralExpenditureTable = {
    id: 'cen-1',
    code: 'CEN-HQ8899',
    name: 'Central Expenditure',
    siteName: 'Head Office',
    ownerId: ADMIN_ID,
    ownerName: 'Project Director',
    ownerDesignation: 'Admin',
    ownerEmail: 'admin@example.com',
    createdAt: now,
    updatedAt: now,
    syncStatus: 'pending',
    entries: [
      { id: 'ce1', date: '2026-12-03', description: 'Generator Diesel', amount: 150000, createdAt: now, updatedAt: now },
      { id: 'ce2', date: '2026-12-19', description: 'Logistics', amount: 200000, createdAt: now, updatedAt: now },
    ],
  };
  storage.saveCentralExpenditureTable(central);

  // 5. Supply (with fractional Quantity AND custom Amount column) = ₦480,000
  // Row 1: 100,000 * 2.5 = 250,000; Row 2: 80,000 * 1.75 = 140,000; Custom offload fee = 90,000 -> 480,000
  const supply: HardcoreTable = {
    id: 'sup-1',
    code: 'HDC-SUP345',
    name: 'Supply',
    siteName: 'Maraku',
    ownerId: ADMIN_ID,
    ownerName: 'Project Director',
    ownerDesignation: 'Admin',
    ownerEmail: 'admin@example.com',
    createdAt: now,
    updatedAt: now,
    syncStatus: 'pending',
    columns: [
      { id: HARDCORE_RATE_COL_ID, label: 'Rate', type: 'amount', builtInRole: 'rate' },
      { id: HARDCORE_TRIPS_COL_ID, label: 'Quantity', type: 'number', builtInRole: 'trips' },
      { id: HARDCORE_AMOUNT_COL_ID, label: 'Amount', type: 'amount', builtInRole: 'amount' },
      { id: 'col_offload', label: 'Offloading Fee', type: 'amount' },
    ],
    entries: [
      {
        id: 'se1',
        rate: 100000,
        trips: 2.5,
        amount: calculateHardcoreRowAmount(100000, 2.5),
        customValues: { col_offload: 50000 },
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'se2',
        rate: 80000,
        trips: 1.75,
        amount: calculateHardcoreRowAmount(80000, 1.75),
        customValues: { col_offload: 40000 },
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
  storage.saveHardcoreTable(supply);

  // 6. Admin Company Funds Received Breakdowns (2 breakdowns totaling ₦25,000,000)
  const adminFnd1: FundingBreakdown = {
    id: 'fnd-admin-1',
    code: 'FND-ADM111',
    name: 'December Client Tranche 1',
    siteName: 'Company Pool',
    scope: 'admin',
    ownerId: ADMIN_ID,
    ownerName: 'Project Director',
    ownerDesignation: 'Admin',
    ownerEmail: 'admin@example.com',
    linkedRetirementIds: [],
    createdAt: now,
    updatedAt: now,
    syncStatus: 'pending',
    receipts: [
      { id: 'fr1', date: '2026-12-01', amount: 15000000, comment: 'Mobilisation', createdAt: now, updatedAt: now },
    ],
  };
  const adminFnd2: FundingBreakdown = {
    id: 'fnd-admin-2',
    code: 'FND-ADM222',
    name: 'December Client Tranche 2',
    siteName: 'Company Pool',
    scope: 'admin',
    ownerId: ADMIN_ID,
    ownerName: 'Project Director',
    ownerDesignation: 'Admin',
    ownerEmail: 'admin@example.com',
    linkedRetirementIds: [],
    createdAt: now,
    updatedAt: now,
    syncStatus: 'pending',
    receipts: [
      { id: 'fr2', date: '2026-12-15', amount: 10000000, comment: 'Interim cert', createdAt: now, updatedAt: now },
    ],
  };
  // Site Engineer funding (MUST NEVER be included in Admin Overall Summary!)
  const siteFnd: FundingBreakdown = {
    id: 'fnd-site-1',
    code: 'FND-SIT999',
    name: 'Maraku Engineer Funding',
    siteName: 'Maraku',
    scope: 'site',
    ownerId: ENGINEER_ID,
    ownerName: 'Site Engineer',
    ownerDesignation: 'Engineer',
    ownerEmail: 'eng@example.com',
    linkedRetirementIds: [],
    createdAt: now,
    updatedAt: now,
    syncStatus: 'pending',
    receipts: [
      { id: 'fr3', date: '2026-12-02', amount: 5000000, comment: 'Site transfer', createdAt: now, updatedAt: now },
    ],
  };
  storage.saveFundingBreakdown(adminFnd1);
  storage.saveFundingBreakdown(adminFnd2);
  storage.saveFundingBreakdown(siteFnd);

  // 7. Admin Disbursement (MUST NEVER contribute to expenditure!)
  const disb: DisbursementTable = {
    id: 'dsb-1',
    code: 'DSB-111222',
    siteName: 'Maraku',
    engineerId: ENGINEER_ID,
    engineerName: 'Site Engineer',
    ownerId: ADMIN_ID,
    ownerName: 'Project Director',
    ownerDesignation: 'Admin',
    ownerEmail: 'admin@example.com',
    createdAt: now,
    updatedAt: now,
    syncStatus: 'pending',
    entries: [
      { id: 'de1', dateOfTransfer: '2026-12-02', amount: 5000000, comment: 'Disbursed to Maraku', createdAt: now, updatedAt: now },
    ],
  };
  storage.saveDisbursement(disb);

  return { osr, carpenter, ironworker, central, supply, adminFnd1, adminFnd2, siteFnd, disb };
}

let passed = 0;
async function check(label: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`PASS [${passed}]: ${label}`);
}

async function main() {
  // 1-10: Creation, independent summaries, manual linking, deduplication, safe unlinking
  await check('Code generator creates OSM-XXXXXX without ambiguous characters', () => {
    for (let i = 0; i < 20; i++) {
      assert.match(generateOverallSummaryCode(), /^OSM-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);
    }
  });

  await check('Create two independent Overall Summaries, link all 4 source types & multiple Admin fundings, deduplicate links, share sources across summaries', () => {
    const s = seedReferenceSources();

    const summaryA: OverallSummary = {
      id: 'osm-a',
      code: 'OSM-DEC001',
      name: 'December Project Summary',
      ownerId: ADMIN_ID,
      ownerName: 'Project Director',
      ownerDesignation: 'Admin',
      ownerEmail: 'admin@example.com',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
      comment: 'All major December works reconciled within budget.',
      // Deliberately include duplicates to verify deduplication!
      expenditureLinks: [
        { sourceType: 'overall_sites_retirement', sourceId: s.osr.id, addedAt: now },
        { sourceType: 'overall_sites_retirement', sourceId: s.osr.id, addedAt: now }, // duplicate
        { sourceType: 'artisan', sourceId: s.carpenter.id, addedAt: now },
        { sourceType: 'artisan', sourceId: s.ironworker.id, addedAt: now },
        { sourceType: 'central_expenditure', sourceId: s.central.id, addedAt: now },
        { sourceType: 'supply', sourceId: s.supply.id, addedAt: now },
        { sourceType: 'supply', sourceId: s.supply.id, addedAt: now }, // duplicate
      ],
      fundingLinks: [
        { fundingId: s.adminFnd1.id, addedAt: now },
        { fundingId: s.adminFnd2.id, addedAt: now },
        { fundingId: s.adminFnd1.id, addedAt: now }, // duplicate
      ],
    };

    const summaryB: OverallSummary = {
      id: 'osm-b',
      code: 'OSM-NTH002',
      name: 'North Region Summary',
      ownerId: ADMIN_ID,
      ownerName: 'Project Director',
      ownerDesignation: 'Admin',
      ownerEmail: 'admin@example.com',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
      comment: 'Focused subset summary.',
      expenditureLinks: [
        { sourceType: 'artisan', sourceId: s.carpenter.id, addedAt: now }, // shared with summaryA
        { sourceType: 'supply', sourceId: s.supply.id, addedAt: now }, // shared with summaryA
      ],
      fundingLinks: [{ fundingId: s.adminFnd1.id, addedAt: now }], // shared with summaryA
    };

    const savedA = storage.saveOverallSummary(summaryA);
    const savedB = storage.saveOverallSummary(summaryB);

    assert.equal(savedA.expenditureLinks.length, 5, 'Duplicate expenditure links must be deduplicated');
    assert.equal(savedA.fundingLinks.length, 2, 'Duplicate funding links must be deduplicated');
    assert.equal(storage.getOverallSummaries({ ownerId: ADMIN_ID }).length, 2);

    const prepA = storage.prepareOverallSummary(savedA)!;
    const prepB = storage.prepareOverallSummary(savedB)!;

    // Reference example Grand Total = 9,145,717 + 4,850,000 + 5,072,890 + 350,000 + 480,000 = 19,898,607
    assert.equal(prepA.totalExpenditure, 19898607);
    assert.equal(formatNaira(prepA.totalExpenditure), '₦19,898,607');
    assert.equal(prepA.totalFundsReceived, 25000000);
    assert.equal(prepA.differenceBalance, 5101393);
    assert.equal(formatSignedNaira(prepA.differenceBalance), '₦5,101,393');

    // Summary B independent totals (Carpenter 4,850,000 + Supply 480,000 = 5,330,000)
    assert.equal(prepB.totalExpenditure, 5330000);
    assert.equal(prepB.totalFundsReceived, 15000000);
    assert.equal(prepB.differenceBalance, 9670000);

    // Removing a link from summaryB must preserve original Supply table AND summaryA
    storage.saveOverallSummary({
      ...savedB,
      expenditureLinks: savedB.expenditureLinks.filter((l) => l.sourceId !== s.supply.id),
    });
    assert.ok(storage.getHardcoreTableById(s.supply.id), 'Original Supply table must remain intact');
    assert.equal(storage.prepareOverallSummary('osm-b')!.totalExpenditure, 4850000);
    assert.equal(storage.prepareOverallSummary('osm-a')!.totalExpenditure, 19898607);
  });

  // 13-15: Positive, zero, and negative balances preserved without clamping
  await check('Positive, zero, and negative balances are preserved accurately without clamping', () => {
    const s = seedReferenceSources();
    const base: OverallSummary = {
      id: 'osm-bal',
      code: 'OSM-BAL123',
      name: 'Balance Test',
      ownerId: ADMIN_ID,
      ownerName: 'Admin',
      ownerDesignation: 'Admin',
      ownerEmail: 'a@b.c',
      comment: '',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
      expenditureLinks: [
        { sourceType: 'overall_sites_retirement', sourceId: s.osr.id, addedAt: now },
        { sourceType: 'artisan', sourceId: s.carpenter.id, addedAt: now },
        { sourceType: 'artisan', sourceId: s.ironworker.id, addedAt: now },
        { sourceType: 'central_expenditure', sourceId: s.central.id, addedAt: now },
        { sourceType: 'supply', sourceId: s.supply.id, addedAt: now },
      ],
      fundingLinks: [{ fundingId: s.adminFnd1.id, addedAt: now }], // 15,000,000 vs 19,898,607 => -4,898,607
    };

    // Negative balance
    const negPrep = storage.prepareOverallSummary(base)!;
    assert.equal(negPrep.differenceBalance, -4898607);
    assert.equal(formatSignedNaira(negPrep.differenceBalance), '-₦4,898,607');

    // Zero balance (create exact-match funding of 350,000 vs Central Expenditure 350,000)
    const exactFnd: FundingBreakdown = {
      ...s.adminFnd1,
      id: 'fnd-exact',
      code: 'FND-EXACT1',
      name: 'Exact Match Funding',
      receipts: [{ id: 'fe1', date: '2026-12-10', amount: 350000, comment: 'Exact', createdAt: now, updatedAt: now }],
    };
    storage.saveFundingBreakdown(exactFnd);
    const zeroPrep = storage.prepareOverallSummary({
      ...base,
      expenditureLinks: [{ sourceType: 'central_expenditure', sourceId: s.central.id, addedAt: now }],
      fundingLinks: [{ fundingId: exactFnd.id, addedAt: now }],
    })!;
    assert.equal(zeroPrep.differenceBalance, 0);
    assert.equal(formatSignedNaira(zeroPrep.differenceBalance), '₦0');
  });

  // 16-21: Live source edits, Disbursements excluded, Site Engineer funding excluded, missing source flagged
  await check('Source edits update linked summary; Site Engineer funding & Disbursements excluded; deleted source flagged', () => {
    const s = seedReferenceSources();
    const summary: OverallSummary = {
      id: 'osm-live',
      code: 'OSM-LIV234',
      name: 'Live Updates Test',
      ownerId: ADMIN_ID,
      ownerName: 'Admin',
      ownerDesignation: 'Admin',
      ownerEmail: 'a@b.c',
      comment: '',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
      expenditureLinks: [
        { sourceType: 'central_expenditure', sourceId: s.central.id, addedAt: now, cachedName: s.central.name, cachedCode: s.central.code },
        { sourceType: 'supply', sourceId: s.supply.id, addedAt: now, cachedName: s.supply.name, cachedCode: s.supply.code },
      ],
      // Even if a site funding ID were somehow injected, it must be excluded from Admin totals!
      fundingLinks: [
        { fundingId: s.adminFnd1.id, addedAt: now },
        { fundingId: s.siteFnd.id, addedAt: now },
      ],
    };
    storage.saveOverallSummary(summary);

    const before = storage.prepareOverallSummary(summary.id)!;
    assert.equal(before.totalExpenditure, 830000); // 350,000 + 480,000 (Disbursement 5,000,000 excluded!)
    assert.equal(before.totalFundsReceived, 15000000); // Site funding 5,000,000 strictly excluded!
    assert.equal(before.excludedNonAdminFundingCount, 1);

    // Edit Supply fractional Quantity from 2.5 -> 3.5 (+100,000)
    const editedSupply: HardcoreTable = {
      ...s.supply,
      entries: [
        { ...s.supply.entries[0], trips: 3.5, amount: calculateHardcoreRowAmount(100000, 3.5) },
        s.supply.entries[1],
      ],
    };
    storage.saveHardcoreTable(editedSupply);
    assert.equal(getHardcoreTableTotal(editedSupply), 580000);
    assert.equal(storage.prepareOverallSummary(summary.id)!.totalExpenditure, 930000);

    // Delete Central Expenditure -> linked summary must flag missing source clearly (not silently treat as valid zero)
    storage.deleteCentralExpenditureTable(s.central.id);
    const afterDelete = storage.prepareOverallSummary(summary.id)!;
    assert.equal(afterDelete.missingExpenditureCount, 1);
    const missingRow = afterDelete.expenditureRows.find((r) => r.sourceId === s.central.id)!;
    assert.equal(missingRow.status, 'missing');
    assert.equal(afterDelete.totalExpenditure, 580000);
  });

  // 29-30: Reporting periods for dated sources & transparent handling of undated sources
  await check('Date-range filtering computes Period & Cumulative totals for dated sources and flags undated sources without inventing dates', () => {
    const s = seedReferenceSources();

    // Case A: All linked sources are fully dated (Carpenter + Ironworker + Central + Admin Funding)
    const datedSummary: OverallSummary = {
      id: 'osm-dated',
      code: 'OSM-DAT123',
      name: 'Dated Sources Summary',
      ownerId: ADMIN_ID,
      ownerName: 'Admin',
      ownerDesignation: 'Admin',
      ownerEmail: 'a@b.c',
      comment: '',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
      expenditureLinks: [
        { sourceType: 'artisan', sourceId: s.carpenter.id, addedAt: now },
        { sourceType: 'artisan', sourceId: s.ironworker.id, addedAt: now },
        { sourceType: 'central_expenditure', sourceId: s.central.id, addedAt: now },
      ],
      fundingLinks: [
        { fundingId: s.adminFnd1.id, addedAt: now }, // 2026-12-01: 15,000,000
        { fundingId: s.adminFnd2.id, addedAt: now }, // 2026-12-15: 10,000,000
      ],
    };

    // Range: 2026-12-10 to 2026-12-20
    // Period Funds: 10,000,000 (Dec 15)
    // Cumulative Funds (<= Dec 20): 25,000,000 (Dec 1 + Dec 15)
    // Period Expenditure: Carpenter Dec 18 (2,000,000) + Ironworker Dec 10 (3,000,000) + Central Dec 19 (200,000) = 5,200,000
    // Cumulative Expenditure (<= Dec 20): Carpenter (4,850,000) + Ironworker Dec 10 (3,000,000; Dec 22 excluded!) + Central (350,000) = 8,200,000
    const prepDated = storage.prepareOverallSummary(datedSummary, {
      startDate: '2026-12-10',
      endDate: '2026-12-20',
    })!;

    assert.equal(prepDated.canCalculateReliablePeriodBalance, true);
    assert.equal(prepDated.canCalculateReliableCumulativeBalance, true);
    assert.equal(prepDated.dateLimitationNotice, null);
    assert.equal(prepDated.periodFundsReceived, 10000000);
    assert.equal(prepDated.periodTotalExpenditure, 5200000);
    assert.equal(prepDated.periodDifferenceBalance, 4800000);
    assert.equal(prepDated.cumulativeFundsReceived, 25000000);
    assert.equal(prepDated.cumulativeTotalExpenditure, 8200000);
    assert.equal(prepDated.cumulativeDifferenceBalance, 16800000);

    // Case B: Include undated Overall Sites Retirement + undated Supply
    const mixedSummary: OverallSummary = {
      ...datedSummary,
      id: 'osm-mixed',
      expenditureLinks: [
        ...datedSummary.expenditureLinks,
        { sourceType: 'overall_sites_retirement', sourceId: s.osr.id, addedAt: now },
        { sourceType: 'supply', sourceId: s.supply.id, addedAt: now },
      ],
    };
    const prepMixed = storage.prepareOverallSummary(mixedSummary, {
      startDate: '2026-12-10',
      endDate: '2026-12-20',
    })!;
    assert.equal(prepMixed.canCalculateReliablePeriodBalance, false);
    assert.equal(prepMixed.undatedExpenditureSources.length, 2);
    assert.equal(prepMixed.periodTotalExpenditure, null);
    assert.equal(prepMixed.periodDifferenceBalance, null);
    assert.equal(prepMixed.periodDatedExpenditure, 5200000);
    assert.ok(prepMixed.dateLimitationNotice && prepMixed.dateLimitationNotice.includes('Overall Sites Retirement'));
    assert.ok(prepMixed.dateLimitationNotice.includes('Supply'));
  });

  // 22-28: Refined PDF & DOCX presentation — white tables, centered titles, plain-text comment, DISBURSEMENT RECEIVED, TOTAL EXPENDITURE, clean names, no sign-off
  await check('PDF export renders centered titles (EXECUTIVE SUMMARY, DISBURSEMENT RECEIVED, TOTAL EXPENDITURE), plain-text comment, clean table names (preserving user parentheses), no sign-off, negative balance (-₦4,898,607), and NotoSans ₦', async () => {
    const s = seedReferenceSources();
    // Rename Carpenter to include user-entered parentheses to verify they are preserved intact
    storage.saveArtisanTable({ ...s.carpenter, name: 'Carpenter (Phase 2)' });

    const summary: OverallSummary = {
      id: 'osm-pdf-1',
      code: 'OSM-PDF123',
      name: 'December Project Summary',
      ownerId: ADMIN_ID,
      ownerName: 'Project Director',
      ownerDesignation: 'Admin',
      ownerEmail: 'admin@example.com',
      comment: 'Deficit pending Tranche 2 release.',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
      expenditureLinks: [
        { sourceType: 'overall_sites_retirement', sourceId: s.osr.id, addedAt: now },
        { sourceType: 'artisan', sourceId: s.carpenter.id, addedAt: now },
        { sourceType: 'artisan', sourceId: s.ironworker.id, addedAt: now },
        { sourceType: 'central_expenditure', sourceId: s.central.id, addedAt: now },
        { sourceType: 'supply', sourceId: s.supply.id, addedAt: now },
      ],
      // Link only Tranche 1 (15,000,000) to test negative balance (-₦4,898,607)
      fundingLinks: [{ fundingId: s.adminFnd1.id, addedAt: now }],
    };

    const spy = spyPdfText();
    let doc: jsPDF;
    try {
      doc = await generateOverallSummaryPDF(summary);
    } finally {
      spy.restore();
    }

    const buf = doc.output('arraybuffer');
    assert.ok(buf.byteLength > 2000);
    assert.ok(Buffer.from(buf.slice(0, 8)).toString('ascii').startsWith('%PDF-'));
    assert.ok(Buffer.from(buf).toString('latin1').includes('NotoSans'));

    // Standard 5-item summary should fit without trailing blank page
    assert.equal((doc as any).getNumberOfPages(), 1, 'Standard 5-item PDF should fit cleanly on 1 page with no blank page');

    // Verify centered titles
    const execTitle = spy.captured.find((c) => c.text === 'EXECUTIVE SUMMARY');
    const disbTitle = spy.captured.find((c) => c.text === 'DISBURSEMENT RECEIVED');
    const expTitle = spy.captured.find((c) => c.text === 'TOTAL EXPENDITURE');
    assert.ok(execTitle && execTitle.align === 'center', 'EXECUTIVE SUMMARY must be centered in PDF');
    assert.ok(disbTitle && disbTitle.align === 'center', 'DISBURSEMENT RECEIVED must be centered in PDF');
    assert.ok(expTitle && expTitle.align === 'center', 'TOTAL EXPENDITURE must be centered in PDF');

    const allText = spy.captured.map((c) => c.text).join('\n');
    assert.ok(allText.includes('Apex Civil Engineering Ltd'));
    assert.ok(allText.includes('OVERALL SUMMARY & EXECUTIVE SUMMARY'));
    assert.ok(!allText.includes('ADMIN FUNDS RECEIVED BREAKDOWN'), 'Old funding title must not appear');
    assert.ok(!allText.includes('GRAND TOTAL SUMMARY'), 'Old grand total title must not appear');
    assert.ok(!allText.includes('EXECUTIVE SUMMARY COMMENT'), 'Old comment heading must not appear');

    // Clean Sites / Items names — no "(Artisan · ART-...)" suffix, user parentheses preserved
    assert.ok(allText.includes('Carpenter (Phase 2)'), 'User-entered parentheses must remain intact');
    assert.ok(!allText.includes('ART-CRP234'), 'Source codes must not appear in TOTAL EXPENDITURE table');
    assert.ok(!allText.includes('(Artisan ·'), 'Source types must not be appended to Sites / Items');
    assert.ok(!allText.includes('(Supply ·'), 'Supply type suffix must not be appended');

    // No sign-off sections
    assert.ok(!allText.includes('PREPARED & SUBMITTED'));
    assert.ok(!allText.includes('REVIEWED & APPROVED'));
    assert.ok(!allText.includes('Sign & Date'));
    assert.ok(!allText.includes('Name / Designation / Stamp'));

    // Exact values & negative balance
    assert.ok(allText.includes('Total Funds Received'));
    assert.ok(allText.includes('Total Expenditure'));
    assert.ok(allText.includes('Difference (Balance)'));
    assert.ok(allText.includes('₦15,000,000'));
    assert.ok(allText.includes('₦19,898,607'));
    assert.ok(allText.includes('-₦4,898,607'), 'Negative balance must be preserved in PDF');
    assert.ok(allText.includes('TOTALS'));
    assert.ok(allText.includes('Deficit pending Tranche 2 release.'));
    assert.ok(allText.includes('Page 1 of 1'));

    // Verify long multi-line comment wraps naturally AND comment with ₦ renders cleanly in PDF
    const longComment =
      'The overall project expenditure remains closely monitored against approved client tranches; variance of ₦4,898,607 will be cleared immediately upon receipt of Tranche 2 mobilisation certification from Head Office.';
    const spyLong = spyPdfText();
    try {
      await generateOverallSummaryPDF({ ...summary, comment: longComment });
    } finally {
      spyLong.restore();
    }
    const wrappedCommentCalls = spyLong.captured.filter(
      (c) => c.text.includes('overall project expenditure') || c.text.includes('Tranche 2 mobilisation')
    );
    assert.ok(wrappedCommentCalls.length >= 2, 'Long comment must wrap naturally across multiple lines in PDF');

    // Verify blank comment is omitted cleanly from PDF
    const spyBlank = spyPdfText();
    try {
      await generateOverallSummaryPDF({ ...summary, comment: '   ' });
    } finally {
      spyBlank.restore();
    }
    const blankText = spyBlank.captured.map((c) => c.text).join('\n');
    assert.ok(!blankText.includes('No Executive Summary comment'));
    assert.ok(!blankText.includes('EXECUTIVE SUMMARY COMMENT'));
  });

  await check('DOCX export renders white table backgrounds, centered keepNext titles in exact order, plain-text comment (omitted when blank), clean table names, merged TOTALS (gridSpan=2), monetary accents, and zero sign-off blocks', async () => {
    const s = seedReferenceSources();
    storage.saveArtisanTable({ ...s.carpenter, name: 'Carpenter (Phase 2)' });

    const summary: OverallSummary = {
      id: 'osm-docx-1',
      code: 'OSM-DOC456',
      name: 'December Project Summary',
      ownerId: ADMIN_ID,
      ownerName: 'Project Director',
      ownerDesignation: 'Admin',
      ownerEmail: 'admin@example.com',
      comment: 'Positive balance verified.',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
      expenditureLinks: [
        { sourceType: 'overall_sites_retirement', sourceId: s.osr.id, addedAt: now },
        { sourceType: 'artisan', sourceId: s.carpenter.id, addedAt: now },
        { sourceType: 'artisan', sourceId: s.ironworker.id, addedAt: now },
        { sourceType: 'central_expenditure', sourceId: s.central.id, addedAt: now },
        { sourceType: 'supply', sourceId: s.supply.id, addedAt: now },
      ],
      fundingLinks: [
        { fundingId: s.adminFnd1.id, addedAt: now },
        { fundingId: s.adminFnd2.id, addedAt: now },
      ],
    };

    const blob = await generateOverallSummaryDOCX(summary);
    assert.ok(blob.size > 3000);
    const { docXml, footerXml } = extractDocxXml(new Uint8Array(await blob.arrayBuffer()));

    // White backgrounds on all Stage 6 report tables (old coloured table fills removed)
    assert.ok(docXml.includes('w:fill="FFFFFF"'), 'Missing white table cell fill');
    assert.ok(!docXml.includes('w:fill="EEF2F7"'), 'Old #EEF2F7 fill must be removed');
    assert.ok(!docXml.includes('w:fill="E2E8F0"'), 'Old #E2E8F0 total fill must be removed');

    // Only 5 tables total: banner, metadata, Executive Summary, Disbursement Received, Total Expenditure (no comment table, no sign-off table!)
    const tables = docXml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) || [];
    assert.equal(tables.length, 5, `Expected exactly 5 tables (banner, meta, exec, disb, exp), got ${tables.length}`);
    for (const stage6Table of tables.slice(2)) {
      assert.ok(!stage6Table.includes('w:fill="1B365D"'), 'Stage 6 tables must not have navy header fill');
      assert.ok(!stage6Table.includes('w:fill="F8FAFC"'), 'Stage 6 tables must not have alternating row shading');
      assert.ok(!stage6Table.includes('w:fill="EEF2F7"'), 'Stage 6 tables must not have shaded label cells');
      assert.ok(!stage6Table.includes('w:fill="E2E8F0"'), 'Stage 6 tables must not have shaded total rows');
    }

    // Monetary text accents preserved in Executive Summary
    assert.ok(docXml.includes(`w:val="${OVERALL_SUMMARY_COLORS.fundsReceivedText}"`), 'Missing #00B050');
    assert.ok(docXml.includes(`w:val="${OVERALL_SUMMARY_COLORS.expenditureText}"`), 'Missing #FF0000');
    assert.ok(docXml.includes(`w:val="${OVERALL_SUMMARY_COLORS.balanceText}"`), 'Missing #0070C0');

    // Centered headings with keepNext in exact report order
    const idxExec = docXml.indexOf('>EXECUTIVE SUMMARY<');
    const idxComment = docXml.indexOf('>Positive balance verified.<');
    const idxDisb = docXml.indexOf('>DISBURSEMENT RECEIVED<');
    const idxExp = docXml.indexOf('>TOTAL EXPENDITURE<');
    assert.ok(idxExec > 0 && idxComment > idxExec && idxDisb > idxComment && idxExp > idxDisb, 'Report sections must follow exact order: EXECUTIVE SUMMARY -> comment -> DISBURSEMENT RECEIVED -> TOTAL EXPENDITURE');
    assert.ok(docXml.includes('<w:keepNext/>'), 'Centered section headings must use keepNext to stay with tables');
    assert.ok(docXml.includes('<w:jc w:val="center"/>'), 'Section headings must be centered');

    // Old headings & sign-off blocks completely removed
    assert.ok(!docXml.includes('ADMIN FUNDS RECEIVED BREAKDOWN'));
    assert.ok(!docXml.includes('GRAND TOTAL SUMMARY'));
    assert.ok(!docXml.includes('EXECUTIVE SUMMARY COMMENT'));
    assert.ok(!docXml.includes('PREPARED &amp; SUBMITTED'));
    assert.ok(!docXml.includes('REVIEWED &amp; APPROVED'));
    assert.ok(!docXml.includes('Sign &amp; Date'));
    assert.ok(!docXml.includes('Name / Designation / Stamp'));

    // Clean Sites / Items names preserving user parentheses
    assert.ok(docXml.includes('>Carpenter (Phase 2)<'), 'User parentheses must be preserved verbatim');
    assert.ok(docXml.includes('>Ironworker<'));
    assert.ok(docXml.includes('>Central Expenditure<'));
    assert.ok(docXml.includes('>Supply<'));
    assert.ok(!docXml.includes('ART-CRP234'), 'Source codes must not appear in TOTAL EXPENDITURE table');
    assert.ok(!docXml.includes('(Artisan ·'));

    // TOTAL EXPENDITURE 3 columns & merged TOTALS row (gridSpan=2)
    assert.ok(docXml.includes('>S/N<'));
    assert.ok(docXml.includes('>Sites / Items<'));
    assert.ok(docXml.includes('>Amounts<'));
    assert.ok(docXml.includes('>TOTALS<'));
    assert.ok(docXml.includes('w:gridSpan w:val="2"'), 'Missing merged TOTALS cell (gridSpan=2)');

    // Verify blue (#0070C0) italic comment in DOCX
    const commentMatch = docXml.match(/<w:r>[\s\S]*?>Positive balance verified\.<[\s\S]*?<\/w:r>/);
    assert.ok(commentMatch, 'Comment run must exist in DOCX');
    assert.ok(commentMatch[0].includes('<w:i/>'), 'Executive Summary comment must be italic in DOCX');
    assert.ok(
      commentMatch[0].includes(`w:val="${OVERALL_SUMMARY_COLORS.balanceText}"`),
      'Executive Summary comment must be blue #0070C0 in DOCX'
    );

    // Verify DISBURSEMENT RECEIVED total row: BOTH label and amount are bold green (#00B050)
    const disbTableXml = tables[3];
    const disbTotalRowMatch = disbTableXml.match(/<w:tr>[\s\S]*?TOTAL FUNDS RECEIVED[\s\S]*?<\/w:tr>/);
    assert.ok(disbTotalRowMatch, 'DISBURSEMENT RECEIVED total row must exist');
    const greenMatches = disbTotalRowMatch[0].match(/w:val="00B050"/g) || [];
    assert.ok(greenMatches.length >= 2, 'Both TOTAL FUNDS RECEIVED label and amount must be green #00B050 in DOCX');
    assert.ok((disbTotalRowMatch[0].match(/<w:b\/>/g) || []).length >= 2, 'Both TOTAL FUNDS RECEIVED label and amount must be bold in DOCX');

    // Verify TOTAL EXPENDITURE total row: BOTH TOTALS label and amount are bold red (#FF0000)
    const expTableXml = tables[4];
    const expTotalRowMatch = expTableXml.match(/<w:tr>[\s\S]*?>TOTALS<[\s\S]*?<\/w:tr>/);
    assert.ok(expTotalRowMatch, 'TOTAL EXPENDITURE TOTALS row must exist');
    const redMatches = expTotalRowMatch[0].match(/w:val="FF0000"/g) || [];
    assert.ok(redMatches.length >= 2, 'Both TOTALS label and amount must be red #FF0000 in DOCX');
    assert.ok((expTotalRowMatch[0].match(/<w:b\/>/g) || []).length >= 2, 'Both TOTALS label and amount must be bold in DOCX');

    // Verify full-line spacing (~16pt / 320 twips) before DISBURSEMENT RECEIVED and TOTAL EXPENDITURE
    assert.ok(docXml.includes('w:before="320"'), 'Section headings must have one full blank line (320 twips) spacing before them');

    // Exact values matching application & PDF
    assert.ok(docXml.includes('Apex Civil Engineering Ltd'));
    assert.ok(docXml.includes('₦25,000,000'));
    assert.ok(docXml.includes('₦19,898,607'));
    assert.ok(docXml.includes('₦5,101,393'));
    assert.ok(footerXml.includes('PAGE') && footerXml.includes('NUMPAGES'));

    // Verify negative balance AND blank comment omission in DOCX
    const negBlob = await generateOverallSummaryDOCX({
      ...summary,
      comment: '   ',
      fundingLinks: [{ fundingId: s.adminFnd1.id, addedAt: now }],
    });
    const { docXml: negXml } = extractDocxXml(new Uint8Array(await negBlob.arrayBuffer()));
    assert.ok(negXml.includes('-₦4,898,607'), 'Negative balance must be preserved in DOCX');
    assert.ok(!negXml.includes('No Executive Summary comment'), 'Empty comment must be omitted from DOCX');
    assert.ok(!negXml.includes('Positive balance verified.'));
  });

  await check('Multi-page PDF & DOCX pagination (22 linked items) and custom renamed/disabled metadata fields render cleanly', async () => {
    const s = seedReferenceSources();

    // Customise metadata: rename 'site_engineer_owner' -> 'COMPILED BY' and disable 'designation'
    const baseMeta = storage.getReportMetadataConfig();
    storage.saveReportMetadataConfig({
      ...baseMeta,
      fields: baseMeta.fields.map((f) => {
        if (f.id === 'site_engineer_owner') return { ...f, label: 'COMPILED BY', enabled: true };
        if (f.id === 'designation') return { ...f, enabled: false };
        return f;
      }),
    });

    const extraLinks: OverallSummary['expenditureLinks'] = [];
    for (let i = 1; i <= 22; i++) {
      const id = `cen-mp-${i}`;
      const tbl: CentralExpenditureTable = {
        id,
        code: `CEN-MP${String(i).padStart(4, '0')}`,
        name: `Central Batch ${i} — Infrastructure Works`,
        siteName: `Zone ${i}`,
        ownerId: ADMIN_ID,
        ownerName: 'Project Director',
        ownerDesignation: 'Admin',
        ownerEmail: 'admin@example.com',
        createdAt: now,
        updatedAt: now,
        syncStatus: 'pending',
        entries: [
          { id: `e-${i}`, date: '2026-12-12', description: `Item ${i}`, amount: 100000 * i, createdAt: now, updatedAt: now },
        ],
      };
      storage.saveCentralExpenditureTable(tbl);
      extraLinks.push({ sourceType: 'central_expenditure', sourceId: id, addedAt: now });
    }

    const mpSummary: OverallSummary = {
      id: 'osm-mp',
      code: 'OSM-MTP999',
      name: 'Multi-Page Annual Summary',
      ownerId: ADMIN_ID,
      ownerName: 'Project Director',
      ownerDesignation: 'Admin',
      ownerEmail: 'admin@example.com',
      comment: 'Verified across 22 batches.',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
      expenditureLinks: extraLinks,
      fundingLinks: [{ fundingId: s.adminFnd1.id, addedAt: now }],
    };

    const spy = spyPdfText();
    let pdfDoc: jsPDF;
    try {
      pdfDoc = await generateOverallSummaryPDF(mpSummary);
    } finally {
      spy.restore();
    }

    const totalPages = (pdfDoc as any).getNumberOfPages();
    assert.ok(totalPages >= 2, `Expected multi-page PDF (>= 2 pages), got ${totalPages}`);
    const pdfText = spy.captured.map((c) => c.text).join('\n');
    assert.ok(pdfText.includes('COMPILED BY:'), 'Renamed metadata label must appear in PDF');
    assert.ok(!pdfText.includes('DESIGNATION:'), 'Disabled metadata field must be omitted in PDF');
    assert.ok(pdfText.includes(`Page 2 of ${totalPages}`), 'Multi-page numbering must appear on page 2');
    // Sum of 100,000 * (1..22) = 100,000 * 253 = 25,300,000; Balance = 15,000,000 - 25,300,000 = -10,300,000
    assert.ok(pdfText.includes('₦25,300,000'));
    assert.ok(pdfText.includes('-₦10,300,000'));

    const docxBlob = await generateOverallSummaryDOCX(mpSummary);
    const { docXml } = extractDocxXml(new Uint8Array(await docxBlob.arrayBuffer()));
    assert.ok(docXml.includes('COMPILED BY:'), 'Renamed metadata label must appear in DOCX');
    assert.ok(!docXml.includes('DESIGNATION:'), 'Disabled metadata field must be omitted in DOCX');
    assert.ok(docXml.includes('Central Batch 22'), 'All 22 linked items must appear in DOCX');
    assert.ok(docXml.includes('₦25,300,000'));
    assert.ok(docXml.includes('-₦10,300,000'));
  });

  // 31-33: Offline persistence, sync queue coalescing, delete preserves sources
  await check('Offline persistence, sync queue coalescing, and summary deletion preserve original sources', () => {
    const s = seedReferenceSources();
    const summary: OverallSummary = {
      id: 'osm-off-1',
      code: 'OSM-OFF789',
      name: 'Offline Summary',
      ownerId: ADMIN_ID,
      ownerName: 'Admin',
      ownerDesignation: 'Admin',
      ownerEmail: 'a@b.c',
      comment: 'Created while offline',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
      expenditureLinks: [{ sourceType: 'overall_sites_retirement', sourceId: s.osr.id, addedAt: now }],
      fundingLinks: [{ fundingId: s.adminFnd1.id, addedAt: now }],
    };

    storage.saveOverallSummary(summary);
    const reloaded = storage.getOverallSummaryById(summary.id);
    assert.ok(reloaded);
    assert.equal(reloaded!.name, 'Offline Summary');
    assert.equal(reloaded!.comment, 'Created while offline');

    const q1 = JSON.parse(lsData.get('myret_sync_queue') || '[]');
    assert.ok(q1.some((op: any) => op.type === 'UPSERT_OVERALL_SUMMARY' && op.entityId === summary.id));

    // Delete summary -> original OSR and Admin Funding MUST survive; sync queue coalesces
    storage.deleteOverallSummary(summary.id);
    assert.equal(storage.getOverallSummaryById(summary.id), undefined);
    assert.ok(storage.getOverallSitesRetirementTableById(s.osr.id));
    assert.ok(storage.getFundingBreakdownById(s.adminFnd1.id));

    const q2 = JSON.parse(lsData.get('myret_sync_queue') || '[]');
    assert.ok(q2.some((op: any) => op.type === 'DELETE_OVERALL_SUMMARY' && op.entityId === summary.id));
    assert.ok(!q2.some((op: any) => op.type === 'UPSERT_OVERALL_SUMMARY' && op.entityId === summary.id));
    assert.ok(syncService);
  });

  // 34-37: Security guards, additive migration, non-interference, strict scope
  await check('Admin-only access guards, additive SQL migration, Stage 1-5 regressions, and strict Stage 6 scope verified', () => {
    const navSrc = fs.readFileSync('src/components/dashboard/UtilitiesNav.tsx', 'utf8');
    const hdrSrc = fs.readFileSync('src/components/dashboard/DashboardHeader.tsx', 'utf8');
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    const viewSrc = fs.readFileSync('src/components/overallSummary/OverallSummaryView.tsx', 'utf8');
    const sql = fs.readFileSync('supabase/migrations/20261231000700_overall_summary.sql', 'utf8');

    assert.ok(navSrc.includes('canAccessOverallSummary &&'));
    assert.ok(hdrSrc.includes('isAdmin && onOpenOverallSummary'));
    assert.ok(appSrc.includes('canAccessOverallSummary={isUserAdmin(currentUser)}'));
    assert.ok(appSrc.includes("activeUtility === 'overall_summary' && isUserAdmin(currentUser)"));
    assert.ok(viewSrc.includes('isUserAdmin(currentUser)'));

    // Migration safety
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.overall_summaries'));
    assert.ok(sql.includes('ENABLE ROW LEVEL SECURITY'));
    assert.ok(sql.includes('public.current_user_is_admin()'));
    assert.ok(sql.includes('owner_id = auth.uid()'));
    assert.ok(!/DROP\s+TABLE/i.test(sql));
    assert.ok(!/ALTER\s+TABLE\s+public\.(?!overall_summaries)/i.test(sql));

    // Strict Stage 6 scope exclusions & presentation refinement checks
    const modalSrc = fs.readFileSync('src/components/overallSummary/OverallSummaryModal.tsx', 'utf8');
    assert.ok(!/Export Excel|\.xlsx/i.test(modalSrc));
    assert.ok(!/showCompanyHeader/i.test(modalSrc));
    assert.ok(modalSrc.includes('EXECUTIVE SUMMARY'));
    assert.ok(modalSrc.includes('DISBURSEMENT RECEIVED'));
    assert.ok(modalSrc.includes('TOTAL EXPENDITURE'));
    assert.ok(!modalSrc.includes('GRAND TOTAL SUMMARY'));
    assert.ok(!modalSrc.includes('ADMIN FUNDS RECEIVED BREAKDOWN'));
    assert.ok(!/EXECUTIVE SUMMARY COMMENT/i.test(modalSrc));
    assert.ok(!modalSrc.includes('#1B365D'), 'Workspace tables must not use navy header fill');
    assert.ok(!modalSrc.includes('#EEF2F7'), 'Workspace tables must not use shaded label fill');
    assert.ok(!modalSrc.includes('#F8FAFC'), 'Workspace tables must not use alternating row shading');
    assert.ok(!modalSrc.includes('#E2E8F0'), 'Workspace tables must not use shaded total fill');
    assert.ok(modalSrc.includes('italic text-[#0070C0]'), 'Workspace comment must be italic blue #0070C0');
    assert.ok(modalSrc.includes('text-[#00B050] uppercase tracking-wide'), 'Workspace TOTAL FUNDS RECEIVED label must be green #00B050');
    assert.ok(modalSrc.includes('text-[#FF0000] uppercase tracking-wide'), 'Workspace TOTALS label must be red #FF0000');

    // Preserve existing sign-off blocks in unrelated report exporters
    const otherPdfSrc = fs.readFileSync('src/utils/pdfGenerator.ts', 'utf8');
    assert.ok(/Prepared By|Submitted By|Approved By|Sign/i.test(otherPdfSrc), 'Other report PDF sign-off sections must remain preserved');

    // Stage 1-5 calculation sanity checks
    const s = seedReferenceSources();
    assert.equal(getOverallSitesRetirementTotal(s.osr), 9145717);
    assert.equal(getHardcoreTableTotal(s.supply), 480000);
    assert.equal(calculateReceiptTotal(s.adminFnd1.receipts), 15000000);
    assert.equal(deduplicateExpenditureLinks([]).length, 0);
    assert.equal(deduplicateFundingLinks([]).length, 0);
    assert.ok(
      prepareOverallSummaryData({
        summary: {
          id: 'empty',
          code: 'OSM-000000',
          name: 'Empty',
          expenditureLinks: [],
          fundingLinks: [],
          comment: '',
          ownerId: ADMIN_ID,
          ownerName: 'Admin',
          ownerDesignation: 'Admin',
          ownerEmail: 'a@b.c',
          createdAt: now,
          updatedAt: now,
          syncStatus: 'pending',
        },
        pools: {
          overallSitesTables: [],
          artisanTables: [],
          centralExpenditureTables: [],
          supplyTables: [],
          fundingBreakdowns: [],
        },
      }).differenceBalance === 0
    );
  });

  console.log(`\nALL ${passed} STAGE 6 VERIFICATION SUITES PASSED!`);
}

main().catch((err) => {
  console.error('STAGE 6 VERIFICATION FAILED:', err);
  process.exit(1);
});
