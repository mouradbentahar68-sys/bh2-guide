import fs from 'node:fs';
import path from 'node:path';

/** 本地文件存储，替代 Qoder Storage；路径限制在 dataDir 内。 */
export function createFileStorage(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const resolve = objectPath => {
    const absolute = path.resolve(dataDir, String(objectPath || ''));
    if (absolute !== dataDir && !absolute.startsWith(dataDir + path.sep)) {
      const error = new Error('invalid_object_path');
      error.code = 'invalid_object_path';
      throw error;
    }
    return absolute;
  };
  return {
    async createSignedUploadUrl(objectPath) {
      const id = String(objectPath).match(/([0-9a-f-]{36})\.[a-z0-9]+$/i)?.[1];
      return { signedUrl: `/functions/v1/app/__local/upload/${id}` };
    },
    async createSignedUrl(objectPath) {
      const id = String(objectPath).match(/([0-9a-f-]{36})\.[a-z0-9]+$/i)?.[1];
      return { signedUrl: `/functions/v1/app/__local/download/${id}` };
    },
    async download(objectPath) {
      const absolute = resolve(objectPath);
      if (!fs.existsSync(absolute)) {
        const error = new Error('storage_object_not_found');
        error.code = 'storage_object_not_found';
        throw error;
      }
      const bytes = fs.readFileSync(absolute);
      return new Response(bytes, { headers: { 'content-type': guessType(absolute), 'content-length': String(bytes.length) } });
    },
    async upload(objectPath, bytes, options = {}) {
      const absolute = resolve(objectPath);
      fs.mkdirSync(path.dirname(absolute), { recursive: true });
      const buffer = Buffer.from(bytes instanceof Uint8Array ? bytes : await new Response(bytes).arrayBuffer());
      fs.writeFileSync(absolute, buffer);
      if (options.contentType) fs.writeFileSync(`${absolute}.type`, options.contentType);
      return { ok: true };
    },
    async remove(paths) {
      for (const objectPath of paths || []) {
        const absolute = resolve(objectPath);
        try { fs.rmSync(absolute, { force: true }); } catch { /* ignore */ }
        try { fs.rmSync(`${absolute}.type`, { force: true }); } catch { /* ignore */ }
      }
      return { ok: true };
    },
    contentType(objectPath) {
      const absolute = resolve(objectPath);
      try {
        return fs.readFileSync(`${absolute}.type`, 'utf8').trim() || guessType(absolute);
      } catch {
        return guessType(absolute);
      }
    },
  };
}

function guessType(file) {
  const extension = path.extname(file).toLowerCase();
  if (extension === '.png') return 'image/png';
  if (extension === '.webp') return 'image/webp';
  if (extension === '.jpg' || extension === '.jpeg') return 'image/jpeg';
  return 'application/octet-stream';
}
