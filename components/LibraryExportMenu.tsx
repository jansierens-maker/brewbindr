import React, { useState } from 'react';
import { useTranslation } from '../App';
import type { LibraryIngredient } from '../types';
import { exportLibraryToBeerXml } from '../services/beerXmlExportService';
import { libraryToJson } from '../services/libraryTransfer';

interface Props {
  /** The items to export, asked when the user picks a format */
  items: () => LibraryIngredient[];
  /** Whether items are ticked (the button then says "export selection") */
  selection: boolean;
  /** Start of the file name, e.g. the item type */
  fileStem: string;
  className: string;
}

/** Export library items as JSON (with translations) or BeerXML; the same in the public and the own library. */
const LibraryExportMenu: React.FC<Props> = ({ items, selection, fileStem, className }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  const download = (content: string, kind: 'json' | 'xml') => {
    const blob = new Blob([content], { type: kind === 'json' ? 'application/json' : 'text/xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `brewbindr-${fileStem}-${new Date().toISOString().slice(0, 10)}.${kind}`;
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  };
  const exportAs = (kind: 'json' | 'xml') => {
    setOpen(false);
    const list = items();
    // BeerXML is read best by other programs with the English names
    download(kind === 'json' ? libraryToJson(list) : exportLibraryToBeerXml(list, { lang: 'en' }), kind);
  };
  const item = 'w-full text-left px-3 py-2 rounded text-xs font-bold text-[var(--color-text)] hover:bg-[var(--color-bg-hover)]';

  return (
    <div className="relative">
      <button type="button" className={className} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(o => !o)}>
        <i className="fas fa-download mr-1.5" aria-hidden="true"></i>{t(selection ? 'lib_export_selection' : 'lib_export')}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-10 w-48 p-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] shadow-[var(--shadow)] z-20">
          <button type="button" role="menuitem" onClick={() => exportAs('json')} className={item}>{t('lib_export_json')}</button>
          <button type="button" role="menuitem" onClick={() => exportAs('xml')} className={item}>{t('lib_export_beerxml')}</button>
        </div>
      )}
    </div>
  );
};

export default LibraryExportMenu;
