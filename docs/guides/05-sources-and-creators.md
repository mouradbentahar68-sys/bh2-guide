---
id: sources-and-creators
title: 参考来源、版权核查表与优质创作者导航
category: meta
gameVersion: "13.5"
updatedAt: "2026-12-22"
tags: [来源, 版权, 致谢, 创作者, UP主, 米游社, B站, 泥头车, 旗鱼, 红豆]
aliases: [来源列表, 版权声明, 攻略作者, UP主推荐, 创作者导航]
summary: 本开源攻略库引用的全部米游社帖子与 B 站视频出处清单、API 实测转载权限核查记录，以及持续活跃的崩二攻略创作者导航。
sources:
  - title: 【萌新攻略】2025萌新入坑-玩家黑话解析
    author: 攻略组崩崩泥头车
    platform: miyoushe
    url: https://www.miyoushe.com/bh2/article/67349572
    publishedAt: "2025-08-10"
    reprintPolicy: allow-attributed
    handling: curated-summary
  - title: 【13.5版本】 垃圾屋推荐兑换表
    author: 旗鱼Rkmydca
    platform: miyoushe
    url: https://www.miyoushe.com/bh2/article/80309427
    publishedAt: "2026-12-16"
    reprintPolicy: allow-attributed
    handling: curated-summary
  - title: 11月6日 先遣服13.5Beta1 装备更新一图流速览
    author: _红豆_
    platform: miyoushe
    url: https://www.miyoushe.com/bh2/article/79382892
    publishedAt: "2026-11-06"
    reprintPolicy: allow-attributed
    handling: link-only
  - title: 【崩坏学园2】用阵营战检验八套命座星灵！13.5版本规划（附魔女限定抽取建议）
    author: 月之舞湖肆海
    platform: bilibili
    url: https://www.bilibili.com/video/BV1fcmSzrEkA
    publishedAt: "2026-12-16"
    duration: "9:04"
    reprintPolicy: unspecified
    handling: link-only
    note: 13.5 版本规划与魔女限定抽取参考
  - title: 崩崩13.5 新装备简评，不打阵营战攒水晶版本
    author: 海喵型时雨
    platform: bilibili
    url: https://www.bilibili.com/video/BV18rU3z9Eas
    publishedAt: "2026-12-16"
    duration: "1:44"
    reprintPolicy: no-reprint
    handling: link-only
    note: 13.5 新装备快速简评与攒水建议
  - title: 13.3幻海版本新装备简评，新悠久有点厉害，新空想炮台需要抽吗
    author: 海喵型时雨
    platform: bilibili
    url: https://www.bilibili.com/video/BV1qYuR6rECy
    publishedAt: "2026-08-10"
    duration: "4:37"
    reprintPolicy: no-reprint
    handling: link-only
    note: 13.3 版本装备测评与抽取取舍思路
---

# 参考来源、版权核查表与优质创作者导航

本开源攻略库严格遵守**「注明出处、绝不搬运禁止转载内容、不将第三方大体积原图/视频入库」**的原则。所有收录条目在入库前均核查过米游社公开接口的 `republish_authorization` 字段（`2` = 允许规范转载，`1` = 禁止转载，`0` = 未声明）以及 B 站公开接口的 `rights.no_reprint` 字段（`1` = 禁止转载，`0` = 未设禁止标记），并由 `npm run check:guides` 自动校验把关。

## 一、米游社核心参考来源核查表

