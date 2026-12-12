import { Router } from 'express';
import multer from 'multer';
import { all, get, run } from '../db.js';
import { logSecurity, requireAuth } from '../auth.js';
import { mediaKind, storeMedia } from '../storage.js';
import { extractTags, nowIso, safeText, uid } from '../util.js';
import { pushNotification } from '../realtime.js';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 60 * 1024 * 1024, files: 1 },
});

const POST_SELECT = `SELECT p.id, p.kind, p.media_url, p.caption, p.views, p.created_at,
  u.id AS author_id, u.username, u.display_name, u.avatar_url,
  (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS like_count,
  (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id AND l.user_id = ?) AS liked_by_me
  FROM posts p JOIN users u ON u.id = p.user_id`;

function mapPost(row) {
  return {
    id: row.id,
    kind: row.kind,
    mediaUrl: row.media_url,
    caption: row.caption,
    views: Number(row.views || 0),
    createdAt: row.created_at,
    likeCount: Number(row.like_count || 0),
    likedByMe: Number(row.liked_by_me) === 1,
    author: {
      id: row.author_id,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar_url,
    },
  };
}

function mapUser(row) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    bio: row.bio || '',
    followers: Number(row.followers || 0),
    posts: Number(row.posts || 0),
    isFollowing: Number(row.is_following || 0) === 1,
  };
}

router.get('/feed', async (req, res) => {
  const me = req.user?.id || '';
  const tab = req.query.tab === 'following' ? 'following' : 'foryou';
  const limit = Math.min(Math.max(Number(req.query.limit) || 15, 1), 40);
  const offset = Math.max(Number(req.query.offset) || 0, 0);

  let sql = POST_SELECT;
  const params = [me];
  if (tab === 'following' && me) {
    sql += ' WHERE p.user_id IN (SELECT following_id FROM follows WHERE follower_id = ?) OR p.user_id = ?';
    params.push(me, me);
  }
  sql += ' ORDER BY p.created_at DESC LIMIT ? OFFSET ?';
  params.push(limit, offset);

  const rows = await all(sql, params);
  res.json({ posts: rows.map(mapPost), tab, hasMore: rows.length === limit });
});

router.get('/explore', async (req, res) => {
  const me = req.user?.id || '';
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const trending = await all(
    `${POST_SELECT} WHERE p.created_at >= ? ORDER BY like_count DESC, p.created_at DESC LIMIT 12`,
    [me, since]
  );
  const creators = await all(
    `SELECT u.id, u.username, u.display_name, u.avatar_url, u.bio,
      (SELECT COUNT(*) FROM follows f WHERE f.following_id = u.id) AS followers,
      (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id) AS posts,
      (SELECT COUNT(*) FROM follows f WHERE f.following_id = u.id AND f.follower_id = ?) AS is_following
     FROM users u
     WHERE u.banned = 0 AND u.id <> ?
     ORDER BY followers DESC, u.created_at DESC LIMIT 8`,
    [me, me]
  );

  const recentCaptions = await all('SELECT caption FROM posts ORDER BY created_at DESC LIMIT 200');
  const tagCounts = new Map();
  for (const row of recentCaptions) {
    for (const tag of extractTags(row.caption)) {
      tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
    }
  }
  const tags = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([tag, count]) => ({ tag, count }));

  res.json({ trending: trending.map(mapPost), creators: creators.map(mapUser), tags });
});

router.get('/search', async (req, res) => {
  const me = req.user?.id || '';
  const q = safeText(req.query.q, 60);
  if (q.length < 1) {
    res.json({ users: [], posts: [], tags: [] });
    return;
  }
  const like = `%${q.toLowerCase()}%`;
  const users = await all(
    `SELECT u.id, u.username, u.display_name, u.avatar_url, u.bio,
      (SELECT COUNT(*) FROM follows f WHERE f.following_id = u.id) AS followers,
      (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id) AS posts,
      (SELECT COUNT(*) FROM follows f WHERE f.following_id = u.id AND f.follower_id = ?) AS is_following
     FROM users u
     WHERE u.banned = 0 AND (lower(u.username) LIKE ? OR lower(u.display_name) LIKE ?)
     ORDER BY followers DESC LIMIT 12`,
    [me, like, like]
  );
  const posts = await all(
    `${POST_SELECT} WHERE lower(p.caption) LIKE ? ORDER BY p.created_at DESC LIMIT 20`,
    [me, like]
  );
  const tagSet = new Set();
  for (const row of posts) for (const tag of extractTags(row.caption)) tagSet.add(tag);
  for (const row of await all('SELECT caption FROM posts ORDER BY created_at DESC LIMIT 300')) {
    for (const tag of extractTags(row.caption)) if (tag.includes(q.toLowerCase())) tagSet.add(tag);
  }
  res.json({
    users: users.map(mapUser),
    posts: posts.map(mapPost),
    tags: [...tagSet].slice(0, 12),
  });
});

