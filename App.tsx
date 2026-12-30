import React, { useState, useEffect, createContext, useContext, useMemo, useRef, lazy, Suspense, useDeferredValue, useCallback } from 'react';
const RecipeCreator = lazy(() => import('./components/RecipeCreator'));
import Bubbles from './components/Bubbles';
const BrewLog = lazy(() => import('./components/BrewLog'));
const TastingNotes = lazy(() => import('./components/TastingNotes'));
const BrewLogView = lazy(() => import('./components/BrewLogView'));
const Dashboard = lazy(() => import('./components/Dashboard'));
const FlavourLab = lazy(() => import('./components/FlavourLab'));
const TastingNotesView = lazy(() => import('./components/TastingNotesView'));
const OwnLibrary = lazy(() => import('./components/OwnLibrary'));
const PublicLibrary = lazy(() => import('./components/PublicLibrary'));
const GlobalSearch = lazy(() => import('./components/GlobalSearch'));
const ExportLanguageDialog = lazy(() => import('./components/ExportLanguageDialog'));
const WhatsNewDialog = lazy(() => import('./components/WhatsNewDialog'));
import { hasUnseenRelease, LATEST_RELEASE_ID } from './services/whatsNew';
import type { LibrarySection } from './services/libraryTypes';
import type { OwnSection } from './components/OwnLibrary';
const PrintView = lazy(() => import('./components/PrintView'));
const AdminView = lazy(() => import('./components/AdminView'));
const ImportView = lazy(() => import('./components/ImportView'));
import Auth from './components/Auth';
import EquipmentPickerDialog from './components/EquipmentPickerDialog';
import NewPasswordForm from './components/NewPasswordForm';
import { authService } from './services/authService';
import { copyRecipe } from './services/recipeCopy';
import { RecipeStage, ARCHIVED, RECIPE_STAGES, stageOf, moveToStage, brewStart, needsNewVersion, newVersion, otherProductionVersions, freshLifecycle, contentChanged } from './services/lifecycle';
import { matchesQuery, recipeSearchText } from './services/search';
import ListToolbar, { FilterRange, FilterSelect, FilterChip, rangeText } from './components/ListToolbar';
import { RecipeFilters, RecipeSort, RECIPE_SORTS, lastBrewedByRecipe, recipeMatches, sortRecipes } from './services/filters';
import { applyStockChange } from './services/stock';
const Settings = lazy(() => import('./components/Settings'));
const HelpView = lazy(() => import('./components/HelpView'));
const BrewingInstallationView = lazy(() => import('./components/BrewingInstallationView'));
const VoorraadView = lazy(() => import('./components/VoorraadView').then(m => ({ default: m.VoorraadView })));
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { BottomNav } from './components/BottomNav';
import { InfoBanner } from './components/InfoBanner';
import { StageBadge } from './components/RecipeLifecycle';
const BrewerySettings = lazy(() => import('./components/BrewerySettings'));
import { Recipe, BrewLogEntry, TastingNote, LibraryIngredient, View } from './types';
import { initialRoute, needsLookup, type Match, type Params } from './services/routes';
import { useUrlSync } from './services/useUrlSync';
import { getSRMColor, formatBrewNumber, formatGravity, checkRecipeStock, normalizeRecipe, resolveEquipment, ownInstallations, hasSpecs, calculatedSpecs, srmToEbc, ebcToSrm, roundTo } from './services/calculations';
import { canEditRecipe, canManageBrews, canManageLibrary, canManageRecipes, canPublish } from './services/permissions';
import { Taster, batchNumbers, memberName } from './services/tasting';
import { URL_IMPORT_ENABLED } from './services/features';
import { miscDefaults } from './services/ingredientEdit';
import { findDuplicateRecipes, approvedKeys, uniqueName, privateRecipeNames, privateLibraryNames, isUniqueViolation, nameKey, findPrivateIngredient, findByName, sharesName, goesByName } from './services/duplicates';
import { parseBeerXml, BeerXmlImportResult } from './services/beerXmlService';
import { WaterRole, isSameWater, withWaterLinks } from './services/beerXmlWater';
import { exportToBeerXml, exportLibraryToBeerXml } from './services/beerXmlExportService';
import { Language, TranslationKey, Translations, loadTranslations, translate } from './services/i18n';
import { rememberLanguage } from './services/languagePreload';
import { supabaseService, onReadHealth } from './services/supabaseService';
import { breweryService } from './services/breweryService';
import { supabase } from './services/supabaseClient';
import type { PhotoChanges } from './components/PhotoField';
import { useItemPhotos } from './services/useItemPhotos';
import { UserProvider, useUser } from './services/userContext';

type ImportStatus = 'idle' | 'fetching' | 'parsing' | 'resolving';

interface LanguageContextType {
  lang: Language;
  setLang: (lang: Language) => void;
  t: (key: TranslationKey) => string;
}

export const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

// Shown while a screen's code is being downloaded (screens are loaded on first use)
const ScreenLoading: React.FC = () => (
  <div className="py-20 flex justify-center" role="status" aria-live="polite">
    <i className="fas fa-circle-notch fa-spin text-2xl text-[var(--color-text-xmuted)]" aria-hidden="true"></i>
  </div>
);

export const useTranslation = () => {
  const context = useContext(LanguageContext);
  if (!context) throw new Error("useTranslation must be used within a LanguageProvider");
  return context;
};

const EXAMPLES: LibraryIngredient[] = [
  { id: 'g1', name: 'Pilsner Malt', type: 'fermentable', color: 1.6, yield: 80 },
  { id: 'h1', name: 'Cascade', type: 'hop', alpha: 5.5 },
  { id: 'y1', name: 'US-05 SafAle', type: 'culture', form: 'dry', attenuation: 78 },
  { 
    id: 'm1', 
    name: 'Single Infusion (67°C)', 
    type: 'mash_profile', 
    steps: [
      { name: 'Mash In', type: 'infusion', step_temp: 67, step_time: 60, infuse_amount: 15 },
      { name: 'Mash Out', type: 'temperature', step_temp: 76, step_time: 10 }
    ] 
  },
];

const DEMO_OPTIONS = [
  { id: 'recipes', name: "Three Recipes", file: "recipes.xml", icon: "fa-beer" },
  { id: 'hops', name: "Five Hop Varieties", file: "hops.xml", icon: "fa-leaf" },
  { id: 'grain', name: "Four Fermentables", file: "grain.xml", icon: "fa-seedling" },
  { id: 'misc', name: "Five Miscellaneous", file: "misc.xml", icon: "fa-cubes" },
  { id: 'style', name: "Five Beer Styles", file: "style.xml", icon: "fa-list" },
  { id: 'water', name: "Five Water Profiles", file: "water.xml", icon: "fa-tint" },
  { id: 'yeast', name: "Five Yeast Profiles", file: "yeast.xml", icon: "fa-flask" },
  { id: 'equipment', name: "Two Equipment Profiles", file: "equipment.xml", icon: "fa-tools" },
  { id: 'mash', name: "Five Mash Profiles", file: "mash.xml", icon: "fa-thermometer-half" },
];

/** A step of the import: a recipe or a library item; a recipe's water profile links back to its recipe. */
type ImportItem = { type: 'recipe' | 'library', data: any, link?: { recipeId: string; role: WaterRole } };

const isExactlySame = (a: any, b: any) => {
  const strip = (obj: any) => {
    if (!obj) return "";
    const { id, user_id, status, libraryId, ...rest } = obj;
    if (rest.ingredients) {
       rest.ingredients = {
         fermentables: rest.ingredients.fermentables?.map(({id, libraryId, ...f}: any) => f),
         hops: rest.ingredients.hops?.map(({id, libraryId, ...h}: any) => h),
         cultures: rest.ingredients.cultures?.map(({id, libraryId, ...c}: any) => c),
         miscellaneous: rest.ingredients.miscellaneous?.map(({id, libraryId, ...m}: any) => m),
       };
    }
    return JSON.stringify(rest);
  };
  return strip(a) === strip(b);
};

const App: React.FC = () => {
  return (
    <UserProvider>
      <AppContent />
    </UserProvider>
  );
};