| 主题 | 标题与原链 | 作者 | 发布日期 | 接口转载标记 | 本库处理方式 |
|---|---|---|---|---|---|
| 黑话与起号 | [【萌新攻略】2025萌新入坑-玩家黑话解析](https://www.miyoushe.com/bh2/article/67349572) | @攻略组崩崩泥头车 | 2025-08-10 | `auth=2` 允许规范转载 | 署名整合 |
| 资源获取 | [【2025萌新攻略】这些资源该去哪获取](https://www.miyoushe.com/bh2/article/64016029) | @攻略组崩崩泥头车 | 2025-04-30 | `auth=2` 允许规范转载 | 署名整合 |
| 空想系统 | [【2025萌新攻略】空想系统是个什么玩意](https://www.miyoushe.com/bh2/article/64415200) | @攻略组崩崩泥头车 | 2025-05-14 | `auth=2` 允许规范转载 | 署名整合 |
| 配装底层 | [【基础建设】配装的底层逻辑](https://www.miyoushe.com/bh2/article/73985280) | @伊南松inansho | 2026-03-16 | `auth=2` 允许规范转载 | 署名整合 |
| 星灵转化 | [星灵章二次加成的简单计算（满破）](https://www.miyoushe.com/bh2/article/62132992) | @一只萌新口牙 | 2025-02-19 | `auth=0` 未声明 | 仅引用通用公式概念并署名 |
| 13.5 节奏榜 | [【13.5版本】星灵节奏榜更新](https://www.miyoushe.com/bh2/article/80299066) | @攻略组崩崩泥头车 | 2026-12-16 | `auth=0` 未声明 | 仅摘录版本变动摘要；原图由机器人实时拉取 |
| 12.6 配装表 | [【星灵配装表】12.6版本](https://www.miyoushe.com/bh2/article/73137010) | @攻略组崩崩泥头车 | 2026-02-11 | `auth=2` 允许规范转载 | 署名参考；原图由机器人实时拉取 |
| 12 星灵解析 | 处女/金牛/白羊/射手/狮子/双鱼/水瓶/摩羯/天蝎/天秤/巨蟹/双子 一图流内容解析（12 篇） | @攻略组崩崩泥头车 | 2024-04~05 | 全部 `auth=2` 允许规范转载 | 署名去重整合进 03 篇 |
| 12 星灵抽取 | [13.1~13.5 十二星灵装备抽取优先级推荐系列](https://www.miyoushe.com/bh2/article/80398818)（12 篇） | @旗鱼Rkmydca | 2026-05~12 | 全部 `auth=2` 允许规范转载 | 署名对照整合进 03 篇 |
| 13.5 垃圾屋 | [【13.5版本】垃圾屋推荐兑换表](https://www.miyoushe.com/bh2/article/80309427) | @旗鱼Rkmydca | 2026-12-16 | `auth=2` 允许规范转载 | 署名整理三档列表；原图由机器人实时拉取 |
| 回归与版本 | [老登回坑及萌新指引](https://www.miyoushe.com/bh2/article/72973437) · [13.2 回归补充](https://www.miyoushe.com/bh2/article/76414905) · [13.5 版本导视](https://www.miyoushe.com/bh2/article/80308665) | @旗鱼Rkmydca | 2026-02~12 | 全部 `auth=2` 允许规范转载 | 署名整合 |
| 割草与自动 | [【割草搭配】一图流内容解析](https://www.miyoushe.com/bh2/article/56733890) · [13.4 无色辉火自动套](https://www.miyoushe.com/bh2/article/79199022) | @攻略组崩崩泥头车 / @旗鱼Rkmydca | 2024 / 2026 | `auth=2` 允许规范转载 | 署名整合 |
| 使魔与备用 | [使魔link搭配一览表](https://www.miyoushe.com/bh2/article/62582519) · [13.3 使魔推荐](https://www.miyoushe.com/bh2/article/78566411) · [13.2 备用增伤装备推荐](https://www.miyoushe.com/bh2/article/77110297) | @攻略组崩崩泥头车 / @旗鱼Rkmydca | 2025 / 2026 | `auth=2` 允许规范转载 | 署名整合 |
| 先遣服速览 | [先遣服 13.5Beta1 装备更新一图流速览](https://www.miyoushe.com/bh2/article/79382892) | @_红豆_ | 2026-11-06 | 图注「转载请注明出处」 | 外链指引；原图由机器人按版本号实时拉取 |

> 核查中发现部分米游社个人帖（如 `auth=1` 禁止转载的帖子）已主动规避，未作搬运或摘抄。

## 二、B 站精选教学视频核查表（全部外链直达原作者）

| 主题 | 视频标题与 BV 链接 | UP 主 | 发布日期 | 时长 | B 站转载声明 | 本库处理方式 |
|---|---|---|---|---|---|---|
| 萌新起号总纲 | [【崩坏学园2萌新攻略总结篇】三分钟带你实现四体系表塔/日常/打团/存水自由](https://www.bilibili.com/video/BV14fQKBZELh) | 桜夜姬Sakyora | 2026-04-11 | 3:29 | `no_reprint=1` 禁止转载 | 仅外链导航 |
| 载弹三体系起号 | [【崩坏学园2起号–载弹篇】载弹体系三个星座什么情况优先做](https://www.bilibili.com/video/BV1BkQYBWEoL) | 桜夜姬Sakyora | 2026-04-14 | 3:14 | `no_reprint=1` 禁止转载 | 仅外链导航 |
| 垃圾屋速览 | [【崩崩日常攻略-垃圾屋】全网最全的垃圾屋推荐](https://www.bilibili.com/video/BV1kWVP6JEVr) | 桜夜姬Sakyora | 2026-05-26 | 1:23 | `no_reprint=1` 禁止转载 | 仅外链导航 |
| 全星灵与通用件 | [【崩坏学园2】13.1版本所有星灵配置及套装通用配件介绍](https://www.bilibili.com/video/BV1zxovBrEVA) | 猪之律者 | 2026-04-26 | 3:10 | `no_reprint=0` | 仅外链导航 |
| 13.5 版本规划 | [【崩坏学园2】用阵营战检验八套命座星灵！13.5版本规划](https://www.bilibili.com/video/BV1fcmSzrEkA) | 月之舞湖肆海 | 2026-12-16 | 9:04 | `no_reprint=0` | 仅外链导航 |
| 13.3 幻海一档 | [【崩坏学园2】13.3版本真途幻海一档1% 227812分攻略](https://www.bilibili.com/video/BV1wTHs6wEvt) | 月之舞湖肆海 | 2026-10-05 | 8:15 | `no_reprint=0` | 仅外链导航 |
| 13.5 新装简评 | [崩崩13.5 新装备简评，不打阵营战攒水晶版本](https://www.bilibili.com/video/BV18rU3z9Eas) | 海喵型时雨 | 2026-12-16 | 1:44 | `no_reprint=1` 禁止转载 | 仅外链导航 |
| 13.3 新装简评 | [13.3幻海版本新装备简评，新悠久有点厉害，新空想炮台需要抽吗](https://www.bilibili.com/video/BV1qYuR6rECy) | 海喵型时雨 | 2026-08-10 | 4:37 | `no_reprint=1` 禁止转载 | 仅外链导航 |
| 回坑现状体验 | [崩坏学园 2 现在回归回坑挺合适的，真的没那么肝了](https://www.bilibili.com/video/BV1ZBpn6jE9c) | 略懂一些手心哥 | 2026-10-11 | 4:04 | `no_reprint=0` | 仅外链导航 |
| 休闲垃圾屋 | [崩坏学园 2 垃圾屋兑换攻略简单粗暴](https://www.bilibili.com/video/BV1ZCDsBoET4) | 略懂一些手心哥 | 2026-04-09 | 3:23 | `no_reprint=0` | 仅外链导航 |
| 金牛套装搭配 | [崩坏学园 2 空想星灵金牛套装搭配](https://www.bilibili.com/video/BV1B9TC66ErG) | 略懂一些手心哥 | 2026-07-05 | 3:18 | `no_reprint=0` | 仅外链导航 |
| 输出底层原理 | [【65的崩崩小讲堂】1.伤害类型与加成——输出底层原理解析](https://www.bilibili.com/video/BV1MMjwzCEfL) | 柳丶梧 | 2025-04-27 | 18:46 | `no_reprint=1` 禁止转载 | 仅外链导航 |
| 护盾/敌人/防护 | [精英护盾类型](https://www.bilibili.com/video/BV1KY4y1D7pD) · [敌人类型机制](https://www.bilibili.com/video/BV1uj411c7kr) · [防护类Buff](https://www.bilibili.com/video/BV1Em4y1C71h) · [幻海入门](https://www.bilibili.com/video/BV1mF41167GP) | 噗噗的游戏GO | 2023-03~09 | 2~4 min | `no_reprint=1` 禁止转载 | 仅外链导航 |
| 天秤喷雾实测 | [崩崩【天秤套】恰卡纳 rh 纯澈 放歌 4喷雾翻来覆去测试](https://www.bilibili.com/video/BV1HqsEzTEoq) | 蘩花雨酱 | 2025-10-24 | 3:43 | `no_reprint=0` | 仅外链导航 |
| 团战团本进阶 | [【奥利】团战团本顶级进阶配装指引及详解](https://www.bilibili.com/video/BV1M54y1Z7vh) | 奥利要继续努力 | 2022-05-12 | 9:23 | `no_reprint=1` 禁止转载 | 仅外链导航 |
| 萌新入门导览 | [【崩坏学园2】萌新攻略（一）刚入坑我们应该干嘛](https://www.bilibili.com/video/BV1FP4y127Yi) | 崩崩泥头车 | 2022-11-05 | 9:45 | `no_reprint=1` 禁止转载 | 仅外链导航 |

## 三、持续活跃的优质创作者导航

- **米游社**：
  - [@攻略组崩崩泥头车](https://www.miyoushe.com/bh2/accountCenter/postList?id=291136257) —— 版本星灵节奏榜、12 星灵配装表、新装备测评、萌新黑话/空想/资源系列
  - [@旗鱼Rkmydca](https://www.miyoushe.com/bh2/accountCenter/postList?id=76011512) —— 每版本垃圾屋兑换表、版本导视、12 星灵抽取优先级、回归指引、自动套与使魔推荐
  - [@_红豆_](https://www.miyoushe.com/bh2/accountCenter/postList?id=33034129) —— 先遣服装备更新一图流速览、版本 CG 与立绘更新、阵营战分数线
  - [@伊南松inansho](https://www.miyoushe.com/bh2/accountCenter/postList?id=284344070) / [@红贽空想](https://www.miyoushe.com/bh2/accountCenter/postList?id=10967120) —— 配装底层逻辑与角色/装备深度机制解析
- **B 站**：
  - `桜夜姬Sakyora`（起号与日常浓缩总结）、`猪之律者`（全星灵通用配件总览）、`月之舞湖肆海`（阵营战/真途幻海高难与版本规划）、`海喵型时雨`（新版本装备简评与超限实战）、`略懂一些手心哥`（回坑/垃圾屋/休闲配装）、`柳丶梧`（伤害原理长课）、`噗噗的游戏GO`（护盾与敌人机制科普）

## 四、版权说明与下架通道

本仓库仅面向《崩坏学园2》玩家做开源非营利攻略整理与机器人知识检索，**不参与任何商业用途**。所有外部资料的著作权均归原作者所有；如有任何作者希望修改署名、补充原链或移除相关条目，请直接在 GitHub 提交 Issue，我们将第一时间处理。
