const now = () => new Date().toISOString();
const clone = value => JSON.parse(JSON.stringify(value));
const snapshot = row => ({
  version: row.version,
  title: row.title,
  description: row.description,
  document: clone(row.document),
  actor: row.updated_by,
  savedAt: row.updated_at,
});
const publishedSnapshot = row => ({
  version: row.published_version,
  title: row.published_title,
  description: row.published_description,
  document: clone(row.published_document),
  actor: row.published_by,
  savedAt: row.published_at,
});
const appendHistory = (history, item, cap = 5) => [
  ...(Array.isArray(history) ? history : []).filter(entry => entry.version !== item.version),
  item,
].slice(-cap);
const historySummary = entry => ({
  version: entry.version,
  title: entry.title,
  actor: entry.actor,
  savedAt: entry.savedAt,
});
const adminMeta = row => ({
  id: row.id,
  slug: row.slug,
  title: row.title,
  description: row.description,
  status: row.status,
  version: row.version,
  publishedVersion: row.published_version,
  publishedSlug: row.published_slug,
  publishedTitle: row.published_title,
  createdBy: row.created_by,
  updatedBy: row.updated_by,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  publishedAt: row.published_at,
  hasUnpublished: !row.published_document || row.version !== row.published_version,
});
const publicGuide = row => ({
  id: row.id,
  slug: row.published_slug,
  title: row.published_title,
  description: row.published_description,
  version: row.published_version,
  publishedAt: row.published_at,
  document: row.published_document,
});

