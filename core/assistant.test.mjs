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
          version: '13.3',
          sections: [
            { key: 'tier', label: '星灵节奏榜', posts: [{ id: '101', title: '【13.3版本】星灵节奏榜更新' }] },
            { key: 'build', label: '星灵配装表', posts: [{ id: '102', title: '【星灵配装表】12.6版本' }] },
            { key: 'link', label: '使魔 link 搭配', posts: [{ id: '103', title: '【年更系列】使魔link搭配一览表' }] },
            { key: 'mow', label: '割草搭配', posts: [{ id: '104', title: '【割草搭配】一图流内容解析' }] },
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
                  { name: '摩羯', image: 'https://upload-bbs.miyoushe.com/capricorn.png' },
                  { name: '天蝎', image: 'https://upload-bbs.miyoushe.com/scorpio.png' },
                ],
              },
            ],
          };
        }
        return {
          id,
          title: `测试攻略帖-${id}`,
          author: '攻略组崩崩泥头车',
          url: `https://www.miyoushe.com/bh2/article/${id}`,
          images: [`https://upload-bbs.miyoushe.com/${id}.png`],
        };
      },
      async getGuideImage(url) {
        return { buf: FAKE_PNG, type: 'image/webp', file: `/tmp/mock-${path.basename(url)}` };
      },
    },
  });
}

test('无前缀口令模式：直接调泥头车12星灵与专题图、查下位替代、主动避让搞事bot与群聊闲聊', async () => {
  const assistant = createAssistant({
    root: PROJECT_ROOT,
    guildDataDir: path.join(os.tmpdir(), `bh2-nonexistent-guild-${Date.now()}`),
    miyousheService: createMockMiyoushe(),
  });

  // 1. 普通群聊闲聊绝不误触发
  assert.equal(await assistant.handleMessage('今天水瓶打得好爽'), null);
  assert.equal(await assistant.handleMessage('刚去垃圾屋逛了一圈'), null);
  assert.equal(await assistant.handleMessage('主线攻略怎么打'), null);
  assert.equal(await assistant.handleMessage('黑天鹅能替代什么吗'), null);

  // 2. 搞事bot指令全部静默避让，同群不撞车
  for (const gaoshiCmd of [
    '装备卡七海千秋',
    '查询装备 索尔',
    '查询国服玩家1001',
    '绑定国服玩家1001',
    '公主十连',
    '魔女百连',
    '启用图鉴',
    '禁用十连',
    '禁言我',
    'manosaba -l',
  ]) {
    assert.equal(await assistant.handleMessage(gaoshiCmd), null, `应避让搞事bot指令: ${gaoshiCmd}`);
  }

  // 3. 无前缀直接查 12 星灵配装（直接调泥头车米游社配装图）
  const virgo = await assistant.handleMessage('处女配装');
  assert.match(virgo.text, /空想星灵·处女/);
  assert.match(virgo.text, /攻略组崩崩泥头车/);
  assert.equal(virgo.images.length, 1);
  assert.ok(virgo.images[0].base64);

  const aquarius = await assistant.handleMessage('水瓶配装');
  assert.match(aquarius.text, /空想星灵·水瓶/);
  assert.match(aquarius.text, /黑天鹅替代/); // 自动附带本地补充的下位替代提示
  assert.equal(aquarius.images.length, 1);

  // 4. 泥头车专题：节奏榜 / 使魔link / 割草搭配 / 最新测评
  const tier = await assistant.handleMessage('星灵节奏榜');
  assert.match(tier.text, /星灵节奏榜/);
  assert.equal(tier.images.length, 1);

  const link = await assistant.handleMessage('使魔link');
  assert.match(link.text, /使魔 link 搭配/);
  assert.equal(link.images.length, 1);

  const mow = await assistant.handleMessage('割草搭配');
  assert.match(mow.text, /割草搭配/);

  const review = await assistant.handleMessage('最新测评');
  assert.match(review.text, /塞可的注视/);

  // 5. 无前缀查下位替代、垃圾屋、万神屋、外号查词条（且兼容旧 / 前缀）
  assert.match((await assistant.handleMessage('黑天鹅替代')).text, /结缘樱树下/);
  assert.match((await assistant.handleMessage('冰饮下位')).text, /纯澈圣梦/);
  assert.match((await assistant.handleMessage('垃圾屋')).text, /T1 必换/);
  assert.match((await assistant.handleMessage('垃圾屋 闪电杯')).text, /T2 · 推荐/);
  assert.match((await assistant.handleMessage('万神屋 猫猫球')).text, /猫猫快乐球/);
  assert.match((await assistant.handleMessage('查 水瓶β')).text, /空想星灵·水瓶β/);
  assert.match((await assistant.handleMessage('查词条 黑星')).text, /誓约的黑星/);
  assert.match((await assistant.handleMessage('/查 倪克斯之眼')).text, /存在多件同星级装备/);
  assert.match((await assistant.handleMessage('link数值')).text, /裁决（全伤害%）/);
});

