# HÓTIKTOK – használati útmutató ❄️

Ez az útmutató a kész alkalmazás használatát mutatja be. A telepítéshez lásd:
[`TELEPITES.md`](./TELEPITES.md).

Élő alkalmazás: a projekt AppJet hoszting URL-je (Settings → Deployment).

---

## 1. Első lépések

1. Nyisd meg az alkalmazást, majd válaszd a **Regisztráció** lehetőséget.
2. Adj meg felhasználónevet, e-mail-címet és legalább 8 karakteres jelszót.
3. **Az első regisztrált fiók automatikusan tulajdonos (owner) lesz** – ez a fiók
   éri el a tulajdonosi központot.
4. A regisztráció után a hírfolyamra (Kezdőlap) kerülsz.

A munkamenet httpOnly sütiben él, a jelszót a szerver scrypt-tel tárolja.

---

## 2. Hírfolyam és bejegyzések

- **＋ Új bejegyzés** (jobb alsó gomb / oldalsáv): szöveg, kép vagy videó feltöltése.
- A **Neked** fül a követett felhasználók bejegyzéseit, a **Követettek** fül a
  legfrissebb tartalmakat mutatja.
- Kedvelés a szív ikonnal; a számláló valós adatból jön.
- A bejegyzésre kattintva megnyílik a részletes nézet a hozzászólásokkal.

---

## 3. Felfedezés, keresés

- **Felfedező**: ajánlott bejegyzések, népszerű alkotók és élő adások.
- **Keresés**: felhasználónévre, bejegyzésszövegre és hashtagra is keres.
- A találatokból közvetlenül profilra vagy bejegyzésre lehet lépni.

---

## 4. Profil, követés

- A profiloldalon látszik a profilkép, a bemutatkozás, a követők és a követettek száma.
- **Követés** gombbal iratkozhatsz fel egy alkotóra; a követő listája valós.
- **Beállítások**: profilnév, bemutatkozás, profilkép cseréje, jelszóváltás.

---

## 5. LIVE élő adás

**Közvetítőként**

1. Nyisd meg a **LIVE** oldalt, majd válaszd az **🔴 Adás indítása** lehetőséget.
2. A böngésző engedélykérésekor engedélyezd a **kamerát és a mikrofont**.
3. Az adás alatt a saját képedet látod, a nézők chatje mellett megjelenik a nézőszám.
4. Az **Adás befejezése** gombbal zárod le a közvetítést.

**Nézőként**

- A néző **csak megtekintheti** az adást: a kamerája és a mikrofonja nem kapcsol be.
- Az **Élő chat** mezőben írhat az adásba; az üzenetek azonnal megjelennek.
- Kedvelés a ❤ gombbal lehetséges.

> Ha a böngésző nem engedélyezi a kamerát, az adás nem indul el, de a szoba és a chat
> továbbra is használható. Ilyenkor a „Kamera újrapróbálása” gomb jelenik meg.

---

## 6. Privát üzenetek és értesítések

- **Üzenetek**: beszélgetéslista, új beszélgetés indítása profilból.
- A címzett valós időben kapja az üzenetet; olvasatlanság jelzéssel.
- **Értesítések**: kedvelés, követés, hozzászólás, privát üzenet, moderálási döntés.
- A harang ikon a fejlécben mutatja az olvasatlan értesítések számát.

---

## 7. Tulajdonosi központ

Elérés: **/admin** (csak tulajdonos/admin szereppel).

1. Első belépéskor a rendszer **kétlépcsős azonosítás** beállítását kéri.
2. Olvasd be a QR-kódot egy hitelesítő alkalmazással (Google Authenticator, Authy, 1Password).
3. Add meg a 6 jegyű kódot – ezután nyílik meg a központ.

A központ részei:

- **Áttekintés**: felhasználók, bejegyzések, élő adások, jelentések száma, rendszerállapot.
- **Felhasználók**: keresés, szerep módosítása, letiltás/feloldás, jelszó-visszaállítás.
- **Jelentések**: beérkezett bejelentések áttekintése, elutasítás vagy eltávolítás.
- **Biztonsági napló**: bejelentkezések, adminisztrátori műveletek, elutasított kísérletek.
- **Karbantartási mód**: bekapcsolva a látogatók karbantartási oldalt kapnak, a
  személyzet tovább dolgozhat.

> A kétlépcsős azonosítás nélkül a központ adatvégpontjai nem hívhatók.

---

## 8. HÓCOIN és HÓBOLT

Mindkét felület elérhető (menüből), de a gazdasági funkciók **nem** készültek el.
Minden kapcsolódó gomb **FEJLESZTÉS ALATT** jelölést visel, és le van tiltva –
a felület nem szimulál valótlan egyenleget vagy tranzakciót.

---

## 9. Telepítés telefonra

1. Nyisd meg a **Letöltés** oldalt (vagy a főoldal lábát).
2. Android/Chrome: **⬇ Telepítés most**, majd „Telepítés”.
3. iPhone/Safari: **Megosztás → Főképernyőhöz adás**.
4. Asztali Chrome/Edge: a címsor telepítés ikonja vagy a **Telepítés most** gomb.

A telepített app saját ikonnal, teljes képernyőn indul.

---

## 10. Viselkedés hálózati hiba esetén

- A valós idejű csatorna elsődlegesen WebSocket; ha a környezet proxyja nem engedi,
  az alkalmazás automatikusan rövid HTTP-kérésekre vált (chat, nézők, WebRTC jelzés).
- Átmeneti hálózati hiba esetén a kliens újracsatlakozik; a chat előzménye megmarad.

---

## 11. Jogosultságok

| Szerep | Jogosultság |
| --- | --- |
| user | saját tartalom, chat, üzenetek |
| moderator | jelentések kezelése, tartalom eltávolítása |
| admin | felhasználók, szerepek, naplók, karbantartás |
| owner | minden admin jog + szereposztás |

Az admin végpontok minden kérésnél ellenőrzik a szerepet és a 2FA állapotát.
