import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAssistant } from './query-router.mjs';
import { createMiyousheService } from './miyoushe-service.mjs';
import { extractOneBotMessage, buildOneBotReplySegments } from '../bot/adapters/onebot-v11.mjs';
import { startWebhookAdapter } from '../bot/adapters/webhook.mjs';
import { PROJECT_ROOT } from '../config/env.mjs';

const FAKE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

function createMockMiyoushe() {
  return createMiyousheService({
    cacheDir: path.join(os.tmpdir(), 'bh2-mock-miyoushe'),
    fetcher: {
      async getGuideList() {
        return {
          author: '攻略组崩崩泥头车',
          version: '13.5',
          sections: [
            { key: 'tier', label: '星灵节奏榜', posts: [{ id: '101', title: '【13.5版本】星灵节奏榜更新' }] },
            { key: 'build', label: '星灵配装表', posts: [{ id: '102', title: '【星灵配装表】12.6版本' }] },
            { key: 'link', label: '使魔 link 搭配', posts: [{ id: '103', title: '【年更系列】使魔link搭配一览表' }] },
            { key: 'mow', label: '割草搭配', posts: [{ id: '104', title: '【割草搭配】一图流内容解析' }] },
            { key: 'trash', label: '垃圾屋推荐表', posts: [{ id: '106', title: '【13.5版本】 垃圾屋推荐兑换表' }] },
            { key: 'review', label: '装备测评', posts: [{ id: '105', title: '【塞可的注视·测评】战未来' }] },
          ],
        };
      },
      async getGuidePost(id) {
        if (id === '102') {
          return {
            id: '102',
            title: '【星灵配装表】12.6版本',
            author: '攻略组崩崩泥头车',
            url: 'https://www.miyoushe.com/bh2/article/102',
            images: [],
            builds: [
              {
                name: '攻击力体系',
                stars: [
                  { name: '处女', image: 'https://upload-bbs.miyoushe.com/virgo.png' },
                  { name: '金牛', image: 'https://upload-bbs.miyoushe.com/taurus.png' },
                  { name: '白羊', image: 'https://upload-bbs.miyoushe.com/aries.png' },
                ],
              },
              {
                name: '暴击体系',
                stars: [
                  { name: '射手', image: 'https://upload-bbs.miyoushe.com/sagittarius.png' },
                  { name: '狮子', image: 'https://upload-bbs.miyoushe.com/leo.png' },
                  { name: '双鱼', image: 'https://upload-bbs.miyoushe.com/pisces.png' },
                ],
              },
              {
                name: '载弹体系',
                stars: [
                  { name: '水瓶', image: 'https://upload-bbs.miyoushe.com/aquarius.png' },
                ],
              },
            ],
          };
        }
        return {
          id,
          title: `测试攻略帖-${id}`,
          author: id === '106' ? '旗鱼Rkmydca' : '攻略组崩崩泥头车',
          url: `https://www.miyoushe.com/bh2/article/${id}`,
          images: [`https://upload-bbs.miyoushe.com/${id}.jpg`],
        };
      },
      async getGuideImage(url) {
        return { buf: FAKE_PNG, type: 'image/jpeg', file: `/tmp/mock-${path.basename(url)}` };
      },
    },
  });
}

test('核心公开指令：群指令菜单（隐藏刷新攻略）、12星灵、垃圾屋推荐表与防闲聊误触', async () => {
  const assistant = createAssistant({
    root: PROJECT_ROOT,
    guildDataDir: path.join(os.tmpdir(), `bh2-nonexistent-guild-${Date.now()}`),
    miyousheService: createMockMiyoushe(),
  });

  // 1. 闲聊与无会话时的纯数字绝不误触发
  assert.equal(await assistant.handleMessage('今天水瓶打得好爽'), null);
  assert.equal(await assistant.handleMessage('刚去垃圾屋逛了一圈'), null);
  assert.equal(await assistant.handleMessage('2'), null);
  assert.equal(await assistant.handleMessage('装备卡七海千秋'), null);
  assert.equal(await assistant.handleMessage('公主十连'), null);

  // 2. 「群指令」不展示管理员专用的「刷新攻略」
  const help = await assistant.handleMessage('群指令');
  assert.match(help.text, /群指令一览/);
  assert.match(help.text, /查询装备/);
  assert.match(help.text, /垃圾屋/);
  assert.doesNotMatch(help.text, /刷新攻略/);

  // 3. 12 星灵、节奏榜、使魔link、割草搭配、垃圾屋 均直接返回纯图
  for (const cmd of ['处女配装', '水瓶配装', '星灵节奏榜', '使魔link', '割草搭配', '垃圾屋']) {
    const res = await assistant.handleMessage(cmd);
    assert.ok(res, `应响应指令 ${cmd}`);
    assert.equal(res.text, '');
    assert.equal(res.images.length, 1);
    assert.ok(res.images[0].base64);
  }

  const review = await assistant.handleMessage('最新测评');
  assert.match(review.text, /塞可的注视/);
});

