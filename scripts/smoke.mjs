/**
 * HÓTIKTOK funkcionális végpont-teszt.
 * Ideiglenes adatbázison indít egy valódi szervert, majd végigjátssza a felhasználói
 * folyamatokat (regisztráció, feltöltés, bejegyzés, kedvelés, követés, üzenet,
 * értesítés, keresés, élő adás, admin 2FA, moderálás, karbantartási mód).
 *
 * Futtatás: npm run smoke
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpCode } from '../server/totp.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.dirname(__dirname);
const PORT = Number(process.env.SMOKE_PORT || 3477);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hotiktok-smoke-'));

let passed = 0;
const failures = [];

function ok(name) {
  passed += 1;
  console.log(`  ✓ ${name}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function step(name, fn) {
  try {
    await fn();
    ok(name);
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
    console.log(`  ✗ ${name} → ${error.message}`);
  }
}

class Client {
  constructor(label) {
    this.label = label;
    this.cookies = new Map();
  }

  storeCookies(response) {
    const raw = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
    for (const line of raw) {
      const [pair] = line.split(';');
      const index = pair.indexOf('=');
      if (index > 0) this.cookies.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
    }
  }

  async request(method, route, body, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (this.cookies.size) {
      headers.cookie = [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    }
    let payload;
    if (body instanceof FormData) {
      payload = body;
    } else if (body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const response = await fetch(`${BASE}${route}`, { method, headers, body: payload });
    this.storeCookies(response);
    const text = await response.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: response.status, json, text, headers: response.headers };
  }

  get(route) {
    return this.request('GET', route);
  }

  post(route, body) {
    return this.request('POST', route, body);
  }

  patch(route, body) {
    return this.request('PATCH', route, body);
  }
}

async function waitForServer(timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE}/api/status`);
      if (response.ok) return await response.json();
    } catch {
      /* még nem figyel */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('A szerver nem indult el a megadott időn belül.');
}

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64'
);

