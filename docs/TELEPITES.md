# HÓTIKTOK – telepítési útmutató ❄️

Ez a dokumentum lépésről lépésre végigvezet a HÓTIKTOK felhőbe telepítésén.
A HÓTIKTOK egy Node.js alapú közösségi alkalmazás: a szerver szolgálja ki az API-t,
a WebSocket valós idejű csatornát és a lefordított webes klienst is.

---

## 1. Mit tartalmaz a projekt?

```
client/                 A webes kliens (React + Vite)
  public/               Ikonok, PWA manifest, service worker
  src/                  Oldalak, komponensek, stílusok
server/                 A szerver (Express 5 + WebSocket)
  db.js                 Adatbázis réteg: PostgreSQL (Supabase) vagy beépített SQLite
  auth.js               Jelszó (scrypt), JWT munkamenet, jogosultságok
  totp.js               Kétlépcsős azonosítás (TOTP)
  storage.js            Média tárhely: Supabase Storage vagy helyi fájlrendszer
  realtime.js           Élő adás jelzés, chat, privát üzenet, értesítés
  routes/               API végpontok (auth, social, live, messages, admin)
dist/                   A build kimenete (a szerver ezt szolgálja ki)
scripts/smoke.mjs       Valós funkcionális végpont-teszt
```

---

## 2. Helyi futtatás (fejlesztés)

Szükséges: **Node.js 20 vagy újabb** (ajánlott: 22/24 LTS).

```bash
npm install
npm run build      # elkészíti a dist/ mappát
npm start          # http://localhost:3000
```

Fejlesztés közben a `npm run dev` is használható: buildel, majd elindítja a szervert.

Az első regisztrált felhasználó **automatikusan tulajdonos (owner)** lesz, és hozzáfér
a Tulajdonosi központhoz a `/admin` címen. Regisztrálj tehát először saját magadnak fiókot!

---

## 3. Felhőbe telepítés (AppJet)

1. Nyisd meg a projektet az AppJet felületén.
2. Kattints a **Deploy** gombra. A szerver a `PORT` környezeti változón, a `0.0.0.0`
   címen figyel, az Alpine Linux alapú image tartalmazza a buildet.
3. Az alkalmazás a deploy után a kapott címen érhető el, és a saját géped
   kikapcsolása után is fut, mert a felhőben működik.

### Környezeti változók (Settings → Environment variables)

| Név | Kötelező | Mit csinál |
| --- | --- | --- |
| `DATABASE_URL` | ajánlott | Supabase PostgreSQL kapcsolat (Session pooler). E nélkül a szerver helyi SQLite-ot használ, ami újratelepítéskor elveszik. |
| `SUPABASE_URL` | ajánlott | Supabase projekt URL, a médiafeltöltéshez. |
| `SUPABASE_SERVICE_ROLE_KEY` | ajánlott | Supabase service role kulcs, a Storage írásához. Soha ne tedd nyilvános kliensbe! |
| `SUPABASE_BUCKET` | nem | Tároló neve, alapérték: `hotiktok-media`. |
| `SESSION_SECRET` | ajánlott | Legalább 16 karakteres kulcs a munkamenet-tokenek aláírásához. Ha nincs megadva, a szerver generál és a `data/` mappába ment. |

> **Fontos:** az ingyenes hoszting csomag nem tartalmaz tartós lemezt, ezért a
> felhős adatbázis (`DATABASE_URL`) és a Supabase Storage beállítása szükséges ahhoz,
> hogy a fiókok, bejegyzések és feltöltött képek/videók újratelepítés után is megmaradjanak.

---

## 4. Supabase adatbázis létrehozása

1. Jelentkezz be a [supabase.com](https://supabase.com) oldalon, és hozz létre egy új projektet.
2. **Project Settings → Database → Connection string → Session pooler** – másold ki az URL-t.
3. Cseréld ki a jelszót a saját adatbázis-jelszavadra, majd add meg `DATABASE_URL` néven.
   Példa:
   ```
   postgresql://postgres.abcdefgh:JELSZO@aws-0-eu-central-1.pooler.supabase.com:5432/postgres
   ```
4. Indítsd újra az alkalmazást. A táblák automatikusan létrejönnek (users, posts, likes,
   follows, live_streams, live_messages, messages, notifications, reports,
   security_logs, settings, uploads). Külön SQL futtatás nem szükséges.
5. A felület a `/api/status` végponton megmutatja, hogy `postgres` vagy `local` adatbázist használ.

## 5. Supabase Storage (képek és videók)

1. A Supabase projektben: **Storage → New bucket**, név: `hotiktok-media`.
2. A bucket legyen **public** (a feltöltött média publikus URL-en jelenik meg),
   az írás pedig csak a szerver service role kulcsával történik.
3. **Project Settings → API**: másold ki a `Project URL`-t (`SUPABASE_URL`) és a
   `service_role` kulcsot (`SUPABASE_SERVICE_ROLE_KEY`).
4. Újraindítás után a `/api/status` válaszában a `storage` mező értéke `supabase`.

A feltöltés csak bejelentkezve működik, a fájltípus (JPG, PNG, WEBP, GIF, MP4, WEBM, MOV)
és a méret (kép 10 MB, videó 60 MB) a szerveren is ellenőrzésre kerül.

---

## 6. Tulajdonosi központ és kétlépcsős azonosítás

1. Jelentkezz be tulajdonos fiókkal, majd nyisd meg: `/admin`.
2. Az admin felület védett: először **kétlépcsős azonosítást** kell beállítani
   (Google Authenticator, Microsoft Authenticator, Authy vagy 1Password).
   - Beállítások → Kétlépcsős azonosítás → a QR-kód beolvasása → 6 jegyű kód megadása.
3. Ezután minden admin belépésnél 2 órára szóló megerősítés szükséges (`/api/auth/2fa/verify`).
4. A központban elérhető: statisztikák, felhasználók és jogosultságok (user / moderator /
   admin / owner), kitiltás, jelszó-visszaállítás, jelentések moderálása,
   biztonsági napló és karbantartási mód.

---

## 7. Ellenőrzés

```bash
npm run smoke
```

A teszt ideiglenes adatbázison indít egy szervert, és végigpróbálja a valódi folyamatokat:
regisztráció, bejelentkezés, médiafeltöltés, bejegyzés, kedvelés, követés, privát üzenet,
értesítés, keresés, élő adás indítása és lezárása, admin 2FA-kapu, karbantartási mód.

---

## 8. Hibaelhárítás

| Tünet | Megoldás |
| --- | --- |
| „A HÓTIKTOK kliens még nem lett buildelve” | Futtasd: `npm run build` |
| Az adatok elvesznek újratelepítés után | Állítsd be a `DATABASE_URL`-t (felhős PostgreSQL) |
| A feltöltött kép nem jelenik meg | Ellenőrizd a `SUPABASE_URL` és `SUPABASE_SERVICE_ROLE_KEY` értékeket, illetve hogy a bucket public |
| Az élő adás nem indul | Engedélyezd a kamerát és a mikrofont a böngészőben; HTTPS szükséges |
| 503 „karbantartás alatt” | Tulajdonos fiókkal kapcsold ki a karbantartási módot az `/admin` oldalon |