router.get('/tag/:tag', async (req, res) => {
  const me = req.user?.id || '';
  const tag = safeText(req.params.tag, 40).toLowerCase().replace(/^#/, '');
  const rows = await all(
    `${POST_SELECT} WHERE lower(p.caption) LIKE ? ORDER BY p.created_at DESC LIMIT 30`,
    [me, `%#${tag}%`]
  );
  res.json({ tag, posts: rows.map(mapPost) });
});

router.get('/posts/:id', async (req, res) => {
  const row = await get(`${POST_SELECT} WHERE p.id = ?`, [req.user?.id || '', req.params.id]);
  if (!row) {
    res.status(404).json({ error: 'A bejegyzés nem található.' });
    return;
  }
  res.json({ post: mapPost(row) });
});

router.post('/posts', requireAuth, async (req, res) => {
  const mediaUrl = safeText(req.body?.mediaUrl, 600);
  const caption = safeText(req.body?.caption, 300);
  const declared = req.body?.kind === 'video' ? 'video' : req.body?.kind === 'image' ? 'image' : '';
  if (!mediaUrl) {
    res.status(400).json({ error: 'Előbb tölts fel videót vagy képet.' });
    return;
  }
  const allowed =
    mediaUrl.startsWith('/uploads/') || /^https?:\/\//i.test(mediaUrl);
  if (!allowed) {
    res.status(400).json({ error: 'Érvénytelen média hivatkozás.' });
    return;
  }
  const kind =
    declared || (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(mediaUrl) ? 'video' : 'image');
  const id = uid();
  await run(
    'INSERT INTO posts (id, user_id, kind, media_url, caption, views, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, req.user.id, kind, mediaUrl, caption, 0, nowIso()]
  );
  const row = await get(`${POST_SELECT} WHERE p.id = ?`, [req.user.id, id]);
  res.status(201).json({ post: mapPost(row) });
});

router.delete('/posts/:id', requireAuth, async (req, res) => {
  const post = await get('SELECT id, user_id FROM posts WHERE id = ?', [req.params.id]);
  if (!post) {
    res.status(404).json({ error: 'A bejegyzés nem található.' });
    return;
  }
  const isStaff = ['owner', 'admin', 'moderator'].includes(req.user.role);
  if (post.user_id !== req.user.id && !isStaff) {
    res.status(403).json({ error: 'Nincs jogosultságod törölni ezt a bejegyzést.' });
    return;
  }
  await run('DELETE FROM likes WHERE post_id = ?', [post.id]);
  await run('DELETE FROM posts WHERE id = ?', [post.id]);
  await logSecurity({ userId: req.user.id, action: 'post_deleted', req, meta: { postId: post.id } });
  res.json({ ok: true });
});

router.post('/posts/:id/like', requireAuth, async (req, res) => {
  const post = await get('SELECT id, user_id FROM posts WHERE id = ?', [req.params.id]);
  if (!post) {
    res.status(404).json({ error: 'A bejegyzés nem található.' });
    return;
  }
  const existing = await get('SELECT user_id FROM likes WHERE user_id = ? AND post_id = ?', [
    req.user.id,
    post.id,
  ]);
  let liked;
  if (existing) {
    await run('DELETE FROM likes WHERE user_id = ? AND post_id = ?', [req.user.id, post.id]);
    liked = false;
  } else {
    await run('INSERT INTO likes (user_id, post_id, created_at) VALUES (?, ?, ?)', [
      req.user.id,
      post.id,
      nowIso(),
    ]);
    liked = true;
    await pushNotification({
      userId: post.user_id,
      type: 'like',
      actorId: req.user.id,
      entityId: post.id,
      text: `${req.user.displayName} kedvelte a bejegyzésedet.`,
    });
  }
  const count = await get('SELECT COUNT(*) AS total FROM likes WHERE post_id = ?', [post.id]);
  res.json({ liked, likeCount: Number(count?.total || 0) });
});

router.post('/posts/:id/view', async (req, res) => {
  const post = await get('SELECT id FROM posts WHERE id = ?', [req.params.id]);
  if (!post) {
    res.status(404).json({ error: 'A bejegyzés nem található.' });
    return;
  }
  await run('UPDATE posts SET views = views + 1 WHERE id = ?', [post.id]);
  res.json({ ok: true });
});

router.get('/users/:username', async (req, res) => {
  const username = String(req.params.username || '').toLowerCase();
  const row = await get('SELECT * FROM users WHERE username = ?', [username]);
  if (!row) {
    res.status(404).json({ error: 'A felhasználó nem található.' });
    return;
  }
  const followers = await get('SELECT COUNT(*) AS total FROM follows WHERE following_id = ?', [row.id]);
  const following = await get('SELECT COUNT(*) AS total FROM follows WHERE follower_id = ?', [row.id]);
  const posts = await get('SELECT COUNT(*) AS total FROM posts WHERE user_id = ?', [row.id]);
  const likes = await get(
    'SELECT COUNT(*) AS total FROM likes l JOIN posts p ON p.id = l.post_id WHERE p.user_id = ?',
    [row.id]
  );
  const isFollowing = req.user
    ? await get('SELECT follower_id FROM follows WHERE follower_id = ? AND following_id = ?', [
        req.user.id,
        row.id,
      ])
    : null;
  res.json({
    user: {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      bio: row.bio || '',
      avatarUrl: row.avatar_url,
      role: row.role,
      banned: Number(row.banned) === 1,
      createdAt: row.created_at,
      isMe: req.user?.id === row.id,
      isFollowing: Boolean(isFollowing),
      stats: {
        followers: Number(followers?.total || 0),
        following: Number(following?.total || 0),
        posts: Number(posts?.total || 0),
        likes: Number(likes?.total || 0),
      },
    },
  });
});

router.get('/users/:username/posts', async (req, res) => {
  const me = req.user?.id || '';
  const row = await get('SELECT id FROM users WHERE username = ?', [
    String(req.params.username || '').toLowerCase(),
  ]);
  if (!row) {
    res.status(404).json({ error: 'A felhasználó nem található.' });
    return;
  }
  const posts = await all(`${POST_SELECT} WHERE p.user_id = ? ORDER BY p.created_at DESC LIMIT 40`, [
    me,
    row.id,
  ]);
  res.json({ posts: posts.map(mapPost) });
});

router.get('/users/:username/followers', async (req, res) => {
  const me = req.user?.id || '';
  const row = await get('SELECT id FROM users WHERE username = ?', [
    String(req.params.username || '').toLowerCase(),
  ]);
  if (!row) {
    res.status(404).json({ error: 'A felhasználó nem található.' });
    return;
  }
  const rows = await all(
    `SELECT u.id, u.username, u.display_name, u.avatar_url, u.bio,
      (SELECT COUNT(*) FROM follows f2 WHERE f2.following_id = u.id) AS followers,
      (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id) AS posts,
      (SELECT COUNT(*) FROM follows f3 WHERE f3.following_id = u.id AND f3.follower_id = ?) AS is_following
     FROM follows f JOIN users u ON u.id = f.follower_id
     WHERE f.following_id = ? ORDER BY f.created_at DESC LIMIT 100`,
    [me, row.id]
  );
  res.json({ users: rows.map(mapUser) });
});

router.get('/users/:username/following', async (req, res) => {
  const me = req.user?.id || '';
  const row = await get('SELECT id FROM users WHERE username = ?', [
    String(req.params.username || '').toLowerCase(),
  ]);
  if (!row) {
    res.status(404).json({ error: 'A felhasználó nem található.' });
    return;
  }
  const rows = await all(
    `SELECT u.id, u.username, u.display_name, u.avatar_url, u.bio,
      (SELECT COUNT(*) FROM follows f2 WHERE f2.following_id = u.id) AS followers,
      (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id) AS posts,
      (SELECT COUNT(*) FROM follows f3 WHERE f3.following_id = u.id AND f3.follower_id = ?) AS is_following
     FROM follows f JOIN users u ON u.id = f.following_id
     WHERE f.follower_id = ? ORDER BY f.created_at DESC LIMIT 100`,
    [me, row.id]
  );
  res.json({ users: rows.map(mapUser) });
});

router.post('/users/:id/follow', requireAuth, async (req, res) => {
  const targetId = String(req.params.id || '');
  if (targetId === req.user.id) {
    res.status(400).json({ error: 'Saját magadat nem követheted.' });
    return;
  }
  const target = await get('SELECT id FROM users WHERE id = ? AND banned = 0', [targetId]);
  if (!target) {
    res.status(404).json({ error: 'A felhasználó nem található.' });
    return;
  }
  const existing = await get('SELECT follower_id FROM follows WHERE follower_id = ? AND following_id = ?', [
    req.user.id,
    targetId,
  ]);
  if (!existing) {
    await run('INSERT INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)', [
      req.user.id,
      targetId,
      nowIso(),
    ]);
    await pushNotification({
      userId: targetId,
      type: 'follow',
      actorId: req.user.id,
      entityId: req.user.id,
      text: `${req.user.displayName} követni kezdett.`,
    });
  }
  const count = await get('SELECT COUNT(*) AS total FROM follows WHERE following_id = ?', [targetId]);
  res.json({ following: true, followers: Number(count?.total || 0) });
});

router.delete('/users/:id/follow', requireAuth, async (req, res) => {
  const targetId = String(req.params.id || '');
  await run('DELETE FROM follows WHERE follower_id = ? AND following_id = ?', [req.user.id, targetId]);
  const count = await get('SELECT COUNT(*) AS total FROM follows WHERE following_id = ?', [targetId]);
  res.json({ following: false, followers: Number(count?.total || 0) });
});

router.patch('/me', requireAuth, async (req, res) => {
  const displayName = req.body?.displayName !== undefined ? safeText(req.body.displayName, 40) : null;
  const bio = req.body?.bio !== undefined ? safeText(req.body.bio, 200) : null;
  const avatarUrl = req.body?.avatarUrl !== undefined ? safeText(req.body.avatarUrl, 600) : null;

  if (displayName !== null) {
    if (displayName.length < 2) {
      res.status(400).json({ error: 'A megjelenített név legalább 2 karakter legyen.' });
      return;
    }
    await run('UPDATE users SET display_name = ? WHERE id = ?', [displayName, req.user.id]);
  }
  if (bio !== null) {
    await run('UPDATE users SET bio = ? WHERE id = ?', [bio, req.user.id]);
  }
  if (avatarUrl !== null) {
    if (avatarUrl && !avatarUrl.startsWith('/uploads/') && !/^https?:\/\//i.test(avatarUrl)) {
      res.status(400).json({ error: 'Érvénytelen profilkép hivatkozás.' });
      return;
    }
    await run('UPDATE users SET avatar_url = ? WHERE id = ?', [avatarUrl || null, req.user.id]);
  }
  const row = await get('SELECT * FROM users WHERE id = ?', [req.user.id]);
  res.json({
    user: {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      bio: row.bio,
      avatarUrl: row.avatar_url,
      role: row.role,
    },
  });
});

router.post('/upload', requireAuth, (req, res, next) => {
  upload.single('file')(req, res, (error) => {
    if (error) {
      res.status(400).json({
        error:
          error.code === 'LIMIT_FILE_SIZE'
            ? 'A fájl túl nagy (max. 60 MB).'
            : 'A feltöltés nem sikerült.',
      });
      return;
    }
    next();
  });
}, async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'Nem érkezett fájl.' });
    return;
  }
  const kind = mediaKind(req.file.mimetype);
  if (!kind) {
    res.status(400).json({ error: 'Csak JPG, PNG, WEBP, GIF, MP4, WEBM vagy MOV fájl tölthető fel.' });
    return;
  }
  const limit = kind === 'image' ? 10 * 1024 * 1024 : 60 * 1024 * 1024;
  if (req.file.size > limit) {
    res.status(413).json({ error: kind === 'image' ? 'A kép max. 10 MB lehet.' : 'A videó max. 60 MB lehet.' });
    return;
  }
  const stored = await storeMedia({
    buffer: req.file.buffer,
    mime: req.file.mimetype,
    ownerId: req.user.id,
    prefix: kind === 'image' ? 'images' : 'videos',
  });
  const id = uid();
  await run(
    'INSERT INTO uploads (id, owner_id, url, mime, size, backend, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, req.user.id, stored.url, req.file.mimetype, req.file.size, stored.backend, nowIso()]
  );
  res.status(201).json({ url: stored.url, kind, backend: stored.backend, size: req.file.size });
});

router.post('/reports', requireAuth, async (req, res) => {
  const targetType = String(req.body?.targetType || '');
  const targetId = safeText(req.body?.targetId, 80);
  const reason = safeText(req.body?.reason, 400);
  if (!['user', 'post', 'stream', 'message'].includes(targetType) || !targetId || reason.length < 3) {
    res.status(400).json({ error: 'Add meg az indoklást (legalább 3 karakter).' });
    return;
  }
  await run(
    'INSERT INTO reports (id, reporter_id, target_type, target_id, reason, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [uid(), req.user.id, targetType, targetId, reason, 'open', nowIso()]
  );
  await logSecurity({ userId: req.user.id, action: 'report_created', req, meta: { targetType, targetId } });
  res.status(201).json({ ok: true, message: 'Köszönjük! A moderátorok hamarosan megvizsgálják.' });
});

export default router;
