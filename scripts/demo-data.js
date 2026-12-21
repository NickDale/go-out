// Fictional sample data for the demo build, relative to the current date.
// Never used in production; real data is stored in site/data/*.json.
import { todayLocal, addDays } from '../shared/validate.js';

export function demoData(now = new Date()) {
  const t = todayLocal(now);
  const d = (n) => addDays(t, n);
  const stamp = now.toISOString();
  const old = new Date(now.getTime() - 150 * 86400000).toISOString();
  let i = 0;
  const ev = (o) => ({
    id: `e${String(++i).padStart(12, '0')}`, town: 'Kalocsa', ageGroups: [], free: null, reports: 0, hidden: false,
    createdAt: stamp, updatedAt: stamp, sources: [{ type: 'submission', verdict: 'ok' }], status: 'ok', ...o,
  });
  const events = [
    ev({ title: 'Újévi koncert a fúvószenekarral', date: d(0), startTime: '18:00', venue: 'Művelődési Központ', category: 'koncert', free: true, status: 'verified', sources: [{ type: 'official', name: 'Művelődési Központ' }], description: 'A városi fúvószenekar ünnepi műsora klasszikus és könnyűzenei átiratokkal.' }),
    ev({ title: 'Mesés délelőtt a könyvtárban', date: d(1), startTime: '10:00', endTime: '11:30', venue: 'Városi Könyvtár', category: 'gyerek-csalad', ageGroups: ['ovis'], free: true, description: 'Mesefelolvasás és kézműveskedés 3–6 éveseknek, szülőkkel.' }),
    ev({ title: 'Kismama-klub: felkészülés a szülésre', date: d(2), startTime: '16:00', venue: 'Védőnői szolgálat', category: 'baba-mama', ageGroups: ['kismama'], free: true, status: 'verified', sources: [{ type: 'official', name: 'Védőnői szolgálat' }] }),
    ev({ title: 'Vásári forgatag és termelői piac', date: d(3), startTime: '07:00', endTime: '12:00', venue: 'Piactér', category: 'vasar-piac', free: true }),
    ev({ title: 'Néptáncgála a hímzés napján', date: d(3), startTime: '17:00', venue: 'Művelődési Központ', category: 'hagyomanyorzes', price: '1500 Ft', sources: [{ type: 'submission', verdict: 'ok' }, { type: 'submission', verdict: 'ok' }], description: 'A helyi tánccsoportok közös műsora, utána táncház.' }),
    ev({ title: 'Ingyenes vérnyomás- és vércukorszűrés', date: d(4), startTime: '09:00', endTime: '13:00', venue: 'Egészségház', category: 'egeszseg', ageGroups: ['felnott', 'nyugdijas'], free: true }),
    ev({ title: 'Vígjáték: A bolond lány', date: d(5), startTime: '19:00', venue: 'Színházterem', category: 'szinhaz-mozi', price: '3500–4500 Ft', status: 'verified', sources: [{ type: 'official', name: 'Színház' }] }),
    ev({ title: 'Paprikás ételek főzőkurzusa', date: d(6), startTime: '15:00', venue: 'Közösségi Ház', category: 'fesztival-gasztro', price: '2000 Ft', status: 'unconfirmed', sources: [{ type: 'submission', verdict: 'uncertain' }], description: 'A plakát részben olvasható volt, az időpontot érdemes ellenőrizni.' }),
    ev({ title: 'Helytörténeti kiállítás megnyitó', date: d(7), startTime: '17:00', venue: 'Múzeum', category: 'kiallitas-muzeum', free: true }),
    ev({ title: 'Futóverseny a Duna-parton', date: d(9), startTime: '09:00', venue: 'Duna-part', category: 'sport', ageGroups: ['iskolas', 'felnott'], price: 'Nevezés: 2000 Ft' }),
    ev({ title: 'Baba-mama játszóház', date: d(10), startTime: '10:00', venue: 'Közösségi Ház', category: 'baba-mama', ageGroups: ['baba'], free: true }),
    ev({ title: 'Ökumenikus imahét záró alkalma', date: d(11), startTime: '18:00', venue: 'Templom', category: 'hitelet', free: true }),
    ev({ title: 'Farsangi bál nyugdíjasoknak', date: d(12), startTime: '15:00', venue: 'Nyugdíjasklub', category: 'klub', ageGroups: ['nyugdijas'] }),
    ev({ title: 'Kézműves szappankészítő workshop', date: d(13), startTime: '16:00', venue: 'Alkotóház', category: 'kezmuves', price: '2500 Ft' }),
    ev({ title: 'Téli fesztivál', date: d(15), endDate: d(17), venue: 'Főtér', category: 'fesztival-gasztro', free: true, description: 'Háromnapos téli fesztivál koncertekkel, forralt borral és gyerekprogramokkal.' }),
  ];
  let j = 0;
  const rec = (o) => ({
    id: `r${String(++j).padStart(12, '0')}`, town: 'Kalocsa', free: null, hidden: false, stale: false, confirmations: 0, endedReports: 0,
    createdAt: stamp, updatedAt: stamp, lastConfirmedAt: stamp, sources: [{ type: 'submission', verdict: 'ok' }], status: 'ok', ...o,
  });
  const recurring = [
    rec({ title: 'Várandós torna', institution: 'Védőnői szolgálat', venue: 'Tornaterem', category: 'varandos-torna', ageGroups: ['kismama'], schedule: [{ weekday: 2, start: '10:00', end: '11:00' }, { weekday: 4, start: '10:00', end: '11:00' }], free: true, status: 'verified', sources: [{ type: 'official', name: 'Védőnői szolgálat' }] }),
    rec({ title: 'Babamasszázs és ringató', institution: 'Védőnői szolgálat', category: 'baba-mama-klub', ageGroups: ['baba'], schedule: [{ weekday: 3, start: '09:30', end: '10:30' }], free: true }),
    rec({ title: 'Ovis néptánc', institution: 'Napsugár Óvoda (példa)', category: 'neptanc', ageGroups: ['ovis'], schedule: [{ weekday: 2, start: '16:00', end: '16:45' }], price: '4000 Ft/hó' }),
    rec({ title: 'Ovis foci', institution: 'Napsugár Óvoda (példa)', category: 'labdarugas', ageGroups: ['ovis'], schedule: [{ weekday: 4, start: '16:00', end: '16:45' }] }),
    rec({ title: 'Balett kezdőknek', institution: 'Csillag Óvoda (példa)', category: 'balett-tanc', ageGroups: ['ovis'], schedule: [{ weekday: 1, start: '16:15', end: '17:00' }], price: '5000 Ft/hó' }),
    rec({ title: 'Angol játékosan', institution: 'Csillag Óvoda (példa)', category: 'nyelv', ageGroups: ['ovis'], schedule: [{ weekday: 3, start: '15:45', end: '16:30' }], stale: true, lastConfirmedAt: old }),
    rec({ title: 'Kosárlabda U12', institution: 'Városi Sportegyesület (példa)', venue: 'Sportcsarnok', category: 'kosarlabda', ageGroups: ['iskolas'], schedule: [{ weekday: 1, start: '16:30', end: '18:00' }, { weekday: 3, start: '16:30', end: '18:00' }] }),
    rec({ title: 'Kézilabda lányoknak', institution: 'Városi Sportegyesület (példa)', venue: 'Sportcsarnok', category: 'kezilabda', ageGroups: ['iskolas', 'kamasz'], schedule: [{ weekday: 2, start: '17:00', end: '18:30' }, { weekday: 5, start: '16:00', end: '17:30' }] }),
    rec({ title: 'Gyerek néptánc', institution: 'Művelődési Központ', category: 'neptanc', ageGroups: ['iskolas'], schedule: [{ weekday: 5, start: '17:00', end: '18:30' }], status: 'verified', sources: [{ type: 'official', name: 'Művelődési Központ' }] }),
    rec({ title: 'Felnőtt néptánc és táncház', institution: 'Művelődési Központ', category: 'neptanc', ageGroups: ['felnott'], schedule: [{ weekday: 4, start: '19:00', end: '21:00' }], status: 'verified', sources: [{ type: 'official', name: 'Művelődési Központ' }] }),
    rec({ title: 'Úszásoktatás', institution: 'Tanuszoda', category: 'uszas', ageGroups: ['ovis', 'iskolas'], schedule: [{ weekday: 6, start: '09:00', end: '10:00' }] }),
    rec({ title: 'Nyugdíjas torna', institution: 'Nyugdíjasklub', category: 'torna-joga', ageGroups: ['nyugdijas'], schedule: [{ weekday: 1, start: '09:00', end: '10:00' }, { weekday: 4, start: '09:00', end: '10:00' }], free: true }),
    rec({ title: 'Ifjúsági kórus', institution: 'Zeneiskola (példa)', category: 'zene-enek', ageGroups: ['kamasz'], schedule: [{ weekday: 3, start: '17:30', end: '19:00' }] }),
  ];
  return { events, recurring };
}