const AppContent: React.FC = () => {
  const { user, profile, preferences, isAdmin, loading: authLoading, updatePreferences, passwordRecovery, endPasswordRecovery } = useUser();
  const editContext = useMemo(
    () => ({ userId: user?.id, breweryId: profile?.brewery_id, breweryRole: profile?.brewery_role, isAdmin }),
    [user?.id, profile?.brewery_id, profile?.brewery_role, isAdmin],
  );
  const lang = preferences.language;
  // "What's new": once per release, for signed-in users only, after their profile is loaded
  const showWhatsNew = !!user && !!profile && profile.id === user.id && !authLoading && !passwordRecovery
    && hasUnseenRelease(preferences.lastSeenRelease);
  const markReleaseSeen = useCallback(() => updatePreferences({ lastSeenRelease: LATEST_RELEASE_ID }), [updatePreferences]);
  // The screen of the URL the app was opened on (a refresh or a shared link)
  const openedOn = useRef(initialRoute(window.location.pathname));
  const [view, setView] = useState<View>(openedOn.current.route.view);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [brewLogs, setBrewLogs] = useState<BrewLogEntry[]>([]);
  const [tastingNotes, setTastingNotes] = useState<TastingNote[]>([]);
  const [library, setLibrary] = useState<LibraryIngredient[]>(EXAMPLES);
  
  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  // Recipe opened in Flavour Lab from the recipe editor
  const [flavourRecipeId, setFlavourRecipeId] = useState<string | undefined>(
    openedOn.current.route.view === 'flavour_lab' ? openedOn.current.params.recipeId : undefined,
  );
  const [selectedBrewLog, setSelectedBrewLog] = useState<BrewLogEntry | null>(null);
  /** Recipe waiting for the choice of installation before its brew starts */
  const [brewPickRecipe, setBrewPickRecipe] = useState<Recipe | null>(null);
  /** Installation chosen for the brew being started */
  const [newBrewEquipmentId, setNewBrewEquipmentId] = useState<string | undefined>(undefined);
  // Where to go back to after saving a tasting note: the brews or the tasting notes list
  const [tastingReturnView, setTastingReturnView] = useState<'brouwlogboek' | 'proefnotities'>('brouwlogboek');
  
  const [xmlUrl, setXmlUrl] = useState('');
  const [showFallbackModal, setShowFallbackModal] = useState(false);
  const [importStatus, setImportStatus] = useState<ImportStatus | 'complete'>('idle');
  const [libraryView, setLibraryView] = useState<'personal' | 'public'>(openedOn.current.route.lib ?? 'personal');
  const [importQueue, setImportQueue] = useState<ImportItem[]>([]);
  // Water profiles saved during an import, per imported recipe: linked to its water treatment
  const importWaterLinks = useRef<Record<string, Partial<Record<WaterRole, string>>>>({});
  const [importSummary, setImportSummary] = useState<{ inserted: number, updated: number, ignored: number, errors: number } | null>(null);
  const [currentDuplicate, setCurrentDuplicate] = useState<ImportItem | null>(null);
  const [showDemoModal, setShowDemoModal] = useState(false);
  const [selectedDemoIds, setSelectedDemoIds] = useState<string[]>([]);
  const [pendingSubmissions, setPendingSubmissions] = useState<any[]>([]);
  const [recipeTab, setRecipeTab] = useState<'all' | 'brewable'>('all');
  // Lifecycle filter of the brewery's recipes: the active stages, one stage, or the archive
  const [stageFilter, setStageFilter] = useState<'active' | 'archived' | RecipeStage>('active');
  const [recipeQuery, setRecipeQuery] = useState('');
  const [recipeFilters, setRecipeFilters] = useState<RecipeFilters>({});
  const [recipeSort, setRecipeSort] = useState<RecipeSort>('name');
  const deferredRecipeQuery = useDeferredValue(recipeQuery);
  const [teamCount, setTeamCount] = useState(1);
  const [members, setMembers] = useState<Taster[]>([]);
  // Tasting note being edited, and the batch the tasting notes screen opens on
  const [selectedNote, setSelectedNote] = useState<TastingNote | null>(null);
  const [notesBatch, setNotesBatch] = useState<string | undefined>(undefined);

  // URL per screen. The recipe, brew or note of a URL (opened on a link, or reached with
  // back/forward) is looked up once the data has loaded; until then the URL is left alone.
  const [dataLoaded, setDataLoaded] = useState(false);
  // The public library item opened in the side panel (part of the URL)
  // Kept with its screen, so another library screen does not inherit it
  const [libraryItem, setLibraryItem] = useState<{ view: View; id?: string }>({ view: openedOn.current.route.view, id: openedOn.current.params.itemId });
  const libraryItemId = libraryItem.view === view ? libraryItem.id : undefined;
  const setLibraryItemId = useCallback((id: string | undefined) => setLibraryItem({ view, id }), [view]);
  const [pendingLookup, setPendingLookup] = useState<Match | null>(needsLookup(openedOn.current) ? openedOn.current : null);
  const screenParams = useMemo<Params>(() => {
    switch (view) {
      case 'create': return { recipeId: selectedRecipe?.id };
      case 'log': return selectedBrewLog?.id ? { brewId: selectedBrewLog.id } : { recipeId: selectedRecipe?.id };
      case 'tasting': return { brewId: selectedBrewLog?.id, noteId: selectedBrewLog?.id ? selectedNote?.id : undefined };
      case 'flavour_lab': return { recipeId: flavourRecipeId };
      case 'library': case 'library_styles': case 'library_mash': case 'library_equipment': case 'library_water':
      case 'own_mash': case 'own_water':
        return { itemId: libraryItemId };
      default: return {};
    }
  }, [view, selectedRecipe?.id, selectedBrewLog?.id, selectedNote?.id, flavourRecipeId, libraryItemId, libraryView]);
  const handleUrlNavigate = (match: Match) => {
    const { route, params } = match;
    setView(route.view);
    if (route.lib) setLibraryView(route.lib);
    if (route.view === 'flavour_lab') setFlavourRecipeId(params.recipeId);
    setLibraryItem({ view: route.view, id: params.itemId });
    if (route.view === 'create' && !params.recipeId) setSelectedRecipe(null);
    setPendingLookup(needsLookup(match) ? match : null);
  };
  const { redirect } = useUrlSync({ view, libraryView, params: screenParams }, !!pendingLookup, handleUrlNavigate, setView, setLibraryView);
  const [syncError, setSyncError] = useState(false);
  // Tables the last load could not read: also a problem worth the red notice
  const [failedTables, setFailedTables] = useState<string[]>([]);
  useEffect(() => onReadHealth(setFailedTables), []);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');

  const [printData, setPrintData] = useState<{ recipe?: Recipe, log?: BrewLogEntry, tastingNote?: TastingNote, batchNumber?: number, labelUrl?: string } | null>(null);

  // Names already in the public library, to flag duplicate submissions for admins
  const publicKeys = useMemo(() => approvedKeys(recipes, library), [recipes, library]);

  const deduplicatedLibrary = useMemo(() => {
    // Deduplicate library items for RecipeCreator selection, prioritizing 'private' over 'approved'/'submitted'
    const deduplicated: Record<string, LibraryIngredient> = {};
    library.forEach(item => {
      const key = `${item.type}-${item.name.toLowerCase()}`;
      if (!deduplicated[key] || item.status === 'private') {
        deduplicated[key] = item;
      }
    });
    return Object.values(deduplicated).sort((a, b) => a.name.localeCompare(b.name));
  }, [library]);

  const lastBrewed = useMemo(() => lastBrewedByRecipe(brewLogs), [brewLogs]);
  const processedRecipes = useMemo(() => {
    const list = recipes
      .filter(r => {
        if (libraryView === 'public') return r.status === 'approved';
        const isOwner = (!r.user_id || r.user_id === user?.id) || (profile?.brewery_id && r.brewery_id === profile.brewery_id);
        return isOwner && (r.status === 'private' || r.status === 'submitted');
      })
      .map(r => {
        const stock = checkRecipeStock(r, library);
        // Recipes imported without values (older imports, files without EST_OG) are calculated here
        const specs = hasSpecs(r) ? r.specifications : calculatedSpecs(r, resolveEquipment(r, library), { abvFormula: preferences.abvFormula });
        return { recipe: r, stock, specs };
      })
      .filter(({ stock }) => {
        if (recipeTab === 'brewable' && preferences.enableStockManagement) return stock.isBrewable;
        return true;
      })
      .filter(({ recipe: r }) => {
        if (libraryView === 'public') return true;
        const stage = stageOf(r);
        if (stageFilter === 'active') return !ARCHIVED.includes(stage);
        if (stageFilter === 'archived') return ARCHIVED.includes(stage);
        return stage === stageFilter;
      })
      .filter(({ recipe: r }) => matchesQuery(recipeSearchText(r), deferredRecipeQuery))
      .filter(({ recipe: r, specs }) => recipeMatches(r, specs, recipeFilters, lastBrewed));
    return sortRecipes(list, recipeSort, lastBrewed);
  }, [recipes, libraryView, user?.id, profile?.brewery_id, recipeTab, preferences.enableStockManagement, preferences.abvFormula, library, stageFilter, deferredRecipeQuery, recipeFilters, recipeSort, lastBrewed]);

  // Recipe filters: colour is kept in SRM and shown in the user's scale
  const colorIn = (srm?: number) => (srm === undefined ? undefined : roundTo(preferences.colorScale === 'ebc' ? srmToEbc(srm) : srm, 0));
  const colorOut = (v?: number) => (v === undefined ? undefined : preferences.colorScale === 'ebc' ? ebcToSrm(v) : v);
  const recipeStyles = useMemo(() => [...new Set(recipes.map(r => r.style?.name).filter((n): n is string => !!n))].sort((a, b) => a.localeCompare(b)), [recipes]);

  // How many of the brewery's recipes are in each stage (for the filter)
  const stageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of recipes) {
      const isOwner = (!r.user_id || r.user_id === user?.id) || (profile?.brewery_id && r.brewery_id === profile.brewery_id);
      if (!isOwner || !(r.status === 'private' || r.status === 'submitted')) continue;
      const s = stageOf(r);
      counts[s] = (counts[s] ?? 0) + 1;
      counts[ARCHIVED.includes(s) ? 'archived' : 'active'] = (counts[ARCHIVED.includes(s) ? 'archived' : 'active'] ?? 0) + 1;
    }
    return counts;
  }, [recipes, user?.id, profile?.brewery_id]);


  useEffect(() => {
    if (printData) {
      const timer = setTimeout(() => {
        window.print();
      }, 500);
      return () => {
        clearTimeout(timer);
      };
    }
  }, [printData]);

  const setLang = (l: Language) => {
    updatePreferences({ language: l });
  };

  // Dutch and French are loaded when chosen; until then the previous language (or English) shows
  const [texts, setTexts] = useState<Translations | null>(null);
  useEffect(() => {
    let cancelled = false;
    rememberLanguage(lang);
    loadTranslations(lang)
      .then(loaded => { if (!cancelled) setTexts(loaded); })
      .catch(err => console.error('Loading translations failed:', err?.message));
    return () => { cancelled = true; };
  }, [lang]);

  const t = (key: TranslationKey): string => translate(texts, key);
  const recipeChips: FilterChip[] = [
    ...(recipeFilters.style ? [{ key: 'style', label: `${t('style_label')}: ${recipeFilters.style}`, onRemove: () => setRecipeFilters(f => ({ ...f, style: undefined })) }] : []),
    ...(recipeFilters.abvMin !== undefined || recipeFilters.abvMax !== undefined
      ? [{ key: 'abv', label: `ABV ${rangeText(recipeFilters.abvMin, recipeFilters.abvMax)} %`, onRemove: () => setRecipeFilters(f => ({ ...f, abvMin: undefined, abvMax: undefined })) }] : []),
    ...(recipeFilters.colorMin !== undefined || recipeFilters.colorMax !== undefined
      ? [{ key: 'color', label: `${t('color')} ${rangeText(colorIn(recipeFilters.colorMin), colorIn(recipeFilters.colorMax))} ${preferences.colorScale.toUpperCase()}`, onRemove: () => setRecipeFilters(f => ({ ...f, colorMin: undefined, colorMax: undefined })) }] : []),
    ...(recipeFilters.brewed ? [{ key: 'brewed', label: t(recipeFilters.brewed === 'never' ? 'filters_brewed_never' : 'filters_brewed_yes'), onRemove: () => setRecipeFilters(f => ({ ...f, brewed: undefined })) }] : []),
    ...(recipeTab === 'brewable' && preferences.enableStockManagement ? [{ key: 'brewable', label: t('tab_brewable'), onRemove: () => setRecipeTab('all') }] : []),
  ];

  const syncIngredientsWithLibrary = (recipe: Recipe, targetStatus: 'private' | 'submitted', currentLib: LibraryIngredient[]) => {
    const newIngredients: LibraryIngredient[] = [];
    const updatedLib = [...currentLib];

    const getTargetItem = (name: string, type: string, originalId?: string) => {
      // 1. Try to find by original ID if it already has the correct status
      const byId = updatedLib.find(l => l.id === originalId);
      if (byId && (targetStatus === 'private' ? byId.status === 'private' : (byId.status === 'approved' || byId.status === 'submitted'))) {
        return byId;
      }

      // 2. Try to find by name and type with the target status
      if (targetStatus === 'private') {
        return findByName(updatedLib.filter(l =>
          l.type === type &&
          l.status === 'private' && (
            (!l.user_id || l.user_id === user?.id) ||
            (profile?.brewery_id && l.brewery_id === profile.brewery_id)
          )
        ), name);
      } else {
        // Also by a translation or alias: "Koriander" is the public "Coriander" (#212)
        const approved = findByName(updatedLib.filter(l => l.type === type && l.status === 'approved'), name);
        if (approved) return approved;
        return findByName(updatedLib.filter(l => l.type === type && l.status === 'submitted' && l.user_id === user?.id), name);
      }
    };

    const processItem = (item: any, type: string, defaultProps: any = {}) => {
      if (!item || !item.name) return item;

      const existing = getTargetItem(item.name, type, item.libraryId);
      if (existing) {
        return { ...item, libraryId: existing.id, name: existing.name };
      }

      const original = updatedLib.find(l => l.id === item.libraryId) || item;
      const newId = crypto.randomUUID();
      const newItem: LibraryIngredient = {
        ...original,
        ...defaultProps,
        id: newId,
        name: item.name,
        type: type,
        user_id: user?.id,
        status: targetStatus,
        stock: targetStatus === 'private' ? original.stock : undefined
      };

      newIngredients.push(newItem);
      updatedLib.push(newItem);
      return { ...item, libraryId: newId };
    };

    const syncedRecipe: Recipe = {
      ...recipe,
      status: targetStatus,
      style: recipe.style ? processItem(recipe.style, 'style') : undefined,
      ingredients: {
        ...recipe.ingredients,
        fermentables: (recipe.ingredients.fermentables || []).map(f => processItem(f, 'fermentable', {
            color: f.color?.value || 2,
            yield: f.yield?.potential?.value ? Math.round((f.yield.potential.value - 1) / 0.046 * 100) : 75
        })),
        hops: (recipe.ingredients.hops || []).map(h => processItem(h, 'hop', { alpha: h.alpha_acid?.value || 5 })),
        cultures: (recipe.ingredients.cultures || []).map(c => processItem(c, 'culture', { attenuation: c.attenuation || 75, form: c.form || 'dry' })),
        miscellaneous: (recipe.ingredients.miscellaneous || []).map(m => processItem(m, 'misc',
          // A new item gets its kind and moment from the recipe; a copy of a library item keeps its own
          updatedLib.some(l => l.id === m.libraryId) ? {} : miscDefaults(m)))
      }
    };

    return { syncedRecipe, newIngredients, updatedLib };
  };

  // Who the library view was last chosen for ('guest' or a user id)
  const libraryViewFor = useRef<string | null>(null);
  useEffect(() => {
    if (!authLoading) {
      const appStart = libraryViewFor.current === null;
      libraryViewFor.current = user?.id ?? 'guest';
      // App opened on a link to the brewery's own items or the public library: keep that choice
      const link = openedOn.current.route;
      if (appStart && link.path !== '/' && link.lib && (user || link.public)) return;
      // A redirect, so the URL is replaced instead of adding a step to the history
      redirect(undefined, user ? 'personal' : 'public');
    }
    // user?.id (not user): the user object is replaced on every token refresh
  }, [user?.id, authLoading, redirect]);

  // Who the start screen was last chosen for ('guest' or a user id). The start
  // screen is only set when this changes (app start, login, logout), so loading
  // the profile, brewery or admin rights never throws the user back.
  const startScreenFor = useRef<string | null>(null);

  // Recipes deleted in this session. A fetch or realtime event that was already
  // on its way can still contain them; without this they would reappear.
  const deletedRecipeIds = useRef(new Set<string>());

  // Saves and deletes in flight, and a counter that changes with every one of them.
  // Loading all data takes a moment; a save made meanwhile would be overwritten by
  // the loaded data (and realtime is not listening yet), so the load waits and retries.
  const localWrites = useRef({ pending: 0, seq: 0 });
  const trackWrite = async <T,>(write: () => Promise<T>): Promise<T> => {
    localWrites.current.pending++;
    localWrites.current.seq++;
    try {
      return await write();
    } finally {
      localWrites.current.pending--;
      localWrites.current.seq++;
    }
  };
  /** Loads all data; loads again when something was saved while loading. */
  const fetchAppDataStable = async (isCancelled: () => boolean, userId?: string, breweryId?: string) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      while (localWrites.current.pending > 0) {
        await new Promise(resolve => setTimeout(resolve, 200));
        if (isCancelled()) return null;
      }
      const seq = localWrites.current.seq;
      const data = await supabaseService.fetchAppData(userId, breweryId);
      if (isCancelled() || localWrites.current.seq === seq) return data;
    }
    return supabaseService.fetchAppData(userId, breweryId);
  };
  const withoutDeleted = (list: Recipe[]) =>
    deletedRecipeIds.current.size ? list.filter(r => !r.id || !deletedRecipeIds.current.has(r.id)) : list;

  // Handle redirect if stock management is disabled while on Voorraad view
  // (only once the profile is known: before that the preferences are the defaults, and a
  // link to /stock would always end on the recipes)
  useEffect(() => {
    if (authLoading || (user && !profile)) return;
    if (!preferences.enableStockManagement && view === 'voorraad') {
      redirect('recipes', 'personal');
    }
  }, [preferences.enableStockManagement, view, redirect, authLoading, user, profile]);

  // Screens that need a recipe or brew chosen first (e.g. reached with back/forward after
  // that choice was cleared): back to the list they are opened from
  useEffect(() => {
    if (pendingLookup) return;
    if (view === 'log' && !selectedRecipe) redirect('brouwlogboek');
    else if (view === 'tasting' && !(selectedRecipe && selectedBrewLog)) redirect('proefnotities');
  }, [view, selectedRecipe, selectedBrewLog, pendingLookup, redirect]);

  // The recipe, brew or tasting note of the URL: shown once found in the data; when it is
  // not there (deleted, or not visible to this user), back to the list of that screen
  useEffect(() => {
    if (!pendingLookup) return;
    const { route, params } = pendingLookup;
    // Another screen was chosen meanwhile (e.g. a guest sent to the public recipes)
    if (route.view !== view) { setPendingLookup(null); return; }
    const log = params.brewId ? brewLogs.find(l => l.id === params.brewId) : undefined;
    const recipe = recipes.find(r => r.id === (log ? log.recipeId : params.recipeId));
    const note = params.noteId ? tastingNotes.find(n => n.id === params.noteId && n.brewLogId === params.brewId) : undefined;
    const found = !!recipe && (!params.brewId || !!log) && (!params.noteId || !!note);
    if (found) {
      setSelectedRecipe(recipe);
      if (route.view === 'log' || route.view === 'tasting') setSelectedBrewLog(log ?? null);
      if (route.view === 'log' && !log) setNewBrewEquipmentId(undefined);
      if (route.view === 'tasting') { setSelectedNote(note ?? null); setTastingReturnView('brouwlogboek'); }
      setPendingLookup(null);
    } else if (dataLoaded) {
      setPendingLookup(null);
      if (route.view === 'create') redirect('recipes');
      else if (route.view === 'tasting') redirect('proefnotities');
      else redirect('brouwlogboek');
    }
  }, [pendingLookup, view, recipes, brewLogs, tastingNotes, dataLoaded, redirect]);

  useEffect(() => {
    if (profile?.brewery_id) {
      breweryService.getMembers(profile.brewery_id).then(list => {
        setTeamCount(list.length);
        setMembers(list);
      });
    } else {
      setTeamCount(1);
      setMembers([]);
    }
  }, [profile?.brewery_id]);

  // The team as tasters, with my own display name as I just typed it
  const tasters = useMemo<Taster[]>(() => {
    if (!user?.id) return members;
    const me: Taster = { id: user.id, email: user.email, display_name: profile?.display_name ?? null };
    return members.some(m => m.id === user.id) ? members.map(m => (m.id === user.id ? { ...m, display_name: me.display_name } : m)) : [...members, me];
  }, [members, user?.id, user?.email, profile?.display_name]);
  const myTasterName = memberName(tasters.find(m => m.id === user?.id)) || user?.email || '';
  const brewManager = canManageBrews({ isAdmin, breweryRole: profile?.brewery_role ?? null });
  // Recipes, library, stock and imports: brewery admins and brewmasters (see the RLS policies)
  const recipeManager = canManageRecipes({ isAdmin, breweryRole: profile?.brewery_role ?? null });

  // Search over everything (Ctrl+K or ⌘K, or "/" outside a text field)
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  /** The ingredient the stock screen opens on, when chosen from the library */
  const [stockFocus, setStockFocus] = useState<{ id: string; n: number } | null>(null);
  const [libraryJump, setLibraryJump] = useState<{ query: string; type: string; n: number; mode?: 'submitted' } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
      if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) { e.preventDefault(); setGlobalSearchOpen(true); }
      else if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); setGlobalSearchOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // The search from Ctrl+K applies once: leaving the library forgets it
  useEffect(() => { if (view !== 'voorraad') setStockFocus(null); }, [view]);
  useEffect(() => { if (!['library', 'library_styles', 'library_mash', 'library_equipment', 'library_water', 'own_mash', 'own_water'].includes(view)) setLibraryJump(null); }, [view]);
  const isOwnItem = (i: { status?: string; user_id?: string; brewery_id?: string }) =>
    !!user && i.status !== 'approved' && ((!!profile?.brewery_id && i.brewery_id === profile.brewery_id) || i.user_id === user.id);
  const openFromSearch = {
    recipe: (r: Recipe) => {
      if (isOwnItem(r)) { setLibraryView('personal'); setSelectedRecipe(r); setView('create'); }
      else { setLibraryView('public'); setRecipeQuery(r.name); setView('recipes'); }
    },
    brew: (log: BrewLogEntry) => {
      const recipe = recipes.find(r => r.id === log.recipeId);
      if (brewManager && recipe) { setSelectedBrewLog(log); setSelectedRecipe(recipe); setView('log'); }
      else setView('brouwlogboek');
    },
    // Library items open in the panel of their screen (#232); own installations are tiles
    ingredient: (item: LibraryIngredient) => {
      const own = isOwnItem(item);
      const target: View = own
        ? ({ style: 'library_styles', mash_profile: 'own_mash', water: 'own_water', equipment: 'brouwinstallatie' } as Record<string, View>)[item.type] ?? 'library'
        : ({ style: 'library_styles', mash_profile: 'library_mash', water: 'library_water', equipment: 'library_equipment' } as Record<string, View>)[item.type] ?? 'library';
      setLibraryView(own ? 'personal' : 'public');
      setLibraryJump({ query: '', type: item.type, n: Date.now() });
      setLibraryItem({ view: target, id: target === 'brouwinstallatie' ? undefined : item.id });
      setView(target);
    },
  };
  const libraryManager = canManageLibrary({ isAdmin, breweryRole: profile?.brewery_role ?? null });
  const publisher = canPublish({ isAdmin, breweryRole: profile?.brewery_role ?? null });

  /** Shows a failed save or delete; returns true when it failed. */
  const reportFailure = (result: { error?: { message?: string } | null } | null | undefined, kind: 'save' | 'delete' = 'save'): boolean => {
    if (!result?.error) return false;
    alert(`${t(kind === 'save' ? 'save_failed' : 'delete_failed')}: ${result.error.message || ''}`);
    return true;
  };

  /** After a failed save: show what is really stored. */
  const reloadFromServer = async () => {
    if (!user?.id) return;
    const remote = await supabaseService.fetchAppData(user.id, profile?.brewery_id);
    if (!remote) return;
    setRecipes(withoutDeleted(remote.recipes));
    setBrewLogs(remote.brewLogs);
    setTastingNotes(remote.tastingNotes);
    if (remote.library) setLibrary(remote.library);
  };

  useEffect(() => {
    if (view !== 'proefnotities') setNotesBatch(undefined);
  }, [view]);

  const openTasting = (logId: string, returnTo: 'brouwlogboek' | 'proefnotities', note: TastingNote | null = null) => {
    const log = brewLogs.find(l => l.id === logId);
    const recipe = recipes.find(r => r.id === log?.recipeId);
    if (!log || !recipe) return;
    setSelectedBrewLog(log);
    setSelectedRecipe(recipe);
    setSelectedNote(note);
    setTastingReturnView(returnTo);
    setView('tasting');
  };

  // Bumped after photos change, so lists showing photos read them again
  const [photosVersion, setPhotosVersion] = useState(0);
  const photosEnabled = !!user?.id && !!profile?.brewery_id;
  // Labels of the own recipes, shown in the recipe list
  const ownRecipeIds = useMemo(
    () => (libraryView === 'personal' ? processedRecipes.map(p => p.recipe.id).filter((id): id is string => !!id && !id.startsWith('example')) : []),
    [processedRecipes, libraryView]);
  const recipeLabels = useItemPhotos('recipe', ownRecipeIds, photosEnabled && view === 'recipes', photosVersion);
  /** Removes files of deleted photos from storage (the database queues them) */
  const emptyPhotoTrash = useCallback(() => {
    if (!user?.id) return;
    import('./services/photoService').then(m => m.photoService.emptyTrash()).catch(() => {});
  }, [user?.id]);
  // Leftovers of an interrupted delete are removed at the next start
  useEffect(() => { if (photosEnabled) emptyPhotoTrash(); }, [photosEnabled, emptyPhotoTrash]);

  const handleSaveTastingNote = async (note: TastingNote, photoChanges?: PhotoChanges) => {
    const existing = tastingNotes.find(n => n.id === note.id);
    // A new note is always in my name; an edited note keeps its taster
    const target: TastingNote = existing
      ? { ...note, user_id: existing.user_id, brewery_id: existing.brewery_id }
      : { ...note, user_id: user?.id, brewery_id: profile?.brewery_id };
    setTastingNotes(prev => (existing ? prev.map(n => (n.id === target.id ? target : n)) : [target, ...prev]));
    setSelectedNote(null);
    setView(tastingReturnView);
    if (!user?.id) return;
    const result = existing
      ? await trackWrite(() => supabaseService.updateTastingNote(target))
      : await trackWrite(() => supabaseService.saveTastingNote(target, user.id, profile?.brewery_id));
    if (result?.error) {
      alert(`${t('save_failed')}: ${result.error.message}`);
      const remote = await supabaseService.fetchAppData(user.id, profile?.brewery_id);
      if (remote) setTastingNotes(remote.tastingNotes);
      return;
    }
    const breweryId = target.brewery_id || profile?.brewery_id;
    if (photoChanges && breweryId) {
      const { applyPhotoChanges } = await import('./services/photoService');
      const failed = await applyPhotoChanges(photoChanges, breweryId, 'tasting', 'tasting_note', target.id);
      if (failed) alert(t(failed as TranslationKey));
      setPhotosVersion(v => v + 1);
    }
  };

  const handleToggleFinished = (logId: string) => {
    const log = brewLogs.find(l => l.id === logId);
    if (!log) return;
    const finished = !log.finished;
    handleUpdateBrewLog({ ...log, finished, finishedDate: finished ? new Date().toISOString().slice(0, 10) : undefined });
  };

  const handleDeleteTastingNote = async (id: string) => {
    if (!confirm(t('confirm_delete_note'))) return;
    const before = tastingNotes;
    setTastingNotes(prev => prev.filter(n => n.id !== id));
    if (!user?.id) return;
    const result = await trackWrite(() => supabaseService.deleteTastingNote(id));
    if (result?.error) {
      alert(`${t('delete_failed')}: ${result.error.message}`);
      setTastingNotes(before);
      return;
    }
    emptyPhotoTrash();
  };

  useEffect(() => {
    let cancelled = false;
    let userDataChannel: any = null;
    let breweryDataChannel: any = null;
    let publicDataChannel: any = null;

    const handlePayload = (payload: any, table: string) => {
      const { eventType, new: newRecord, old: oldRecord } = payload;

      const updateState = (setter: React.Dispatch<React.SetStateAction<any[]>>) => {
        setter(prev => {
          if (eventType === 'DELETE') {
            return prev.filter(item => item.id !== (oldRecord?.id || oldRecord?.data?.id));
          }
          if (!newRecord) return prev;

          // Safely merge column data into JSONB data
          const mergedData = table === 'recipes' ? normalizeRecipe({ ...newRecord.data }) : { ...newRecord.data };
          if (newRecord.id) mergedData.id = newRecord.id;
          if (newRecord.user_id) mergedData.user_id = newRecord.user_id;
          if (newRecord.brewery_id) mergedData.brewery_id = newRecord.brewery_id;
          if (newRecord.status) mergedData.status = newRecord.status;

          const exists = prev.find(item => item.id === mergedData.id);
          // The stock has its own table (#137): keep what we have, ignore any old copy in the data
          if (['fermentables', 'hops', 'cultures', 'miscs'].includes(table)) {
            if (exists?.stock) mergedData.stock = exists.stock; else delete mergedData.stock;
          }
          if (exists) {
            return prev.map(item => item.id === mergedData.id ? mergedData : item);
          }
          return [mergedData, ...prev];
        });
      };

      if (table === 'stock') {
        setLibrary(prev => applyStockChange(prev, eventType, eventType === 'DELETE' ? oldRecord : newRecord));
        return;
      }
      if (table === 'recipes') {
        if (eventType !== 'DELETE' && newRecord?.id && deletedRecipeIds.current.has(newRecord.id)) return;
        updateState(setRecipes);
      }
      else if (table === 'brew_logs') updateState(setBrewLogs);
      else if (table === 'tasting_notes') updateState(setTastingNotes);
      else if (['fermentables', 'hops', 'cultures', 'styles', 'miscs', 'mash_profiles', 'equipment', 'waters'].includes(table)) {
        updateState(setLibrary);
      }
    };

    const setupRealtime = async () => {
      if (authLoading) return;

      // Initial Fetch & Health Check
      try {
        setSyncError(false);

        const identity = user?.id ?? 'guest';
        const previousIdentity = startScreenFor.current;
        startScreenFor.current = identity;

        if (previousIdentity !== identity) {
          // App opened on a link to a screen (not the start page): stay there if allowed
          const deepLink = previousIdentity === null && openedOn.current.route.path !== '/' ? openedOn.current.route : null;
          if (deepLink && (user || deepLink.public)) {
            // Keep the screen of the link
          } else if (user) {
            // App start while logged in, or just logged in: the dashboard
            if (previousIdentity === null) redirect('dashboard', 'personal');
            else { setView('dashboard'); setLibraryView('personal'); }
          } else if (previousIdentity !== null) {
            // Just logged out: public recipes
            setView('recipes');
            setLibraryView('public');
          } else if (deepLink) {
            // Guest on a link to a screen that needs signing in: the public recipes
            redirect('recipes', 'public');
          }
          // (On a fresh start without a link, guests already begin on the recipes,
          // and may have clicked elsewhere while this loads.)
        }

        if (!user) {
          const health = await supabaseService.checkTableHealth();
          if (cancelled) return;
          const allOk = Object.values(health).every(v => v === true);
          if (!allOk) {
            // Tables missing or error: the status shows it; details are under Beheer
            console.error('Database check failed:', Object.entries(health).filter(([, v]) => v !== true).map(([k]) => k).join(', '));
            setSyncError(true);
          }
        }

        const remoteData = await fetchAppDataStable(() => cancelled, user?.id, profile?.brewery_id || user?.user_metadata?.brewery_id);
        if (cancelled) return;
        if (remoteData) {
          setRecipes(withoutDeleted(remoteData.recipes));
          setBrewLogs(remoteData.brewLogs);
          setTastingNotes(remoteData.tastingNotes);
          setLibrary(remoteData.library);
        } else if (user) {
          setSyncError(true);
        } else {
          setRecipes([]);
          setBrewLogs([]);
          setTastingNotes([]);
          setLibrary(EXAMPLES);
        }
      } catch (err) {
        if (cancelled) return;
        console.error("Initial connection failed:", err);
        setSyncError(true);
      }

      if (cancelled) return;
      // The recipe, brew or note of a link can now be looked up (or found missing)
      setDataLoaded(true);

      if (isAdmin) {
        const pending = await supabaseService.fetchPendingSubmissions();
        if (cancelled) return;
        setPendingSubmissions(pending);
      }

      if (!supabase) return;

      // Channel 1: User's own data (legacy support / private profiles)
      if (user?.id) {
        userDataChannel = supabase.channel('user-updates');
        const tables = ['recipes', 'brew_logs', 'tasting_notes', 'fermentables', 'hops', 'cultures', 'styles', 'miscs', 'mash_profiles', 'equipment', 'waters'];

        tables.forEach(table => {
          userDataChannel.on('postgres_changes', {
            event: '*',
            schema: 'public',
            table: table,
            filter: `user_id=eq.${user.id}`
          }, (payload: any) => handlePayload(payload, table));
        });

        userDataChannel.subscribe();
      }

      // Channel 1.5: Brewery shared data
      if (profile?.brewery_id) {
        breweryDataChannel = supabase.channel('brewery-updates');
        const tables = ['recipes', 'brew_logs', 'tasting_notes', 'fermentables', 'hops', 'cultures', 'styles', 'miscs', 'mash_profiles', 'equipment', 'waters', 'stock'];

        tables.forEach(table => {
          breweryDataChannel.on('postgres_changes', {
            event: '*',
            schema: 'public',
            table: table,
            filter: `brewery_id=eq.${profile.brewery_id}`
          }, (payload: any) => handlePayload(payload, table));
        });

        breweryDataChannel.subscribe();
      }

      // Channel 2: Publicly approved data
      publicDataChannel = supabase.channel('public-updates');
      const publicTables = ['recipes', 'fermentables', 'hops', 'cultures', 'styles', 'miscs', 'mash_profiles'];

      publicTables.forEach(table => {
        publicDataChannel.on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: table,
          filter: 'status=eq.approved'
        }, (payload: any) => handlePayload(payload, table));
      });

      publicDataChannel.subscribe();
    };

    setupRealtime();

    return () => {
      cancelled = true;
      if (userDataChannel) supabase?.removeChannel(userDataChannel);
      if (breweryDataChannel) supabase?.removeChannel(breweryDataChannel);
      if (publicDataChannel) supabase?.removeChannel(publicDataChannel);
    };
  }, [user?.id, profile?.brewery_id, authLoading, isAdmin]);

  /**
   * Stores a recipe: new ingredients go to the library, the name must be free in the brewery.
   * `existing` is the stored recipe it replaces (null for a new one). Returns false when it failed.
   */
  const storeRecipe = async (recipe: Recipe, existing: Recipe | null): Promise<boolean> => {
    // Recipe names are unique per brewery (enforced in the database too)
    const ownId = existing?.id;
    const isPrivate = !recipe.status || recipe.status === 'private';
    if (isPrivate && privateRecipeNames(recipes, profile?.brewery_id, user?.id, ownId).some(n => nameKey(n) === nameKey(recipe.name))) {
      alert(t('recipe_name_taken').replace('{name}', recipe.name));
      return false;
    }

    // A public recipe edited by the app admin (#169) keeps its links: nothing is added to
    // the admin's own brewery
    const { syncedRecipe, newIngredients } = recipe.status === 'approved'
      ? { syncedRecipe: recipe, newIngredients: [] as LibraryIngredient[] }
      : syncIngredientsWithLibrary(recipe, 'private', library);

    if (newIngredients.length > 0) {
      setLibrary(prev => [...prev, ...newIngredients]);
      if (user?.id) {
        await trackWrite(() => supabaseService.batchSaveLibraryIngredients(newIngredients, user.id, profile?.brewery_id));
      }
    }

    const targetRecipe = normalizeRecipe(existing && existing.id
      ? { ...syncedRecipe, id: existing.id, user_id: existing.user_id || user?.id, brewery_id: existing.brewery_id || profile?.brewery_id }
      : { ...syncedRecipe, id: crypto.randomUUID(), user_id: user?.id, brewery_id: profile?.brewery_id });

    setRecipes(prev => {
      const exists = prev.find(r => r.id === targetRecipe.id);
      if (exists) return prev.map(r => r.id === targetRecipe.id ? targetRecipe : r);
      return [targetRecipe, ...prev];
    });

    if (user?.id) {
      // Keep the original maker when a brewery admin edits a colleague's recipe
      const result = await trackWrite(() => supabaseService.saveRecipe(targetRecipe, targetRecipe.user_id || user.id, targetRecipe.brewery_id || profile?.brewery_id));
      if (result?.error) {
        alert(isUniqueViolation(result.error)
          ? t('recipe_name_taken').replace('{name}', targetRecipe.name)
          : `${t('save_failed')}: ${result.error.message}`);
        // Reload so the list shows what is really stored
        const remoteData = await supabaseService.fetchAppData(user.id, profile?.brewery_id);
        if (remoteData) setRecipes(withoutDeleted(remoteData.recipes));
        return false;
      }
    }
    return true;
  };

  const handleSaveRecipe = async (edited: Recipe) => {
    const stored = selectedRecipe?.id ? recipes.find(r => r.id === selectedRecipe.id) ?? selectedRecipe : null;
    // The stage is changed apart from the editor: keep the stored one
    const recipe: Recipe = stored ? { ...edited, lifecycle: stored.lifecycle, version: stored.version, version_of: stored.version_of } : edited;
    if (stored && needsNewVersion(stored) && contentChanged(recipe, stored)) {
      // A production recipe stays as it is: the change becomes a new version, in lab
      if (!confirm(t('lc_new_version_confirm'))) return;
      const next = newVersion(recipe, stored, recipes, { takenNames: privateRecipeNames(recipes, profile?.brewery_id, user?.id), by: user?.id });
      if (!(await storeRecipe(next, null))) return;
      alert(t('lc_new_version_made').replace('{name}', next.name));
    } else if (!(await storeRecipe(recipe, selectedRecipe))) return;
    setSelectedRecipe(null);
    setView('recipes');
  };

  /**
   * Moves a stored recipe to another stage (with a note), and saves it. Going to production
   * offers to retire the other version that is in production.
   */
  const handleChangeStage = async (recipeId: string, to: RecipeStage, note?: string): Promise<boolean> => {
    const stored = recipes.find(r => r.id === recipeId);
    if (!stored) return false;
    let moved: Recipe;
    try {
      moved = moveToStage(stored, to, { by: user?.id, note });
    } catch (err: any) {
      alert(err?.message || String(err));
      return false;
    }
    if (!(await storeRecipe(moved, stored))) return false;
    if (selectedRecipe?.id === recipeId) setSelectedRecipe(moved);
    if (to === 'production') {
      for (const old of otherProductionVersions(moved, recipes)) {
        if (!confirm(t('lc_retire_old').replace('{old}', old.name).replace('{new}', moved.name))) continue;
        await storeRecipe(moveToStage(old, 'retired', { by: user?.id, note: t('lc_replaced_by').replace('{name}', moved.name) }), old);
      }
    }
    return true;
  };

  /**
   * Flavour Lab changes a stored recipe and stays on its screen. A production recipe gets a new
   * version (in lab), which Flavour Lab then shows.
   */
  const handleFlavourSaveRecipe = async (recipe: Recipe) => {
    const stored = recipes.find(r => r.id === recipe.id) ?? null;
    if (stored && needsNewVersion(stored)) {
      if (!confirm(t('lc_new_version_confirm'))) return false;
      const next = newVersion(recipe, stored, recipes, { takenNames: privateRecipeNames(recipes, profile?.brewery_id, user?.id), by: user?.id });
      if (!(await storeRecipe(next, null))) return false;
      setFlavourRecipeId(next.id);
      return true;
    }
    return storeRecipe(recipe, stored);
  };

  /**
   * Deletes a recipe after asking. When brews use it, the question offers to delete
   * those brews and their tasting notes too, or to cancel. Brews of other breweries
   * are never deleted, so then the recipe stays. Returns true when it was deleted.
   */
  const deleteRecipeAndBrews = async (id: string, plainQuestion: string): Promise<boolean> => {
    const localBrewIds = brewLogs.filter(l => l.recipeId === id).map(l => l.id);
    const localDeps = {
      brews: localBrewIds.length,
      notes: tastingNotes.filter(n => n.recipeId === id || localBrewIds.includes(n.brewLogId)).length,
      foreign: 0,
    };
    const deps = (user?.id ? await supabaseService.recipeDependents(id) : null) ?? localDeps;

    if (deps.foreign > 0) {
      alert(t('recipe_in_use_elsewhere').replace('{brews}', String(deps.foreign)));
      return false;
    }
    const withBrews = deps.brews > 0;
    const question = withBrews
      ? t('confirm_delete_recipe_with_brews').replace('{brews}', String(deps.brews)).replace('{notes}', String(deps.notes))
      : plainQuestion;
    if (!confirm(question)) return false;

    if (user?.id) {
      const result = await trackWrite(() => supabaseService.deleteRecipeCascade(id, withBrews));
      if (result?.error) {
        alert(`${t('delete_failed')}: ${result.error.message}`);
        return false;
      }
      if (withBrews) emptyPhotoTrash();
    }

    deletedRecipeIds.current.add(id);
    setRecipes(prev => prev.filter(r => r.id !== id));
    if (withBrews) {
      const brewIds = new Set(brewLogs.filter(l => l.recipeId === id).map(l => l.id));
      setBrewLogs(prev => prev.filter(l => l.recipeId !== id));
      setTastingNotes(prev => prev.filter(n => n.recipeId !== id && !brewIds.has(n.brewLogId)));
    }
    return true;
  };

  const handleDeleteRecipe = async (id: string) => {
    if (!(await deleteRecipeAndBrews(id, t('confirm_delete')))) return;
    setSelectedRecipe(null);
    setView('recipes');
  };

  const handleUpdateBrewLog = async (entry: BrewLogEntry) => {
    // Keep the original brewer when someone else updates the brew
    const targetLog = { ...entry, user_id: entry.user_id || user?.id, brewery_id: entry.brewery_id || profile?.brewery_id };
    setBrewLogs(prev => {
      const exists = prev.find(l => l.id === entry.id);
      if (exists) return prev.map(l => l.id === entry.id ? targetLog : l);
      return [targetLog, ...prev];
    });
    if (user?.id) {
      const result = await trackWrite(() => supabaseService.saveBrewLog(targetLog, targetLog.user_id || user.id, targetLog.brewery_id || profile?.brewery_id));
      if (reportFailure(result)) await reloadFromServer();
    }
  };

  const openNewBrew = (recipe: Recipe, equipmentId?: string) => {
    setNewBrewEquipmentId(equipmentId);
    setSelectedRecipe(recipe);
    setSelectedBrewLog(null);
    setView('log');
  };

  /**
   * Start a brew. With several installations, ask which one the brew is made on, unless
   * the brewery has a default and the recipe uses that one (or names none).
   */
  const startBrew = async (recipe: Recipe) => {
    // Lifecycle: an idea goes to lab first, a paused recipe back to production; rejected and retired recipes are not brewed
    const check = brewStart(recipe);
    if (check.kind === 'blocked') { alert(t('lc_brew_blocked').replace('{stage}', t(`lc_stage_${stageOf(recipe)}` as any))); return; }
    if (check.kind === 'move') {
      if (!confirm(t('lc_brew_move').replace('{stage}', t(`lc_stage_${check.to}` as any)))) return;
      if (!(await handleChangeStage(recipe.id!, check.to))) return;
      recipe = moveToStage(recipe, check.to, { by: user?.id });
    }
    const installations = ownInstallations(deduplicatedLibrary);
    if (installations.length <= 1) return openNewBrew(recipe);
    const def = installations.find(e => e.is_default);
    const recipeId = installations.some(e => e.id === recipe.equipmentId) ? recipe.equipmentId : undefined;
    if (def && (!recipeId || recipeId === def.id)) return openNewBrew(recipe);
    setBrewPickRecipe(recipe);
  };

  // Library screens: ingredients, mash profiles, styles, and (public only) installations and water profiles
  const librarySection = ({
    library: 'ingredients', library_mash: 'mash_profile', library_styles: 'style',
    library_equipment: 'equipment', library_water: 'water',
  } as const)[view as 'library' | 'library_mash' | 'library_styles' | 'library_equipment' | 'library_water'] as LibrarySection | undefined;
  // Own installations, mash profiles and water profiles have their own screens (#168);
  // in the library they only show the public library
  const publicOnlySection = librarySection === 'equipment' || librarySection === 'water' || librarySection === 'mash_profile';
  const ownViewFor: Record<'equipment' | 'water' | 'mash_profile', View> = { equipment: 'brouwinstallatie', water: 'own_water', mash_profile: 'own_mash' };
  // Every kind of item in the public library is shown and managed the same way
  const publicLibraryShown = !!librarySection && (publicOnlySection || libraryView === 'public');
  // The brewery's own items, on the same pattern (#232); installations keep their own screen
  const ownSection: OwnSection | undefined = view === 'own_mash' ? 'mash_profile' : view === 'own_water' ? 'water'
    : librarySection && !publicLibraryShown ? librarySection as OwnSection : undefined;

  const handleSaveAndExitBrewLog = (entry: BrewLogEntry) => {
    handleUpdateBrewLog(entry);
    setSelectedBrewLog(null);
    setView('brouwlogboek');
  };

  // A BeerXML export first asks in which language to write the names (#212)
  const [exportAsk, setExportAsk] = useState<{ kind: 'recipe'; recipe: Recipe } | { kind: 'library' } | null>(null);
  const handleExportRecipeBeerXml = (recipe: Recipe, exportLang?: Language) => {
    if (!exportLang) { setExportAsk({ kind: 'recipe', recipe }); return; }
    const xml = exportToBeerXml(recipe, deduplicatedLibrary, { lang: exportLang });
    const blob = new Blob([xml], { type: 'text/xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${recipe.name.replace(/\s+/g, '-').toLowerCase()}.xml`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  /** The label to print with a recipe or brew (none without photos) */
  const labelForPrint = async (recipe: Recipe, log?: BrewLogEntry) => {
    if (!photosEnabled || !recipe.id || recipe.brewery_id !== profile?.brewery_id) return undefined;
    const { printableLabel } = await import('./services/photoService');
    return printableLabel(recipe.id, log?.id);
  };

  const handlePrintRecipe = async (recipe: Recipe) => {
    setPrintData({ recipe, labelUrl: await labelForPrint(recipe) });
  };

  const handlePrintBrewReport = async (log: BrewLogEntry) => {
    const recipe = recipes.find(r => r.id === log.recipeId);
    const tastingNote = tastingNotes.find(n => n.brewLogId === log.id);
    if (recipe) {
      const labelUrl = await labelForPrint(recipe, log);
      setPrintData({ recipe, log, tastingNote, batchNumber: batchNumbers(brewLogs).get(log.id), labelUrl });
    }
  };

  const handleExportLibraryBeerXml = (exportLang?: Language) => {
    if (!exportLang) { setExportAsk({ kind: 'library' }); return; }
    const xml = exportLibraryToBeerXml(library, { lang: exportLang });
    const blob = new Blob([xml], { type: 'text/xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `brewbindr-library-${new Date().toISOString().split('T')[0]}.xml`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const startImportFlow = (result: BeerXmlImportResult) => {
    const queue: ImportItem[] = [];
    importWaterLinks.current = {};
    // A recipe without a usable efficiency gets the one of the brewery's (default) installation
    const installations = ownInstallations(deduplicatedLibrary);
    const installation = installations.find(e => e.is_default) ?? (installations.length === 1 ? installations[0] : undefined);
    const defaultEfficiency = installation?.efficiency || 75;
    // and its values (OG, ABV, IBU, colour) calculated by the app, for the recipe overview
    result = {
      ...result,
      recipes: result.recipes
        .map(r => (r.efficiency?.brewhouse ? r : { ...r, efficiency: { brewhouse: defaultEfficiency } }))
        .map(r => ({ ...r, specifications: calculatedSpecs(r, resolveEquipment(r, deduplicatedLibrary), { abvFormula: preferences.abvFormula }) })),
    };
    // A recipe's water profiles first, so the recipe can be saved with their ids
    result.recipes.forEach(r => {
      (result.recipeWaters ?? []).filter(w => w.recipeId === r.id)
        .forEach(w => queue.push({ type: 'library', data: { ...w.water, type: 'water' }, link: { recipeId: w.recipeId, role: w.role } }));
      queue.push({ type: 'recipe', data: r });
    });
    result.fermentables.forEach(f => queue.push({ type: 'library', data: { ...f, type: 'fermentable' } }));
    result.hops.forEach(h => queue.push({ type: 'library', data: { ...h, type: 'hop' } }));
    result.cultures.forEach(c => queue.push({ type: 'library', data: { ...c, type: 'culture' } }));
    result.mashes.forEach(m => queue.push({ type: 'library', data: { ...m, type: 'mash_profile' } }));
    result.styles.forEach(s => queue.push({ type: 'library', data: { ...s, type: 'style' } }));
    result.miscs.forEach(mi => queue.push({ type: 'library', data: { ...mi, type: 'misc' } }));
    result.equipments.forEach(e => queue.push({ type: 'library', data: { ...e, type: 'equipment' } }));
    result.waters.forEach(w => queue.push({ type: 'library', data: { ...w, type: 'water' } }));
    
    if (queue.length === 0) {
      alert(t('import_no_data'));
      setImportStatus('idle');
      return;
    }

    setImportSummary({ inserted: 0, updated: 0, ignored: 0, errors: 0 });
    setImportQueue(queue);
    setImportStatus('resolving');
    // Important: call with state snapshots for consistency
    processQueue(queue, recipes, library, { inserted: 0, updated: 0, ignored: 0, errors: 0 });
  };

  const processQueue = async (currentQueue: typeof importQueue, currentRecipes: Recipe[], currentLib: LibraryIngredient[], summary: { inserted: number, updated: number, ignored: number, errors: number }) => {
    if (currentQueue.length === 0) {
      setImportStatus('complete');
      return;
    }
    const queued = currentQueue[0];
    // A recipe gets the water profiles saved for it earlier in this import
    const next: ImportItem = queued.type === 'recipe'
      ? { ...queued, data: withWaterLinks(queued.data, importWaterLinks.current[queued.data.id]) }
      : queued;

    // Only check for duplicates in personal collection
    const personalRecipes = currentRecipes.filter(r =>
      (!r.status || r.status === 'private') &&
      ((!r.user_id || r.user_id === user?.id) ||
      (profile?.brewery_id && r.brewery_id === profile.brewery_id))
    );
    const personalLib = currentLib.filter(l =>
      (!l.status || l.status === 'private') &&
      ((!l.user_id || l.user_id === user?.id) ||
      (profile?.brewery_id && l.brewery_id === profile.brewery_id))
    );

    let isDuplicate = false;
    let exactMatches: any[] = [];

    if (next.type === 'recipe') {
      exactMatches = personalRecipes.filter(r => isExactlySame(r, next.data));
      isDuplicate = personalRecipes.some(r => nameKey(r.name) === nameKey(next.data.name));
    } else if (next.data.type === 'water') {
      // Same name, kind and minerals: reuse it (also a public profile, for a recipe's water)
      const candidates = next.link ? [...personalLib, ...currentLib.filter(l => l.status === 'approved')] : personalLib;
      exactMatches = candidates.filter(l => l.type === 'water' && isSameWater(l, next.data));
      isDuplicate = personalLib.some(l => nameKey(l.name) === nameKey(next.data.name) && l.type === 'water');
    } else {
      exactMatches = personalLib.filter(l => l.type === next.data.type && isExactlySame(l, next.data));
      // Also when the name is a translation or alias of an own item ("Coriander" → "Koriander", #212)
      isDuplicate = personalLib.some(l => l.type === next.data.type && sharesName(l, next.data));
    }
    
    if (exactMatches.length > 0) {
      // Exactly the same data, ignore it (a recipe's water: link the existing one, the copy the
      // ingredient lists show when the brewery has several with that name)
      linkImportedWater(next, (exactMatches.find(m => deduplicatedLibrary.some(d => d.id === m.id)) ?? exactMatches[0]).id);
      const nextSummary = { ...summary, ignored: summary.ignored + 1 };
      setImportSummary(nextSummary);
      const nextQ = currentQueue.slice(1);
      setImportQueue(nextQ);
      processQueue(nextQ, currentRecipes, currentLib, nextSummary);
      return;
    }

    if (isDuplicate) {
      setCurrentDuplicate(next);
    } else {
      try {
        let newRecipes = [...currentRecipes];
        let newLib = [...currentLib];
        let itemsAdded = 0;
        if (next.type === 'recipe') {
          const result = linkIngredientsToLibrary(next.data, newLib);
          const linked = { ...result.recipe, user_id: user?.id, brewery_id: profile?.brewery_id };
          itemsAdded = 1 + result.addedToLibrary;
          newRecipes.push(linked);
          if (user?.id) {
            if (result.newIngredients.length > 0) {
              await supabaseService.batchSaveLibraryIngredients(result.newIngredients, user.id, profile?.brewery_id);
            }
            await supabaseService.saveRecipe(linked, user.id, profile?.brewery_id);
          }
        } else {
          const newItem = { ...next.data, id: crypto.randomUUID(), user_id: user?.id, brewery_id: profile?.brewery_id, status: 'private' };
          newLib.push(newItem);
          itemsAdded = 1;
          if (user?.id) {
            const saved = await supabaseService.saveLibraryIngredient(newItem, user.id, profile?.brewery_id);
            // A recipe must not point to a water profile that was not saved
            if (saved?.error && next.link) throw saved.error;
          }
          linkImportedWater(next, newItem.id);
        }

        const nextSummary = { ...summary, inserted: summary.inserted + itemsAdded };
        setImportSummary(nextSummary);

        // Update state once per step
        setRecipes(newRecipes);
        setLibrary(newLib);

        const nextQ = currentQueue.slice(1);
        setImportQueue(nextQ);
        // Wait for state updates before next recursive call
        setTimeout(() => processQueue(nextQ, newRecipes, newLib, nextSummary), 0);
      } catch (err) {
        console.error("Error processing import item:", err);
        const nextSummary = { ...summary, errors: summary.errors + 1 };
        setImportSummary(nextSummary);
        const nextQ = currentQueue.slice(1);
        setImportQueue(nextQ);
        setTimeout(() => processQueue(nextQ, currentRecipes, currentLib, nextSummary), 0);
      }
    }
  };

  /** Remembers the saved (or reused) id of a recipe's water profile, for the recipe that follows. */
  const linkImportedWater = (item: ImportItem, waterId: string | undefined) => {
    if (!item.link || !waterId) return;
    const links = importWaterLinks.current;
    links[item.link.recipeId] = { ...links[item.link.recipeId], [item.link.role]: waterId };
  };

  const linkIngredientsToLibrary = (recipe: Recipe, tempLib: LibraryIngredient[]) => {
    const { syncedRecipe, newIngredients } = syncIngredientsWithLibrary(recipe, 'private', tempLib);
    tempLib.push(...newIngredients);
    return { recipe: syncedRecipe, addedToLibrary: newIngredients.length, newIngredients };
  };

  const resolveConflict = (action: 'cancel' | 'skip' | 'overwrite' | 'copy') => {
    if (!currentDuplicate || !importSummary) return;
    if (action === 'cancel') { setImportQueue([]); setCurrentDuplicate(null); setImportStatus('idle'); importWaterLinks.current = {}; return; }

    let updatedRecipes = [...recipes];
    let updatedLib = [...library];
    const nextQueue = importQueue.slice(1);
    let nextSummary = { ...importSummary };
    
    if (action === 'overwrite') {
      if (currentDuplicate.type === 'recipe') {
        const { recipe: linked, addedToLibrary, newIngredients } = linkIngredientsToLibrary(currentDuplicate.data, updatedLib);
        let targetRecipe: Recipe | null = null;
        updatedRecipes = recipes.map(r => {
          const isOwnOrBrewery = (!r.status || r.status === 'private') &&
            ((!r.user_id || r.user_id === user?.id) || (profile?.brewery_id && r.brewery_id === profile.brewery_id));
          if (isOwnOrBrewery && nameKey(r.name) === nameKey(linked.name)) {
            targetRecipe = { ...linked, id: r.id, user_id: user?.id, brewery_id: profile?.brewery_id, status: 'private' };
            return targetRecipe;
          }
          return r;
        });
        nextSummary.updated += 1;
        nextSummary.inserted += addedToLibrary;
        if (user?.id && targetRecipe) {
           if (newIngredients.length > 0) supabaseService.batchSaveLibraryIngredients(newIngredients, user.id, profile?.brewery_id);
           supabaseService.saveRecipe(targetRecipe, user.id, profile?.brewery_id);
        }
      } else {
        let targetItem: LibraryIngredient | null = null;
        updatedLib = library.map(l => {
          const isOwnOrBrewery = (!l.status || l.status === 'private') &&
            ((!l.user_id || l.user_id === user?.id) || (profile?.brewery_id && l.brewery_id === profile.brewery_id));
          if (isOwnOrBrewery && l.type === currentDuplicate.data.type && sharesName(l, currentDuplicate.data)) {
             // The file's values, but the own item's names and translations stay; the file's name becomes an alias
             const incoming = currentDuplicate.data as LibraryIngredient;
             const aliases = [...new Set([...(l.aliases ?? []), ...(goesByName(l, incoming.name) ? [] : [incoming.name])])];
             const updated = {
               ...incoming, id: l.id, user_id: user?.id, brewery_id: profile?.brewery_id, status: 'private',
               name: l.name, ...(l.names ? { names: l.names } : {}), ...(l.i18n ? { i18n: l.i18n } : {}), ...(l.name_kind ? { name_kind: l.name_kind } : {}),
               ...(aliases.length ? { aliases } : {}),
             } as LibraryIngredient;
             targetItem = updated;
             return updated;
          }
          return l;
        });
        nextSummary.updated += 1;
        linkImportedWater(currentDuplicate, (targetItem as LibraryIngredient | null)?.id);
        if (user?.id && targetItem) {
           supabaseService.saveLibraryIngredient(targetItem, user.id, profile?.brewery_id);
        }
      }
    } else if (action === 'copy') {
      if (currentDuplicate.type === 'recipe') {
        const freeName = uniqueName(currentDuplicate.data.name, privateRecipeNames(recipes, profile?.brewery_id, user?.id));
        const { recipe: linked, addedToLibrary, newIngredients } = linkIngredientsToLibrary({ ...currentDuplicate.data, name: freeName }, updatedLib);
        linked.id = crypto.randomUUID();
        const finalRecipe = { ...linked, user_id: user?.id, brewery_id: profile?.brewery_id, status: 'private' as const };
        updatedRecipes = [...recipes, finalRecipe];
        nextSummary.inserted += 1 + addedToLibrary;
        if (user?.id) {
           if (newIngredients.length > 0) supabaseService.batchSaveLibraryIngredients(newIngredients, user.id, profile?.brewery_id);
           supabaseService.saveRecipe(finalRecipe, user.id, profile?.brewery_id);
        }
      } else {
        const freeName = uniqueName(currentDuplicate.data.name, privateLibraryNames(library, currentDuplicate.data.type, profile?.brewery_id, user?.id));
        const newItem = { ...currentDuplicate.data, name: freeName, id: crypto.randomUUID(), user_id: user?.id, brewery_id: profile?.brewery_id, status: 'private' };
        updatedLib = [...library, newItem];
        nextSummary.inserted += 1;
        linkImportedWater(currentDuplicate, newItem.id);
        if (user?.id) {
           supabaseService.saveLibraryIngredient(newItem, user.id, profile?.brewery_id);
        }
      }
    } else if (action === 'skip') {
      nextSummary.ignored += 1;
      // Ignored: a recipe's water links to the existing profile with that name
      if (currentDuplicate.type === 'library') {
        const shown = findByName(deduplicatedLibrary.filter(l => l.type === currentDuplicate.data.type && l.status === 'private'), currentDuplicate.data.name);
        const existing = shown ?? findPrivateIngredient(library, currentDuplicate.data.name, currentDuplicate.data.type, profile?.brewery_id, user?.id);
        linkImportedWater(currentDuplicate, existing?.id);
      }
    }

    setImportSummary(nextSummary);
    setRecipes(updatedRecipes);
    setLibrary(updatedLib);
    setImportQueue(nextQueue);
    setCurrentDuplicate(null);
    setTimeout(() => processQueue(nextQueue, updatedRecipes, updatedLib, nextSummary), 0);
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportStatus('parsing');
    const reader = new FileReader();
    reader.onload = (event) => startImportFlow(parseBeerXml(event.target?.result as string));
    reader.readAsText(file);
  };

  const handleUrlImport = async (urlInput?: any) => {
    if (!URL_IMPORT_ENABLED) return; // switched off for now (#121)
    const targetUrl = typeof urlInput === 'string' ? urlInput : xmlUrl;
    if (!targetUrl) return;

    // Security: Validate protocol to prevent URI scheme exploitation
    if (!targetUrl.toLowerCase().startsWith('http://') && !targetUrl.toLowerCase().startsWith('https://')) {
      alert(t('invalid_url'));
      return;
    }

    setImportStatus('fetching');

    // Security: Implement timeout to prevent hanging requests
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    try {
      const proxyUrl = `https://api.allorigins.win/get?url=${encodeURIComponent(targetUrl)}`;
      const response = await fetch(proxyUrl, { signal: controller.signal });
      clearTimeout(timeoutId);

      if (!response.ok) throw new Error("Network response was not ok");
      const data = await response.json();
      const xmlText = data.contents;
      if (!xmlText) throw new Error("Received empty content from URL");
      setImportStatus('parsing');
      startImportFlow(parseBeerXml(xmlText));
      if (targetUrl === xmlUrl) setXmlUrl('');
    } catch (err: any) {
      clearTimeout(timeoutId);
      console.error("Import failed:", err);
      const message = err.name === 'AbortError'
        ? "Import timed out. The server took too long to respond."
        : "Import failed. Please verify the URL and your connection.";
      alert(message);
      setImportStatus('idle');
    }
  };

  const toggleDemoSelection = (id: string) => {
    setSelectedDemoIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  };

  const handleConfirmDemoImport = async () => {
    const selectedFiles = DEMO_OPTIONS.filter(o => selectedDemoIds.includes(o.id));
    if (selectedFiles.length === 0) return;
    
    setShowDemoModal(false);
    setImportStatus('fetching');

    const aggregatedResult: BeerXmlImportResult = {
        recipes: [], fermentables: [], hops: [], cultures: [], miscs: [], waters: [], styles: [], equipments: [], mashes: [], recipeWaters: []
    };

    try {
        for (const opt of selectedFiles) {
            const targetUrl = `https://beerxml.com/${opt.file}`;
            const proxyUrl = `https://api.allorigins.win/get?url=${encodeURIComponent(targetUrl)}`;
            const response = await fetch(proxyUrl);
            if (!response.ok) continue;
            const data = await response.json();
            const xmlText = data.contents;
            if (!xmlText) continue;
            const result = parseBeerXml(xmlText);
            
            // Merge into aggregate
            aggregatedResult.recipes.push(...result.recipes);
            aggregatedResult.fermentables.push(...result.fermentables);
            aggregatedResult.hops.push(...result.hops);
            aggregatedResult.cultures.push(...result.cultures);
            aggregatedResult.miscs.push(...result.miscs);
            aggregatedResult.styles.push(...result.styles);
            aggregatedResult.mashes.push(...result.mashes);
            aggregatedResult.waters.push(...result.waters);
            aggregatedResult.equipments.push(...result.equipments);
            aggregatedResult.recipeWaters.push(...result.recipeWaters);
        }
        setImportStatus('parsing');
        startImportFlow(aggregatedResult);
    } catch (err: any) {
        console.error("Batch import failed", err);
        alert(`${t('batch_import_failed')}: ${err.message || err.toString()}`);
        setImportStatus('idle');
    }
    setSelectedDemoIds([]);
  };

  const handleImportDemoData = () => {
    setShowDemoModal(true);
  };

  const handleRecipeSubmitToPublic = async (recipe: Recipe) => {
    if (!user?.id || !recipe.id) return;

    if (findDuplicateRecipes(recipe.name, recipes, recipe.id).length > 0 &&
        !confirm(t('duplicate_recipe_confirm').replace('{name}', recipe.name))) {
      return;
    }

    const { syncedRecipe, newIngredients } = syncIngredientsWithLibrary(recipe, 'submitted', library);

    const clonedRecipe: Recipe = {
      ...syncedRecipe,
      id: crypto.randomUUID(),
      user_id: user.id,
      status: 'submitted'
    };

    if (newIngredients.length > 0) {
      const libResult = await supabaseService.batchSaveLibraryIngredients(newIngredients, user.id);
      if (reportFailure(libResult)) return;
    }
    const result = await supabaseService.saveRecipe(clonedRecipe, user.id);
    if (reportFailure(result)) return;

    // Refresh data
    const remoteData = await supabaseService.fetchAppData(user.id);
    if (remoteData) {
      setRecipes(withoutDeleted(remoteData.recipes));
      setLibrary(remoteData.library);
    }
    alert(t('recipe_submitted'));
  };

  const handleRecipeAddToPersonal = async (recipe: Recipe) => {
    const { syncedRecipe, newIngredients } = syncIngredientsWithLibrary(recipe, 'private', library);

    const newRecipeId = crypto.randomUUID();
    const updatedRecipe: Recipe = {
      ...freshLifecycle(syncedRecipe),
      id: newRecipeId,
      name: uniqueName(syncedRecipe.name, privateRecipeNames(recipes, profile?.brewery_id, user?.id)),
      user_id: user?.id,
      brewery_id: profile?.brewery_id,
      status: 'private'
    };

    setLibrary(prev => [...prev, ...newIngredients]);
    setRecipes(prev => [...prev, updatedRecipe]);

    if (user?.id) {
      if (newIngredients.length > 0) {
        await supabaseService.batchSaveLibraryIngredients(newIngredients, user.id);
      }
      const result = await supabaseService.saveRecipe(updatedRecipe, user.id, profile?.brewery_id);
      if (result?.error) {
        alert(`${t('save_failed')}: ${result.error.message}`);
        setRecipes(prev => prev.filter(r => r.id !== newRecipeId));
        return;
      }
    }

    setLibraryView('personal');
    alert(t('recipe_added_personal'));
  };

  /** Copy a brewery recipe: saved as a new private recipe and opened in the editor. */
  const handleCopyRecipe = async (recipe: Recipe) => {
    const copy = normalizeRecipe(copyRecipe(recipe, {
      suffix: t('copy_suffix'),
      takenNames: privateRecipeNames(recipes, profile?.brewery_id, user?.id),
      userId: user?.id,
      breweryId: profile?.brewery_id,
    }));
    if (user?.id) {
      const result = await trackWrite(() => supabaseService.saveRecipe(copy, user.id, profile?.brewery_id));
      if (result?.error) {
        alert(`${t('save_failed')}: ${result.error.message}`);
        return;
      }
    }
    setRecipes(prev => [copy, ...prev]);
    setLibraryView('personal');
    setSelectedRecipe(copy);
    setView('create');
  };

  const handleAuthRedirect = (mode: 'signin' | 'signup' = 'signin') => {
    setAuthMode(mode);
    setView('auth');
  };

  const resyncAll = async (): Promise<boolean> => {
    const remoteData = await supabaseService.fetchAppData(user?.id, profile?.brewery_id);
    if (!remoteData) { setSyncError(true); return false; }
    setRecipes(withoutDeleted(remoteData.recipes));
    setBrewLogs(remoteData.brewLogs);
    setTastingNotes(remoteData.tastingNotes);
    setLibrary(remoteData.library);
    setSyncError(false);
    return true;
  };

  const getPageTitle = () => {
    switch (view) {
      case 'dashboard': return t('nav_dashboard');
      case 'flavour_lab': return t('nav_flavour_lab');
      case 'recipes': return t('nav_recipes');
      case 'brouwlogboek': return t('nav_brews');
      case 'proefnotities': return t('tasting_notes');
      case 'voorraad': return t('nav_stock');
      case 'team': return t('team_label');
      case 'importeren': return t('nav_import');
      case 'brouwinstallatie': return t('lib_tab_equipment');
      case 'own_mash': return t('nav_lib_mash');
      case 'own_water': return t('tab_water_profiles');
      case 'library': return t('ingredients_header');
      case 'library_mash': return t('nav_lib_mash');
      case 'library_styles': return t('nav_lib_styles');
      case 'library_equipment': return t('lib_tab_equipment');
      case 'library_water': return t('tab_water_profiles');
      case 'settings': return t('settings_label');
      case 'admin': return t('nav_admin');
      case 'help': return t('help_nav_label');
      case 'create': return selectedRecipe ? t('page_edit_recipe') : t('nav_new');
      case 'log': return t('page_brew_session');
      case 'tasting': return t('page_tasting_note');
      default: return 'BrewBindr';
    }
  };

  // Global admins: clean up the public recipe library
  const handleAdminUnpublishRecipe = async (recipe: Recipe) => {
    if (!isAdmin || !recipe.id || !confirm(t('confirm_unpublish' as any))) return;
    const result = await supabaseService.updateItemStatus(recipe.id, 'recipe', 'private', 'recipes');
    if (result?.error) {
      alert(`${t('admin_action_failed' as any)}: ${result.error.message}`);
      return;
    }
    setRecipes(prev => prev.map(r => r.id === recipe.id ? { ...r, status: 'private' } : r));
  };

  const handleAdminDeleteRecipe = async (recipe: Recipe) => {
    if (!isAdmin || !recipe.id) return;
    await deleteRecipeAndBrews(recipe.id, t('confirm_admin_delete' as any));
  };

  // Library items waiting for review: reviewed in the public library itself
  const librarySubmissions = useMemo(() => pendingSubmissions.filter(p => p._table !== 'recipes') as LibraryIngredient[], [pendingSubmissions]);
  const refreshSubmissions = useCallback(() => { supabaseService.fetchPendingSubmissions().then(setPendingSubmissions); }, []);
  /** Open the public library on the submissions of a type (from the admin overview). */
  // Public items chosen in the library to translate with the translation tool under Admin
  const [translateIds, setTranslateIds] = useState<string[] | undefined>();
  const translateSelection = useCallback((ids: string[]) => { setTranslateIds(ids); setView('admin'); }, []);
  const clearTranslateIds = useCallback(() => setTranslateIds(undefined), []);
  const reviewLibrary = (type: string) => {
    const views: Record<string, View> = { style: 'library_styles', mash_profile: 'library_mash', equipment: 'library_equipment', water: 'library_water' };
    setLibraryView('public');
    setLibraryJump({ query: '', type, n: Date.now(), mode: 'submitted' });
    setView(views[type] ?? 'library');
  };

  const handleApprove = async (id: string, type: string, table?: string) => {
    const result = await supabaseService.updateItemStatus(id, type, 'approved', table);
    if (result?.error) {
      alert(isUniqueViolation(result.error) ? t('public_name_taken') : `${t('admin_action_failed' as any)}: ${result.error.message}`);
    }
    const pending = await supabaseService.fetchPendingSubmissions();
    setPendingSubmissions(pending);
    // State will be updated via Realtime
  };

  const handleReject = async (id: string, type: string, table?: string) => {
    // Back to private: the database adds " (2)" if the brewery already uses the name
    const result = await supabaseService.updateItemStatus(id, type, 'private', table);
    if (result?.error) alert(`${t('admin_action_failed' as any)}: ${result.error.message}`);
    const pending = await supabaseService.fetchPendingSubmissions();
    setPendingSubmissions(pending);
    // State will be updated via Realtime
  };


  const handleDismissFallback = () => {
    setShowFallbackModal(false);
  };

  const handleDeclineFallback = () => {
    setShowFallbackModal(false);
  };

  return (
    <LanguageContext.Provider value={{ lang, setLang, t }}>
      <div className="min-h-screen bg-transparent text-[var(--color-text)] font-[var(--font-body)] print:bg-white print:p-0">
        <Bubbles />

        {showFallbackModal && (
          <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-[250] flex items-center justify-center p-6">
            <div className="bg-white rounded-3xl p-8 max-w-md w-full shadow-2xl animate-in zoom-in-95 duration-300 text-center">
              <div className="w-16 h-16 bg-amber-50 rounded-full flex items-center justify-center mx-auto mb-6">
                <i className="fas fa-plug-circle-xmark text-2xl text-amber-600"></i>
              </div>
              <h3 className="text-2xl font-black text-stone-900 mb-2">{t('cloud_unavailable')}</h3>
              <p className="text-stone-500 font-medium mb-8 text-sm leading-relaxed">
                {t('fallback_message')}
              </p>
              <div className="flex flex-col gap-3">
                <button
                  onClick={handleDismissFallback}
                  className="w-full py-4 bg-stone-900 text-white rounded-2xl font-black text-sm uppercase tracking-widest hover:bg-black transition-all shadow-lg"
                >
                  {t('proceed_local')}
                </button>
                <button
                  onClick={handleDeclineFallback}
                  className="w-full py-3 bg-stone-100 text-stone-500 rounded-2xl font-bold text-xs uppercase tracking-widest hover:bg-stone-200 transition-all"
                >
                  {t('cancel_btn')}
                </button>
              </div>
            </div>
          </div>
        )}

        {printData && (
          <div className="fixed inset-0 z-[300] bg-white overflow-y-auto animate-in fade-in duration-200">
            <div className="print:hidden sticky top-0 left-0 right-0 bg-white/80 backdrop-blur-md border-b border-stone-100 z-[301] px-6 py-4 flex justify-between items-center">
              <div className="flex items-center gap-2">
                <i className="fas fa-print text-stone-400"></i>
                <span className="text-xs font-black uppercase tracking-widest text-stone-500">{t('print_preview')}</span>
              </div>
              <button
                onClick={() => setPrintData(null)}
                className="bg-stone-900 text-white px-6 py-2 rounded-xl font-bold text-sm hover:bg-black transition-all shadow-lg flex items-center gap-2"
              >
                <i className="fas fa-times"></i>
                {t('close_preview')}
              </button>
            </div>
            <div className="p-4 md:p-8">
              <div className="max-w-4xl mx-auto bg-white shadow-2xl ring-1 ring-stone-200 print:shadow-none print:ring-0">
                <Suspense fallback={<ScreenLoading />}>
                  <PrintView library={library} recipe={printData.recipe} log={printData.log} tastingNote={printData.tastingNote} batchNumber={printData.batchNumber} labelUrl={printData.labelUrl} equipment={printData.recipe ? resolveEquipment(printData.recipe, deduplicatedLibrary, printData.log?.equipmentId) : undefined} />
                </Suspense>
              </div>
            </div>
          </div>
        )}

        {showDemoModal && (
          <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-[200] flex items-center justify-center p-6">
            <div className="bg-white rounded-3xl p-8 max-w-2xl w-full shadow-2xl animate-in zoom-in-95 duration-300">
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-2xl font-black text-stone-900">{t('demo_import_title')}</h3>
                <button
                  onClick={() => setShowDemoModal(false)}
                  className="text-stone-300 hover:text-stone-900 transition-colors"
                  aria-label={t('close_demo_import')}
                >
                  <i className="fas fa-times text-xl"></i>
                </button>
              </div>
              
              <div className="mb-6 p-4 bg-amber-50 rounded-2xl border border-amber-100 flex items-start gap-3">
                <i className="fas fa-info-circle text-amber-600 mt-1"></i>
                <div>
                    <p className="text-xs text-amber-900 font-bold leading-relaxed">
                        {t('demo_import_desc_before')} <a href="https://beerxml.com" target="_blank" rel="noopener noreferrer" className="underline">BeerXML.com</a> {t('demo_import_desc_middle')} <a href="https://brewdogrecipes.com" target="_blank" rel="noopener noreferrer" className="underline">brewdogrecipes.com</a>.
                    </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[50vh] overflow-y-auto pr-2 custom-scrollbar">
                {DEMO_OPTIONS.map(opt => (
                  <label 
                    key={opt.id}
                    htmlFor={`demo-opt-${opt.id}`}
                    className={`flex items-center gap-4 p-4 rounded-2xl border transition-all cursor-pointer group ${selectedDemoIds.includes(opt.id) ? 'bg-amber-50 border-amber-500 ring-1 ring-amber-500' : 'bg-stone-50 border-stone-200 hover:bg-white'}`}
                  >
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center shadow-sm transition-all ${selectedDemoIds.includes(opt.id) ? 'bg-amber-500 text-white' : 'bg-white text-stone-400 group-hover:text-amber-500'}`}>
                      <i className={`fas ${opt.icon}`}></i>
                    </div>
                    <div className="flex-1">
                      <p className="font-bold text-stone-900 text-sm leading-tight">{opt.name}</p>
                      <p className="text-[10px] text-stone-400 font-black uppercase tracking-widest mt-0.5">{opt.file}</p>
                    </div>
                    <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${selectedDemoIds.includes(opt.id) ? 'bg-amber-500 border-amber-500' : 'bg-white border-stone-200'}`}>
                      {selectedDemoIds.includes(opt.id) && <i className="fas fa-check text-white text-[10px]"></i>}
                    </div>
                    <input 
                        id={`demo-opt-${opt.id}`}
                        name="demo_option"
                        type="checkbox" 
                        className="hidden" 
                        checked={selectedDemoIds.includes(opt.id)}
                        onChange={() => toggleDemoSelection(opt.id)}
                    />
                  </label>
                ))}
              </div>

              <div className="mt-8 flex gap-4">
                  <button onClick={() => setShowDemoModal(false)} className="flex-1 py-4 bg-stone-100 text-stone-600 rounded-2xl font-black text-sm uppercase tracking-widest hover:bg-stone-200 transition-all">{t('cancel_btn')}</button>
                  <button 
                    onClick={handleConfirmDemoImport} 
                    disabled={selectedDemoIds.length === 0}
                    className="flex-1 py-4 bg-stone-900 text-white rounded-2xl font-black text-sm uppercase tracking-widest hover:bg-black transition-all shadow-lg shadow-stone-200 disabled:opacity-50"
                  >
                    Confirm Import ({selectedDemoIds.length})
                  </button>
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-col lg:flex-row min-h-screen">
          {/* Desktop Sidebar */}
          <div className="hidden lg:block">
            <Sidebar
              currentView={view}
              libraryView={libraryView}
              onViewChange={(v: View) => { setNotesBatch(undefined); setView(v); }}
              onLibraryViewChange={setLibraryView}
              onAuth={handleAuthRedirect}
            />
          </div>

          <div className="flex-1 flex flex-col lg:ml-[var(--sidebar-w)]">
            <Topbar
              title={getPageTitle()}
              isGuest={!user}
              onShowHelp={() => setView('help')}
              syncError={syncError || failedTables.length > 0}
              syncDetail={failedTables.length ? failedTables.join(', ') : undefined}
              onRetrySync={async () => { if (!(await resyncAll())) alert(t('resync_failed')); }}
              onAuth={() => handleAuthRedirect('signin')}
              onSearch={() => setGlobalSearchOpen(true)}
            />
            {exportAsk && (
              <Suspense fallback={null}>
                <ExportLanguageDialog
                  what={exportAsk.kind === 'recipe' ? exportAsk.recipe.name : t('export_lang_library')}
                  onClose={() => setExportAsk(null)}
                  onExport={l => { const ask = exportAsk; setExportAsk(null); if (ask.kind === 'recipe') handleExportRecipeBeerXml(ask.recipe, l); else handleExportLibraryBeerXml(l); }} />
              </Suspense>
            )}
            {showWhatsNew && (
              <Suspense fallback={null}>
                <WhatsNewDialog lastSeen={preferences.lastSeenRelease} accountCreatedAt={user?.created_at}
                  onDone={markReleaseSeen}
                  onShowAll={() => { setView('help'); setTimeout(() => document.getElementById('whats-new')?.scrollIntoView({ behavior: 'smooth' }), 400); }} />
              </Suspense>
            )}
            {globalSearchOpen && (
              <Suspense fallback={null}>
                <GlobalSearch open={globalSearchOpen} onClose={() => setGlobalSearchOpen(false)}
                  recipes={recipes} logs={brewLogs} library={library} isOwn={isOwnItem}
                  onOpenRecipe={openFromSearch.recipe} onOpenBrew={openFromSearch.brew} onOpenIngredient={openFromSearch.ingredient} />
              </Suspense>
            )}

            {!user && <InfoBanner />}

            <main className="flex-1 p-4 md:p-8 pb-[calc(8rem+var(--safe-bottom))] lg:pb-8 max-w-7xl mx-auto w-full print:p-0 print:pb-0">
            <Suspense fallback={<ScreenLoading />}>
              {importStatus !== 'idle' && (
                <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-[200] flex items-center justify-center p-6">
                  <div className="bg-white rounded-3xl p-8 max-sm w-full shadow-2xl animate-in zoom-in-95 duration-300">
                    {importStatus === 'complete' && importSummary ? (
                      <div className="text-center space-y-6">
                        <div className="w-16 h-16 bg-green-50 rounded-full flex items-center justify-center mx-auto">
                          <i className="fas fa-check text-2xl text-green-600"></i>
                        </div>
                        <h3 className="text-2xl font-black text-stone-900">{t('import_summary')}</h3>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <div className="bg-stone-50 p-3 rounded-2xl border border-stone-100">
                            <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1">{t('records_inserted')}</p>
                            <p className="text-xl font-black text-stone-900">{importSummary.inserted}</p>
                          </div>
                          <div className="bg-stone-50 p-3 rounded-2xl border border-stone-100">
                            <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1">{t('records_updated')}</p>
                            <p className="text-xl font-black text-stone-900">{importSummary.updated}</p>
                          </div>
                          <div className="bg-stone-50 p-3 rounded-2xl border border-stone-100">
                            <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1">{t('records_ignored')}</p>
                            <p className="text-xl font-black text-stone-900">{importSummary.ignored}</p>
                          </div>
                          <div className="bg-stone-50 p-3 rounded-2xl border border-stone-100">
                            <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1">{t('records_errors')}</p>
                            <p className="text-xl font-black text-red-600">{importSummary.errors}</p>
                          </div>
                        </div>
                        <button
                          onClick={() => { setImportStatus('idle'); setImportSummary(null); }}
                          className="w-full py-4 bg-stone-900 text-white rounded-2xl font-black text-sm uppercase tracking-widest hover:bg-black transition-all shadow-lg"
                        >
                          {t('close_btn')}
                        </button>
                      </div>
                    ) : (importStatus !== 'resolving' && importStatus !== 'complete') ? (
                      <div className="text-center space-y-4">
                        <div className="relative w-16 h-16 mx-auto">
                          <div className="absolute inset-0 border-4 border-stone-100 rounded-full"></div>
                          <div className="absolute inset-0 border-4 border-amber-500 rounded-full border-t-transparent animate-spin"></div>
                        </div>
                        <h3 className="text-xl font-bold">{t('processing')}</h3>
                        <p className="text-xs text-stone-400 font-bold uppercase tracking-widest">{importStatus}</p>
                      </div>
                    ) : currentDuplicate ? (
                      <div className="space-y-6">
                        <div className="bg-amber-50 p-4 rounded-2xl border border-amber-100 flex items-center gap-3">
                          <i className="fas fa-exclamation-triangle text-amber-600 text-xl"></i>
                          <div className="flex-1 overflow-hidden">
                            <h4 className="font-bold text-amber-900 text-sm">{t('conflict_label')}</h4>
                            <p className="text-[10px] text-amber-700 font-bold truncate">"{currentDuplicate.data.name}"</p>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 gap-2">
                          <button onClick={() => resolveConflict('overwrite')} className="w-full py-3 bg-stone-900 text-white rounded-xl font-bold text-sm">{t('overwrite_btn')}</button>
                          <button onClick={() => resolveConflict('copy')} className="w-full py-3 bg-white border border-stone-200 text-stone-900 rounded-xl font-bold text-sm">{t('create_copy_btn')}</button>
                          <button onClick={() => resolveConflict('skip')} className="w-full py-3 bg-white border border-stone-200 text-stone-400 rounded-xl font-bold text-sm">{t('skip_btn')}</button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              )}

              {view === 'dashboard' && user && (
                <Dashboard
                  recipes={recipes}
                  recipeCount={recipes.filter(r => (r.status === 'private' || r.status === 'submitted') && ((!r.user_id || r.user_id === user.id) || (profile?.brewery_id && r.brewery_id === profile.brewery_id))).length}
                  brewLogs={brewLogs}
                  tastingNoteCount={tastingNotes.length}
                  teamCount={teamCount}
                  bottledPeriod={preferences.bottled_period}
                  canManageBrews={brewManager}
                  onNavigate={v => { setView(v); if (v === 'recipes') { setLibraryView('personal'); setRecipeTab('all'); } }}
                  onOpenBrew={(log, recipe) => { setSelectedBrewLog(log); setSelectedRecipe(recipe || null); setView('log'); }}
                />
              )}
              {view === 'recipes' && (
                <div className="space-y-10 animate-in fade-in duration-500">
                  <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)] mb-1">{libraryView === 'personal' ? t('nav_section_brewery') : t('public_library')}</p>
                      <h2 className="text-4xl font-black text-[var(--color-text)] font-[var(--font-display)]">{t('nav_recipes')}</h2>
                    </div>
                    {user && libraryView === 'personal' && recipeManager && (
                      <button type="button" onClick={() => { setSelectedRecipe(null); setView('create'); }} title={t('ai_banner_desc')}
                        className="self-start md:self-auto inline-flex items-center gap-2 px-4 py-2.5 rounded-[var(--radius-sm)] bg-gradient-to-r from-amber-500 to-amber-600 text-white text-xs font-black uppercase tracking-widest shadow-sm hover:from-amber-600 hover:to-amber-700">
                        <i className="fas fa-magic" aria-hidden="true"></i> {t('ai_recipe_button')}
                      </button>
                    )}
                  </div>

                  <ListToolbar
                    search={{ id: 'recipe_search', label: t('search_recipes'), value: recipeQuery, onChange: setRecipeQuery }}
                    sort={{ id: 'recipe_sort', value: recipeSort, onChange: v => setRecipeSort(v as RecipeSort), options: RECIPE_SORTS.map(v => ({ value: v, label: t(`sort_recipe_${v}` as any) })) }}
                    chips={recipeChips}
                    onClearAll={() => { setRecipeFilters({}); setRecipeTab('all'); }}
                  >
                    <FilterSelect id="filter_style" label={t('style_label')} anyLabel={t('filters_any')} value={recipeFilters.style ?? ''}
                      options={recipeStyles.map(s => ({ value: s, label: s }))} onChange={v => setRecipeFilters(f => ({ ...f, style: v || undefined }))} />
                    <FilterRange id="filter_abv" label="ABV" unit="%" min={recipeFilters.abvMin} max={recipeFilters.abvMax}
                      onChange={(abvMin, abvMax) => setRecipeFilters(f => ({ ...f, abvMin, abvMax }))} />
                    <FilterRange id="filter_color" label={t('color')} unit={preferences.colorScale.toUpperCase()} step={1}
                      min={colorIn(recipeFilters.colorMin)} max={colorIn(recipeFilters.colorMax)}
                      onChange={(lo, hi) => setRecipeFilters(f => ({ ...f, colorMin: colorOut(lo), colorMax: colorOut(hi) }))} />
                    <FilterSelect id="filter_brewed" label={t('filters_brewed')} anyLabel={t('filters_any')} value={recipeFilters.brewed ?? ''}
                      options={[{ value: 'brewed', label: t('filters_brewed_yes') }, { value: 'never', label: t('filters_brewed_never') }]}
                      onChange={v => setRecipeFilters(f => ({ ...f, brewed: (v || undefined) as RecipeFilters['brewed'] }))} />
                    {user && libraryView === 'personal' && preferences.enableStockManagement && (
                      <FilterSelect id="filter_brewable" label={t('nav_stock')} anyLabel={t('filters_any')} value={recipeTab === 'brewable' ? 'brewable' : ''}
                        options={[{ value: 'brewable', label: t('tab_brewable') }]} onChange={v => setRecipeTab(v ? 'brewable' : 'all')} />
                    )}
                  </ListToolbar>
                  {libraryView === 'personal' && (
                    <div role="group" aria-label={t('lc_filter_label')} className="flex flex-wrap gap-2">
                      {(['active', ...RECIPE_STAGES.filter(s => !ARCHIVED.includes(s)), 'archived'] as const).map(f => (
                        <button key={f} type="button" onClick={() => setStageFilter(f)} aria-pressed={stageFilter === f}
                          className={`px-3 py-1.5 rounded-full border text-[11px] font-black uppercase tracking-widest ${stageFilter === f ? 'border-[var(--color-accent)] bg-[var(--color-accent-light)] text-[var(--color-text)]' : 'border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'}`}>
                          {t(f === 'active' ? 'lc_filter_active' : f === 'archived' ? 'lc_filter_archived' : `lc_stage_${f}` as any)}
                          <span className="ml-1.5 tabular-nums text-[var(--color-text-xmuted)]">{stageCounts[f] ?? 0}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {(deferredRecipeQuery.trim() || recipeChips.length > 0) && processedRecipes.length === 0 && (
                    <p role="status" className="text-[var(--color-text-muted)] font-bold">{deferredRecipeQuery.trim() ? t('search_no_results').replace('{q}', deferredRecipeQuery.trim()) : t('filters_no_recipes')}</p>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                      <>
                        {libraryView === 'personal' && recipeManager && (
                          <button
                            onClick={() => { setSelectedRecipe(null); setView('create'); }}
                            className="bg-white rounded-3xl border-2 border-dashed border-stone-200 p-6 hover:border-amber-500 hover:bg-amber-50/30 transition-all flex flex-col items-center justify-center gap-4 group h-full min-h-[300px]"
                          >
                            <div className="w-16 h-16 bg-stone-100 rounded-2xl flex items-center justify-center group-hover:bg-amber-500 group-hover:text-white transition-all shadow-sm">
                              <i className="fas fa-plus text-2xl"></i>
                            </div>
                            <div className="text-center">
                              <p className="font-black text-stone-900 uppercase tracking-widest text-sm">{t('nav_new')}</p>
                              <p className="text-[10px] font-bold text-stone-400 uppercase tracking-widest mt-1">{t('create_recipe')}</p>
                            </div>
                          </button>
                        )}
                        {processedRecipes.map(({ recipe: r, stock, specs }) => (
                          <div key={r.id} className="bg-[var(--color-bg)] rounded-[var(--radius)] border border-[var(--color-border)] p-6 hover:shadow-[var(--shadow)] transition-all group relative flex flex-col pt-8" >
                            <div className="absolute top-0 left-0 right-0 h-[5px]" style={{ backgroundColor: getSRMColor(specs?.color?.value || 0) }}></div>
                            <div className="absolute top-4 right-4 flex gap-2">
                              <button onClick={() => handlePrintRecipe(r)} title={t('print_recipe')} className="text-stone-300 hover:text-stone-900 transition-colors"> <i className="fas fa-print text-lg"></i> </button>
                              <button onClick={() => handleExportRecipeBeerXml(r)} title={t('export_beerxml')} aria-label={t('export_beerxml')} className="text-stone-300 hover:text-amber-600 transition-colors"> <i className="fas fa-file-export text-lg" aria-hidden="true"></i> </button>
                            </div>
                            <div className="flex items-center gap-3 mb-1 pr-16 min-w-0">
                              {r.id && recipeLabels.photos[r.id]?.[0] && recipeLabels.urls[recipeLabels.photos[r.id][0].id] && (
                                <img src={recipeLabels.urls[recipeLabels.photos[r.id][0].id]} alt={t('label_title')} loading="lazy"
                                  className="w-12 h-12 shrink-0 rounded-lg object-cover border border-[var(--color-border)]" />
                              )}
                              <h3 className="text-xl font-bold truncate group-hover:text-amber-800 transition-colors">{r.name}</h3>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 mb-2">
                              {libraryView === 'personal' && <StageBadge stage={stageOf(r)} version={r.version} />}
                              {libraryView === 'personal' && r.status === 'submitted' && (
                                <div className="flex items-center gap-1.5">
                                  <i className="fas fa-clock text-amber-500 text-[10px]" ></i>
                                  <span className="text-[10px] font-black text-amber-500 uppercase tracking-widest">{t('pending_review')}</span>
                                </div>
                              )}

                              {preferences.enableStockManagement && (
                                stock.isBrewable ? (
                                  <div className="flex items-center gap-1.5 px-2 py-0.5 bg-green-50 rounded-full border border-green-100">
                                    <i className="fas fa-check-circle text-green-600 text-[10px]"></i>
                                    <span className="text-[10px] font-black text-green-600 uppercase tracking-widest">{t('ready_to_brew')}</span>
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-1.5 px-2 py-0.5 bg-red-50 rounded-full border border-red-100">
                                    <i className="fas fa-exclamation-circle text-red-600 text-[10px]"></i>
                                    <span className="text-[10px] font-black text-red-600 uppercase tracking-widest">
                                      {stock.missing.length + stock.insufficient.length} {t('missing_ingredients')}
                                    </span>
                                  </div>
                                )
                              )}
                            </div>

                            <div className="flex-1">
                              {r.notes && (
                                <p className="text-[10px] text-stone-400 font-medium mb-4 line-clamp-2 italic leading-relaxed">
                                  {r.notes}
                                </p>
                              )}
                            </div>

                            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-6">
                              <div className="bg-stone-50 rounded-xl p-2 text-center"><p className="text-[8px] font-black text-stone-400 uppercase">{t('batch_short')}</p><p className="font-bold text-xs">{formatBrewNumber(r.batch_size.value, 'vol', lang, preferences, r.batch_size.unit)} {preferences.units === 'imperial' ? 'Gal' : 'L'}</p></div>
                              <div className="bg-stone-50 rounded-xl p-2 text-center"><p className="text-[8px] font-black text-stone-400 uppercase">ABV</p><p className="font-bold text-xs">{formatBrewNumber(specs?.abv?.value, 'abv', lang, preferences)}%</p></div>
                              <div className="bg-stone-50 rounded-xl p-2 text-center"><p className="text-[8px] font-black text-stone-400 uppercase">IBU</p><p className="font-bold text-xs">{specs?.ibu?.value}</p></div>
                              <div className="bg-stone-50 rounded-xl p-2 text-center"><p className="text-[8px] font-black text-stone-400 uppercase">OG</p><p className="font-bold text-xs">{formatGravity(specs?.og?.value, lang, preferences.gravityUnit === 'plato' ? 'plato' : 'sg')}</p></div>
                            </div>
                            <div className="flex flex-col gap-2 mt-auto">
                              <div className="flex gap-2">
                                {brewManager && <button onClick={() => startBrew(r)} className="flex-1 bg-amber-600 text-white text-xs font-bold py-3 rounded-xl hover:bg-amber-700 transition-all shadow-lg shadow-amber-100">{t('brew_btn')}</button>}
                                {libraryView === 'personal' && <button onClick={() => { setSelectedRecipe(r); setView('create'); }} className="flex-1 bg-stone-100 text-stone-900 text-xs font-bold py-3 rounded-xl hover:bg-stone-200 transition-all">{canEditRecipe(r, editContext) ? t('edit_btn') : t('view_btn')}</button>}
                                {libraryView === 'personal' && recipeManager && (
                                  <button
                                    type="button"
                                    onClick={() => handleCopyRecipe(r)}
                                    aria-label={`${t('copy_recipe')}: ${r.name}`}
                                    title={t('copy_recipe')}
                                    className="flex-none bg-stone-100 text-stone-700 px-4 py-3 rounded-xl hover:bg-stone-200 transition-all"
                                  >
                                    <i className="fas fa-copy text-xs" aria-hidden="true"></i>
                                  </button>
                                )}
                              </div>

                              {libraryView === 'public' && (!user || recipeManager) && (
                                <button
                                  onClick={() => handleRecipeAddToPersonal(r)}
                                  className="w-full bg-stone-900 text-white text-[10px] font-black uppercase py-3 rounded-xl hover:bg-black transition-all tracking-widest"
                                >
                                  <i className="fas fa-plus-circle mr-2"></i> {t('add_to_collection')}
                                </button>
                              )}

                              {libraryView === 'public' && isAdmin && (
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => { setSelectedRecipe(r); setView('create'); }}
                                    className="flex-none bg-stone-100 text-stone-800 border border-stone-200 px-4 py-2.5 rounded-xl hover:bg-stone-200 transition-all"
                                    aria-label={`${t('edit_btn')}: ${r.name}`}
                                    title={t('edit_btn')}
                                  >
                                    <i className="fas fa-edit text-xs" aria-hidden="true"></i>
                                  </button>
                                  <button
                                    onClick={() => handleAdminUnpublishRecipe(r)}
                                    className="flex-1 bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-black uppercase py-2.5 rounded-xl hover:bg-amber-100 transition-all tracking-widest"
                                  >
                                    <i className="fas fa-eye-slash mr-2" aria-hidden="true"></i> {t('admin_unpublish' as any)}
                                  </button>
                                  <button
                                    onClick={() => handleAdminDeleteRecipe(r)}
                                    className="flex-none bg-red-50 text-red-600 border border-red-200 px-4 py-2.5 rounded-xl hover:bg-red-100 transition-all"
                                    aria-label={t('admin_delete' as any)}
                                    title={t('admin_delete' as any)}
                                  >
                                    <i className="fas fa-trash-alt text-xs" aria-hidden="true"></i>
                                  </button>
                                </div>
                              )}

                              {user && publisher && libraryView === 'personal' && r.status !== 'submitted' && (
                                <button
                                  onClick={() => handleRecipeSubmitToPublic(r)}
                                  className="w-full bg-amber-100 text-amber-700 text-[10px] font-black uppercase py-3 rounded-xl hover:bg-amber-200 transition-all tracking-widest"
                                >
                                  <i className="fas fa-cloud-upload-alt mr-2"></i> {t('submit_to_public')}
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </>
                    {processedRecipes.length === 0 && (
                      <div className="col-span-full py-20 text-center bg-white rounded-3xl border-2 border-dashed border-stone-200 px-6 shadow-sm">
                        <i className="fas fa-beer text-5xl text-amber-100 mb-6 block"></i>
                        <p className="text-stone-400 font-bold max-w-sm mx-auto mb-6"> {t('empty_recipes_hint').split('Library')[0]} <button onClick={() => setView('importeren')} className="text-amber-600 underline hover:text-amber-700"> {t('go_to_library')} </button> {t('empty_recipes_hint').split('Library')[1]} </p>
                        <div className="flex flex-col items-center gap-4"> <p className="text-xs font-black text-stone-300 uppercase tracking-widest">{t('demo_hint')}</p> <button onClick={handleImportDemoData} className="bg-amber-600 text-white px-8 py-3 rounded-2xl font-black text-sm shadow-xl hover:bg-amber-700 transition-all flex items-center gap-2"> <i className="fas fa-download"></i> {t('import_demo')} </button> </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
              {view === 'brouwlogboek' && (
                <BrewLogView logs={brewLogs} recipes={recipes} tastingNotes={tastingNotes} installations={ownInstallations(deduplicatedLibrary)} canManageBrews={brewManager} canAddNotes={!!user} onToggleFinished={handleToggleFinished} onEditLog={(logId) => { const log = brewLogs.find(l => l.id === logId); const recipe = recipes.find(r => r.id === log?.recipeId); if (log && recipe) { setSelectedBrewLog(log); setSelectedRecipe(recipe); setView('log'); } }} onAddTasting={(logId) => openTasting(logId, 'brouwlogboek')} onViewNotes={(logId) => { setView('proefnotities'); setNotesBatch(logId); }} onPrintReport={handlePrintBrewReport} />
              )}
              {view === 'proefnotities' && (
                <TastingNotesView
                  key={notesBatch || 'all'}
                  logs={brewLogs}
                  recipes={recipes}
                  tastingNotes={tastingNotes}
                  members={tasters}
                  editContext={{ userId: user?.id, breweryId: profile?.brewery_id, breweryRole: profile?.brewery_role ?? null, isAdmin }}
                  initialBatch={notesBatch}
                  canAdd={!!user}
                  onAddTasting={(logId) => openTasting(logId, 'proefnotities')}
                  onEditNote={(noteId) => { const note = tastingNotes.find(n => n.id === noteId); if (note) openTasting(note.brewLogId, 'proefnotities', note); }}
                  onDeleteNote={handleDeleteTastingNote}
                  photosEnabled={photosEnabled}
                  photosVersion={photosVersion}
                />
              )}
              {passwordRecovery && user && (
                <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-[300] flex items-center justify-center p-6">
                  <div role="dialog" aria-modal="true" aria-labelledby="password-reset-title" className="bg-white rounded-3xl p-8 max-w-md w-full shadow-2xl space-y-4">
                    <h3 id="password-reset-title" className="text-2xl font-black text-stone-900">{t('password_reset_title')}</h3>
                    <p className="text-sm text-stone-500">{t('password_reset_hint').replace('{email}', user.email || '')}</p>
                    <NewPasswordForm
                      idPrefix="recovery"
                      onSubmit={async password => {
                        await authService.updatePassword(password);
                        endPasswordRecovery();
                        alert(t('password_changed'));
                      }}
                      submitLabel={t('password_change_btn')}
                    />
                    <button type="button" onClick={endPasswordRecovery} className="w-full py-3 rounded-xl bg-stone-100 text-stone-700 text-xs font-black uppercase tracking-wider hover:bg-stone-200">
                      {t('cancel_btn')}
                    </button>
                  </div>
                </div>
              )}
              {brewPickRecipe && (
                <EquipmentPickerDialog
                  recipeName={brewPickRecipe.name}
                  installations={ownInstallations(deduplicatedLibrary)}
                  recipeEquipmentId={brewPickRecipe.equipmentId}
                  onPick={id => { const r = brewPickRecipe; setBrewPickRecipe(null); openNewBrew(r, id); }}
                  onCancel={() => setBrewPickRecipe(null)}
                />
              )}
              {view === 'log' && selectedRecipe && (
                <BrewLog recipe={selectedRecipe} batchNumberFor={log => batchNumbers(brewLogs.some(l => l.id === log.id) ? brewLogs : [...brewLogs, log]).get(log.id)} initialLog={selectedBrewLog || undefined} onUpdate={handleUpdateBrewLog} onSaveAndExit={handleSaveAndExitBrewLog} initialEquipmentId={selectedBrewLog ? undefined : newBrewEquipmentId} library={deduplicatedLibrary} />
              )}
              {/* The recipe, brew or note of the URL is still being looked up */}
              {pendingLookup && <ScreenLoading />}

              {view === 'create' && !pendingLookup && (
                <RecipeCreator
                  key={selectedRecipe?.id || 'new'}
                  initialRecipe={selectedRecipe || undefined}
                  onCopy={recipeManager ? handleCopyRecipe : undefined}
                  onSave={handleSaveRecipe}
                  onSubmitToPublic={publisher ? handleRecipeSubmitToPublic : undefined}
                  onDelete={handleDeleteRecipe}
                  onOpenFlavourLab={user ? (r => { setFlavourRecipeId(r.id); setView('flavour_lab'); }) : undefined}
                  storedRecipe={selectedRecipe?.id ? recipes.find(r => r.id === selectedRecipe.id) : undefined}
                  onChangeStage={handleChangeStage}
                  nameOf={id => memberName(tasters.find(m => m.id === id)) || ''}
                  onLabelChanged={() => setPhotosVersion(v => v + 1)}
                  library={deduplicatedLibrary}
                />
              )}
              {view === 'flavour_lab' && user && (
                <FlavourLab
                  recipes={recipes.filter(r => r.id && r.status !== 'approved' && (profile?.brewery_id ? r.brewery_id === profile.brewery_id : r.user_id === user.id))}
                  initialRecipeId={flavourRecipeId}
                  breweryId={profile?.brewery_id}
                  userId={user.id}
                  canEditRecipe={r => canEditRecipe(r, editContext)}
                  canMap={brewManager}
                  canCreateRecipe={recipeManager}
                  onSaveRecipe={handleFlavourSaveRecipe}
                  onStartRecipe={r => { setSelectedRecipe(r); setView('create'); }}
                />
              )}
              {librarySection && publicLibraryShown && (
                <div className="space-y-6">
                  <div className="px-2">
                    <p className="text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)] mb-1">{t('public_library')}</p>
                    <h2 className="text-4xl font-black text-[var(--color-text)] font-[var(--font-display)]">{getPageTitle()}</h2>
                    {publicOnlySection && user && (
                      <p className="text-sm text-[var(--color-text-muted)] mt-2">
                        {t('lib_own_under_installation')}{' '}
                        <button type="button" onClick={() => setView(ownViewFor[librarySection as 'equipment' | 'water' | 'mash_profile'])} className="text-[var(--color-accent-dark)] underline">{t('nav_section_brewery')} → {getPageTitle()}</button>
                      </p>
                    )}
                  </div>
                  <PublicLibrary
                    key={`${librarySection}-${libraryJump?.n ?? 0}`}
                    section={librarySection}
                    library={library}
                    onReplace={setLibrary}
                    selectedId={libraryItemId}
                    onSelect={setLibraryItemId}
                    dataLoaded={dataLoaded}
                    initialQuery={libraryJump?.query}
                    initialType={libraryJump?.type}
                    initialMode={libraryJump?.mode}
                    submissions={librarySubmissions}
                    onReviewed={refreshSubmissions}
                    onTranslate={isAdmin ? translateSelection : undefined}
                  />
                </div>
              )}
              {ownSection && user && (
                <div className="space-y-6">
                  <div className="px-2">
                    <p className="text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)] mb-1">{t('nav_section_brewery')}</p>
                    <h2 className="text-4xl font-black text-[var(--color-text)] font-[var(--font-display)]">{getPageTitle()}</h2>
                  </div>
                  <OwnLibrary
                    key={`${ownSection}-${libraryJump?.n ?? 0}`}
                    section={ownSection}
                    library={library}
                    onReplace={setLibrary}
                    recipes={recipes.filter(r => r.status !== 'approved' && (!r.brewery_id || r.brewery_id === profile?.brewery_id))}
                    selectedId={libraryItemId}
                    onSelect={setLibraryItemId}
                    dataLoaded={dataLoaded}
                    initialQuery={libraryJump?.query}
                    initialType={libraryJump?.type}
                    onOpenStock={item => { setStockFocus({ id: item.id, n: Date.now() }); setView('voorraad'); }}
                  />
                </div>
              )}
              {view === 'admin' && (
                <AdminView
                  onUrlImport={handleImportDemoData}
                  importStatus={importStatus}
                  pendingSubmissions={pendingSubmissions}
                  publicKeys={publicKeys}
                  onReviewLibrary={reviewLibrary}
                  translateIds={translateIds}
                  onClearTranslateIds={clearTranslateIds}
                  onApprove={handleApprove}
                  onReject={handleReject}
                  onResync={resyncAll}
                  library={library}
                  onSaveTranslations={async (items) => {
                    // Public items keep their owner; saved one by one, the ids that succeeded are returned
                    const saved: string[] = [];
                    for (const item of items) {
                      const result = await trackWrite(() => supabaseService.saveLibraryIngredient(item));
                      if (result?.error) { console.error('Translation save failed:', result.error.message); continue; }
                      saved.push(item.id);
                    }
                    const byId = new Map(items.filter(i => saved.includes(i.id)).map(i => [i.id, i]));
                    setLibrary(lib => lib.map(l => byId.get(l.id) ?? l));
                    return saved;
                  }}
                />
              )}
              {/* signIn resolves only after the profile has loaded; by then the start screen is already
                  shown and the user may have opened another screen, so only leave the login view */}
              {view === 'auth' && <Auth onSuccess={() => setView(v => v === 'auth' ? 'recipes' : v)} initialIsSignUp={authMode === 'signup'} />}
              {view === 'settings' && <Settings />}
              {view === 'team' && <BrewerySettings />}
              {view === 'tasting' && selectedRecipe && selectedBrewLog && (
                <TastingNotes
                  key={selectedNote?.id || selectedBrewLog.id}
                  recipe={selectedRecipe}
                  brewLog={selectedBrewLog}
                  batchNumber={batchNumbers(brewLogs).get(selectedBrewLog.id)}
                  myName={myTasterName}
                  initialNote={selectedNote || undefined}
                  photosEnabled={photosEnabled}
                  onSave={handleSaveTastingNote}
                  onCancel={() => { setSelectedNote(null); setView(tastingReturnView); }}
                />
              )}
              {view === 'help' && <HelpView />}
              {view === 'voorraad' && (
                <VoorraadView
                  key={stockFocus?.n ?? 0}
                  ingredients={library}
                  focusId={stockFocus?.id}
                  recipes={recipes.filter(r => r.status !== 'approved' && (!r.brewery_id || r.brewery_id === profile?.brewery_id))}
                  readOnly={!libraryManager}
                  breweryId={profile?.brewery_id || undefined}
                  photosEnabled={photosEnabled}
                  onUpdate={async (item) => {
                    setLibrary(prev => prev.map(l => l.id === item.id ? item : l));
                    if (user?.id) {
                      const result = await trackWrite(() => supabaseService.saveLibraryIngredient(item, item.user_id || user.id, item.brewery_id || profile?.brewery_id));
                      if (reportFailure(result)) await reloadFromServer();
                    }
                  }}
                />
              )}
              {view === 'importeren' && (
                <ImportView
                  onFileImport={handleFileImport}
                  onExportBeerXml={() => handleExportLibraryBeerXml()}
                  importStatus={importStatus}
                  xmlUrl={xmlUrl}
                  onXmlUrlChange={setXmlUrl}
                  onUrlImport={handleUrlImport}
                  canImport={libraryManager}
                />
              )}

              {view === 'brouwinstallatie' && (
                <BrewingInstallationView
                  library={library}
                  onUpdate={(newLib) => setLibrary(newLib)}
                />
              )}

              {/* Placeholders for new views */}
              {['team-placeholder'].includes(view) && (
                <div className="flex flex-col items-center justify-center py-20 text-center opacity-40">
                  <i className={`fas ${view === 'voorraad' ? 'fa-boxes-stacked' : 'fa-temperature-half'} text-6xl mb-6`}></i>
                  <h3 className="text-2xl font-black uppercase tracking-widest">{view}</h3>
                  <p className="font-bold">{t('module_in_development')}</p>
                </div>
              )}
            </Suspense>
            </main>

            {/* Mobile Bottom Nav */}
            <BottomNav
              currentView={view}
              libraryView={libraryView}
              onViewChange={(v: View) => { setNotesBatch(undefined); setView(v); }}
              onLibraryViewChange={setLibraryView}
              onAuth={handleAuthRedirect}
            />
          </div>
        </div>
      </div>
    </LanguageContext.Provider>
  );
};

export default App;
