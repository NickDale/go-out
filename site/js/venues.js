// Venue name -> coordinates for the map view.
// To add a venue, copy a line and list the ways its name may appear in `names`.
// Matching ignores case and accents; a name matches if the event's venue contains it as whole words.
// More specific venues must come before generic ones ("templom", "múzeum").
// Coordinates come from OpenStreetMap; `approx: true` marks estimated positions that should be checked.
// `address` is optional and used for directions; without it the coordinates are used.

export const MAP_CENTER = [46.529, 18.9775];

const VENUES = [
  { names: ['művelődési központ', 'közművelődési központ', 'művelődési ház', 'kulturális központ', 'kikk'], lat: 46.52927, lng: 18.97376, address: 'Szent István király út 2-4' },
  { names: ['városi könyvtár', 'tomori pál', 'könyvtár'], lat: 46.52927, lng: 18.97376, address: 'Szent István király út 2-4' },
  { names: ['szabadtéri színpad'], lat: 46.53468, lng: 18.9725 },
  { names: ['színház', 'színházterem', 'mozi'], lat: 46.5264, lng: 18.9771, address: 'Szent István király út 38', approx: true },
  { names: ['paprikamúzeum', 'paprika múzeum'], lat: 46.5294, lng: 18.97356 },
  { names: ['schöffer'], lat: 46.52416, lng: 18.98145, address: 'Szent István király út 76' },
  { names: ['népművészeti ház', 'népművészeti tájház', 'tájház'], lat: 46.53173, lng: 18.98309 },
  { names: ['astriceum', 'érseki gyűjtemény'], lat: 46.52987, lng: 18.9722, address: 'Szentháromság tér 2-3' },
  { names: ['érseki palota', 'érseki kastély', 'érseki könyvtár'], lat: 46.53069, lng: 18.97209 },
  { names: ['érsekkert', 'érsek kert', 'érseki kert'], lat: 46.5338, lng: 18.97264 },
  { names: ['viski károly', 'múzeum'], lat: 46.52754, lng: 18.97558, address: 'Szent István király út 25' },
  { names: ['szent istván király templom'], lat: 46.52756, lng: 18.97666 },
  { names: ['szent józsef templom'], lat: 46.53127, lng: 18.9735 },
  { names: ['szent péter templom'], lat: 46.52164, lng: 18.99698 },
  { names: ['szent imre templom', 'eperföldi templom'], lat: 46.52947, lng: 18.98623, address: 'Dózsa György utca 62' },
  { names: ['református'], lat: 46.52859, lng: 18.97623 },
  { names: ['főszékesegyház', 'székesegyház', 'nagyboldogasszony', 'templom'], lat: 46.52997, lng: 18.97346, address: 'Szentháromság tér 1' },
  { names: ['szentháromság tér', 'főtér', 'fő tér'], lat: 46.52989, lng: 18.97316, address: 'Szentháromság tér' },
  { names: ['városháza', 'polgármesteri hivatal'], lat: 46.52657, lng: 18.97667, address: 'Szent István király út 35' },
  { names: ['piactér', 'piac', 'búzapiac tér'], lat: 46.52516, lng: 18.97632, address: 'Búzapiac tér' },
  { names: ['sportcsarnok'], lat: 46.53195, lng: 18.97549, address: 'Kunszt József utca 14' },
  { names: ['uszoda', 'tanuszoda', 'gyógyfürdő'], lat: 46.53352, lng: 18.99006, address: 'Csajdakert 1' },
  { names: ['sportpálya', 'kse pálya'], lat: 46.52928, lng: 18.96446 },
  { names: ['kubikus park'], lat: 46.52625, lng: 18.97216 },
  { names: ['rendelőintézet', 'szakrendelő', 'egészségház'], lat: 46.53243, lng: 18.97984 },
  { names: ['kórház'], lat: 46.53273, lng: 18.9812, address: 'Kossuth Lajos utca 34-36' },
  { names: ['szent istván gimnázium'], lat: 46.52771, lng: 18.97716, address: 'Hunyadi János utca 23-25' },
  { names: ['nagyasszonyunk'], lat: 46.53093, lng: 18.97425, address: 'Asztrik tér 1' },
  { names: ['belvárosi általános iskola'], lat: 46.52839, lng: 18.97575 },
  { names: ['eperföldi általános iskola'], lat: 46.52858, lng: 18.98523 },
  { names: ['kertvárosi általános iskola'], lat: 46.52395, lng: 18.96856, address: 'Jókai Mór utca 1' },
  { names: ['duna part', 'meszes'], lat: 46.49946, lng: 18.91628, approx: true },
];

// Lowercase, strip accents and punctuation, and pad with spaces so that only whole words match.
const words = (s) => ` ${String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
const INDEX = VENUES.map((v) => ({ ...v, keys: v.names.map(words) }));

/** Find the coordinates of an event's venue, or null if the venue is unknown. */
export function findVenue(event) {
  if (!event.venue || (event.town && event.town !== 'Kalocsa')) return null;
  const name = words(event.venue);
  return INDEX.find((v) => v.keys.some((k) => name.includes(k))) || null;
}

export function directionsUrl(venue) {
  const destination = venue.address ? `6300 Kalocsa, ${venue.address}` : `${venue.lat},${venue.lng}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}
