import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createAssistant } from '../core/query-router.mjs';

export function startCliRepl({ assistant = createAssistant(), args = process.argv.slice(2) } = {}) {
  // 单次查询模式：node bot/cli-repl.mjs "/查 水瓶β"
  if (args.length > 0) {
    const input = args.join(' ').trim();
    const reply = assistant.handleMessage(input, { mentioned: true, adapter: 'cli', userId: 'local-cli' });
    console.log(reply || '（无匹配回复，可试试 /帮助）');
    return;
  }

  const snap = assistant.store.get();
  console.log('==================================================');
  console.log(' 崩坏学园2 攻略与群机器人 · 本地交互调试端 (CLI)');
  console.log(` 社团私有库: ${snap.guild.mounted ? `已挂载 (${snap.guild.meta?.name || snap.guildDataDir})` : '未挂载 (仅公共攻略库)'}`);
  console.log(' 输入 /帮助 查看指令，输入 exit 或 Ctrl+C 退出');
  console.log('==================================================');

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: '群聊模拟 > ',
  });

  rl.prompt();
  rl.on('line', line => {
    const trimmed = line.trim();
    if (!trimmed) {
      rl.prompt();
      return;
    }
    if (['exit', 'quit', '/exit', '/quit'].includes(trimmed.toLowerCase())) {
      rl.close();
      return;
    }
    const reply = assistant.handleMessage(trimmed, {
      mentioned: false,
      allowPassiveQa: true,
      adapter: 'cli',
      userId: 'local-cli',
    });
    if (reply) {
      console.log(`\n${reply}\n`);
    } else {
      console.log('（未触发机器人回复；群指令请加 / 前缀，如 /帮助、/查 水瓶β）\n');
    }
    rl.prompt();
  });

  rl.on('close', () => {
    console.log('已退出本地调试端。');
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  startCliRepl();
}
