import React from 'react';
import { useTranslation } from '../App';

import { useUser } from '../services/userContext';
import { submissionKey } from '../services/duplicates';
import AdminBreweries from './AdminBreweries';
import BackupRestore from './BackupRestore';
import ConnectionDetails from './ConnectionDetails';
import AdminTranslations from './AdminTranslations';
import AdminAiUsage from './AdminAiUsage';
import AdminAiModels from './AdminAiModels';
import type { LibraryIngredient } from '../types';
import { TYPE_LABEL, type LibraryItemType } from '../services/libraryTypes';

interface AdminViewProps {
  onUrlImport: () => void;
  importStatus: string;
  pendingSubmissions: any[];
  /** Keys of items already in the public library (see services/duplicates) */
  publicKeys?: Set<string>;
  /** Open the public library on the submissions of a type */
  onReviewLibrary?: (type: string) => void;
  onApprove: (id: string, type: string, table?: string) => void;
  onReject: (id: string, type: string, table?: string) => void;
  /** Loads all data again (connection details); true when it worked */
  onResync?: () => Promise<boolean>;
  /** For translating the public library */
  library?: LibraryIngredient[];
  onSaveTranslations?: (items: LibraryIngredient[]) => Promise<string[]>;
  /** Translate only these public items (chosen in the public library) */
  translateIds?: string[];
  onClearTranslateIds?: () => void;
}

const AdminView: React.FC<AdminViewProps> = ({ 
  onUrlImport, 
  importStatus,
  pendingSubmissions,
  publicKeys,
  onReviewLibrary,
  onApprove,
  onReject,
  onResync,
  library = [],
  onSaveTranslations,
  translateIds,
  onClearTranslateIds,
}) => {
  const { t } = useTranslation();
  const { isAdmin } = useUser();
  // Recipes are reviewed here; library items in the public library itself, with an overview here
  const recipeSubmissions = pendingSubmissions.filter(p => p._table === 'recipes');
  const libraryCounts = Object.entries(pendingSubmissions.filter(p => p._table !== 'recipes')
    .reduce<Record<string, number>>((acc, p) => ({ ...acc, [p.type]: (acc[p.type] ?? 0) + 1 }), {}))
    .sort(([a], [b]) => a.localeCompare(b));

  return (
    <div className="space-y-12 animate-in fade-in duration-500">
      <div>
        <h2 className="text-4xl font-black text-stone-900">{t('nav_admin')}</h2>
        <p className="text-stone-500 font-medium mt-1">{t('import_desc')}</p>
      </div>

      {isAdmin && (
        <div className="bg-white p-8 rounded-3xl border border-stone-200 shadow-sm space-y-8">
          <div className="flex items-center gap-3">
            <div className="bg-green-100 p-3 rounded-2xl text-green-600">
              <i className="fas fa-clipboard-check text-2xl"></i>
            </div>
            <h3 className="text-2xl font-black text-stone-900">{t('pending_submissions')}</h3>
          </div>

          <div className="space-y-4">
            {libraryCounts.length > 0 && onReviewLibrary && (
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {libraryCounts.map(([type, n]) => (
                  <li key={type} className="flex items-center justify-between gap-3 p-4 bg-[var(--color-accent-light)] rounded-2xl border border-[var(--color-accent)]">
                    <span className="font-black text-stone-900">{t(TYPE_LABEL[type as LibraryItemType] ?? 'public_library')} <span className="tabular-nums">({n})</span></span>
                    <button type="button" onClick={() => onReviewLibrary(type)} className="px-4 py-2 bg-stone-900 text-white rounded-xl font-bold text-xs hover:opacity-90">
                      {t('lib_review_open')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {recipeSubmissions.length === 0 && libraryCounts.length === 0 ? (
              <p className="text-center py-10 text-stone-400 font-bold italic border-2 border-dashed border-stone-50 rounded-2xl">{t('no_pending_submissions')}</p>
            ) : (
              <div className="grid grid-cols-1 gap-4">
                {recipeSubmissions.map((item, idx) => (
                  <div key={idx} className="flex items-center justify-between p-6 bg-stone-50 rounded-2xl border border-stone-100 group">
                    <div className="flex flex-col">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-[8px] font-black uppercase tracking-widest px-2 py-0.5 bg-stone-200 text-stone-600 rounded-full">{item.type || item._table}</span>
                        <span className="text-[10px] font-bold text-stone-400 italic">{t('submitted_by')} {item.author || item.user_id?.split('-')[0] || t('unknown_user')}</span>
                      </div>
                      <h4 className="font-black text-stone-900">
                        {item.name}
                        {publicKeys?.has(submissionKey(item)) && (
                          <span className="ml-2 align-middle text-[8px] font-black uppercase tracking-widest px-2 py-0.5 bg-amber-100 text-amber-700 rounded-full">
                            <i className="fas fa-clone mr-1" aria-hidden="true"></i>{t('already_public')}
                          </span>
                        )}
                      </h4>
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => onReject(item.id, item.type, item._table)}
                        className="px-4 py-2 bg-white border border-stone-200 text-red-500 rounded-xl font-bold text-xs hover:bg-red-50 hover:border-red-100 transition-all"
                      >
                        {t('reject_btn')}
                      </button>
                      <button
                        onClick={() => onApprove(item.id, item.type, item._table)}
                        className="px-6 py-2 bg-green-600 text-white rounded-xl font-bold text-xs shadow-lg hover:bg-green-700 transition-all"
                      >
                        {t('approve_btn')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {isAdmin && <AdminBreweries />}

      {isAdmin && <AdminAiModels />}

      {isAdmin && <AdminAiUsage />}

      {isAdmin && onSaveTranslations && <AdminTranslations library={library} onSave={onSaveTranslations} onlyIds={translateIds} onClearOnly={onClearTranslateIds} />}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Management Tools */}
        <div className="bg-white p-8 rounded-3xl border border-stone-200 shadow-sm space-y-8">
          <div className="flex items-center gap-3">
            <div className="bg-amber-100 p-3 rounded-2xl text-amber-600">
              <i className="fas fa-tools text-2xl"></i>
            </div>
            <h3 className="text-2xl font-black text-stone-900">{t('admin_tools')}</h3>
          </div>

          <div className="space-y-6">
            <div className="p-6 bg-amber-50 rounded-2xl border border-amber-100 space-y-4">
              <div className="flex items-center gap-3">
                <i className="fas fa-download text-amber-600"></i>
                <h4 className="font-bold text-stone-900 text-sm">{t('demo_data')}</h4>
              </div>
              <p className="text-xs text-stone-500 leading-relaxed">
                {t('demo_data_desc')}
              </p>
              <button 
                onClick={onUrlImport} 
                className="w-full bg-amber-600 text-white py-4 rounded-xl font-black shadow-lg hover:bg-amber-700 transition-all flex items-center justify-center gap-3"
              >
                <i className="fas fa-download"></i> {t('import_demo')}
              </button>
            </div>
          </div>
        </div>

        {/* Full backup and restore (app admin) */}
        {isAdmin && <BackupRestore mode="full" />}
      </div>

      {/* Connection and database: the technical checks, with the translation debug mode under Beheer */}
      {isAdmin && onResync && <ConnectionDetails onResync={onResync} />}
    </div>
  );
};

export default AdminView;