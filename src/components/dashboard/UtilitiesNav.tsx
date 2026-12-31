import React from 'react';
import { FileSpreadsheet, BarChart3, Wrench, Sparkles, Users, Wallet, Hammer, Landmark, Truck, Layers, PieChart } from 'lucide-react';
import { ActiveUtility } from '../../types';

interface UtilitiesNavProps {
  activeUtility: ActiveUtility;
  onSelectUtility: (utility: ActiveUtility) => void;
  isAdmin?: boolean;
  canAccessOverallSites?: boolean;
  canAccessOverallSummary?: boolean;
}

export const UtilitiesNav: React.FC<UtilitiesNavProps> = ({
  activeUtility,
  onSelectUtility,
  isAdmin = false,
  canAccessOverallSites = false,
  canAccessOverallSummary = false,
}) => {
  return (
    <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-2.5 sm:p-3 mb-6">
      <div className="flex items-center justify-between px-2 mb-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
          <Wrench className="w-3.5 h-3.5 text-amber-500" /> Site Utilities
        </span>
        <span className="text-[10px] text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/20 font-semibold">
          {isAdmin ? 'Admin Access Enabled' : 'All Active Utilities'}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {/* 1. Retirement - Active */}
        <button
          onClick={() => onSelectUtility('retirement')}
          className={`flex items-center gap-3 p-3 rounded-xl border text-left transition ${
            activeUtility === 'retirement'
              ? 'bg-amber-500/15 border-amber-500/80 text-white shadow-sm'
              : 'bg-slate-950/60 border-slate-800/80 text-slate-400 hover:text-slate-200 hover:border-slate-700'
          }`}
        >
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center font-bold text-sm flex-shrink-0 ${
              activeUtility === 'retirement'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-white truncate">Retirement</span>
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse flex-shrink-0" />
            </div>
            <p className="text-[11px] text-amber-400 font-medium truncate">Active &bull; Daily Site Book</p>
          </div>
        </button>

        {/* 2. Funding - Active (Unified Stage 1 & Stage 2) */}
        <button
          onClick={() => onSelectUtility('funds_received')}
          className={`flex items-center gap-3 p-3 rounded-xl border text-left transition ${
            activeUtility === 'funds_received' || activeUtility === 'disbursements'
              ? 'bg-emerald-500/15 border-emerald-500/80 text-white shadow-sm'
              : 'bg-slate-950/60 border-slate-800/80 text-slate-400 hover:text-slate-200 hover:border-slate-700'
          }`}
        >
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center font-bold text-sm flex-shrink-0 ${
              activeUtility === 'funds_received' || activeUtility === 'disbursements'
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            <Wallet className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-white truncate">Funding</span>
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse flex-shrink-0" />
            </div>
            <p className="text-[11px] text-emerald-400 font-medium truncate">
              {isAdmin ? 'Disbursement & Funding' : 'Funding Received'}
            </p>
          </div>
        </button>

        {/* 3. Artisans - Active (Stage 3) */}
        <button
          onClick={() => onSelectUtility('artisans')}
          className={`flex items-center gap-3 p-3 rounded-xl border text-left transition ${
            activeUtility === 'artisans'
              ? 'bg-indigo-500/15 border-indigo-500/80 text-white shadow-sm'
              : 'bg-slate-950/60 border-slate-800/80 text-slate-400 hover:text-slate-200 hover:border-slate-700'
          }`}
        >
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center font-bold text-sm flex-shrink-0 ${
              activeUtility === 'artisans'
                ? 'bg-indigo-500 text-white'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            <Hammer className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-white truncate">Artisans</span>
              <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse flex-shrink-0" />
            </div>
            <p className="text-[11px] text-indigo-400 font-medium truncate">
              Active &bull; Custom Tables
            </p>
          </div>
        </button>

        {/* 4. Central Expenditure - Active (Stage 4) */}
        <button
          onClick={() => onSelectUtility('central_expenditure')}
          className={`flex items-center gap-3 p-3 rounded-xl border text-left transition ${
            activeUtility === 'central_expenditure'
              ? 'bg-violet-500/15 border-violet-500/80 text-white shadow-sm'
              : 'bg-slate-950/60 border-slate-800/80 text-slate-400 hover:text-slate-200 hover:border-slate-700'
          }`}
        >
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center font-bold text-sm flex-shrink-0 ${
              activeUtility === 'central_expenditure'
                ? 'bg-violet-500 text-white'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            <Landmark className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-white truncate">Central Expenditure</span>
              <span className="w-2 h-2 rounded-full bg-violet-400 animate-pulse flex-shrink-0" />
            </div>
            <p className="text-[11px] text-violet-400 font-medium truncate">
              {isAdmin ? 'Active &bull; Admin Ledger' : 'Read-Only &bull; Site View'}
            </p>
          </div>
        </button>

        {/* 5. Supply - Active (Stage 4) */}
        <button
          onClick={() => onSelectUtility('hardcore')}
          className={`flex items-center gap-3 p-3 rounded-xl border text-left transition ${
            activeUtility === 'hardcore'
              ? 'bg-orange-500/15 border-orange-500/80 text-white shadow-sm'
              : 'bg-slate-950/60 border-slate-800/80 text-slate-400 hover:text-slate-200 hover:border-slate-700'
          }`}
        >
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center font-bold text-sm flex-shrink-0 ${
              activeUtility === 'hardcore'
                ? 'bg-orange-500 text-white'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            <Truck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-white truncate">Supply</span>
              <span className="w-2 h-2 rounded-full bg-orange-400 animate-pulse flex-shrink-0" />
            </div>
            <p className="text-[11px] text-orange-400 font-medium truncate">
              Active &bull; Rate &times; Quantity
            </p>
          </div>
        </button>

        {/* 6. Overall Sites Retirement - Admin Only (Stage 5) */}
        {canAccessOverallSites && (
          <button
            onClick={() => onSelectUtility('overall_sites_retirement')}
            className={`flex items-center gap-3 p-3 rounded-xl border text-left transition ${
              activeUtility === 'overall_sites_retirement'
                ? 'bg-sky-500/15 border-sky-500/80 text-white shadow-sm'
                : 'bg-slate-950/60 border-slate-800/80 text-slate-400 hover:text-slate-200 hover:border-slate-700'
            }`}
          >
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center font-bold text-sm flex-shrink-0 ${
                activeUtility === 'overall_sites_retirement'
                  ? 'bg-sky-500 text-white'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              <Layers className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-white truncate">Overall Sites Retirement</span>
                <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse flex-shrink-0" />
              </div>
              <p className="text-[11px] text-sky-400 font-medium truncate">
                Admin &bull; Grouped Sites
              </p>
            </div>
          </button>
        )}

        {/* 7. Overall Summary - Admin Only (Stage 6) */}
        {canAccessOverallSummary && (
          <button
            onClick={() => onSelectUtility('overall_summary')}
            className={`flex items-center gap-3 p-3 rounded-xl border text-left transition ${
              activeUtility === 'overall_summary'
                ? 'bg-amber-500/15 border-amber-500/80 text-white shadow-sm'
                : 'bg-slate-950/60 border-slate-800/80 text-slate-400 hover:text-slate-200 hover:border-slate-700'
            }`}
          >
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center font-bold text-sm flex-shrink-0 ${
                activeUtility === 'overall_summary'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              <PieChart className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-white truncate">Overall Summary</span>
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse flex-shrink-0" />
              </div>
              <p className="text-[11px] text-amber-400 font-medium truncate">
                Admin &bull; Executive Summary
              </p>
            </div>
          </button>
        )}

        {/* 8. User Management - Admin Only */}
        {isAdmin && (
          <button
            onClick={() => onSelectUtility('user_management')}
            className={`flex items-center gap-3 p-3 rounded-xl border text-left transition ${
              activeUtility === 'user_management'
                ? 'bg-amber-500/15 border-amber-500/80 text-white shadow-sm'
                : 'bg-slate-950/60 border-slate-800/80 text-slate-400 hover:text-slate-200 hover:border-slate-700'
            }`}
          >
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center font-bold text-sm flex-shrink-0 ${
                activeUtility === 'user_management'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-white truncate">User Management</span>
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse flex-shrink-0" />
              </div>
              <p className="text-[11px] text-amber-400 font-medium truncate">Admin &bull; Password Reset</p>
            </div>
          </button>
        )}

        {/* 4. Project Report - Coming Soon */}
        <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-950/40 border border-slate-800/40 text-slate-500 cursor-not-allowed select-none">
          <div className="w-9 h-9 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-600 flex-shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-400 truncate">Project Report</span>
            </div>
            <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">
              Coming Soon
            </span>
          </div>
        </div>

        {/* 5. Other Utilities - Coming Soon */}
        <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-950/40 border border-slate-800/40 text-slate-500 cursor-not-allowed select-none">
          <div className="w-9 h-9 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-600 flex-shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-400 truncate">Other Utilities</span>
            </div>
            <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">
              Coming Soon
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
