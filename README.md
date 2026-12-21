# Kalocsai programok

Nonprofit, ingyenesen üzemeltethető programajánló Kalocsa számára. Egy helyre gyűjti a város programjait és rendszeres foglalkozásait (várandós torna, ovis néptánc, kosárlabda, balett stb.). A lakosság fotóval, linkkel vagy szöveggel küldhet be programot, amely emberi moderáció nélkül, AI-ellenőrzés után azonnal megjelenik.

## Mit tud?

- **Programok:** lista időszak, típus, korosztály és „csak ingyenes” szerinti szűréssel, kereséssel, naptárhoz adással és megosztással.
- **Rendszeres foglalkozások:** intézmények és korosztályok szerint, vagy heti órarendként. A „Még működik” és „Megszűnt” gombokkal a lakosság tartja naprakészen.
- **Beküldés:** fotó (faliújság, plakát, Facebook-képernyőkép), link vagy bemásolt szöveg.
  - Az AI kiolvassa és ellenőrzi a beküldést, az azonos programokat automatikusan összevonja.
  - A fotót nem tároljuk.
- **Jelölések:** „✓ Megerősített”, „Nem megerősített”, „2 forrás erősíti”, „Lehet, hogy már nem aktuális”.
- **Önjavítás:** a 3-szor hibásnak jelzett programok automatikusan eltűnnek. Az elutasított beküldések naplóba kerülnek.
- **Vészgomb:** jelszóval védett felület (`admin.html`), ahol kézzel eltávolíthatsz egy programot.
- **Heti értesítő:** vasárnap este e-mail a következő hét programjairól, dupla megerősítéssel és egy kattintásos leiratkozással.
- **Automatikus frissítés:** vasárnap és szerda hajnalban a rendszer átnézi az intézményi oldalakat.
- **Telefonra telepíthető:** a weboldal kitehető a kezdőképernyőre (PWA), és alapszinten offline is működik.

## Felépítés

```
site/       A weboldal (GitHub Pages). Titkos kulcs nincs benne.
  data/     A nyilvános programadatok (events.json, recurring.json)
shared/     Közös logika: ellenőrzés, összevonás, AI-kiolvasás
worker/     „Postaláda” (Cloudflare Worker): beküldés, jelzések, feliratkozás,
            heti levél, vészgomb. A titkos kulcsok csak itt vannak.
scrapers/   Automatikus frissítés (GitHub Actions, vasárnap és szerda)
config/     A figyelt hivatalos források listája
docs/       Telepítési útmutató, biztonság, adatkezelési tájékoztató-tervezet
tests/      Automatikus tesztek (npm test)
```

## Költség

| Rész | Szolgáltatás | Díj |
|---|---|---|
| Weboldal, adatok, időzített frissítés | GitHub (nyilvános tároló, Pages, Actions) | ingyenes |
| Postaláda, feliratkozók tárolása, robotszűrő | Cloudflare Workers + KV + Turnstile | ingyenes csomag |
| Levélküldés | Brevo | ingyenes csomag (napi korláttal) |
| AI-kiolvasás | Anthropic API | használat szerint, havi plafonnal |
| Domain (opcionális) | pl. programok.kalocsa.hu | 0 Ft (városi aldomain) vagy kb. 5 000 Ft/év |

## Dokumentáció

- [Telepítési útmutató lépésről lépésre](docs/TELEPITES.md)
- [Biztonság és adatvédelem: hogyan védjük a kulcsokat és az e-mail címeket](docs/BIZTONSAG.md)
- [Adatkezelési tájékoztató – tervezet](docs/ADATKEZELESI-TAJEKOZTATO.md)
- [Üzemeltetés: források felvétele, vészgomb, gyakori kérdések](docs/UZEMELTETES.md)

## Gyakran cserélt tartalom

- **Adománylink:** `site/js/links.js` (`DONATE_URL`)
- **„Rólunk” oldal szövege** (`#bemutatkozas`): `site/js/app.js`, `renderIntro`
- **Helyszínek a térképen:** `site/js/venues.js`; új helyszínhez egy sort kell felvenni

## Fejlesztőknek

```
npm install
npm test                          # tesztek
node scripts/build-site.js --demo # bemutató változat a dist/ mappába, példaadatokkal
npx serve dist                    # megnézés a böngészőben
```
