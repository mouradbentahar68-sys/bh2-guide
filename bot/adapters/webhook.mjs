import http from 'node:http';
import crypto from 'node:crypto';

function safeSecretMatch(provided, expected) {
  const a = Buffer.from(String(provided || ''));
  const b = Buffer.from(String(expected || ''));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function startWebhookAdapter({ assistant, config }) {
  const allowedGroups = new Set((config.botAllowedGroups || []).map(String));
  const secret = config.webhookSecret || '';

  const server = http.createServer(async (req, res) => {
    const send = (status, body) => {
      const json = Buffer.from(JSON.stringify(body));
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': json.length,
      });
      res.end(json);
    };

    try {
      const url = new URL(req.url, 'http://localhost');

      if (url.pathname === '/health' && req.method === 'GET') {
        const snap = assistant.store.get();
        return send(200, {
          ok: true,
          guildMounted: snap.guild.mounted,
          customCommandCount: snap.guild.commands.length,
        });
      }

      if (url.pathname === '/webhook' && req.method === 'POST') {
        if (secret) {
          const authHeader = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
          const headerSecret = String(req.headers['x-webhook-secret'] || authHeader);
          if (!safeSecretMatch(headerSecret, secret)) {
            return send(401, { ok: false, error: 'unauthorized' });
          }
        }

        const chunks = [];
        let total = 0;
        for await (const chunk of req) {
          total += chunk.length;
          if (total > 256 * 1024) return send(413, { ok: false, error: 'payload_too_large' });
          chunks.push(chunk);
        }
        const payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        const groupId = payload.groupId ? String(payload.groupId) : '';
        if (groupId && allowedGroups.size > 0 && !allowedGroups.has(groupId)) {
          return send(200, { ok: true, ignored: true, reply: null, images: [] });
        }

        const includeBase64 = Boolean(payload.includeBase64 || url.searchParams.get('includeBase64') === '1');
        const result = await assistant.handleMessage(String(payload.text || ''), {
          mentioned: payload.mentioned ?? false,
          userId: payload.userId ? String(payload.userId) : '',
          groupId,
          senderRole: String(payload.senderRole || payload.role || ''),
          senderName: String(payload.senderName || ''),
          atUsers: Array.isArray(payload.atUsers) ? payload.atUsers.map(String) : [],
          images: Array.isArray(payload.images) ? payload.images : [],
          adapter: 'webhook',
        });

        const images = (result?.images || []).map(img => ({
          mime: img.mime,
          url: img.url || '',
          ...(includeBase64 && img.base64 ? { base64: img.base64 } : {}),
        }));
        return send(200, {
          ok: true,
          reply: result?.text ?? null,
          images,
        });
      }

      return send(404, { ok: false, error: 'not_found' });
    } catch (err) {
      return send(400, { ok: false, error: err.message || 'bad_request' });
    }
  });

  server.listen(config.webhookPort, config.webhookHost, () => {
    console.log(`[Webhook Bot] 已监听 http://${config.webhookHost}:${config.webhookPort}/webhook`);
  });

  return server;
}
