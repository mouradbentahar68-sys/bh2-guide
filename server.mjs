import http from 'node:http';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { getConfig } from './config/env.mjs';
import { initGuides, getGuideList, getGuidePost, getGuideImage } from './guides.mjs';
import { createAssistant } from './core/query-router.mjs';

const cfg = getConfig();
const root = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(root, 'public');
const awakenDir = path.join(root, 'cache', 'awaken');
const port = cfg.webPort;
const host = cfg.webHost;
initGuides(path.join(root, 'cache', 'guides'));
const assistant = createAssistant();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
};
const COMPRESS = new Set(['.html', '.js', '.css', '.json', '.svg']);

async function serveFile(res, file, req) {
  const ext = path.extname(file).toLowerCase();
  const stat = await fs.stat(file);
  const type = MIME[ext] || 'application/octet-stream';
  const headers = {
    'Content-Type': type,
    'Cache-Control': ['.json', '.html', '.js', '.css'].includes(ext) ? 'no-cache' : 'public, max-age=86400',
  };
  // Mobile video players probe a byte range before they start playback.
  if (ext === '.mp4') {
    headers['Accept-Ranges'] = 'bytes';
    const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(0, stat.size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
      if (start > end || start >= stat.size) {
        res.writeHead(416, { 'Content-Range': 'bytes */' + stat.size });
        return res.end();
      }
      headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
      headers['Content-Length'] = end - start + 1;
      res.writeHead(206, headers);
      if (req.method === 'HEAD') return res.end();
      createReadStream(file, {start, end}).pipe(res);
      return;
    }
  }
  const accept = req.headers['accept-encoding'] || '';
  if (COMPRESS.has(ext) && accept.includes('gzip')) {
    const body = await fs.readFile(file);
    const gz = zlib.gzipSync(body);
    headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = gz.length;
    res.writeHead(200, headers);
    res.end(gz);
    return;
  }
  headers['Content-Length'] = stat.size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  createReadStream(file).pipe(res);
}

async function proxyAwaken(res, posterId, req) {
  const id = Number(posterId);
  if (!Number.isInteger(id) || id < 0 || id > 100000) return send404(res);
  const file = path.join(awakenDir, `${id}.png`);
  try {
    await fs.access(file);
    return serveFile(res, file, req);
  } catch {}
  try {
    const upstream = `https://api-1256168079.cos.ap-chengdu.myqcloud.com/images/awaken/${1000 + id}.png`;
    const r = await fetch(upstream, {
      headers: { Referer: 'https://redbean.tech/', 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) return send404(res);
    const buf = Buffer.from(await r.arrayBuffer());
    await fs.mkdir(awakenDir, { recursive: true });
    await fs.writeFile(file, buf);
    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Content-Length': buf.length,
      'Cache-Control': 'public, max-age=604800',
    });
    res.end(buf);
  } catch {
    send404(res);
  }
}

function sendJson(res, req, status, data) {
  const body = Buffer.from(JSON.stringify(data));
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' };
  if ((req.headers['accept-encoding'] || '').includes('gzip')) {
    const gz = zlib.gzipSync(body);
    res.writeHead(status, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': gz.length });
    return res.end(gz);
  }
  res.writeHead(status, { ...headers, 'Content-Length': body.length });
  res.end(body);
}

async function handleGuides(res, req, url, pathname) {
  const force = url.searchParams.get('refresh') === '1';
  try {
    if (pathname === '/api/guides') return sendJson(res, req, 200, await getGuideList(force));
    const post = pathname.match(/^\/api\/guides\/post\/(\d+)$/);
    if (post) return sendJson(res, req, 200, await getGuidePost(post[1], force));
    if (pathname === '/proxy/guide-img') {
      const img = await getGuideImage(url.searchParams.get('u') || '', url.searchParams.get('s'));
      if (!img) return send404(res);
      res.writeHead(200, { 'Content-Type': img.type, 'Content-Length': img.buf.length, 'Cache-Control': 'public, max-age=604800' });
      return res.end(img.buf);
    }
    return send404(res);
  } catch (err) {
    if (err.status === 404) return send404(res);
    console.error('guides:', err.message);
    return sendJson(res, req, 502, { error: '米游社暂时连不上，请稍后再试' });
  }
}

function send404(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return send404(res);
    }
    if (pathname === '/calibration' || pathname === '/calibration/') pathname = '/calibration.html';
    if (pathname === '/a06') {
      res.writeHead(302, { Location: '/a06/' + url.search });
      return res.end();
    }

    const awaken = pathname.match(/^\/proxy\/awaken\/(\d+)$/);
    if (awaken) return proxyAwaken(res, awaken[1], req);
    if (pathname.startsWith('/api/guides') || pathname === '/proxy/guide-img') return handleGuides(res, req, url, pathname);

    if (pathname === '/api/knowledge/status' && req.method === 'GET') {
      const data = assistant.store.get();
      return sendJson(res, req, 200, {
        guildMounted: data.guild.mounted,
        customCommandCount: data.guild.commands.length,
        aliasCount: Object.keys(data.aliases).length,
      });
    }

    if (pathname === '/api/knowledge/query' && (req.method === 'GET' || req.method === 'POST')) {
      let q = url.searchParams.get('q') || '';
      if (req.method === 'POST') {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        q = body.q || body.text || q;
      }
      const result = await assistant.handleMessage(q, { mentioned: false, adapter: 'web' });
      const images = (result?.images || []).map(img => ({ mime: img.mime, url: img.url || '' }));
      return sendJson(res, req, 200, { ok: true, query: q, reply: result?.text ?? null, images });
    }

    if (pathname === '/data/local-guides.json' && req.method === 'GET') {
      try {
        const raw = JSON.parse(await fs.readFile(path.join(publicDir, 'data', 'local-guides.json'), 'utf8'));
        const valid = [];
        for (const entry of Array.isArray(raw) ? raw : []) {
          if (!entry?.file) continue;
          const target = path.resolve(publicDir, '.' + entry.file);
          if (!target.startsWith(publicDir + path.sep)) continue;
          try {
            await fs.access(target);
            valid.push(entry);
          } catch {}
        }
        return sendJson(res, req, 200, valid);
      } catch {
        return sendJson(res, req, 200, []);
      }
    }

    if (pathname === '/') pathname = '/index.html';
    const file = path.resolve(publicDir, '.' + pathname);
    if (file !== publicDir && !file.startsWith(publicDir + path.sep)) return send404(res);

    let stat;
    try {
      stat = await fs.stat(file);
    } catch {
      return send404(res);
    }
    if (stat.isDirectory()) return serveFile(res, path.join(file, 'index.html'), req);
    return serveFile(res, file, req);
  } catch (err) {
    console.error(err);
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Server error');
  }
});

server.listen(port, host, () => {
  console.log(`崩坏学园2 本地工具  http://${host}:${port}`);
});
