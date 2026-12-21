import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createAssistant } from '../core/query-router.mjs';

function formatCliReply(reply) {
  if (!reply) return '';
  const lines = [];
  if (reply.text) lines.push(reply.text);
  if (reply.images?.length) {
    for (let i = 0; i < reply.images.length; i++) {
      const img = reply.images[i];
      const loc = img.localPath || img.url || img.mime;
      lines.push(`[图片 ${i + 1}/${reply.images.length}] ${loc}`);
    }
  }
  return lines.join('\n');
}

export async function startCliRepl({ assistant = createAssistant(), args = process.argv.slice(2) } = {}) {
  // 单次查询模式：node bot/cli-repl.mjs "水瓶配装"
  if (args.length > 0) {
    const input = args.join(' ').trim();
    const reply = await assistant.handleMessage(input, { mentioned: false, adapter: 'cli', userId: 'local-cli' });
    console.log(formatCliReply(reply) || '（无匹配回复，日常闲聊或搞事bot指令已自动忽略；可试试「攻略帮助」）');
    return;
  }

  const snap = assistant.store.get();
  console.log('==================================================');
  console.log(' 崩坏学园2 攻略与群机器人 · 本地交互调试端 (无前缀口令模式)');
  console.log(` 社团私有库: ${snap.guild.mounted ? `已挂载 (${snap.guild.meta?.name || snap.guildDataDir})` : '未挂载 (使用泥头车与公共攻略库)'}`);
  console.log(' 直接输入「水瓶配装」「处女配装」「节奏榜」「黑天鹅替代」「攻略帮助」，输入 exit 退出');
  console.log('==================================================');

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: '群聊模拟 > ',
  });

  rl.prompt();
  rl.on('line', async line => {
    const trimmed = line.trim();
    if (!trimmed) {
      rl.prompt();
      return;
    }
    if (['exit', 'quit', '/exit', '/quit'].includes(trimmed.toLowerCase())) {
      rl.close();
      return;
    }
    const reply = await assistant.handleMessage(trimmed, {
      mentioned: false,
      adapter: 'cli',
      userId: 'local-cli',
    });
    if (reply) {
      console.log(`\n${formatCliReply(reply)}\n`);
    } else {
      console.log('（未触发回复：普通群聊与搞事bot指令会自动静默；可输入「攻略帮助」看口令）\n');
    }
    rl.prompt();
  });

  rl.on('close', () => {
    console.log('已退出本地调试端。');
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await startCliRepl();
}
