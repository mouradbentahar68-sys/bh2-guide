import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createKnowledgeService,
  markdownToChatText,
  parseFrontmatter,
  splitMarkdownSections,
} from './knowledge-service.mjs';
import { createAssistant } from './query-router.mjs';

test('知识库 · YAML Frontmatter 与 Markdown 章节切分解析正确', () => {
  const sample = `---
id: demo-guide
title: 示例攻略
category: onboarding
gameVersion: "13.5"
tags: [萌新, 空想]
aliases: [示例别名]
summary: 一句话摘要
sources:
  - title: 示例原帖
    author: 测试作者
    platform: miyoushe
    url: https://www.miyoushe.com/bh2/article/12345
    reprintPolicy: allow-attributed
    handling: curated-summary
---

# 示例攻略

## 第一章

这里是第一章的详细说明文字，长度足够用于检索与群内阅读展示。

### 小节 A

这里是小节 A 的具体步骤，介绍配装与操作顺序。
`;
  const { meta, body } = parseFrontmatter(sample);
  assert.equal(meta.id, 'demo-guide');
  assert.equal(meta.gameVersion, '13.5');
  assert.deepEqual(meta.tags, ['萌新', '空想']);
  assert.equal(meta.sources.length, 1);
  assert.equal(meta.sources[0].reprintPolicy, 'allow-attributed');

  const sections = splitMarkdownSections(body, meta);
  assert.equal(sections.length, 2);
  assert.equal(sections[0].h2, '第一章');
  assert.equal(sections[1].heading, '第一章 · 小节 A');
  assert.ok(markdownToChatText('| 词 | 意 |\n|---|---|\n| **地球仪** | 突破材料 |').includes('· 地球仪：突破材料'));
});

test('知识库 · 加载仓库公开攻略、支持关键词/拼音检索、黑话与 B 站视频目录', () => {
  const tmpGuild = fs.mkdtempSync(path.join(os.tmpdir(), 'bh2-kb-empty-'));
  try {
    const kb = createKnowledgeService({ guildDataDir: tmpGuild });
    const docs = kb.listDocs();
    assert.ok(docs.length >= 5, '应至少加载 5 篇开源攻略文档');

    // 精确章节与关键词检索
    const fantasy = kb.search('空想迷域', { limit: 3 });
    assert.ok(fantasy.length > 0);
    assert.ok(fantasy[0].content.includes('周五') || fantasy[0].heading.includes('空想迷域'));

    const taurus = kb.search('金牛星灵', { limit: 3 });
    assert.ok(taurus.length > 0);
    assert.ok(taurus[0].content.includes('金牛 α'));

    // 拼音同音错别字检索（如「空象系统」-> 空想系统）
    const typo = kb.search('空象系统', { limit: 3 });
    assert.ok(typo.length > 0);
    assert.ok(/空想/.test(typo[0].heading + typo[0].content));

    // 黑话速查
    const term = kb.searchGlossary('地球仪');
    assert.ok(term.length > 0);
    assert.ok(term[0].meaning.includes('苍星的合奏'));

    // B 站精选视频检索
    const vids = kb.searchVideos('垃圾屋');
    assert.ok(vids.length > 0);
    assert.ok(vids.some(v => v.url.includes('bilibili.com/video/BV')));
  } finally {
    fs.rmSync(tmpGuild, { recursive: true, force: true });
  }
});

test('知识库 · 社团私有 guild-data/guides/*.md 自动合并且优先于公开攻略', () => {
  const tmpGuild = fs.mkdtempSync(path.join(os.tmpdir(), 'bh2-kb-private-'));
  try {
    const privDir = path.join(tmpGuild, 'guides');
    fs.mkdirSync(privDir, { recursive: true });
    fs.writeFileSync(
      path.join(privDir, 'guild-custom.md'),
      `---
id: guild-battle-internal
title: 本团内部团战分路
category: guild
gameVersion: "13.5"
tags: [团战, 分路, 内部作业]
aliases: [本团分路]
summary: 测试社团私有攻略优先级
---

## 团战分路规则

测试社团约定：A 组优先打精神渗透前排，B 组补刀收尾。
`
    );

    const kb = createKnowledgeService({ guildDataDir: tmpGuild });
    const hits = kb.search('团战分路', { limit: 3 });
    assert.ok(hits.length > 0);
    assert.equal(hits[0].isPrivate, true);
    assert.ok(hits[0].content.includes('精神渗透前排'));
  } finally {
    fs.rmSync(tmpGuild, { recursive: true, force: true });
  }
});

test('知识库 · 接入机器人指令（攻略目录/查攻略/黑话/视频攻略）且不误触普通闲聊', async () => {
  const tmpGuild = fs.mkdtempSync(path.join(os.tmpdir(), 'bh2-kb-bot-'));
  try {
    const assistant = createAssistant({ guildDataDir: tmpGuild });
    const ctx = { adapter: 'onebot', groupId: '10001', userId: '20002' };

    const menu = await assistant.handleMessage('攻略目录', ctx);
    assert.ok(menu?.text.includes('开源攻略知识库'));

    const onboarding = await assistant.handleMessage('萌新攻略', ctx);
    assert.ok(onboarding?.text.includes('萌新入坑'));

    const ret = await assistant.handleMessage('回坑攻略', ctx);
    assert.ok(ret?.text.includes('老玩家回坑速查清单'));

    const search = await assistant.handleMessage('查攻略 暴击体系', ctx);
    assert.ok(search?.text.includes('800%') || search?.text.includes('暴击'));
    assert.ok(search?.text.includes('参考来源：'));

    const slang = await assistant.handleMessage('黑话 地球仪', ctx);
    assert.ok(slang?.text.includes('苍星的合奏'));

    const videos = await assistant.handleMessage('视频攻略 萌新', ctx);
    assert.ok(videos?.text.includes('bilibili.com/video/BV'));

    // 普通闲聊不误触发
    assert.equal(await assistant.handleMessage('黑话太难懂了吧', ctx), null);
    assert.equal(await assistant.handleMessage('这关攻略好难打', ctx), null);
    assert.equal(await assistant.handleMessage('今天天气真不错', ctx), null);
  } finally {
    fs.rmSync(tmpGuild, { recursive: true, force: true });
  }
});