const server = spawn(process.execPath, [path.join(rootDir, 'server', 'index.js')], {
  cwd: rootDir,
  env: {
    ...process.env,
    PORT: String(PORT),
    DATA_DIR: dataDir,
    SESSION_SECRET: 'hotiktok-smoke-session-secret-0123456789',
    DATABASE_URL: '',
    SUPABASE_URL: '',
    SUPABASE_SERVICE_ROLE_KEY: '',
    NODE_ENV: 'production',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let serverLog = '';
server.stdout.on('data', (chunk) => {
  serverLog += chunk.toString();
});
server.stderr.on('data', (chunk) => {
  serverLog += chunk.toString();
});

function shutdown() {
  try {
    server.kill('SIGTERM');
  } catch {
    /* ignore */
  }
  try {
    fs.rmSync(dataDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

process.on('exit', shutdown);
process.on('SIGINT', () => {
  shutdown();
  process.exit(130);
});

try {
  const status = await waitForServer();
  console.log(`\nHÓTIKTOK végpont-teszt – ${BASE}\n`);

  const owner = new Client('owner');
  const fan = new Client('fan');
  const ownerAccount = {
    email: 'tulajdonos@hotiktok.hu',
    username: 'havi_tulaj',
    displayName: 'Havi Tulajdonos',
    password: 'HavasJelszo123',
  };

  let ownerId = null;
  let postId = null;
  let streamId = null;
  let fanId = null;
  let totpSecret = null;

  await step('Az alkalmazás neve és állapota HÓTIKTOK', async () => {
    assert(status.name === 'HÓTIKTOK', `várt név HÓTIKTOK, kapott: ${status.name}`);
    assert(status.maintenance === false, 'a karbantartási mód alapból ki van kapcsolva');
    assert(['local', 'postgres'].includes(status.database), 'az adatbázis motor ismert');
  });

  await step('Regisztráció – az első fiók tulajdonos lesz', async () => {
    const res = await owner.post('/api/auth/register', ownerAccount);
    assert(res.status === 201, `várt 201, kapott ${res.status} (${res.text.slice(0, 120)})`);
    assert(res.json.user.username === ownerAccount.username, 'a felhasználónév visszajön');
    assert(res.json.user.role === 'owner', `az első fiók tulajdonos, kapott: ${res.json.user.role}`);
    assert(!('password_hash' in res.json.user), 'a jelszó-hash nem szivárog ki');
    ownerId = res.json.user.id;
  });

  await step('Munkamenet – /api/auth/me bejelentkezett felhasználót ad', async () => {
    const res = await owner.get('/api/auth/me');
    assert(res.status === 200, `várt 200, kapott ${res.status}`);
    assert(res.json.user?.username === ownerAccount.username, 'a munkamenet a tulajdonoshoz tartozik');
  });

  await step('Hibás jelszóval a bejelentkezés elutasított', async () => {
    const res = await fan.post('/api/auth/login', {
      email: ownerAccount.email,
      password: 'rossz-jelszo-123',
    });
    assert(res.status === 401, `várt 401, kapott ${res.status}`);
  });

  await step('Média feltöltés bejelentkezve', async () => {
    const form = new FormData();
    form.append('file', new Blob([PNG_1X1], { type: 'image/png' }), 'ho.png');
    const res = await owner.request('POST', '/api/upload', form);
    assert(res.status === 201, `várt 201, kapott ${res.status} (${res.text.slice(0, 140)})`);
    assert(res.json.url, 'a feltöltés URL-t ad vissza');
    assert(res.json.kind === 'image', 'a kép típusa felismerve');
    globalThis.__mediaUrl = res.json.url;
  });

  await step('Feltöltés bejelentkezés nélkül elutasított', async () => {
    const form = new FormData();
    form.append('file', new Blob([PNG_1X1], { type: 'image/png' }), 'ho.png');
    const res = await fan.request('POST', '/api/upload', form);
    assert(res.status === 401, `várt 401, kapott ${res.status}`);
  });

  await step('Bejegyzés létrehozása és a hírfolyamban való megjelenése', async () => {
    const created = await owner.post('/api/posts', {
      mediaUrl: globalThis.__mediaUrl,
      kind: 'image',
      caption: '#havas első HÓTIKTOK bejegyzés',
    });
    assert(created.status === 201, `várt 201, kapott ${created.status} (${created.text.slice(0, 140)})`);
    postId = created.json.post.id;
    const feed = await owner.get('/api/feed?tab=foryou');
    assert(feed.status === 200, `várt 200, kapott ${feed.status}`);
    assert(feed.json.posts.some((post) => post.id === postId), 'a bejegyzés benne van a hírfolyamban');
  });

  await step('Kedvelés és visszavonás valódi számlálóval', async () => {
    const like = await owner.post(`/api/posts/${postId}/like`);
    assert(like.status === 200 && like.json.liked === true, 'a kedvelés bekapcsolt');
    assert(like.json.likeCount === 1, `a kedvelésszám 1, kapott: ${like.json.likeCount}`);
    const unlike = await owner.post(`/api/posts/${postId}/like`);
    assert(unlike.json.liked === false && unlike.json.likeCount === 0, 'a kedvelés visszavonható');
    await owner.post(`/api/posts/${postId}/like`);
  });

  await step('Második felhasználó regisztrációja és követése', async () => {
    const res = await fan.post('/api/auth/register', {
      email: 'nezo@hotiktok.hu',
      username: 'havas_nezo',
      displayName: 'Havas Néző',
      password: 'NezoJelszo123',
    });
    assert(res.status === 201, `várt 201, kapott ${res.status} (${res.text.slice(0, 140)})`);
    assert(res.json.user.role === 'user', 'a második fiók normál felhasználó');
    fanId = res.json.user.id;
    const follow = await fan.post(`/api/users/${ownerId}/follow`, {});
    assert(follow.status === 200, `várt 200, kapott ${follow.status}`);
    const profile = await fan.get(`/api/users/${ownerAccount.username}`);
    assert(profile.status === 200, `a profil elérhető, kapott ${profile.status}`);
    const followers = await fan.get(`/api/users/${ownerAccount.username}/followers`);
    assert(
      followers.json.users.some((person) => person.username === 'havas_nezo'),
      'a követő listában megjelenik a néző'
    );
  });

  await step('Privát üzenet és értesítés a címzettnek', async () => {
    const sent = await fan.post('/api/messages', {
      toId: ownerId,
      body: 'Szia! Tetszik a havas adásod ❄',
    });
    assert(sent.status === 201, `várt 201, kapott ${sent.status} (${sent.text.slice(0, 140)})`);
    const notifications = await owner.get('/api/notifications');
    assert(notifications.status === 200, 'az értesítések elérhetők');
    assert(notifications.json.unread >= 1, 'van olvasatlan értesítés');
    assert(
      notifications.json.notifications.some((item) => item.type === 'message'),
      'az üzenetről értesítés készült'
    );
    const conversations = await owner.get('/api/messages/conversations');
    assert(conversations.status === 200, `a beszélgetéslista elérhető, kapott ${conversations.status}`);
    assert(
      conversations.json.conversations.some((item) => item.peer?.id === fanId),
      'a beszélgetés megjelenik a címzett listájában'
    );
    const thread = await owner.get(`/api/messages/${fanId}`);
    assert(thread.status === 200, `a beszélgetés üzenetei elérhetők, kapott ${thread.status}`);
    assert(
      thread.json.messages.some((item) => item.body.includes('havas adásod')),
      'az elküldött üzenet visszaolvasható'
    );
  });

  await step('Keresés és felfedező oldal', async () => {
    const search = await fan.get('/api/search?q=havas');
    assert(search.status === 200, `várt 200, kapott ${search.status}`);
    assert(Array.isArray(search.json.posts), 'a keresés bejegyzés-listát ad');
    const explore = await fan.get('/api/explore');
    assert(explore.status === 200, `várt 200, kapott ${explore.status}`);
    assert(Array.isArray(explore.json.trending), 'a felfedező trendeket ad');
  });

  await step('Élő adás indítása, listázása és lezárása', async () => {
    const start = await owner.post('/api/live/start', { title: 'Havas esti adás' });
    assert(start.status === 201 || start.status === 200, `várt 200/201, kapott ${start.status} (${start.text.slice(0, 140)})`);
    streamId = start.json.stream.id;
    const list = await fan.get('/api/live');
    assert(list.json.streams.some((stream) => stream.id === streamId), 'az adás látszik a nézőknek');
    const end = await owner.post(`/api/live/${streamId}/end`, {});
    assert(end.status === 200, `a lezárás sikerült, kapott ${end.status}`);
    const after = await fan.get('/api/live');
    assert(!after.json.streams.some((stream) => stream.id === streamId), 'a lezárt adás lekerül a listáról');
  });

  await step('HTTP polling csatorna: jelenlét, chat, signal, inbox', async () => {
    const start = await owner.post('/api/live/start', { title: 'Polling adás' });
    assert(start.status === 201 || start.status === 200, `az adás elindult, kapott ${start.status}`);
    const pollStreamId = start.json.stream.id;
    const joinHost = await owner.post(`/api/live/${pollStreamId}/join`, {});
    assert(joinHost.json.role === 'host', 'a közvetítő host szerepet kap');
    const joinFan = await fan.post(`/api/live/${pollStreamId}/join`, {});
    assert(joinFan.json.role === 'viewer', 'a néző csak néző lehet, kamerát nem kap');
    const chat = await fan.post(`/api/live/${pollStreamId}/chat`, { body: 'Szia a hóból!' });
    assert(chat.status === 201, `a chat üzenet elmentve, kapott ${chat.status}`);
    const sinceAll = encodeURIComponent(new Date(Date.now() - 120000).toISOString());
    const polled = await owner.get(`/api/live/${pollStreamId}/poll?since=${sinceAll}&seq=0`);
    assert(
      polled.json.chat.some((message) => message.body === 'Szia a hóból!'),
      'a közvetítő pollinggal megkapja a nézői chat üzenetet'
    );
    assert(
      polled.json.events.some((event) => event.type === 'stream:viewer-joined'),
      'a közvetítő értesül az új nézőről'
    );
    assert(polled.json.viewers >= 1, `a nézők száma valós, kapott ${polled.json.viewers}`);
    const signal = await fan.post(`/api/live/${pollStreamId}/signal`, {
      to: ownerId,
      payload: { type: 'offer', sdp: 'teszt-ajánlat' },
    });
    assert(signal.status === 200, `a WebRTC signal elküldhető, kapott ${signal.status}`);
    const hostPoll = await owner.get(`/api/live/${pollStreamId}/poll?since=&seq=0`);
    assert(
      hostPoll.json.events.some((event) => event.type === 'signal' && event.payload?.sdp === 'teszt-ajánlat'),
      'a WebRTC signal megérkezik a közvetítőhöz'
    );
    const dm = await fan.post('/api/messages', { toId: ownerId, body: 'Polling privát üzenet' });
    assert(dm.status === 201, `a privát üzenet HTTP-n is elmenthető, kapott ${dm.status}`);
    const inbox = await owner.get(`/api/realtime/inbox?since=${sinceAll}`);
    assert(
      inbox.json.messages.some((message) => message.body === 'Polling privát üzenet'),
      'az inbox szállítja az új privát üzenetet'
    );
    assert(inbox.json.notifications.length > 0, 'az inbox értesítést is szállít');
    const leave = await fan.post(`/api/live/${pollStreamId}/leave`, {});
    assert(leave.status === 200, 'a néző ki tud lépni a szobából');
    const end = await owner.post(`/api/live/${pollStreamId}/end`, {});
    assert(end.status === 200, 'a polling adás lezárható');
  });

  await step('Admin felület normál felhasználónak tiltott', async () => {
    const res = await fan.get('/api/admin/overview');
    assert(res.status === 403, `várt 403, kapott ${res.status}`);
  });

  await step('Admin felület 2FA nélkül nem használható', async () => {
    const res = await owner.get('/api/admin/overview');
    assert(res.status === 403, `várt 403, kapott ${res.status}`);
    assert(res.json.code === '2fa_setup_required', `várt 2fa_setup_required, kapott: ${res.json.code}`);
  });

  await step('Kétlépcsős azonosítás beállítása és megerősítése', async () => {
    const setup = await owner.post('/api/auth/2fa/setup', {});
    assert(setup.status === 200, `várt 200, kapott ${setup.status} (${setup.text.slice(0, 140)})`);
    totpSecret = setup.json.secret;
    assert(totpSecret && setup.json.qr?.startsWith('data:image/png'), 'a beállítás titkot és QR-kódot ad');
    const code = totpCode(totpSecret);
    const enable = await owner.post('/api/auth/2fa/enable', { code });
    assert(enable.status === 200, `várt 200, kapott ${enable.status} (${enable.text.slice(0, 140)})`);
    const overview = await owner.get('/api/admin/overview');
    assert(overview.status === 200, `az admin áttekintés elérhető, kapott ${overview.status}`);
    assert(Number(overview.json.totals.users) >= 2, 'a statisztika valós felhasználószámot ad');
  });

  await step('Jelentés beérkezik és moderálható', async () => {
    const report = await fan.post('/api/reports', {
      targetType: 'post',
      targetId: postId,
      reason: 'Teszt jelentés a moderáláshoz',
    });
    assert(report.status === 201, `várt 201, kapott ${report.status} (${report.text.slice(0, 140)})`);
    const list = await owner.get('/api/admin/reports');
    const found = list.json.reports.find((item) => item.targetId === postId);
    assert(found, 'a jelentés megjelenik az admin listában');
    const resolved = await owner.patch(`/api/admin/reports/${found.id}`, { status: 'resolved' });
    assert(resolved.status === 200, `a moderálás sikerült, kapott ${resolved.status}`);
  });

  await step('Karbantartási mód blokkolja a nézőket, a tulajdonost nem', async () => {
    const enable = await owner.post('/api/admin/maintenance', {
      enabled: true,
      message: 'Havas karbantartás folyamatban.',
    });
    assert(enable.status === 200, `várt 200, kapott ${enable.status}`);
    const blocked = await fan.get('/api/feed');
    assert(blocked.status === 503, `várt 503, kapott ${blocked.status}`);
    assert(blocked.json.code === 'maintenance', 'a válasz karbantartási kódot ad');
    const ownerFeed = await owner.get('/api/feed');
    assert(ownerFeed.status === 200, 'a tulajdonos továbbra is eléri az API-t');
    const disable = await owner.post('/api/admin/maintenance', { enabled: false });
    assert(disable.status === 200, 'a karbantartás kikapcsolható');
    const restored = await fan.get('/api/feed');
    assert(restored.status === 200, 'a nézők újra elérik a felületet');
  });

  await step('Kijelentkezés érvényteleníti a munkamenetet', async () => {
    const logout = await owner.post('/api/auth/logout', {});
    assert(logout.status === 200, `várt 200, kapott ${logout.status}`);
    const me = await owner.get('/api/auth/me');
    assert(me.json.user === null, 'a kijelentkezés után nincs felhasználó');
  });
} catch (error) {
  failures.push(`Előkészítés: ${error.message}`);
} finally {
  const total = passed + failures.length;
  console.log(`\nEredmény: ${passed}/${total} sikeres lépés`);
  if (failures.length) {
    console.log('\nSikertelen lépések:');
    for (const failure of failures) console.log(` - ${failure}`);
    if (serverLog.trim()) {
      console.log('\nSzervernapló (utolsó 1500 karakter):');
      console.log(serverLog.slice(-1500));
    }
  }
  shutdown();
  process.exit(failures.length ? 1 : 0);
}
