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

export function createRepository(db, BackendError) {
  const fail = (code, status) => { throw new BackendError(code, status); };
  const rows = result => {
    if (result.error) {
      console.error('db_error', result.error.code || 'unknown', result.error.status || 0);
      fail(result.error.code || 'database_error', result.error.status || 503);
    }
    return result.data || [];
  };
  const mapUnique = error => {
    if (error?.code === '23505' || error?.code === 'duplicate_key') fail('slug_conflict', 409);
    throw error;
  };

  async function getGuide(id) {
    const found = rows(await db.from('guides').select('*').eq('id', id).limit(1));
    return found[0] || null;
  }

  return {
    async isInitialized() {
      const found = rows(await db.from('guide_setup').select('id').eq('id', 'main').limit(1));
      return found.length > 0;
    },

    async getSetupOwner() {
      const found = rows(await db.from('guide_setup').select('owner_id').eq('id', 'main').limit(1));
      return found[0]?.owner_id || null;
    },

    async getAdmin(userId) {
      const found = rows(await db.from('guide_admins').select('*').eq('user_id', userId).limit(1));
      return found[0] || null;
    },

    async listAdmins() {
      return rows(await db.from('guide_admins').select('*').order('created_at', { ascending: true }).limit(100));
    },

    async claimSetupOwner(userId) {
      const inserted = rows(await db.from('guide_setup').insertIfAbsent(
        { id: 'main', owner_id: userId },
        { onConflict: 'id' },
      ).select('id,owner_id'));
      if (inserted.length) return { claimed: true, setup: inserted[0] };
      const setup = rows(await db.from('guide_setup').select('id,owner_id').eq('id', 'main').limit(1))[0];
      return { claimed: false, setup: setup || null };
    },

    async createUser({ username, displayName, role, passwordHash, passwordSalt }) {
      try {
        const created = rows(await db.from('guide_admins').insert({
          user_id: username,
          display_name: displayName,
          role,
          password_hash: passwordHash,
          password_salt: passwordSalt,
          created_at: now(),
          updated_at: now(),
        }).select('*'));
        return created[0];
      } catch (error) {
        if (error?.code === '23505') fail('username_taken', 409);
        throw error;
      }
    },

    async updateAdmin(userId, { displayName, role }) {
      const updated = rows(await db.from('guide_admins').update({
        display_name: displayName,
        role,
        updated_at: now(),
      }).eq('user_id', userId).select('*'));
      return updated[0] || null;
    },

    async deleteAdmin(userId) {
      const deleted = rows(await db.from('guide_admins').delete().eq('user_id', userId).select('user_id'));
      return deleted[0] || null;
    },

    async createSession({ idHash, userId, expiresAt }) {
      const created = rows(await db.from('guide_sessions').insert({
        id_hash: idHash,
        user_id: userId,
        expires_at: expiresAt,
        created_at: now(),
      }).select('*'));
      return created[0];
    },

    async getSession(idHash) {
      const found = rows(await db.from('guide_sessions').select('*').eq('id_hash', idHash).limit(1));
      const session = found[0];
      if (!session || Date.parse(session.expires_at) <= Date.now()) return null;
      return session;
    },

    async deleteSession(idHash) {
      const deleted = rows(await db.from('guide_sessions').delete().eq('id_hash', idHash).select('id_hash'));
      return deleted[0] || null;
    },

    async deleteSessionsForUser(userId) {
      return rows(await db.from('guide_sessions').delete().eq('user_id', userId).select('id_hash'));
    },

    async createGuide({ id, slug, title, description, document, actor, idempotencyKey, fingerprint }) {
      const inserted = rows(await db.from('guides').insertIfAbsent({
        id,
        slug,
        title,
        description,
        status: 'draft',
        document,
        document_history: [],
        published_history: [],
        version: 1,
        created_by: actor,
        updated_by: actor,
        idempotency_key: idempotencyKey,
        creation_title: title,
        creation_fingerprint: fingerprint,
        created_at: now(),
        updated_at: now(),
      }, { onConflict: 'created_by,idempotency_key' }).select('*'));
      if (inserted.length) return inserted[0];
      const existing = rows(await db.from('guides').select('*')
        .eq('created_by', actor).eq('idempotency_key', idempotencyKey).limit(1));
      if (!existing.length || existing[0].creation_fingerprint !== fingerprint) fail('idempotency_conflict', 409);
      return existing[0];
    },

    async listPublicGuides() {
      const found = rows(await db.from('guides').select('*').limit(24));
      return found
        .filter(row => row.published_document)
        .sort((a, b) => String(b.published_at || '').localeCompare(String(a.published_at || '')))
        .map(publicGuide);
    },

    async getPublicGuideBySlug(slug) {
      const found = rows(await db.from('guides').select('*')
        .eq('published_slug', slug)
        .not('published_document', 'is', null)
        .limit(1));
      return found.length ? publicGuide(found[0]) : null;
    },

    async listAdminGuides() {
      const found = rows(await db.from('guides').select('*')
        .order('updated_at', { ascending: false }).limit(100));
      return found.map(adminMeta);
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
      const current = await getGuide(id);
      if (!current) fail('not_found', 404);
      if (current.version !== baseVersion) fail('write_conflict', 409);
      const history = appendHistory(current.document_history || [], snapshot(current));
      let updated;
      try {
        updated = rows(await db.from('guides').update({
          title,
          description,
          slug,
          document,
          document_history: history,
          status: 'draft',
          version: baseVersion + 1,
          updated_by: actor,
          updated_at: now(),
        }).eq('id', id).eq('version', baseVersion).select('*'));
      } catch (error) {
        return mapUnique(error);
      }
      if (!updated.length) fail('write_conflict', 409);
      return updated[0];
    },

    async submitGuide(id, baseVersion, actor) {
      const current = await getGuide(id);
      if (!current) fail('not_found', 404);
      if (current.version !== baseVersion) fail('write_conflict', 409);
      const history = appendHistory(current.document_history || [], snapshot(current));
      const updated = rows(await db.from('guides').update({
        status: 'in_review',
        version: baseVersion + 1,
        document_history: history,
        updated_by: actor,
        updated_at: now(),
      }).eq('id', id).eq('version', baseVersion).select('*'));
      if (!updated.length) fail('write_conflict', 409);
      return updated[0];
    },

    async publishGuide(id, baseVersion, actor) {
      const current = await getGuide(id);
      if (!current) fail('not_found', 404);
      if (current.version !== baseVersion) fail('write_conflict', 409);
      const nextVersion = baseVersion + 1;
      const publishedHistory = current.published_document
        ? appendHistory(current.published_history || [], publishedSnapshot(current))
        : current.published_history || [];
      const draftHistory = appendHistory(current.document_history || [], snapshot(current));
      let updated;
      try {
        updated = rows(await db.from('guides').update({
          published_document: current.document,
          published_slug: current.slug,
          published_title: current.title,
          published_description: current.description,
          published_by: actor,
          published_version: nextVersion,
          published_history: publishedHistory,
          published_at: now(),
          document_history: draftHistory,
          status: 'published',
          version: nextVersion,
          updated_by: actor,
          updated_at: now(),
        }).eq('id', id).eq('version', baseVersion).select('*'));
      } catch (error) {
        return mapUnique(error);
      }
      if (!updated.length) fail('write_conflict', 409);
      return updated[0];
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
      const current = await getGuide(id);
      if (!current) fail('not_found', 404);
      if (current.version !== baseVersion) fail('write_conflict', 409);
      const history = await this.guideHistory(id);
      const list = kind === 'published' ? history.published : history.draft;
      const selected = list.find(entry => entry.version === version);
      if (!selected) fail('version_not_found', 404);
      const draftHistory = appendHistory(current.document_history || [], snapshot(current));
      const updated = rows(await db.from('guides').update({
        title: selected.title,
        description: selected.description || '',
        document: selected.document,
        document_history: draftHistory,
        status: 'in_review',
        version: baseVersion + 1,
        updated_by: actor,
        updated_at: now(),
      }).eq('id', id).eq('version', baseVersion).select('*'));
      if (!updated.length) fail('write_conflict', 409);
      return updated[0];
    },

    async createAsset({ id, guideId, objectPath, expectedSize, expectedType, filename, actor }) {
      const created = rows(await db.from('guide_assets').insert({
        id,
        guide_id: guideId,
        object_path: objectPath,
        status: 'pending',
        expected_size: expectedSize,
        expected_type: expectedType,
        filename,
        created_by: actor,
        created_at: now(),
      }).select('*'));
      return created[0];
    },

    async getAsset(id) {
      const found = rows(await db.from('guide_assets').select('*').eq('id', id).limit(1));
      return found[0] || null;
    },

    async listAssets(guideId) {
      return rows(await db.from('guide_assets').select('*')
        .eq('guide_id', guideId).order('created_at', { ascending: false }).limit(100));
    },

    async markAssetReady(id, { size, contentType }) {
      const updated = rows(await db.from('guide_assets').update({
        status: 'ready',
        size,
        content_type: contentType,
        ready_at: now(),
      }).eq('id', id).eq('status', 'pending').select('*'));
      if (updated.length) return updated[0];
      const existing = await this.getAsset(id);
      if (!existing) fail('not_found', 404);
      if (existing.status !== 'ready') fail('upload_pending', 409);
      return existing;
    },
  };
}