test('查询装备<装备名>：多结果编号列表、1分钟内按用户/群隔离选号、超时自动失效与单结果直出', async () => {
  let clock = 1_000_000;
  const assistant = createAssistant({
    root: PROJECT_ROOT,
    guildDataDir: path.join(os.tmpdir(), `bh2-nonexistent-guild-${Date.now()}`),
    miyousheService: createMockMiyoushe(),
    now: () => clock,
  });

  const ctxA = { adapter: 'onebot', groupId: '7001', userId: '2001' };
  const ctxOtherUser = { adapter: 'onebot', groupId: '7001', userId: '2002' };

  // 1. 多结果匹配：查询装备莱茵 -> 返回候选卡片或编号列表
  const listReply = await assistant.handleMessage('查询装备莱茵', ctxA);
  assert.ok(listReply);
  assert.ok(listReply.images.length === 1 || /1\.\s*莱茵/.test(listReply.text));

  // 其他群员发数字 "2" 不应串号触发
  assert.equal(await assistant.handleMessage('2', ctxOtherUser), null);

  // 越界数字不应触发
  assert.equal(await assistant.handleMessage('29', ctxA), null);

  // 2. 同一群员 1 分钟内发 "1" -> 返回装备详情图鉴卡
  const pick1 = await assistant.handleMessage('1', ctxA);
  assert.ok(pick1);
  assert.ok(pick1.images.length === 1 || /莱茵/.test(pick1.text));

  // 3. 超过 1 分钟后发 "2" -> 会话过期，静默忽略
  clock += 61_000;
  assert.equal(await assistant.handleMessage('2', ctxA), null);

  // 4. 唯一匹配（如「查询装备空想星灵·水瓶β」）直接返回图鉴卡，无需选号
  const direct = await assistant.handleMessage('查询装备空想星灵·水瓶β', ctxA);
  assert.ok(direct);
  assert.ok(direct.images.length === 1 || /空想星灵·水瓶β/.test(direct.text));
});

test('社团自定义指令（guild-data）：支持自定义团规/作业，并可覆盖垃圾屋与星灵配装图，管理员刷新鉴权', async () => {
  const tempGuildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh2-guild-test-'));
  try {
    fs.mkdirSync(path.join(tempGuildDir, 'images'), { recursive: true });
    // 1. 放图即用：覆盖「垃圾屋」和「处女配装」，新增「团战作业」
    fs.writeFileSync(path.join(tempGuildDir, 'images', '垃圾屋.png'), FAKE_PNG);
    fs.writeFileSync(path.join(tempGuildDir, 'images', '处女.png'), FAKE_PNG);
    fs.writeFileSync(path.join(tempGuildDir, 'images', '团战作业.png'), FAKE_PNG);

    // 2. commands.json 自定义文字指令「团规」
    fs.writeFileSync(
      path.join(tempGuildDir, 'commands.json'),
      JSON.stringify([
        { triggers: ['团规', '社团规则'], text: '本团团规：按时出刀，有事请假。' },
      ], null, 2),
    );

    const assistant = createAssistant({
      root: PROJECT_ROOT,
      guildDataDir: tempGuildDir,
      miyousheService: createMockMiyoushe(),
      adminUsers: ['10001'],
    });

    // 团规（自定义文字）与团战作业（自定义图片）生效
    const rules = await assistant.handleMessage('团规');
    assert.match(rules.text, /按时出刀/);

    const war = await assistant.handleMessage('团战作业');
    assert.equal(war.images.length, 1);
    assert.ok(war.images[0].localPath.endsWith('团战作业.png'));

    // 社团「垃圾屋.png」与「处女.png」优先覆盖默认社区图
    const trash = await assistant.handleMessage('垃圾屋');
    assert.equal(trash.images.length, 1);
    assert.ok(trash.images[0].localPath.endsWith('垃圾屋.png'));

    const virgo = await assistant.handleMessage('处女配装');
    assert.equal(virgo.images.length, 1);
    assert.ok(virgo.images[0].localPath.endsWith('处女.png'));

    // 未覆盖的狮子座依然走社区默认图
    const leo = await assistant.handleMessage('狮子配装');
    assert.equal(leo.images.length, 1);
    assert.ok(leo.images[0].localPath.includes('mock-leo.png'));

    // 群指令自动汇总展示社团自定义指令，仍不展示「刷新攻略」
    const help = await assistant.handleMessage('群指令');
    assert.match(help.text, /团规/);
    assert.match(help.text, /团战作业/);
    assert.doesNotMatch(help.text, /刷新攻略/);

    // 非管理员发「刷新攻略」静默忽略，管理员正常刷新
    assert.equal(await assistant.handleMessage('刷新攻略', { userId: '99999', adapter: 'onebot' }), null);
    const reloaded = await assistant.handleMessage('刷新攻略', { userId: '10001', adapter: 'onebot' });
    assert.match(reloaded.text, /已刷新配置/);
  } finally {
    fs.rmSync(tempGuildDir, { recursive: true, force: true });
  }
});

test('OneBot v11 消息解析与 Webhook 适配器验证', async () => {
  assert.deepEqual(
    extractOneBotMessage({ self_id: 123, raw_message: '[CQ:at,qq=123] 查询装备莱茵' }),
    { text: '查询装备莱茵', mentioned: true },
  );
  const built = buildOneBotReplySegments({ text: '', images: [{ mime: 'image/png', base64: 'AAAA' }] });
  assert.deepEqual(built, [{ type: 'image', data: { file: 'base64://AAAA' } }]);

  const assistant = createAssistant({
    root: PROJECT_ROOT,
    guildDataDir: path.join(PROJECT_ROOT, 'guild-data.example'),
    miyousheService: createMockMiyoushe(),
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
    await new Promise(resolve => (server.listening ? resolve() : server.once('listening', resolve)));
    const okRes = await fetch(`http://127.0.0.1:${port}/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-webhook-secret': 'unit-test-secret' },
      body: JSON.stringify({ text: '团规', groupId: '888001' }),
    });
    const okJson = await okRes.json();
    assert.equal(okJson.ok, true);
    assert.match(okJson.reply, /团战开启期间/);
  } finally {
    server.close();
  }
});
