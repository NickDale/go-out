// Categories, age groups, and towns shared by the website, API worker,
// and automated update process.

export const EVENT_CATEGORIES = [
  { id: 'koncert', label: 'Koncert', icon: '🎵' },
  { id: 'szinhaz-mozi', label: 'Színház, mozi', icon: '🎭' },
  { id: 'fesztival-gasztro', label: 'Fesztivál, gasztro', icon: '🌶️' },
  { id: 'hagyomanyorzes', label: 'Néptánc, hagyományőrzés', icon: '🪡' },
  { id: 'kiallitas-muzeum', label: 'Kiállítás, múzeum', icon: '🖼️' },
  { id: 'konyvtar-eloadas', label: 'Könyvtár, előadás', icon: '📚' },
  { id: 'gyerek-csalad', label: 'Gyerek, család', icon: '🧸' },
  { id: 'baba-mama', label: 'Baba-mama, várandós', icon: '🤰' },
  { id: 'sport', label: 'Sport, mozgás', icon: '⚽' },
  { id: 'egeszseg', label: 'Egészség, szűrés', icon: '🩺' },
  { id: 'hitelet', label: 'Hitélet', icon: '⛪' },
  { id: 'vasar-piac', label: 'Vásár, piac', icon: '🧺' },
  { id: 'kezmuves', label: 'Kézműves, workshop', icon: '✂️' },
  { id: 'unnep', label: 'Ünnep, megemlékezés', icon: '🎉' },
  { id: 'klub', label: 'Klub, nyugdíjas', icon: '☕' },
  { id: 'egyeb', label: 'Egyéb', icon: '📌' },
];

export const RECURRING_CATEGORIES = [
  { id: 'varandos-torna', label: 'Várandós torna', icon: '🤰' },
  { id: 'baba-mama-klub', label: 'Baba-mama klub', icon: '👶' },
  { id: 'neptanc', label: 'Néptánc', icon: '🪡' },
  { id: 'balett-tanc', label: 'Balett, tánc', icon: '🩰' },
  { id: 'kosarlabda', label: 'Kosárlabda', icon: '🏀' },
  { id: 'labdarugas', label: 'Labdarúgás', icon: '⚽' },
  { id: 'kezilabda', label: 'Kézilabda', icon: '🤾' },
  { id: 'uszas', label: 'Úszás', icon: '🏊' },
  { id: 'torna-joga', label: 'Torna, jóga', icon: '🧘' },
  { id: 'kuzdosport', label: 'Küzdősport', icon: '🥋' },
  { id: 'zene-enek', label: 'Zene, ének, kórus', icon: '🎼' },
  { id: 'nyelv', label: 'Nyelvtanulás', icon: '🗣️' },
  { id: 'kreativ', label: 'Kreatív, kézműves, sakk', icon: '♟️' },
  { id: 'klub', label: 'Klub, közösség', icon: '☕' },
  { id: 'egyeb', label: 'Egyéb', icon: '📌' },
];

export const AGE_GROUPS = [
  { id: 'kismama', label: 'Kismama' },
  { id: 'baba', label: 'Baba (0–3 év)' },
  { id: 'ovis', label: 'Óvodás (3–6 év)' },
  { id: 'iskolas', label: 'Iskolás (6–14 év)' },
  { id: 'kamasz', label: 'Középiskolás (14–18 év)' },
  { id: 'felnott', label: 'Felnőtt' },
  { id: 'nyugdijas', label: 'Nyugdíjas' },
];

// All towns in the region. ENABLED_TOWNS controls what the system displays and accepts.
// Kalocsa and Paks are currently enabled.
export const ALL_TOWNS = [
  // Kalocsa District
  'Kalocsa', 'Bátya', 'Drágszél', 'Dunapataj', 'Dunaszentbenedek', 'Dunatetétlen',
  'Dusnok', 'Fajsz', 'Foktő', 'Géderlak', 'Hajós', 'Harta', 'Homokmégy', 'Miske',
  'Ordas', 'Öregcsertő', 'Solt', 'Szakmár', 'Újsolt', 'Újtelek', 'Uszód',
  // Paks District
  'Paks', 'Bikács', 'Bölcske', 'Dunaföldvár', 'Dunaszentgyörgy', 'Gerjen', 'Györköny',
  'Dunakömlőd', 'Kajdacs', 'Madocsa', 'Nagydorog', 'Németkér', 'Pálfa', 'Pusztahencse',
  'Sárszentlőrinc', 'Tengelic',
];

export const ENABLED_TOWNS = ['Kalocsa', 'Paks', 'Dunakömlőd'];

export const WEEKDAYS = ['', 'Hétfő', 'Kedd', 'Szerda', 'Csütörtök', 'Péntek', 'Szombat', 'Vasárnap'];

export const eventCategoryIds = EVENT_CATEGORIES.map((c) => c.id);
export const recurringCategoryIds = RECURRING_CATEGORIES.map((c) => c.id);
export const ageGroupIds = AGE_GROUPS.map((a) => a.id);
