import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAssistant } from './query-router.mjs';

test('趣味互动 · 嘴臭默认关闭，管理员开启/关闭嘴臭、骂我/骂他/反呛与防连抽去重', async () => {
  const tmpGuild = fs.mkdtempSync(path.join(os.tmpdir(), 'bh2-funtalk-'));
  let clock = 1_000_000;
  try {
    const assistant = createAssistant({
      guildDataDir: tmpGuild,
      now: () => clock,
      random: () => 0.1234,
    });
    const memberCtx = { adapter: 'onebot', groupId: '9001', userId: '10001', senderRole: 'member' };
    const adminCtx = { adapter: 'onebot', groupId: '9001', userId: '88888', senderRole: 'admin' };

    // 1. 默认关闭嘴臭
    const disabledReply = await assistant.handleMessage('骂我', memberCtx);
    assert.ok(disabledReply?.text.includes('未开启嘴臭'));

    // 普通群员无权开启
    const denied = await assistant.handleMessage('开启嘴臭', memberCtx);
    assert.ok(denied?.text.includes('仅群主或管理员'));

    // 2. 管理员开启嘴臭
    const opened = await assistant.handleMessage('开启嘴臭', adminCtx);
    assert.ok(opened?.text.includes('已开启本群「嘴臭」'));

    // 骂我：真实 @ 发送者
    const r1 = await assistant.handleMessage('骂我', memberCtx);
    assert.equal(r1?.segments?.[0]?.type, 'at');
    assert.equal(r1?.segments?.[0]?.data?.qq, '10001');
    assert.ok(r1.text.length > 10);

    // 冷却期内静默防刷屏
    assert.equal(await assistant.handleMessage('骂我', memberCtx), null);

    // 冷却过后骂他@目标，且不连抽同一句
    clock += 15_000;
    const r2 = await assistant.handleMessage('骂他', { ...memberCtx, atUsers: ['20002'] });
    assert.equal(r2?.segments?.[0]?.data?.qq, '20002');
    assert.notEqual(r2.segments[1].data.text, r1.segments[1].data.text);

    // 骂他@机器人自己 -> 反呛发送者
    clock += 15_000;
    const rSelf = await assistant.handleMessage('骂他', { ...memberCtx, mentioned: true, atUsers: [] });
    assert.equal(rSelf?.segments?.[0]?.data?.qq, '10001');

    // 禁止 @全体成员
    clock += 15_000;
    const rAll = await assistant.handleMessage('骂他', { ...memberCtx, atAll: true });
    assert.ok(rAll?.text.includes('@全体成员'));

    // 3. 管理员关闭嘴臭
    clock += 40_000;
    const closed = await assistant.handleMessage('关闭嘴臭', adminCtx);
    assert.ok(closed?.text.includes('已关闭本群「嘴臭」'));
    const afterClose = await assistant.handleMessage('骂我', memberCtx);
    assert.ok(afterClose?.text.includes('未开启嘴臭'));
  } finally {
    fs.rmSync(tmpGuild, { recursive: true, force: true });
  }
});

test('趣味互动 · 舔我/舔他默认开启，支持真实@目标与社团独立配置', async () => {
  const tmpGuild = fs.mkdtempSync(path.join(os.tmpdir(), 'bh2-flatter-'));
  let clock = 2_000_000;
  try {
    const assistant = createAssistant({
      guildDataDir: tmpGuild,
      now: () => clock,
    });
    const memberCtx = { adapter: 'onebot', groupId: '9002', userId: '30003', senderRole: 'member' };

    const f1 = await assistant.handleMessage('舔我', memberCtx);
    assert.equal(f1?.segments?.[0]?.type, 'at');
    assert.equal(f1?.segments?.[0]?.data?.qq, '30003');
    assert.ok(f1.text.length > 10);

    clock += 15_000;
    const f2 = await assistant.handleMessage('舔她', { ...memberCtx, atUsers: ['40004'] });
    assert.equal(f2?.segments?.[0]?.data?.qq, '40004');

    // 普通闲聊不误触发
    assert.equal(await assistant.handleMessage('别骂了别骂了', memberCtx), null);
    assert.equal(await assistant.handleMessage('舔狗日记太好笑了', memberCtx), null);
  } finally {
    fs.rmSync(tmpGuild, { recursive: true, force: true });
  }
});
