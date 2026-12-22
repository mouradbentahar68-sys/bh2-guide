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
            {
              key: 'beta',
              label: '先遣服装备速览',
              posts: [
                { id: '107', title: '11月6日 先遣服13.5Beta1 装备更新一图流速览' },
                { id: '108', title: '9月4日 先遣服13.4Beta1 装备更新一图流速览' },
              ],
            },
            {
              key: 'cg',
              label: '版本CG更新',
              posts: [
                { id: '109', title: '10月14日 13.4版本 CG&立绘更新' },
                { id: '110', title: '9月15日 13.3版本 CG&立绘更新' },
              ],
            },
            {
              key: 'art',
              label: '版本立绘更新',
              posts: [
                { id: '111', title: '11月26日 13.4版本 立绘更新' },
                { id: '109', title: '10月14日 13.4版本 CG&立绘更新' },
                { id: '112', title: '9月4日 先遣服13.4Beta 立绘更新' },
              ],
            },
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
        if (id === '109') {
          return {
            id: '109',
            title: '10月14日 13.4版本 CG&立绘更新',
            author: '_红豆_',
            url: 'https://www.miyoushe.com/bh2/article/109',
            images: [
              'https://upload-bbs.miyoushe.com/tachie-1.png',
              'https://upload-bbs.miyoushe.com/tachie-2.png',
              'https://upload-bbs.miyoushe.com/login-cg.png',
            ],
            ops: [
              { insert: { image: 'https://upload-bbs.miyoushe.com/tachie-1.png' }, attributes: { width: 1024, height: 1024 } },
              { insert: { image: 'https://upload-bbs.miyoushe.com/tachie-2.png' }, attributes: { width: 2048, height: 2048 } },
              { insert: { image: 'https://upload-bbs.miyoushe.com/login-cg.png' }, attributes: { width: 2048, height: 1152 } },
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
  assert.equal(await assistant.handleMessage('公主十连'), null);
  assert.equal(await assistant.handleMessage('我今天打了13.5万分'), null);

  // 2. 「群指令」不展示管理员专用的「刷新攻略」
  const help = await assistant.handleMessage('群指令');
  assert.match(help.text, /群指令一览/);
  assert.match(help.text, /查询装备/);
  assert.match(help.text, /垃圾屋/);
  assert.doesNotMatch(help.text, /刷新攻略/);

  // 3. 12 星灵、节奏榜、使魔link、割草搭配、垃圾屋、先遣服版本、最新登录CG与立绘更新 均直接返回纯图
  for (const cmd of ['处女配装', '水瓶配装', '星灵节奏榜', '使魔link', '割草搭配', '垃圾屋', '查询13.5', '查询13.5Beta1', '先遣服', '测试服', 'cg', 'CG', '登录cg', '13.3cg', '立绘更新', '13.4立绘', '先遣服立绘']) {
    const res = await assistant.handleMessage(cmd);
    assert.ok(res, `应响应指令 ${cmd}`);
    assert.equal(res.text, '');
    assert.ok(res.images.length >= 1);
    assert.ok(res.images[0].base64);
  }

  // 验证混合 CG&立绘帖中：发 cg 只抽横版 16:9 登录 CG（1张），发 13.4立绘（命中111）或从混合帖提取时不混入横版 CG
  const loginCgOnly = await assistant.handleMessage('cg');
  assert.equal(loginCgOnly.images.length, 1);
  assert.match(loginCgOnly.images[0].url, /login-cg\.png/);

  const betaMiss = await assistant.handleMessage('查询19.9');
  assert.match(betaMiss.text, /暂未查到 19\.9.*13\.5/);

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

test('群内对话式自定义规则：有人发[关键词]A你回B（支持附图）、不再回复、按群隔离与权限校验', async () => {
  const tempGuildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh2-chat-rules-'));
  const ALT_PNG = Buffer.concat([FAKE_PNG, Buffer.from('extra')]);
  try {
    const assistant = createAssistant({
      root: PROJECT_ROOT,
      guildDataDir: tempGuildDir,
      miyousheService: createMockMiyoushe(),
      imageFetcher: async url => (url.includes('alt') ? ALT_PNG : FAKE_PNG),
    });

    const ownerG1 = { adapter: 'onebot', groupId: '9001', userId: '3001', senderRole: 'owner' };
    const memberG1 = { adapter: 'onebot', groupId: '9001', userId: '3002', senderRole: 'member' };
    const memberG2 = { adapter: 'onebot', groupId: '9002', userId: '4001', senderRole: 'member' };

    // 1. 普通群员日常包含「有人发」「不再回复」的闲聊不误触；无权限设置时明确拦截
    assert.equal(await assistant.handleMessage('刚才有人发红包啦', memberG1), null);
    assert.equal(await assistant.handleMessage('不再回复无关话题', memberG1), null);
    const denied = await assistant.handleMessage('有人发关键词团战你回今晚出刀', memberG1);
    assert.match(denied.text, /仅群主或管理员/);

    // 2. 群主/管理员通过「有人发关键词xxx你回[附图]」添加包含匹配图片规则
    const addKw = await assistant.handleMessage('有人发关键词团战作业你回', {
      ...ownerG1,
      images: [{ url: 'http://127.0.0.1:3001/file/war1.png' }],
    });
    assert.match(addKw.text, /已添加关键词回复.*团战作业/);

    // 群员句子中包含「团战作业」即可触发并返回图片；另一群不受影响
    const hitKw = await assistant.handleMessage('大佬今天团战作业发一下', memberG1);
    assert.ok(hitKw);
    assert.equal(hitKw.text, '');
    assert.equal(hitKw.images.length, 1);
    assert.ok(hitKw.images[0].base64);
    assert.equal(await assistant.handleMessage('大佬今天团战作业发一下', memberG2), null);

    // 3. 最长关键词优先：再加一条短词「作业」，发「团战作业」仍优先命中更具体的「团战作业」
    await assistant.handleMessage('有人发关键词作业你回记得交作业', ownerG1);
    const hitSpecific = await assistant.handleMessage('本期团战作业在哪', memberG1);
    assert.equal(hitSpecific.images.length, 1);
    const hitShort = await assistant.handleMessage('今天作业写完了', memberG1);
    assert.equal(hitShort.text, '记得交作业');

    // 4. 精确匹配覆盖内置「垃圾屋」，删除后自动恢复默认社区垃圾屋图
    const addTrash = await assistant.handleMessage('有人发垃圾屋你回', {
      ...ownerG1,
      images: [{ url: 'http://127.0.0.1:3001/file/alt-trash.png' }],
    });
    assert.match(addTrash.text, /已添加精确回复.*垃圾屋/);

    const customTrash = await assistant.handleMessage('垃圾屋', memberG1);
    assert.equal(customTrash.images.length, 1);
    assert.ok(customTrash.images[0].localPath.includes('rules-images'));

    // 查看自定义列表与群指令汇总
    const listReply = await assistant.handleMessage('自定义列表', memberG1);
    assert.match(listReply.text, /精确匹配：垃圾屋\[图\]/);
    assert.match(listReply.text, /关键词匹配：团战作业\[图\]、作业/);

    // 普通群员不可删除已存在的规则
    const delDenied = await assistant.handleMessage('不再回复垃圾屋', memberG1);
    assert.match(delDenied.text, /仅群主或管理员/);

    // 管理员更新与删除关键词规则（不会被旧关键词自身拦截）
    const updKw = await assistant.handleMessage('有人发关键词团战作业你回改到明晚八点', ownerG1);
    assert.match(updKw.text, /已更新关键词回复/);
    const afterUpd = await assistant.handleMessage('团战作业呢', memberG1);
    assert.equal(afterUpd.text, '改到明晚八点');
    assert.equal(afterUpd.images.length, 0);

    const delTrash = await assistant.handleMessage('不再回复垃圾屋', ownerG1);
    assert.match(delTrash.text, /已删除精确回复.*垃圾屋/);

    // 删除后发「垃圾屋」回退到默认社区推荐表
    const fallbackTrash = await assistant.handleMessage('垃圾屋', memberG1);
    assert.equal(fallbackTrash.images.length, 1);
    assert.ok(fallbackTrash.images[0].localPath.includes('mock-106.jpg'));

    // 用「不再回复团战作业」（省略“关键词”三字）也可顺畅删除对应关键词规则；删除后退回命中更宽泛的「作业」，再删「作业」后彻底静默
    const delKwFallback = await assistant.handleMessage('不再回复团战作业', ownerG1);
    assert.match(delKwFallback.text, /已删除关键词回复.*团战作业/);
    assert.equal((await assistant.handleMessage('团战作业呢', memberG1)).text, '记得交作业');

    await assistant.handleMessage('不再回复关键词作业', ownerG1);
    assert.equal(await assistant.handleMessage('团战作业呢', memberG1), null);
  } finally {
    fs.rmSync(tempGuildDir, { recursive: true, force: true });
  }
});

test('账号绑定、玩家资料卡、团战/团本逐刀明细与全团统计长图', async () => {
  const tempGuildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh2-society-test-'));
  try {
    const mockFetch = async url => {
      const u = new URL(url);
      const roleId = u.searchParams.get('role_id');
      const srv = u.searchParams.get('server');
      if (u.pathname.endsWith('/getGameRecordCard')) {
        return { async json() { return { retcode: 0, data: { list: [] } }; } };
      }
      if (srv !== 'gf01' || (roleId !== '59367354' && roleId !== '59956221')) {
        return { async json() { return { retcode: 1008, message: '用户信息不匹配', data: null }; } };
      }
      if (u.pathname.endsWith('/index')) {
        return {
          async json() {
            return {
              retcode: 0,
              data: {
                role: { nickname: roleId === '59367354' ? '睡不饱的Neri' : '米川文枝', region: 'gf01', level: 560 },
                stats: { vip_level: 9, play_time: 360000, achieve_count: 377, post_rate: 4446, pet_count: 94, emblem_count: 80, handbook_count: 1823 },
              },
            };
          },
        };
      }
      return {
        async json() {
          return {
            retcode: 0,
            data: {
              profile: {
                id: 33,
                name: '鹿娘园',
                battle_info: {
                  season_id: 18,
                  rank: 1,
                  point: 2900,
                  win_count: 7,
                  history: [
                    {
                      name1: '鹿娘园',
                      name2: '紫苑',
                      id1: 33,
                      id2: 64605,
                      endtime: 1797688800,
                      map_name: '普通模式（九图）',
                      contribute: roleId === '59367354' ? 100 : 0,
                      history: roleId === '59367354'
                        ? [{ enter_time: 180, level_id: 1413, pass_time: 15, contribute_rate: 50 }, { enter_time: 214, level_id: 1413, pass_time: 16, contribute_rate: 50 }]
                        : [],
                    },
                  ],
                },
                level_info: {
                  begin_time: 1797076800,
                  end_time: 1797076883,
                  rank: 2,
                  map_name: '雷电芽衣（特殊）',
                  contribute: 186,
                  history: [{ enter_time: 18, level_id: 6591, pass_time: 0, contribute_rate: 39 }],
                  exists_data: true,
                },
              },
            },
          };
        },
      };
    };

    const assistant = createAssistant({
      root: PROJECT_ROOT,
      guildDataDir: tempGuildDir,
      miyousheService: createMockMiyoushe(),
      miyousheCookie: 'ltuid=1; ltoken=mock;',
      societyFetch: mockFetch,
    });

    const ownerCtx = { adapter: 'onebot', groupId: '777', userId: '1001', senderRole: 'owner', senderName: 'Neri团长' };
    const memberCtx = { adapter: 'onebot', groupId: '777', userId: '1002', senderRole: 'member', senderName: '团员B' };

    // 1. 绑定国服玩家59367354 + 自动探测区服绑定 59956221
    const bind1 = await assistant.handleMessage('绑定国服玩家59367354', ownerCtx);
    assert.match(bind1.text, /绑定成功：睡不饱的Neri.*鹿娘园/);

    const bind2 = await assistant.handleMessage('绑定 59956221', memberCtx);
    assert.match(bind2.text, /绑定成功：米川文枝/);

    // 2. 查询自己 & 查询 @群友
    const selfCard = await assistant.handleMessage('查询自己', ownerCtx);
    assert.ok(selfCard.images.length === 1 || /睡不饱的Neri/.test(selfCard.text));

    const atCard = await assistant.handleMessage('查询', { ...ownerCtx, atUsers: ['1002'] });
    assert.ok(atCard.images.length === 1 || /米川文枝/.test(atCard.text));

    // 3. 团战明细 & 团本明细
    const battleDetail = await assistant.handleMessage('团战明细', ownerCtx);
    assert.ok(battleDetail.images.length === 1 || /C点/.test(battleDetail.text));

    const stageDetail = await assistant.handleMessage('团本明细 @团员', { ...ownerCtx, atUsers: ['1001'] });
    assert.ok(stageDetail.images.length === 1 || /第1关/.test(stageDetail.text));

    // 4. 查询社团 & 查询社团#团战
    const rosterStage = await assistant.handleMessage('查询社团', memberCtx);
    assert.ok(rosterStage.images.length === 1 || /鹿娘园/.test(rosterStage.text));

    const rosterBattle = await assistant.handleMessage('查询社团#团战', memberCtx);
    assert.ok(rosterBattle.images.length === 1 || /鹿娘园/.test(rosterBattle.text));
  } finally {
    fs.rmSync(tempGuildDir, { recursive: true, force: true });
  }
});

test('图鉴增强（装备卡直出、多条件组合搜、查询UP）与群管抽签工具（迎新退群、禁言、roll与骰子）', async () => {
  const tempGuildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh2-pack12-test-'));
  let clock = 5_000_000;
  try {
    const assistant = createAssistant({
      root: PROJECT_ROOT,
      guildDataDir: tempGuildDir,
      miyousheService: createMockMiyoushe(),
      now: () => clock,
      random: () => 0.4,
      upCacheFile: path.join(tempGuildDir, 'up-mock.json'),
      upFetch: async url => ({
        ok: true,
        async json() {
          if (url.includes('pet-map')) {
            return { '礼装核心·红宝石': '魔法红宝石' };
          }
          if (url.endsWith('/high')) {
            return [{ startTime: '2026-10-01 00:00:00', endTime: '2026-10-07 23:59:59', data: ['莱茵的清算', '空想星灵·水瓶'] }];
          }
          if (url.endsWith('/pet')) {
            return [{ startTime: '2024-07-07 00:00:00', endTime: '2024-07-21 23:59:59', data: ['礼装核心·红宝石', '礼装核心·蓝宝石'] }];
          }
          return [];
        },
      }),
    });

    const adminCtx = { adapter: 'onebot', groupId: '8001', userId: '1001', selfId: '9999', senderRole: 'admin' };
    const userCtx = { adapter: 'onebot', groupId: '8001', userId: '2001', selfId: '9999', senderRole: 'member' };

    // 1. 装备卡 <全名> 直出图鉴卡
    const directCard = await assistant.handleMessage('装备卡 莱茵的清算', userCtx);
    assert.ok(directCard);
    assert.ok(directCard.images.length === 1 || /莱茵的清算/.test(directCard.text));

    // 2. 查询装备 / 装备查询 双触发词 + 系列名/类型/关键词多条件组合搜索
    const multiSearch = await assistant.handleMessage('装备查询 角色系 喷雾 莱茵', userCtx);
    assert.ok(multiSearch);
    assert.ok(multiSearch.images.length === 1 || /莱茵/.test(multiSearch.text));

    // 3. 查询up <装备名>（含使魔碎片自动映射，如「查询up魔法红宝石」）
    const upReply = await assistant.handleMessage('查询up 莱茵的清算', userCtx);
    assert.ok(upReply);
    assert.ok(upReply.images.length === 1 || /公主祈愿/.test(upReply.text));

    const petUpReply = await assistant.handleMessage('查询up魔法红宝石', userCtx);
    assert.ok(petUpReply);
    assert.ok(petUpReply.images.length === 1 || /使魔祈愿/.test(petUpReply.text));

    // 3b. 漏字跳字直接命中（如「莱茵清算」→「莱茵的清算」），错别字/同音字触发「猜你想找」候选并支持发编号选卡
    const skipDe = await assistant.handleMessage('查询装备 莱茵清算', userCtx);
    assert.ok(skipDe && skipDe.images.length === 1);

    const typoHint = await assistant.handleMessage('装备查询 红豆年膏汤', userCtx);
    assert.ok(typoHint && typoHint.images.length === 1);
    const pickTypo1 = await assistant.handleMessage('1', userCtx);
    assert.ok(pickTypo1 && pickTypo1.images.length === 1);

    const homophoneHint = await assistant.handleMessage('查询装备 莱因', userCtx);
    assert.ok(homophoneHint && homophoneHint.images.length === 1);

    // 单韵母音节（e/a/o）2字短词同音前缀（如「月娥」→「月蛾蜕魂」）+ 漏虚词叠加同音（如「莱因清算」→「莱茵的清算」）
    const singleVowelHomophone = await assistant.handleMessage('查询装备月娥', userCtx);
    assert.ok(singleVowelHomophone && singleVowelHomophone.images.length === 1);

    const skipDeHomophone = await assistant.handleMessage('查询装备莱因清算', userCtx);
    assert.ok(skipDeHomophone && skipDeHomophone.images.length === 1);

    const upTypo = await assistant.handleMessage('查询up 魔法红保石', userCtx);
    assert.match(upTypo.text, /你是不是要找.*魔法红宝石/);

    // 4. 入群欢迎 / 自己退群（默认开启） / 管理员踢人（默认开启 + 区分 operatorId=0 伪踢人事件）
    const defaultLeave = assistant.handleGroupNotice({
      noticeType: 'group_decrease',
      subType: 'kick', // 模拟部分协议端对主动退群发 sub_type=kick 但 operatorId=0
      groupId: '8001',
      userId: '10002',
      userName: '测试退群玩家',
      operatorId: '0',
    });
    assert.equal(defaultLeave.text, '测试退群玩家(10002)退群了，真的太逊了！');

    await assistant.handleMessage('设置入群欢迎 $at($qq)欢迎加入测试社团，进群请改群备注~', adminCtx);
    const welcome = assistant.handleGroupNotice({
      noticeType: 'group_increase',
      groupId: '8001',
      userId: '10003',
      userName: '测试萌新',
    });
    assert.equal(welcome.text, '@测试萌新(10003)欢迎加入测试社团，进群请改群备注~');
    assert.ok(welcome.segments.some(s => s.type === 'at' && s.data.qq === '10003' && s.data.name === '测试萌新'));

    await assistant.handleMessage('设置踢人信息 $name($qq)被$at移出群聊', adminCtx);
    const kick = assistant.handleGroupNotice({
      noticeType: 'group_decrease',
      subType: 'kick',
      groupId: '8001',
      userId: '10004',
      userName: '测试被踢玩家',
      operatorId: '1001',
      operatorName: '社团管理员',
    });
    assert.equal(kick.text, '测试被踢玩家(10004)被@社团管理员移出群聊');
    assert.ok(kick.segments.some(s => s.type === 'at' && s.data.qq === '1001' && s.data.name === '社团管理员'));

    const previewWelcome = await assistant.handleMessage('测试入群欢迎', { ...adminCtx, senderName: '群主A' });
    assert.match(previewWelcome.text, /@群主A\(1001\)欢迎加入测试社团/);

    await assistant.handleMessage('关闭退群信息', adminCtx);
    assert.equal(
      assistant.handleGroupNotice({ noticeType: 'group_decrease', subType: 'leave', groupId: '8001', userId: '3005', userName: '路人' }),
      null,
    );

    // 5. 禁言 / 闭嘴 / 禁言我 与 开关
    const selfBan = await assistant.handleMessage('禁言我', userCtx);
    assert.deepEqual(selfBan.actions, [{ type: 'ban', userId: '2001', duration: 60 }]);

    const adminBan = await assistant.handleMessage('禁言', { ...adminCtx, atUsers: ['2001'] });
    assert.deepEqual(adminBan.actions, [{ type: 'ban', userId: '2001', duration: 600 }]);

    const adminShut = await assistant.handleMessage('闭嘴', { ...adminCtx, atUsers: ['2001'] });
    assert.deepEqual(adminShut.actions, [{ type: 'ban', userId: '2001', duration: 10 }]);

    await assistant.handleMessage('禁用禁言', adminCtx);
    assert.equal(await assistant.handleMessage('禁言我', userCtx), null);

    // 6. roll 抽签与 3d6 掷骰子（含 1 分钟冷却）
    const rolled = await assistant.handleMessage('roll 1', { ...userCtx, atUsers: ['2001', '2002', '2003'] });
    assert.match(rolled.text, /3 选 1/);
    assert.ok(rolled.segments.some(s => s.type === 'at'));

    const dice1 = await assistant.handleMessage('3d6', userCtx);
    assert.match(dice1.text, /3d6 投掷结果/);
    const diceCool = await assistant.handleMessage('3d6', userCtx);
    assert.match(diceCool.text, /冷却中/);
    clock += 61_000;
    const dice2 = await assistant.handleMessage('1d100', userCtx);
    assert.match(dice2.text, /1d100 投掷结果/);

    // 7. 识图 / 以图搜装备（无图提示 + 真实本地图标识别直出装备卡）
    const noImgReply = await assistant.handleMessage('识图', userCtx);
    assert.match(noImgReply.text, /附带装备图标截图/);

    const sampleIconDir = path.join(PROJECT_ROOT, 'public', 'icons', 'equips');
    if (fs.existsSync(sampleIconDir)) {
      const samplePng = fs.readdirSync(sampleIconDir).find(f => f === '3896.png' || f.endsWith('.png'));
      if (samplePng) {
        const iconBuf = fs.readFileSync(path.join(sampleIconDir, samplePng));
        const imgSearchRes = await assistant.handleMessage('识图', {
          ...userCtx,
          images: [{ base64: iconBuf.toString('base64') }],
        });
        assert.ok(imgSearchRes);
        assert.equal(imgSearchRes.images.length, 1);
      }
    }
  } finally {
    fs.rmSync(tempGuildDir, { recursive: true, force: true });
  }
});

test('OneBot v11 消息解析与 Webhook 适配器验证', async () => {
  assert.deepEqual(
    extractOneBotMessage({
      self_id: 123,
      sender: { role: 'admin', card: '群管A' },
      raw_message: '[CQ:reply,id=99][CQ:at,qq=123][CQ:at,qq=456] 有人发关键词测试你回[CQ:image,file=a.png,url=http://127.0.0.1:3001/file/a.png]',
    }),
    {
      text: '有人发关键词测试你回',
      mentioned: true,
      atAll: false,
      images: [{ url: 'http://127.0.0.1:3001/file/a.png', file: 'a.png' }],
      atUsers: ['456'],
      replyMessageId: '99',
      senderRole: 'admin',
      senderName: '群管A',
    },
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
