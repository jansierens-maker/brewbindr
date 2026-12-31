import type { Language } from '../services/i18n';

/** A text in each app language */
export type Localized = Record<Language, string>;

export interface ReleaseItem {
  /** Font Awesome icon, e.g. 'fa-camera' */
  icon: string;
  title: Localized;
  body: Localized;
}

export interface Release {
  /** Sortable id: the release date 'YYYY-MM-DD', with '-2', '-3' … for a second release on one day */
  id: string;
  /** Release date 'YYYY-MM-DD' */
  date: string;
  /** false: only listed under Help, no pop-up (small fixes) */
  popup?: boolean;
  items: ReleaseItem[];
}

/**
 * What's new, newest first. Loaded only when the pop-up or the Help page needs it.
 * Adding a release: put it on top here and set LATEST_RELEASE_ID in services/whatsNew.ts to its id.
 */
export const RELEASES: Release[] = [
  {
    id: '2026-12-31',
    date: '2026-12-31',
    items: [
      {
        icon: 'fa-wand-magic-sparkles',
        title: { en: 'Adapt a recipe with AI', nl: 'Een recept aanpassen met AI', fr: "Adapter une recette avec l'IA" },
        body: {
          en: 'Open a recipe and ask what you want to change, such as "Can this be done with one hop variety?". You see the changes and the values before and after, and accept or discard them.',
          nl: 'Open een recept en vraag wat je wilt veranderen, bijvoorbeeld "Kan dit met één hopsoort?". Je ziet de wijzigingen en de waarden voor en na, en neemt ze over of verwerpt ze.',
          fr: 'Ouvrez une recette et demandez ce que vous voulez changer, par exemple « Est-ce possible avec une seule variété de houblon ? ». Vous voyez les modifications et les valeurs avant et après, puis vous les appliquez ou les rejetez.',
        },
      },
      {
        icon: 'fa-book',
        title: { en: 'AI recipes know your library', nl: 'AI-recepten kennen je bibliotheek', fr: "Les recettes de l'IA connaissent votre bibliothèque" },
        body: {
          en: 'A generated recipe uses ingredients from your library where they fit and lists fruit and spices as ingredients. Each ingredient shows whether it is known or new.',
          nl: 'Een gegenereerd recept gebruikt waar het past ingrediënten uit je bibliotheek, en zet fruit en kruiden bij de ingrediënten. Bij elk ingrediënt zie je of het gekend of nieuw is.',
          fr: "Une recette générée utilise si possible des ingrédients de votre bibliothèque et ajoute les fruits et les épices aux ingrédients. Chaque ingrédient indique s'il est connu ou nouveau.",
        },
      },
    ],
  },
  {
    id: '2026-12-01',
    date: '2026-12-01',
    items: [
      {
        icon: 'fa-camera',
        title: { en: 'Photos', nl: "Foto's", fr: 'Photos' },
        body: {
          en: 'Add photos to tasting notes, a label to recipes and brews (also in the recipe list and the printout), and photos of the packaging to ingredients.',
          nl: "Voeg foto's toe aan proefnotities, een etiket aan recepten en brouwsels (ook in de receptenlijst en de afdruk), en foto's van de verpakking aan ingrediënten.",
          fr: "Ajoutez des photos aux notes de dégustation, une étiquette aux recettes et aux brassins (aussi dans la liste des recettes et à l'impression), et des photos de l'emballage aux ingrédients.",
        },
      },
      {
        icon: 'fa-boxes-stacked',
        title: { en: 'Lots in your stock', nl: 'Partijen in je voorraad', fr: 'Lots dans votre stock' },
        body: {
          en: 'Keep lots per ingredient with lot number, best-before or use-by date and amount. Stock warns when a lot is about to expire. "Read lot and date" reads both from a photo.',
          nl: 'Houd per ingrediënt partijen bij met lotnummer, THT of TGT en hoeveelheid. De voorraad waarschuwt als een partij bijna vervalt. "Lot en datum lezen" haalt beide uit een foto.',
          fr: 'Suivez les lots par ingrédient avec numéro de lot, DDM ou DLC et quantité. Le stock vous avertit quand un lot arrive à échéance. « Lire lot et date » les lit sur une photo.',
        },
      },
      {
        icon: 'fa-book',
        title: { en: 'One library layout', nl: 'Eén bibliotheek, één werkwijze', fr: 'Une seule bibliothèque, une seule façon de faire' },
        body: {
          en: 'The public library and your own brewery now work the same way: compact lists, search and filters, and details in a side panel with its own link.',
          nl: 'De publieke bibliotheek en je eigen brouwerij werken nu op dezelfde manier: compacte lijsten, zoeken en filteren, en details in een zijpaneel met een eigen link.',
          fr: 'La bibliothèque publique et votre propre brasserie fonctionnent désormais de la même façon : listes compactes, recherche et filtres, et détails dans un panneau latéral avec son propre lien.',
        },
      },
      {
        icon: 'fa-bolt',
        title: { en: 'Faster AI', nl: 'Snellere AI', fr: 'IA plus rapide' },
        body: {
          en: 'AI analyses respond faster and appear while they are being written.',
          nl: 'AI-analyses antwoorden sneller en verschijnen terwijl ze geschreven worden.',
          fr: "Les analyses IA répondent plus vite et s'affichent pendant leur rédaction.",
        },
      },
      {
        icon: 'fa-chart-column',
        title: { en: 'Your AI use', nl: 'Je AI-gebruik', fr: 'Votre utilisation de l’IA' },
        body: {
          en: 'Settings → Account shows how many AI requests you used today and in the last 30 days, per function. Failed requests no longer count toward the daily limit.',
          nl: 'Instellingen → Account toont hoeveel AI-aanvragen je vandaag en de laatste 30 dagen gebruikte, per functie. Mislukte aanvragen tellen niet meer mee voor de daglimiet.',
          fr: 'Paramètres → Compte indique combien de demandes à l’IA vous avez utilisées aujourd’hui et ces 30 derniers jours, par fonction. Les demandes échouées ne comptent plus dans la limite quotidienne.',
        },
      },
      {
        icon: 'fa-file-zipper',
        title: { en: 'Backup with photos', nl: "Backup met foto's", fr: 'Sauvegarde avec photos' },
        body: {
          en: 'The brewery backup is now a ZIP file with your photos, and you can restore it.',
          nl: "De backup van je brouwerij is nu een ZIP-bestand met je foto's, en je kunt die terugzetten.",
          fr: 'La sauvegarde de votre brasserie est désormais un fichier ZIP avec vos photos, que vous pouvez restaurer.',
        },
      },
    ],
  },
];
