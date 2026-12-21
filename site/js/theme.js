// Visual mapping of categories: palette (CSS class suffix) and icon.
// The categories themselves live in shared/categories.js; the colors are in css/styles.css (.c-*).

const EVENT_THEME = {
  koncert: ['blue', 'music'],
  'szinhaz-mozi': ['purple', 'drama'],
  'fesztival-gasztro': ['red', 'party-popper'],
  hagyomanyorzes: ['pink', 'flower-2'],
  'kiallitas-muzeum': ['teal', 'palette'],
  'konyvtar-eloadas': ['indigo', 'book-open'],
  'gyerek-csalad': ['orange', 'toy-brick'],
  'baba-mama': ['rose', 'baby'],
  sport: ['green', 'volleyball'],
  egeszseg: ['mint', 'stethoscope'],
  hitelet: ['slate', 'church'],
  'vasar-piac': ['olive', 'shopping-basket'],
  kezmuves: ['brown', 'scissors'],
  unnep: ['gold', 'flag'],
  klub: ['taupe', 'users'],
};

const RECURRING_THEME = {
  'varandos-torna': ['rose', 'heart-pulse'],
  'baba-mama-klub': ['rose', 'baby'],
  neptanc: ['pink', 'flower-2'],
  'balett-tanc': ['purple', 'sparkles'],
  kosarlabda: ['orange', 'volleyball'],
  labdarugas: ['green', 'volleyball'],
  kezilabda: ['green', 'volleyball'],
  uszas: ['teal', 'waves'],
  'torna-joga': ['mint', 'person-standing'],
  kuzdosport: ['red', 'swords'],
  'zene-enek': ['blue', 'music'],
  nyelv: ['indigo', 'languages'],
  kreativ: ['brown', 'palette'],
  klub: ['taupe', 'users'],
};

const toTheme = ([color, icon] = ['neutral', 'pin']) => ({ cls: `c-${color}`, icon });
export const eventTheme = (id) => toTheme(EVENT_THEME[id]);
export const recurringTheme = (id) => toTheme(RECURRING_THEME[id]);

/** Categories highlighted as tiles at the top of the events page, with their short labels. */
export const FEATURED_CATEGORIES = [
  ['koncert', 'Koncert'],
  ['szinhaz-mozi', 'Színház, mozi'],
  ['gyerek-csalad', 'Gyerek'],
  ['fesztival-gasztro', 'Fesztivál'],
  ['sport', 'Sport'],
  ['kiallitas-muzeum', 'Kiállítás'],
];
