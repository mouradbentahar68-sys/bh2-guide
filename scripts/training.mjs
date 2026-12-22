import { readFileSync } from 'node:fs';
import { createLab } from '../public/a06/lab.js';

const usage = `A06 配装理论对比

  node scripts/training.mjs preset
  node scripts/training.mjs validate
  node scripts/training.mjs search <关键词> [--limit N]
  node scripts/training.mjs simulate [配置文件 | JSON 对象 | -]
  node scripts/training.mjs compare  [配置文件 | JSON 数组 | -]
  node scripts/training.mjs sweep    [配置文件 | JSON 对象 | -]

省略输入时读取管道，- 表示标准输入。simulate 无输入时使用预设。
未指定的顶层字段沿用预设。时间按战斗秒数填写，武器槽从 0 开始。
成功返回 JSON，错误写入 stderr。更多示例见 docs/training.md。`;

function loadLab() {
  const path = new URL('../public/data/merged.json', import.meta.url);
  let items;
  try {
    items = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }
  if (!Array.isArray(items) || !items.length) {
    throw new Error('缺少有效的 public/data/merged.json，请先运行 npm run update -- --data-only');
  }
  return createLab(items);
}

function readConfig(arg, batch) {
  let text;
  if (arg === '-' || arg === undefined) {
    text = arg === undefined && process.stdin.isTTY ? '' : readFileSync(0, 'utf8');
  } else if (/^\s*(\{|\[)/.test(arg)) {
    text = arg;
  } else {
    text = readFileSync(arg, 'utf8');
  }
  if (!text.trim()) {
    if (arg === undefined && !batch) return {};
    throw new Error('未收到配置，请提供 JSON 文件、行内 JSON 或标准输入');
  }

  try {
    return JSON.parse(text.trim());
  } catch (error) {
    throw new Error(`配置 JSON 解析失败，${error.message}`);
  }
}

function run(command, args) {
  switch (command) {
    case 'preset':
    case 'validate': {
      if (args.length) throw new Error(`${command} 不接受参数`);
      const lab = loadLab();
      return command === 'validate' ? lab.validate() : lab.preset;
    }
    case 'search': {
      const [query, option, count] = args;
      if (!query?.trim() || args.length > 3 || (count !== undefined && option !== '--limit')) {
        throw new Error('用法：search <关键词> [--limit N]');
      }
      const limit = option === undefined ? undefined : Number(option === '--limit' ? count : option);
      return loadLab().search(query.trim(), limit);
    }
    case 'sweep':
    case 'simulate':
    case 'compare': {
      if (args.length > 1) throw new Error(`${command} 只接受一份 JSON 输入`);
      const config = readConfig(args[0], command === 'compare');
      return loadLab()[command](config);
    }
    default:
      throw new Error('未知命令，请运行 node scripts/training.mjs --help 查看用法');
  }
}

const [command, ...args] = process.argv.slice(2);
if (!command || ['help', '--help', '-h'].includes(command) || ['--help', '-h'].includes(args[0])) {
  console.log(usage);
} else {
  try {
    console.log(JSON.stringify(run(command, args)));
  } catch (error) {
    console.error(JSON.stringify({ error: error.message }));
    process.exitCode = 1;
  }
}
