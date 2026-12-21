const BASE = '/functions/v1/app';

export class ApiError extends Error {
  constructor(code, status, payload = {}) {
    super(code);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.payload = payload;
  }
}

async function request(path, { method = 'GET', body, headers = {}, signal } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    credentials: 'same-origin',
    signal,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let payload = {};
  try { payload = await response.json(); } catch { payload = {}; }
  if (!response.ok) throw new ApiError(payload.error || 'request_failed', response.status, payload);
  return payload;
}

export const api = {
  session: () => request('/api/session'),
  authLogin: body => request('/api/auth/login', { method: 'POST', body }),
  authRegister: body => request('/api/auth/register', { method: 'POST', body }),
  authLogout: () => request('/api/auth/logout', { method: 'POST', body: {} }),
  listPublished: () => request('/api/guides'),
  getPublished: slug => request(`/api/guides/${encodeURIComponent(slug)}`),
  listAdminGuides: () => request('/api/admin/guides'),
  getGuide: id => request(`/api/admin/guides/${encodeURIComponent(id)}`),
  createGuide: (body, idempotencyKey) => request('/api/admin/guides', {
    method: 'POST', body, headers: { 'idempotency-key': idempotencyKey },
  }),
  saveGuide: (id, body) => request(`/api/admin/guides/${encodeURIComponent(id)}`, { method: 'PUT', body }),
  submitGuide: (id, baseVersion) => request(`/api/admin/guides/${encodeURIComponent(id)}/submit`, { method: 'POST', body: { baseVersion } }),
  publishGuide: (id, baseVersion) => request(`/api/admin/guides/${encodeURIComponent(id)}/publish`, { method: 'POST', body: { baseVersion } }),
  guideHistory: id => request(`/api/admin/guides/${encodeURIComponent(id)}/history`),
  restoreGuide: (id, body) => request(`/api/admin/guides/${encodeURIComponent(id)}/restore`, { method: 'POST', body }),
  listAdmins: () => request('/api/admin/admins'),
  saveAdmin: (userId, body) => request(`/api/admin/admins/${encodeURIComponent(userId)}`, { method: 'POST', body }),
  deleteAdmin: userId => request(`/api/admin/admins/${encodeURIComponent(userId)}`, { method: 'DELETE' }),
  listAssets: guideId => request(`/api/admin/guides/${encodeURIComponent(guideId)}/assets`),
  createAssetIntent: (guideId, body) => request(`/api/admin/guides/${encodeURIComponent(guideId)}/assets`, { method: 'POST', body }),
  completeAsset: id => request(`/api/admin/assets/${encodeURIComponent(id)}/complete`, { method: 'POST', body: {} }),
};

export async function uploadAsset(apiClient, guideId, file) {
  const intent = await apiClient.createAssetIntent(guideId, {
    filename: file.name,
    size: file.size,
    contentType: file.type || 'application/octet-stream',
  });
  let transferUnknown = false;
  try {
    const response = await fetch(intent.signedUrl, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'content-type': file.type || 'application/octet-stream' },
      body: file,
    });
    if (!response.ok) transferUnknown = true;
  } catch {
    transferUnknown = true;
  }
  try {
    const completed = await apiClient.completeAsset(intent.asset.id);
    return completed.asset;
  } catch (error) {
    if (transferUnknown) {
      error.payload = { ...error.payload, assetId: intent.asset.id, signedUrl: intent.signedUrl, file };
    }
    throw error;
  }
}

export function loginUrl() {
  return '/editor.html';
}
