import React, { useEffect, useState } from 'react';
import { Send, Wallet } from 'lucide-react';
import { UserProfile } from '../../types';
import { isUserAdmin } from '../../utils/supabaseClient';
import { DisbursementsView } from '../disbursement/DisbursementsView';
import { FundingBreakdownsView } from './FundingBreakdownsView';

type FundingTab = 'disbursement' | 'funding_received';

interface FundingWorkspaceViewProps {
  currentUser: UserProfile;
}

export const FundingWorkspaceView: React.FC<FundingWorkspaceViewProps> = ({
  currentUser,
}) => {
  const isAdmin = isUserAdmin(currentUser);
  const [activeTab, setActiveTab] = useState<FundingTab>(
    isAdmin ? 'disbursement' : 'funding_received'
  );

  // Ensure default tab always matches the active user role
  useEffect(() => {
    setActiveTab(isAdmin ? 'disbursement' : 'funding_received');
  }, [currentUser.id, isAdmin]);

  if (!isAdmin) {
    // Site Engineers only see their own Funding Received workspace
    return <FundingBreakdownsView currentUser={currentUser} />;
  }

  return (
    <div className="space-y-5">
      {/* Admin Funding Tabs: 1. Disbursement (default) | 2. Funding Received */}
      <div
        role="tablist"
        aria-label="Funding sections"
        className="inline-flex flex-wrap p-1 rounded-2xl bg-slate-900 border border-slate-800 gap-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'disbursement'}
          onClick={() => setActiveTab('disbursement')}
          className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition ${
            activeTab === 'disbursement'
              ? 'bg-sky-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <Send className="w-3.5 h-3.5" />
          <span>Disbursement</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'funding_received'}
          onClick={() => setActiveTab('funding_received')}
          className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition ${
            activeTab === 'funding_received'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <Wallet className="w-3.5 h-3.5" />
          <span>Funding Received</span>
        </button>
      </div>

      {activeTab === 'disbursement' ? (
        <DisbursementsView currentUser={currentUser} />
      ) : (
        <FundingBreakdownsView currentUser={currentUser} />
      )}
    </div>
  );
};
