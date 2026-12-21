import { verifyUploadedObject } from './storage-validation.mjs';
import { hashPassword, verifyPassword, secretMatches, sha256, newSessionToken } from './auth-crypto.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USERNAME = /^[\p{L}\p{N}_-]{2,32}$/u;
const SESSION_COOKIE = 'guide_session';
const SESSION_MAX_AGE = 7 * 24 * 60 * 60;
const SLUG = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const MAX_DOCUMENT_BYTES = 1_500_000;
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const ROLE_RANK = { editor: 1, reviewer: 2, owner: 3 };

const json = (body, status = 200, headers = {}) => Response.json(body, {
  status,
  headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
});
const cleanText = (value, max, required = false) => typeof value === 'string'
  && (!required || value.trim().length > 0)
  && new TextEncoder().encode(value).length <= max
  && !/[\u0000\r\n]/.test(value);
const numberIn = (value, min, max) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const colorValue = value => typeof value === 'string' && value.length <= 80
  && (/^#[0-9a-f]{3,8}$/i.test(value) || /^rgba?\([0-9a-f.,%+\-\s/]+\)$/i.test(value) || value === 'transparent');

async function input(request, BackendError, maxBytes = 16_384) {
  const fail = (code, status = 400) => { throw new BackendError(code, status); };
  if (!request.headers.get('content-type')?.startsWith('application/json')) fail('invalid_input');
  const reader = request.body?.getReader();
  if (!reader) fail('invalid_input');
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        fail('payload_too_large', 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail('invalid_input');
    return value;
  } catch (error) {
    if (error instanceof BackendError) throw error;
    fail('invalid_input');
  }
}

function validateDocument(document, BackendError) {
  const fail = (code, status = 422) => { throw new BackendError(code, status); };
  if (!document || typeof document !== 'object' || Array.isArray(document)) fail('invalid_document');
  const canvasWidth = document.canvas?.width;
  const canvasHeight = document.canvas?.height;
  if (!Number.isInteger(canvasWidth) || !Number.isInteger(canvasHeight)
    || canvasWidth < 640 || canvasWidth > 4096 || canvasHeight < 640 || canvasHeight > 4096
    || canvasWidth * canvasHeight > 16_777_216) fail('invalid_document');
  if (!Array.isArray(document.layers) || document.layers.length > 300) fail('invalid_document');
  if (new TextEncoder().encode(JSON.stringify(document)).byteLength > MAX_DOCUMENT_BYTES) fail('document_too_large', 413);
  const ids = new Set();
  for (const layer of document.layers) {
    if (!layer || typeof layer !== 'object' || Array.isArray(layer)) fail('invalid_document');
    if (!cleanText(layer.id, 80, true) || ids.has(layer.id)) fail('invalid_document');
    ids.add(layer.id);
    if (!['text', 'image', 'rect', 'line'].includes(layer.type)) fail('invalid_document');
    if (!cleanText(layer.name || '', 100)) fail('invalid_document');
    if (![layer.x, layer.y, layer.w, layer.h].every(value => numberIn(value, -10000, 10000))) fail('invalid_document');
    if (layer.w < 1 || layer.h < 1) fail('invalid_document');
    if (!numberIn(layer.opacity ?? 1, 0, 1) || !numberIn(layer.rotation ?? 0, -360, 360)) fail('invalid_document');
    if (typeof layer.visible !== 'boolean' || typeof layer.locked !== 'boolean') fail('invalid_document');
    if (layer.type === 'text') {
      if (!cleanText(layer.text || '', 5000) || !numberIn(layer.fontSize, 8, 400)) fail('invalid_document');
      if (!colorValue(layer.color) || !cleanText(layer.fontFamily || '', 100)) fail('invalid_document');
      if (![400, 500, 600, 700, 800, 900].includes(layer.fontWeight)) fail('invalid_document');
      if (!['left', 'center', 'right'].includes(layer.textAlign)) fail('invalid_document');
      if (!numberIn(layer.lineHeight, 0.8, 3)) fail('invalid_document');
    }
    if (layer.type === 'image') {
      if (layer.iconKey !== undefined && !cleanText(layer.iconKey, 80, true)) fail('invalid_document');
      if (layer.assetId !== undefined && !UUID.test(layer.assetId)) fail('invalid_document');
      if (!layer.iconKey && !layer.assetId) fail('invalid_document');
      if (!['contain', 'cover', 'fill'].includes(layer.fit)) fail('invalid_document');
    }
    if (layer.type === 'rect') {
      if (!colorValue(layer.fill) || !colorValue(layer.stroke)) fail('invalid_document');
      if (!numberIn(layer.strokeWidth, 0, 50) || !numberIn(layer.radius, 0, 300)) fail('invalid_document');
    }
    if (layer.type === 'line') {
      if (![layer.x1, layer.y1, layer.x2, layer.y2].every(value => numberIn(value, -10000, 10000))) fail('invalid_document');
      if (!colorValue(layer.stroke) || !numberIn(layer.strokeWidth, 1, 50)) fail('invalid_document');
      if (typeof layer.arrowEnd !== 'boolean') fail('invalid_document');
    }
  }
  const background = document.background || {};
  if (!colorValue(background.color || '#ffffff')) fail('invalid_document');
  if (background.assetId !== undefined && background.assetId !== null && !UUID.test(background.assetId)) fail('invalid_document');
  if (!['cover', 'contain', 'fill'].includes(background.fit || 'cover')) fail('invalid_document');
  if (!numberIn(background.overlay ?? 0, 0, 1) || !colorValue(background.overlayColor || '#000000')) fail('invalid_document');
  return document;
}

function validateMeta(body, BackendError) {
  const fail = (code, status = 400) => { throw new BackendError(code, status); };
  if (!cleanText(body.title, 160, true)) fail('invalid_input');
  if (!cleanText(body.description || '', 600)) fail('invalid_input');
  if (!SLUG.test(body.slug || '')) fail('invalid_slug');
  if (!Number.isInteger(body.baseVersion) || body.baseVersion < 1 || body.baseVersion >= 2147483647) fail('invalid_input');
  return {
    title: body.title.trim(),
    description: (body.description || '').trim(),
    slug: body.slug,
    document: validateDocument(body.document, BackendError),
  };
}

async function fingerprint(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function referencesAsset(document, assetId) {
  return document?.background?.assetId === assetId
    || (Array.isArray(document?.layers) && document.layers.some(layer => layer.assetId === assetId));
}

function assetView(asset) {
  return {
    id: asset.id,
    guideId: asset.guide_id,
    status: asset.status,
    filename: asset.filename,
    size: asset.size,
    contentType: asset.content_type,
    url: asset.status === 'ready' ? `/functions/v1/app/api/assets/${asset.id}` : null,
    createdAt: asset.created_at,
  };
}

function readCookie(request, name) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return '';
}

function sessionCookie(token, request, clear = false) {
  const secure = new URL(request.url).protocol === 'https:';
  return `${SESSION_COOKIE}=${clear ? '' : token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${clear ? 0 : SESSION_MAX_AGE}${secure ? '; Secure' : ''}`;
}

function authInput(body, BackendError, registration = false) {
  const fail = (code, status = 400) => { throw new BackendError(code, status); };
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = body.password;
  const inviteCode = typeof body.inviteCode === 'string' ? body.inviteCode.trim().toUpperCase() : '';
  const displayName = registration ? (cleanText(body.displayName, 160, true) ? body.displayName.trim() : username) : '';
  if (!USERNAME.test(username)) fail('invalid_input');
  if (typeof password !== 'string' || new TextEncoder().encode(password).length < 10
    || new TextEncoder().encode(password).length > 200 || /[\u0000\r\n]/.test(password)) fail('invalid_input');
  if (!inviteCode || new TextEncoder().encode(inviteCode).length > 256 || /[\u0000\r\n]/.test(inviteCode)) fail('invalid_input');
  if (registration && !displayName) fail('invalid_input');
  return { username, password, inviteCode, displayName };
}

export function application({ repo, storage, BackendError, inviteCode, localMode = false, ops = null }) {
  const throwCode = (code, status) => { throw new BackendError(code, status); };
  const LOCAL_USER = {
    id: 'local-owner',
    user_id: 'local-owner',
    name: '本地用户',
    displayName: '本地用户',
    display_name: '本地用户',
    role: 'owner',
  };

  function configuredInvite() {
    const value = typeof inviteCode === 'function' ? inviteCode() : inviteCode;
    return typeof value === 'string' ? value.trim() : '';
  }

  async function currentUser(request) {
    if (localMode) return { ...LOCAL_USER };
    const token = readCookie(request, SESSION_COOKIE);
    if (!token) return null;
    const session = await repo.getSession(await sha256(token));
    if (!session) return null;
    const admin = await repo.getAdmin(session.user_id);
    if (!admin) return null;
    return { ...admin, id: admin.user_id, name: admin.display_name, displayName: admin.display_name };
  }

  async function requireAuth(request) {
    const user = await currentUser(request);
    if (!user) throwCode('login_required', 401);
    return user;
  }

  async function repairOwner(user) {
    if (user.role === 'owner') return user;
    const ownerId = await repo.getSetupOwner();
    if (ownerId !== user.user_id) return user;
    const updated = await repo.updateAdmin(user.user_id, { displayName: user.display_name, role: 'owner' });
    return updated || user;
  }

  async function sessionFor(user) {
    return {
      user: { id: user.user_id, name: user.display_name, picture: '' },
      role: user.role,
      displayName: user.display_name,
    };
  }

  async function issueSession(user, request, status = 200) {
    const token = newSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_MAX_AGE * 1000).toISOString();
    await repo.createSession({ idHash: await sha256(token), userId: user.user_id, expiresAt });
    return json(await sessionFor(user), status, { 'set-cookie': sessionCookie(token, request) });
  }

  async function adminFor(user, minimum = 'editor') {
    if (!user?.role) throwCode('admin_required', 403);
    if (ROLE_RANK[user.role] < ROLE_RANK[minimum]) throwCode('reviewer_required', 403);
    return user;
  }

  return async ctx => {
    const request = ctx.request;
    const pathname = new URL(request.url).pathname;
    const match = pathname.match(/^\/(?:functions\/v1\/)?(?:app|app-d[0-9a-f]{32})(\/.*)?$/);
    if (!match) throwCode('not_found', 404);
    const path = match[1] || '/';

    if (path === '/api/health' && request.method === 'GET') return json({ ok: true });

    if (path === '/api/session' && request.method === 'GET') {
      const user = await currentUser(request);
      return json(user ? await sessionFor(user) : { user: null, role: null, displayName: '' });
    }

    if (path === '/api/auth/register' && request.method === 'POST') {
      const body = await input(request, BackendError);
      const credentials = authInput(body, BackendError, true);
      const secret = configuredInvite();
      if (!secret) throwCode('service_not_configured', 503);
      if (!await secretMatches(credentials.inviteCode, secret)) throwCode('invalid_credentials', 401);
      const password = await hashPassword(credentials.password);
      let user = await repo.createUser({
        username: credentials.username,
        displayName: credentials.displayName,
        role: 'editor',
        passwordHash: password.hash,
        passwordSalt: password.salt,
      });
      const ownership = await repo.claimSetupOwner(user.user_id);
      if (ownership.claimed) {
        user = await repo.updateAdmin(user.user_id, { displayName: user.display_name, role: 'owner' }) || user;
      }
      user = await repairOwner(user);
      return issueSession(user, request, 201);
    }

    if (path === '/api/auth/login' && request.method === 'POST') {
      const body = await input(request, BackendError);
      const credentials = authInput(body, BackendError);
      const secret = configuredInvite();
      if (!secret) throwCode('service_not_configured', 503);
      const user = await repo.getAdmin(credentials.username);
      const passwordOk = await verifyPassword(
        credentials.password,
        user?.password_salt || 'AAAAAAAAAAAAAAAAAAAAAA',
        user?.password_hash || 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      );
      const inviteOk = await secretMatches(credentials.inviteCode, secret);
      if (!user || !passwordOk || !inviteOk) throwCode('invalid_credentials', 401);
      return issueSession(await repairOwner(user), request);
    }

    if (path === '/api/auth/logout' && request.method === 'POST') {
      const token = readCookie(request, SESSION_COOKIE);
      if (token) await repo.deleteSession(await sha256(token));
      return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', request, true) });
    }

    if (path === '/api/admin/admins' && request.method === 'GET') {
      const user = await requireAuth(request);
      await adminFor(user, 'reviewer');
      const admins = await repo.listAdmins();
      return json({ admins: admins.map(admin => ({
        userId: admin.user_id,
        displayName: admin.display_name,
        role: admin.role,
        createdAt: admin.created_at,
      })) });
    }

    const adminMember = path.match(/^\/api\/admin\/admins\/([^/]+)$/);
    if (adminMember && ['POST', 'PATCH', 'DELETE'].includes(request.method)) {
      const user = await requireAuth(request);
      const actor = await adminFor(user, 'reviewer');
      let targetId;
      try { targetId = decodeURIComponent(adminMember[1]).toLowerCase(); } catch { throwCode('invalid_input', 400); }
      if (!USERNAME.test(targetId)) throwCode('invalid_input', 400);
      const target = await repo.getAdmin(targetId);
      if (!target) throwCode('not_found', 404);
      if (request.method === 'DELETE') {
        if (target.user_id === user.id) throwCode('cannot_remove_self', 409);
        const admins = await repo.listAdmins();
        if (target.role === 'owner' && admins.filter(admin => admin.role === 'owner').length <= 1) throwCode('last_owner', 409);
        if (target.role !== 'editor' && actor.role !== 'owner') throwCode('owner_required', 403);
        await repo.deleteSessionsForUser(targetId);
        await repo.deleteAdmin(targetId);
        return json({ ok: true });
      }
      const body = await input(request, BackendError);
      const role = body.role;
      const displayName = cleanText(body.displayName, 160, true) ? body.displayName.trim() : target.display_name;
      if (!displayName || !['editor', 'reviewer', 'owner'].includes(role)) throwCode('invalid_input', 400);
      if (role === 'owner' && actor.role !== 'owner') throwCode('owner_required', 403);
      if (target.role === 'owner' && role !== 'owner') {
        const owners = (await repo.listAdmins()).filter(admin => admin.role === 'owner');
        if (owners.length <= 1) throwCode('last_owner', 409);
        if (actor.role !== 'owner') throwCode('owner_required', 403);
      }
      const saved = await repo.updateAdmin(targetId, { displayName, role });
      if (!saved) throwCode('not_found', 404);
      return json({ admin: { userId: saved.user_id, displayName: saved.display_name, role: saved.role } });
    }

    if (path === '/api/guides' && request.method === 'GET') {
      if (!localMode) return json({ guides: await repo.listPublicGuides() });
      const all = await repo.listAdminGuides();
      const guides = [];
      for (const meta of all) {
        const detail = await repo.guideDetail(meta.id);
        if (!detail) continue;
        guides.push({
          id: detail.id,
          slug: detail.slug,
          title: detail.title,
          description: detail.description,
          version: detail.version,
          status: detail.status,
          updatedAt: detail.updatedAt,
          publishedAt: detail.publishedAt || detail.updatedAt,
          document: detail.document,
        });
      }
      return json({ guides });
    }

    const publicGuide = path.match(/^\/api\/guides\/([a-z0-9][a-z0-9-]{1,62}[a-z0-9])$/);
    if (publicGuide && request.method === 'GET') {
      const guide = await repo.getPublicGuideBySlug(publicGuide[1]);
      if (guide) return json({ guide });
      if (localMode) {
        const all = await repo.listAdminGuides();
        const found = all.find(item => item.slug === publicGuide[1]);
        const detail = found ? await repo.guideDetail(found.id) : null;
        if (detail) {
          return json({ guide: {
            id: detail.id, slug: detail.slug, title: detail.title, description: detail.description,
            version: detail.version, publishedAt: detail.updatedAt, document: detail.document,
          } });
        }
      }
      throwCode('not_found', 404);
    }

    if (path === '/api/admin/guides' && request.method === 'GET') {
      const user = await requireAuth(request);
      await adminFor(user);
      return json({ guides: await repo.listAdminGuides() });
    }

    if (path === '/api/admin/guides' && request.method === 'POST') {
      const user = await requireAuth(request);
      const admin = await adminFor(user);
      const body = await input(request, BackendError, 2 * 1024 * 1024);
      const id = crypto.randomUUID();
      const slug = body.slug || `guide-${id.slice(0, 8)}`;
      const meta = validateMeta({ ...body, slug, baseVersion: 1 }, BackendError);
      const idempotencyKey = request.headers.get('idempotency-key');
      if (!UUID.test(idempotencyKey || '')) throwCode('invalid_input', 400);
      const print = await fingerprint({ title: meta.title, document: meta.document });
      let created;
      try {
        created = await repo.createGuide({
          id, slug, title: meta.title, description: meta.description, document: meta.document,
          actor: admin.display_name, idempotencyKey, fingerprint: print,
        });
      } catch (error) {
        if (error?.code === '23505') throwCode('slug_conflict', 409);
        throw error;
      }
      return json({ guide: await repo.guideDetail(created.id) }, 201);
    }

    if (localMode) {
      const guideDelete = path.match(/^\/api\/admin\/guides\/([0-9a-f-]{36})$/);
      if (guideDelete && UUID.test(guideDelete[1]) && request.method === 'DELETE') {
        const user = await requireAuth(request);
        await adminFor(user);
        const deleted = await repo.deleteGuide(guideDelete[1]);
        if (!deleted) throwCode('not_found', 404);
        return json({ ok: true, id: deleted.id });
      }
    }

    const guideMatch = path.match(/^\/api\/admin\/guides\/([0-9a-f-]{36})$/);
    if (guideMatch && UUID.test(guideMatch[1]) && ['GET', 'PUT'].includes(request.method)) {
      const user = await requireAuth(request);
      const admin = await adminFor(user);
      const id = guideMatch[1];
      if (request.method === 'GET') {
        const guide = await repo.guideDetail(id);
        if (!guide) throwCode('not_found', 404);
        return json({ guide });
      }
      const body = await input(request, BackendError, 2 * 1024 * 1024);
      const meta = validateMeta(body, BackendError);
      const saved = await repo.saveDraft(id, body.baseVersion, { ...meta, actor: admin.display_name });
      return json({ guide: await repo.guideDetail(saved.id) });
    }

    const guideAction = path.match(/^\/api\/admin\/guides\/([0-9a-f-]{36})\/(submit|publish|history|restore)$/);
    if (guideAction && UUID.test(guideAction[1])) {
      const user = await requireAuth(request);
      const admin = await adminFor(user, guideAction[2] === 'publish' || guideAction[2] === 'restore' ? 'reviewer' : 'editor');
      const id = guideAction[1];
      const action = guideAction[2];
      if (action === 'history' && request.method === 'GET') return json({ history: await repo.guideHistory(id) });
      if (request.method !== 'POST') throwCode('method_not_allowed', 405);
      const body = await input(request, BackendError);
      if (action === 'submit') {
        if (!Number.isInteger(body.baseVersion) || body.baseVersion < 1) throwCode('invalid_input', 400);
        const saved = await repo.submitGuide(id, body.baseVersion, admin.display_name);
        return json({ guide: await repo.guideDetail(saved.id) });
      }
      if (action === 'publish') {
        if (!Number.isInteger(body.baseVersion) || body.baseVersion < 1) throwCode('invalid_input', 400);
        const saved = await repo.publishGuide(id, body.baseVersion, admin.display_name);
        return json({ guide: await repo.guideDetail(saved.id) });
      }
      if (!Number.isInteger(body.baseVersion) || body.baseVersion < 1
        || !['draft', 'published'].includes(body.kind) || !Number.isInteger(body.version) || body.version < 1) throwCode('invalid_input', 400);
      const saved = await repo.restoreGuide(id, body.baseVersion, { kind: body.kind, version: body.version, actor: admin.display_name });
      return json({ guide: await repo.guideDetail(saved.id) });
    }

    if (localMode && ops) {
      const guideOps = path.match(/^\/api\/admin\/guides\/([0-9a-f-]{36})\/ops$/);
      if (guideOps && UUID.test(guideOps[1])) {
        const user = await requireAuth(request);
        const admin = await adminFor(user);
        const id = guideOps[1];
        const guide = await repo.getGuide(id);
        if (!guide) throwCode('not_found', 404);
        if (request.method === 'GET') {
          return json({
            version: guide.version,
            applied: ops.store.appliedList(id).slice(-200),
            undoDepth: ops.store.undoDepth(id),
          });
        }
        if (request.method !== 'POST') throwCode('method_not_allowed', 405);
        const body = await input(request, BackendError, 1024 * 1024);
        if (!Array.isArray(body.ops) || body.ops.length === 0) throwCode('invalid_ops', 400);
        if (body.baseVersion !== undefined && body.baseVersion !== null && body.baseVersion !== guide.version) {
          throwCode('write_conflict', 409);
        }
        let outcome;
        try {
          outcome = ops.applyOps(guide.document, body.ops, {
            resolveIcon: ops.resolveIcon,
            applied: ops.store.appliedFor(id),
          });
        } catch (error) {
          if (error?.name === 'OpsError' || typeof error?.code === 'string') {
            return json({
              error: error.code || 'invalid_op',
              message: error.message,
              details: error.details || {},
            }, 422);
          }
          throw error;
        }
        if (!outcome.changed) {
          return json({
            guide: await repo.guideDetail(id),
            results: outcome.results,
            version: guide.version,
            applied: [],
            undoDepth: ops.store.undoDepth(id),
          });
        }
        const saved = await repo.saveDraft(id, guide.version, {
          title: guide.title,
          description: guide.description,
          slug: guide.slug,
          document: outcome.document,
          actor: admin.display_name,
        });
        ops.store.record(id, outcome.applied, guide.document, saved.version);
        return json({
          guide: await repo.guideDetail(id),
          results: outcome.results,
          version: saved.version,
          applied: outcome.applied.map(item => item.opId),
          undoDepth: ops.store.undoDepth(id),
        });
      }

      const guideOpsUndo = path.match(/^\/api\/admin\/guides\/([0-9a-f-]{36})\/ops\/undo$/);
      if (guideOpsUndo && UUID.test(guideOpsUndo[1]) && request.method === 'POST') {
        const user = await requireAuth(request);
        const admin = await adminFor(user);
        const id = guideOpsUndo[1];
        const guide = await repo.getGuide(id);
        if (!guide) throwCode('not_found', 404);
        const snapshot = ops.store.peek(id);
        if (!snapshot) throwCode('no_undo', 409);
        const body = await input(request, BackendError);
        if (body.baseVersion !== undefined && body.baseVersion !== null && body.baseVersion !== guide.version) {
          throwCode('write_conflict', 409);
        }
        const saved = await repo.saveDraft(id, guide.version, {
          title: guide.title,
          description: guide.description,
          slug: guide.slug,
          document: snapshot.document,
          actor: admin.display_name,
        });
        ops.store.pop(id);
        return json({
          guide: await repo.guideDetail(id),
          version: saved.version,
          restoredFromVersion: snapshot.version,
          undoDepth: ops.store.undoDepth(id),
        });
      }
    }

    const guideAssets = path.match(/^\/api\/admin\/guides\/([0-9a-f-]{36})\/assets$/);
    if (guideAssets && UUID.test(guideAssets[1]) && ['GET', 'POST'].includes(request.method)) {
      const user = await requireAuth(request);
      const admin = await adminFor(user);
      const guideId = guideAssets[1];
      if (!await repo.getGuide(guideId)) throwCode('not_found', 404);
      if (request.method === 'GET') {
        const assets = await repo.listAssets(guideId);
        return json({ assets: assets.map(assetView) });
      }
      const body = await input(request, BackendError);
      const filename = cleanText(body.filename, 180, true) ? body.filename.trim() : '';
      const size = body.size;
      const contentType = String(body.contentType || '').split(';')[0].trim().toLowerCase();
      if (!filename || !Number.isSafeInteger(size) || size < 1 || size > MAX_UPLOAD_BYTES || !ALLOWED_IMAGE_TYPES.includes(contentType)) throwCode('invalid_upload', 422);
      const id = crypto.randomUUID();
      const extension = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
      const objectPath = `guide-assets/${guideId}/${id}.${extension}`;
      const asset = await repo.createAsset({
        id, guideId, objectPath, expectedSize: size, expectedType: contentType, filename, actor: admin.display_name,
      });
      let signed;
      try {
        signed = await storage.createSignedUploadUrl(objectPath, { upsert: false });
      } catch {
        throwCode('storage_unavailable', 503);
      }
      return json({ asset: assetView(asset), signedUrl: signed.signedUrl }, 201);
    }

    const assetComplete = path.match(/^\/api\/admin\/assets\/([0-9a-f-]{36})\/complete$/);
    if (assetComplete && UUID.test(assetComplete[1]) && request.method === 'POST') {
      const user = await requireAuth(request);
      await adminFor(user);
      const asset = await repo.getAsset(assetComplete[1]);
      if (!asset) throwCode('not_found', 404);
      if (asset.status === 'ready') return json({ asset: assetView(asset) });
      let file;
      try {
        file = await storage.download(asset.object_path);
      } catch (error) {
        if (error?.code === 'storage_object_not_found') throwCode('upload_pending', 409);
        throwCode('storage_unavailable', 503);
      }
      let verified;
      try {
        verified = await verifyUploadedObject(file, {
          maxBytes: MAX_UPLOAD_BYTES,
          expectedBytes: asset.expected_size,
          allowedContentTypes: [asset.expected_type],
        });
      } catch {
        throwCode('invalid_upload', 422);
      }
      const ready = await repo.markAssetReady(asset.id, verified);
      return json({ asset: assetView(ready) });
    }

    const assetDownload = path.match(/^\/api\/assets\/([0-9a-f-]{36})$/);
    if (assetDownload && UUID.test(assetDownload[1]) && request.method === 'GET') {
      const asset = await repo.getAsset(assetDownload[1]);
      if (!asset || asset.status !== 'ready') throwCode('not_found', 404);
      const guide = await repo.getGuide(asset.guide_id);
      if (!guide) throwCode('not_found', 404);
      let allowed = Boolean(guide.published_document && referencesAsset(guide.published_document, asset.id));
      if (!allowed) {
        const user = await currentUser(request);
        if (!user) throwCode('not_found', 404);
        await adminFor(user);
        allowed = true;
      }
      if (!allowed) throwCode('not_found', 404);
      let signed;
      try {
        signed = await storage.createSignedUrl(asset.object_path, 300);
      } catch {
        throwCode('storage_unavailable', 503);
      }
      return Response.redirect(new URL(signed.signedUrl, request.url).toString(), 302);
    }

    throwCode('not_found', 404);
  };
}