export function createMemoryRepository(BackendError, { initial = null, onChange = null } = {}) {
  const fail = (code, status) => { throw new BackendError(code, status); };
  const setup = new Map();
  const admins = new Map();
  const sessions = new Map();
  const guides = new Map();
  const assets = new Map();
  const creations = new Map();

  if (initial && typeof initial === 'object') {
    for (const [key, value] of Object.entries(initial.setup || {})) setup.set(key, value);
    for (const [key, value] of Object.entries(initial.admins || {})) admins.set(key, value);
    for (const [key, value] of Object.entries(initial.sessions || {})) sessions.set(key, value);
    for (const [key, value] of Object.entries(initial.guides || {})) guides.set(key, value);
    for (const [key, value] of Object.entries(initial.assets || {})) assets.set(key, value);
    for (const [key, value] of Object.entries(initial.creations || {})) creations.set(key, value);
  }

  const serialize = () => ({
    setup: Object.fromEntries(setup),
    admins: Object.fromEntries(admins),
    sessions: Object.fromEntries(sessions),
    guides: Object.fromEntries(guides),
    assets: Object.fromEntries(assets),
    creations: Object.fromEntries(creations),
  });
  const persist = () => {
    if (typeof onChange === 'function') onChange(serialize());
  };

  const assertSlug = (slug, exceptId) => {
    if ([...guides.values()].some(row => row.slug === slug && row.id !== exceptId)) fail('slug_conflict', 409);
  };
  const assertPublishedSlug = (slug, exceptId) => {
    if ([...guides.values()].some(row => row.published_slug === slug && row.id !== exceptId)) fail('slug_conflict', 409);
  };

  async function getGuide(id) {
    const row = guides.get(id);
    return row ? clone(row) : null;
  }

  return {
    async isInitialized() {
      return setup.has('main');
    },

    async getSetupOwner() {
      return setup.get('main')?.owner_id || null;
    },

    async claimSetupOwner(userId) {
      const existing = setup.get('main');
      if (existing) return { claimed: false, setup: clone(existing) };
      const created = { id: 'main', owner_id: userId, created_at: now() };
      setup.set('main', created);
      persist();
      return { claimed: true, setup: clone(created) };
    },

    async getAdmin(userId) {
      const admin = admins.get(userId);
      return admin ? clone(admin) : null;
    },

    async listAdmins() {
      return clone([...admins.values()].sort((a, b) => a.created_at.localeCompare(b.created_at)));
    },

    async createUser({ username, displayName, role, passwordHash, passwordSalt }) {
      if (admins.has(username)) fail('username_taken', 409);
      const admin = {
        user_id: username,
        display_name: displayName,
        role,
        password_hash: passwordHash,
        password_salt: passwordSalt,
        created_at: now(),
        updated_at: now(),
      };
      admins.set(username, admin);
      persist();
      return clone(admin);
    },

    async updateAdmin(userId, { displayName, role }) {
      const existing = admins.get(userId);
      if (!existing) return null;
      existing.display_name = displayName;
      existing.role = role;
      existing.updated_at = now();
      persist();
      return clone(existing);
    },

    async deleteAdmin(userId) {
      const admin = admins.get(userId);
      if (!admin) return null;
      admins.delete(userId);
      persist();
      return { user_id: userId };
    },

    async createSession({ idHash, userId, expiresAt }) {
      const session = { id_hash: idHash, user_id: userId, expires_at: expiresAt, created_at: now() };
      sessions.set(idHash, session);
      persist();
      return clone(session);
    },

    async getSession(idHash) {
      const session = sessions.get(idHash);
      if (!session || Date.parse(session.expires_at) <= Date.now()) return null;
      return clone(session);
    },

    async deleteSession(idHash) {
      const session = sessions.get(idHash);
      if (!session) return null;
      sessions.delete(idHash);
      persist();
      return { id_hash: idHash };
    },

    async deleteSessionsForUser(userId) {
      const deleted = [];
      for (const [idHash, session] of sessions) {
        if (session.user_id === userId) {
          sessions.delete(idHash);
          deleted.push({ id_hash: idHash });
        }
      }
      if (deleted.length) persist();
      return deleted;
    },

    async createGuide({ id, slug, title, description, document, actor, idempotencyKey, fingerprint }) {
      const key = `${actor}\u0000${idempotencyKey}`;
      const existing = creations.get(key);
      if (existing) {
        if (existing.creation_fingerprint !== fingerprint) fail('idempotency_conflict', 409);
        return clone(existing);
      }
      assertSlug(slug);
      const row = {
        id, slug, title, description,
        status: 'draft',
        document: clone(document),
        document_history: [],
        published_document: null,
        published_history: [],
        published_slug: null,
        published_title: null,
        published_description: null,
        published_by: null,
        version: 1,
        published_version: null,
        created_by: actor,
        updated_by: actor,
        idempotency_key: idempotencyKey,
        creation_title: title,
        creation_fingerprint: fingerprint,
        created_at: now(),
        updated_at: now(),
        published_at: null,
      };
      guides.set(id, row);
      creations.set(key, row);
      persist();
      return clone(row);
    },

    async deleteGuide(id) {
      const row = guides.get(id);
      if (!row) return null;
      guides.delete(id);
      for (const [key, value] of creations) {
        if (value?.id === id) creations.delete(key);
      }
      persist();
      return { id };
    },

    async listPublicGuides() {
      return clone([...guides.values()]
        .filter(row => row.published_document)
        .sort((a, b) => String(b.published_at).localeCompare(String(a.published_at)))
        .slice(0, 24)
        .map(publicGuide));
    },

    async getPublicGuideBySlug(slug) {
      const row = [...guides.values()].find(item => item.published_slug === slug && item.published_document);
      return row ? clone(publicGuide(row)) : null;
    },

    async listAdminGuides() {
      return clone([...guides.values()]
        .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
        .slice(0, 100)
        .map(adminMeta));
    },

    async getGuide(id) {
      return getGuide(id);
    },

    async guideDetail(id) {
      const row = await getGuide(id);
      if (!row) return null;
      return {
        ...adminMeta(row),
        document: row.document,
        draftHistory: [historySummary(snapshot(row)), ...(row.document_history || []).map(historySummary)]
          .sort((a, b) => b.version - a.version),
        publishedHistory: row.published_document
          ? [historySummary(publishedSnapshot(row)), ...(row.published_history || []).map(historySummary)]
            .sort((a, b) => b.version - a.version)
          : [],
      };
    },

    async saveDraft(id, baseVersion, { title, description, slug, document, actor }) {
      const current = guides.get(id);
      if (!current) fail('not_found', 404);
      if (current.version !== baseVersion) fail('write_conflict', 409);
      assertSlug(slug, id);
      const previous = snapshot(current);
      current.title = title;
      current.description = description;
      current.slug = slug;
      current.document = clone(document);
      current.document_history = appendHistory(current.document_history || [], previous);
      current.status = 'draft';
      current.version = baseVersion + 1;
      current.updated_by = actor;
      current.updated_at = now();
      persist();
      return clone(current);
    },

    async submitGuide(id, baseVersion, actor) {
      const current = guides.get(id);
      if (!current) fail('not_found', 404);
      if (current.version !== baseVersion) fail('write_conflict', 409);
      current.document_history = appendHistory(current.document_history || [], snapshot(current));
      current.status = 'in_review';
      current.version = baseVersion + 1;
      current.updated_by = actor;
      current.updated_at = now();
      persist();
      return clone(current);
    },

    async publishGuide(id, baseVersion, actor) {
      const current = guides.get(id);
      if (!current) fail('not_found', 404);
      if (current.version !== baseVersion) fail('write_conflict', 409);
      assertPublishedSlug(current.slug, id);
      const nextVersion = baseVersion + 1;
      current.published_history = current.published_document
        ? appendHistory(current.published_history || [], publishedSnapshot(current))
        : current.published_history || [];
      current.document_history = appendHistory(current.document_history || [], snapshot(current));
      current.published_document = clone(current.document);
      current.published_slug = current.slug;
      current.published_title = current.title;
      current.published_description = current.description;
      current.published_by = actor;
      current.published_version = nextVersion;
      current.published_at = now();
      current.status = 'published';
      current.version = nextVersion;
      current.updated_by = actor;
      current.updated_at = now();
      persist();
      return clone(current);
    },

    async guideHistory(id) {
      const row = await getGuide(id);
      if (!row) fail('not_found', 404);
      return {
        draft: [snapshot(row), ...(row.document_history || [])].sort((a, b) => b.version - a.version),
        published: row.published_document
          ? [publishedSnapshot(row), ...(row.published_history || [])].sort((a, b) => b.version - a.version)
          : [],
      };
    },

    async restoreGuide(id, baseVersion, { kind, version, actor }) {
      const current = guides.get(id);
      if (!current) fail('not_found', 404);
      if (current.version !== baseVersion) fail('write_conflict', 409);
      const history = await this.guideHistory(id);
      const list = kind === 'published' ? history.published : history.draft;
      const selected = list.find(entry => entry.version === version);
      if (!selected) fail('version_not_found', 404);
      current.document_history = appendHistory(current.document_history || [], snapshot(current));
      current.title = selected.title;
      current.description = selected.description || '';
      current.document = clone(selected.document);
      current.status = 'in_review';
      current.version = baseVersion + 1;
      current.updated_by = actor;
      current.updated_at = now();
      persist();
      return clone(current);
    },

    async createAsset({ id, guideId, objectPath, expectedSize, expectedType, filename, actor }) {
      if (!guides.has(guideId)) fail('not_found', 404);
      const row = {
        id,
        guide_id: guideId,
        object_path: objectPath,
        status: 'pending',
        expected_size: expectedSize,
        expected_type: expectedType,
        size: null,
        content_type: null,
        filename,
        created_by: actor,
        created_at: now(),
        ready_at: null,
      };
      assets.set(id, row);
      persist();
      return clone(row);
    },

    async getAsset(id) {
      const asset = assets.get(id);
      return asset ? clone(asset) : null;
    },

    async listAssets(guideId) {
      return clone([...assets.values()]
        .filter(asset => asset.guide_id === guideId)
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        .slice(0, 100));
    },

    async markAssetReady(id, { size, contentType }) {
      const asset = assets.get(id);
      if (!asset) fail('not_found', 404);
      if (asset.status === 'ready') return clone(asset);
      asset.status = 'ready';
      asset.size = size;
      asset.content_type = contentType;
      asset.ready_at = now();
      persist();
      return clone(asset);
    },
  };
}