test('挂载 guild-data 后：社团私有 JSON 或同名图片优先覆盖泥头车公开图，未覆盖星灵自动回落泥头车', async () => {
  const tempGuildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh2-guild-test-'));
  try {
    fs.cpSync(path.join(PROJECT_ROOT, 'guild-data.example'), tempGuildDir, { recursive: true });
    // 在 guild-data/builds/ 下放一张「处女.png」，模拟社团自己做的配装图覆盖
    fs.writeFileSync(path.join(tempGuildDir, 'builds', '处女.png'), FAKE_PNG);

    const assistant = createAssistant({
      root: PROJECT_ROOT,
      guildDataDir: tempGuildDir,
      miyousheService: createMockMiyoushe(),
      adminUsers: ['10001'],
    });

    // 1. 水瓶命中 guild-data/builds/aquarius-spray.json 社团特调
    const water = await assistant.handleMessage('水瓶配装');
    assert.match(water.text, /\[社团私有\]/);
    assert.match(water.text, /社团团战特调版/);

    // 2. 处女命中 guild-data/builds/处女.png 社团自制配装图
    const virgo = await assistant.handleMessage('处女配装');
    assert.match(virgo.text, /\[社团私有\]/);
    assert.equal(virgo.images.length, 1);
    assert.ok(virgo.images[0].localPath.endsWith('处女.png'));

    // 3. 社团未定制的狮子座，自动回落到泥头车米游社公开配装图
    const leo = await assistant.handleMessage('狮子配装');
    assert.match(leo.text, /\[公共攻略\]/);
    assert.match(leo.text, /攻略组崩崩泥头车/);
    assert.equal(leo.images.length, 1);

    // 4. 无前缀查团规、团战作业与社团自定义口令问答
    assert.match((await assistant.handleMessage('团规')).text, /示例社团 · 团规/);
    assert.match((await assistant.handleMessage('团战作业')).text, /示例期团战/);
    assert.match((await assistant.handleMessage('作业 3')).text, /终阶 Boss/);
    assert.match((await assistant.handleMessage('团战时间')).text, /\[社团私有\]/);

    // 5. 管理员权限控制与热重载
    const denied = await assistant.handleMessage('重载攻略', { userId: '99999', adapter: 'onebot' });
    assert.match(denied.text, /无权限/);

    fs.writeFileSync(path.join(tempGuildDir, 'rules.md'), '# 新版团规\n每天记得按群公告出刀。');
    const reloaded = await assistant.handleMessage('重载攻略', { userId: '10001', adapter: 'onebot' });
    assert.match(reloaded.text, /已重新加载/);
    assert.match((await assistant.handleMessage('团规')).text, /新版团规/);
  } finally {
    fs.rmSync(tempGuildDir, { recursive: true, force: true });
  }
});

test('OneBot v11 消息解析与图文混合消息段构造', () => {
  const segEvent = {
    self_id: 123456,
    message: [
      { type: 'at', data: { qq: '123456' } },
      { type: 'text', data: { text: ' 水瓶配装 ' } },
    ],
  };
  assert.deepEqual(extractOneBotMessage(segEvent), { text: '水瓶配装', mentioned: true });

  const cqEvent = {
    self_id: 123456,
    raw_message: '[CQ:at,qq=123456] 黑天鹅替代',
  };
  assert.deepEqual(extractOneBotMessage(cqEvent), { text: '黑天鹅替代', mentioned: true });

  const built = buildOneBotReplySegments({
    text: '【空想星灵·处女】',
    images: [{ mime: 'image/webp', base64: 'AAAA' }],
  });
  assert.ok(Array.isArray(built));
  assert.equal(built[0].type, 'image');
  assert.equal(built[0].data.file, 'base64://AAAA');
  assert.equal(built[1].type, 'text');
});

test('Webhook 适配器：无前缀指令鉴权、群白名单与图文返回', async () => {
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
    await new Promise(resolve => {
      if (server.listening) resolve();
      else server.once('listening', resolve);
    });

    const okRes = await fetch(`http://127.0.0.1:${port}/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-webhook-secret': 'unit-test-secret',
      },
      body: JSON.stringify({ text: '狮子配装', groupId: '888001' }),
    });
    const okJson = await okRes.json();
    assert.equal(okJson.ok, true);
    assert.match(okJson.reply, /空想星灵·狮子/);
    assert.equal(okJson.images.length, 1);
  } finally {
    server.close();
  }
});
