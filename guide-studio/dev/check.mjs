import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStarterDocument, createTextLayer } from '../web/assets/document.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const BASE = 'http://127.0.0.1:4281';
const cookies = { owner: '', editor: '' };
const inviteCode = (await fs.readFile('/tmp/guide-invite-code.txt', 'utf8').catch(() => 'local-demo-invite')).trim();

async function call(path, { method = 'GET', body, user, headers = {}, redirect = 'manual' } = {}) {
  const response = await fetch(`${BASE}/functions/v1/app${path}`, {
    method,
    redirect,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(user && cookies[user] ? { cookie: cookies[user] } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = response.headers.getSetCookie?.()[0] || response.headers.get('set-cookie') || '';
  if (user && setCookie) cookies[user] = setCookie.split(';', 1)[0];
  return response;
}

async function json(response, expected = 200) {
  assert.equal(response.status, expected, `expected ${expected}, got ${response.status}: ${await response.clone().text()}`);
  return response.json();
}

async function setUser(user) {
  const password = user === 'owner' ? 'local-owner-password' : 'local-editor-password';
  const session = await json(await call('/api/auth/login', {
    method: 'POST', user,
    body: { username: user, password, inviteCode },
  }));
  assert.ok(cookies[user]);
  return session;
}

await setUser('owner');
await setUser('editor');

const anonymousSession = await json(await call('/api/session'));
assert.equal(anonymousSession.user, null);

const ownerSession = await json(await call('/api/session', { user: 'owner' }));
assert.equal(ownerSession.role, 'owner');
const editorSession = await json(await call('/api/session', { user: 'editor' }));
assert.equal(editorSession.role, 'editor');

const newbie = `newbie-${crypto.randomUUID().slice(0, 8)}`;
const registered = await json(await call('/api/auth/register', {
  method: 'POST', user: 'newbie',
  body: { username: newbie, password: 'newbie-password', inviteCode },
}), 201);
assert.equal(registered.role, 'editor');
assert.equal(registered.user.id, newbie);

const chinese = `米川${crypto.randomUUID().slice(0, 4)}`;
const registeredChinese = await json(await call('/api/auth/register', {
  method: 'POST', user: 'chinese',
  body: { username: chinese, password: 'chinese-password', inviteCode },
}), 201);
assert.equal(registeredChinese.role, 'editor');
assert.equal(registeredChinese.user.id, chinese);
const chineseSession = await json(await call('/api/session', { user: 'chinese' }));
assert.equal(chineseSession.user.id, chinese);
const promoted = await json(await call(`/api/admin/admins/${encodeURIComponent(chinese)}`, {
  method: 'POST', user: 'owner', body: { displayName: '米川', role: 'reviewer' },
}));
assert.equal(promoted.admin.role, 'reviewer');

const id = crypto.randomUUID();
const slug = `api-check-${id.slice(0, 8)}`;
const initial = createStarterDocument({ title: 'API 回归测试（非正式）', subtitle: '本地验证' });
const created = await json(await call('/api/admin/guides', {
  method: 'POST',
  user: 'editor',
  headers: { 'idempotency-key': crypto.randomUUID() },
  body: { title: 'API 回归测试（非正式）', description: '验证草稿、冲突、审核、发布与上传。', slug, document: initial },
}), 201);
assert.equal(created.guide.version, 1);
assert.equal(created.guide.status, 'draft');
const guideId = created.guide.id;
assert.equal(guideId.length, 36);

const edited = structuredClone(initial);
edited.layers.push(createTextLayer('审核发布链路验证', { x: 180, y: 1080, w: 900, h: 90, fontSize: 42, color: '#3157d5', name: '验证文字' }));
const saved = await json(await call(`/api/admin/guides/${guideId}`, {
  method: 'PUT', user: 'editor',
  body: { title: created.guide.title, description: created.guide.description, slug, document: edited, baseVersion: 1 },
}));
assert.equal(saved.guide.version, 2);

const conflict = await call(`/api/admin/guides/${guideId}`, {
  method: 'PUT', user: 'owner',
  body: { title: '不应覆盖', description: '', slug, document: initial, baseVersion: 1 },
});
assert.equal(conflict.status, 409);
assert.equal((await conflict.json()).error, 'write_conflict');

const forbiddenPublish = await call(`/api/admin/guides/${guideId}/publish`, {
  method: 'POST', user: 'editor', body: { baseVersion: 2 },
});
assert.equal(forbiddenPublish.status, 403);
assert.equal((await forbiddenPublish.json()).error, 'reviewer_required');

const submitted = await json(await call(`/api/admin/guides/${guideId}/submit`, {
  method: 'POST', user: 'editor', body: { baseVersion: 2 },
}));
assert.equal(submitted.guide.version, 3);
assert.equal(submitted.guide.status, 'in_review');

const backgroundPath = process.env.CHECK_BG_PATH || path.resolve(HERE, '../templates/assets/frost-bg.png');
const background = await fs.readFile(backgroundPath);
const intent = await json(await call(`/api/admin/guides/${guideId}/assets`, {
  method: 'POST', user: 'editor',
  body: { filename: path.basename(backgroundPath), size: background.length, contentType: 'image/png' },
}), 201);
assert.equal(intent.asset.status, 'pending');

const privateAsset = await fetch(`${BASE}${intent.asset.url || `/functions/v1/app/api/assets/${intent.asset.id}`}`, { redirect: 'manual' });
assert.equal(privateAsset.status, 404);

const upload = await fetch(`${BASE}${intent.signedUrl}`, {
  method: 'PUT', headers: { 'content-type': 'image/png' }, body: background,
});
assert.equal(upload.status, 200);
const completed = await json(await call(`/api/admin/assets/${intent.asset.id}/complete`, {
  method: 'POST', user: 'editor', body: {},
}));
assert.equal(completed.asset.status, 'ready');
assert.equal(completed.asset.size, background.length);

const withBackground = structuredClone(edited);
withBackground.background.assetId = completed.asset.id;
withBackground.background.fit = 'cover';
const savedBackground = await json(await call(`/api/admin/guides/${guideId}`, {
  method: 'PUT', user: 'editor',
  body: { title: created.guide.title, description: created.guide.description, slug, document: withBackground, baseVersion: 3 },
}));
assert.equal(savedBackground.guide.version, 4);

const published = await json(await call(`/api/admin/guides/${guideId}/publish`, {
  method: 'POST', user: 'owner', body: { baseVersion: 4 },
}));
assert.equal(published.guide.version, 5);
assert.equal(published.guide.status, 'published');
assert.equal(published.guide.publishedVersion, 5);

const publicGuide = await json(await call(`/api/guides/${slug}`));
assert.equal(publicGuide.guide.title, 'API 回归测试（非正式）');
assert.equal(publicGuide.guide.document.background.assetId, completed.asset.id);
const publicAsset = await fetch(`${BASE}/functions/v1/app/api/assets/${completed.asset.id}`, { redirect: 'follow' });
assert.equal(publicAsset.status, 200);
assert.deepEqual(Buffer.from(await publicAsset.arrayBuffer()), background);

const history = await json(await call(`/api/admin/guides/${guideId}/history`, { user: 'owner' }));
assert.ok(history.history.draft.some(entry => entry.version === 2));
assert.ok(history.history.published.some(entry => entry.version === 5));

const restored = await json(await call(`/api/admin/guides/${guideId}/restore`, {
  method: 'POST', user: 'owner', body: { kind: 'draft', version: 2, baseVersion: 5 },
}));
assert.equal(restored.guide.version, 6);
assert.equal(restored.guide.status, 'in_review');
assert.equal(restored.guide.publishedVersion, 5);
const stillPublic = await json(await call(`/api/guides/${slug}`));
assert.equal(stillPublic.guide.version, 5);
assert.equal(stillPublic.guide.document.background.assetId, completed.asset.id);

const invalidSlug = await call(`/api/admin/guides/${guideId}`, {
  method: 'PUT', user: 'owner',
  body: { title: 'Bad slug', description: '', slug: 'Bad_Slug', document: initial, baseVersion: 6 },
});
assert.equal(invalidSlug.status, 400);
assert.equal((await invalidSlug.json()).error, 'invalid_slug');

const wrongMethod = await call(`/api/admin/guides/${guideId}/publish`, { user: 'owner' });
assert.equal(wrongMethod.status, 405);

const list = await json(await call('/api/guides'));
assert.ok(list.guides.some(guide => guide.slug === slug));

console.log(JSON.stringify({
  ok: true,
  guideId,
  slug,
  checked: ['anonymous session', 'password login', 'invite registration', 'Chinese username', 'member role update', 'session roles', 'create', 'save', 'version conflict', 'editor publish denial', 'submit', 'background upload', 'public asset authorization', 'publish', 'history', 'restore', 'invalid slug', 'method rejection', 'public list'],
}, null, 2));
