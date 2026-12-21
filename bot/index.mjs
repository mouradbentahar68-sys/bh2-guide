import { getConfig } from '../config/env.mjs';
import { createAssistant } from '../core/query-router.mjs';
import { startCliRepl } from './cli-repl.mjs';
import { startOneBotAdapter } from './adapters/onebot-v11.mjs';
import { startWebhookAdapter } from './adapters/webhook.mjs';

const config = getConfig();
const assistant = createAssistant();

const adapter = (process.argv[2] || config.botAdapter || 'cli').toLowerCase();

if (adapter === 'cli') {
  startCliRepl({ assistant, args: process.argv.slice(3) });
} else if (adapter === 'onebot') {
  startOneBotAdapter({ assistant, config });
} else if (adapter === 'webhook') {
  startWebhookAdapter({ assistant, config });
} else {
  console.error(`未知 BOT_ADAPTER="${adapter}"，支持：cli | onebot | webhook`);
  process.exit(1);
}
