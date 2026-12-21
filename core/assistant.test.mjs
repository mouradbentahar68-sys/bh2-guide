import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAssistant } from './query-router.mjs';
import { extractOneBotMessage } from '../bot/adapters/onebot-v11.mjs';
import { startWebhookAdapter } from '../bot/adapters/webhook.mjs';
import { PROJECT_ROOT } from '../config/env.mjs';

test('纯公共模式：查装备、别名、消歧、配装、下位替代、商店与未挂载社团提示', () => {
  const assistant = createAssistant({
    root: PROJECT_ROOT,
    guildDataDir: path.join(os.tmpdir(), `bh2-nonexistent-guild-${Date.now()}`),
  });

  // 普通群聊闲聊不触发刷屏
  assert.equal(assistant.handleMessage('今天出了个金光'), null);

  // 查装备（含别名）
  const equipReply = assistant.handleMessage('/查 水瓶β');
  assert.match(equipReply, /空想星灵·水瓶β/);

  const aliasReply = assistant.handleMessage('/查 黑星');
  assert.match(aliasReply, /誓约的黑星/);

  // 同名同最高星级不瞎猜
  const ambigReply = assistant.handleMessage('/查 倪克斯之眼');
  assert.match(ambigReply, /存在多件同星级装备/);

  // 公共配装
  const buildReply = assistant.handleMessage('/配装 水瓶');
  assert.match(buildReply, /\[公共攻略\]/);
  assert.match(buildReply, /空想星灵·水瓶/);

  // 查下位替代（通过外号黑天鹅命中奥吉莉亚的羽翼）
  const altReply = assistant.handleMessage('/替代 黑天鹅');
  assert.match(altReply, /结缘樱树下/);

  // 查垃圾屋与万神屋
  assert.match(assistant.handleMessage('/垃圾屋'), /T1 必换/);
  assert.match(assistant.handleMessage('/垃圾屋 闪电杯'), /T2 · 推荐/);
  assert.match(assistant.handleMessage('/万神屋 猫猫球'), /猫猫快乐球/);

  // 查机制
  assert.match(assistant.handleMessage('/link'), /裁决（全伤害%）/);

  // 未挂载社团私有目录时友好提示
  assert.match(assistant.handleMessage('/团规'), /尚未挂载社团私有团规/);
  assert.match(assistant.handleMessage('/作业'), /尚未配置社团团战作业/);
});

test('挂载 guild-data 后：私有配装、私有问答、私有别名优先级高于公共库，支持热更新与管理员鉴权', () => {
  const tempGuildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh2-guild-test-'));
  try {
    fs.cpSync(path.join(PROJECT_ROOT, 'guild-data.example'), tempGuildDir, { recursive: true });

    // 写入一条与公共 FAQ 同关键词的社团问答，以及自定义外号覆盖
    const qaFile = path.join(tempGuildDir, 'qa.json');
    const qaList = JSON.parse(fs.readFileSync(qaFile, 'utf8'));
    qaList.push({
      id: 'override-trash',
      keywords: ['垃圾屋推荐'],
      question: '本团垃圾屋兑换建议',
      answer: '团战期先留 8000 共鸣等群公告确认缺哪件辅助再换！',
    });
    fs.writeFileSync(qaFile, JSON.stringify(qaList, null, 2));

    fs.writeFileSync(
      path.join(tempGuildDir, 'aliases.json'),
      JSON.stringify({ aliases: { '团宠武器': ['雷鸣萨迦'] } }, null, 2),
    );

    const assistant = createAssistant({
      root: PROJECT_ROOT,
      guildDataDir: tempGuildDir,
      adminUsers: ['10001'],
    });

    // 1. 同 id 配装（aquarius-spray）被社团版覆盖
    const buildReply = assistant.handleMessage('/配装 水瓶');
    assert.match(buildReply, /\[社团私有\]/);
    assert.match(buildReply, /社团团战特调版/);

    // 2. 同关键词问答优先命中社团 qa.json
    const qaReply = assistant.handleMessage('/问答 垃圾屋推荐');
    assert.match(qaReply, /\[社团私有\]/);
    assert.match(qaReply, /先留 8000 共鸣/);

    // 3. 社团自定义别名生效
    const aliasReply = assistant.handleMessage('/查 团宠武器');
    assert.match(aliasReply, /雷鸣萨迦/);

    // 4. 团规与团战作业可读
    assert.match(assistant.handleMessage('/团规'), /示例社团 · 团规/);
    assert.match(assistant.handleMessage('/作业'), /示例期团战/);
    assert.match(assistant.handleMessage('/作业 3'), /终阶 Boss/);

    // 5. 管理员权限控制与热重载
    const denied = assistant.handleMessage('/重载', { userId: '99999', adapter: 'onebot' });
    assert.match(denied, /无权限/);

    fs.writeFileSync(path.join(tempGuildDir, 'rules.md'), '# 新版团规\n每天记得摸鱼和出刀。');
    const reloaded = assistant.handleMessage('/重载', { userId: '10001', adapter: 'onebot' });
    assert.match(reloaded, /已重新加载/);
    assert.match(assistant.handleMessage('/团规'), /新版团规/);
  } finally {
    fs.rmSync(tempGuildDir, { recursive: true, force: true });
  }
});

test('OneBot v11 消息段与 CQ 码解析', () => {
  const segEvent = {
    self_id: 123456,
    message: [
      { type: 'at', data: { qq: '123456' } },
      { type: 'text', data: { text: ' 查 水瓶β ' } },
    ],
  };
  assert.deepEqual(extractOneBotMessage(segEvent), { text: '查 水瓶β', mentioned: true });

  const cqEvent = {
    self_id: 123456,
    raw_message: '[CQ:at,qq=123456] /替代 黑天鹅',
  };
  assert.deepEqual(extractOneBotMessage(cqEvent), { text: '/替代 黑天鹅', mentioned: true });
});

test('Webhook 适配器：鉴权、群白名单与问答返回', async () => {
  const assistant = createAssistant({
    root: PROJECT_ROOT,
    guildDataDir: path.join(PROJECT_ROOT, 'guild-data.example'),
  });
  const port = 4500 + Math.floor(Math.random() * 400);
  const server = startWebhookAdapter({
    assistant,
    config: {
      webhookHost: '127.0.0.1',
      webhookPort: port,
      webhookSecret: 'unit-test-secret',
      botAllowedGroups: ['888001'],
    },
  });

  try {
    await new Promise(resolve => {
      if (server.listening) resolve();
      else server.once('listening', resolve);
    });

    // 未带密钥返回 401
    const unauth = await fetch(`http://127.0.0.1:${port}/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: '/团规', groupId: '888001' }),
    });
    assert.equal(unauth.status, 401);

    // 非白名单群自动忽略
    const ignored = await fetch(`http://127.0.0.1:${port}/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-webhook-secret': 'unit-test-secret',
      },
      body: JSON.stringify({ text: '/团规', groupId: '999999' }),
    });
    const ignoredJson = await ignored.json();
    assert.equal(ignoredJson.ignored, true);

    // 白名单群正常返回
    const okRes = await fetch(`http://127.0.0.1:${port}/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-webhook-secret': 'unit-test-secret',
      },
      body: JSON.stringify({ text: '/替代 黑天鹅', groupId: '888001' }),
    });
    const okJson = await okRes.json();
    assert.equal(okJson.ok, true);
    assert.match(okJson.reply, /结缘樱树下/);
  } finally {
    server.close();
  }
});
