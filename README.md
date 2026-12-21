# bh2-guide

《崩坏学园2》本地图鉴、配装工具与社团群机器人。基于原生 Node.js（建议 v22+），无需额外安装依赖。

## 功能概览

- **社团群机器人**：对接 OneBot v11，支持查询社区公开攻略（12 星灵配装、节奏榜、使魔 Link、割草搭配、祈愿解析、装备测评、垃圾屋推荐表）与装备图鉴卡，支持各社团用图片或 JSON 快速自定义内部指令并覆盖默认攻略。
- **本地图鉴与配装页**：4400+ 装备检索、截图以图搜图、一/二代角色配装模拟与伤害校准。
- **攻略工坊**：浏览器可视化排配装表并导出 PNG，详细用法见 [guide-studio/README.md](guide-studio/README.md)。

## 快速开始

```bash
git clone https://github.com/mouradbentahar68-sys/bh2-guide.git
cd bh2-guide
cp .env.example .env

# 拉取装备图鉴数据（不加 --data-only 会同时缓存装备图标到本地）
npm run update -- --data-only
```

按需启动对应模块：

```bash
# 本地图鉴与配装网页（http://127.0.0.1:4273）
npm start

# 攻略工坊编辑台（http://127.0.0.1:4281/editor.html）
npm run guide:local

# 命令行本地测试机器人指令
npm run bot:cli
```

## 机器人内置指令

| 指令 | 说明 |
|---|---|
| `水瓶配装`、`处女配装` … | 发送对应星灵配装图（覆盖全部 12 星灵；发 `配装表` 查看列表） |
| `节奏榜` / `使魔link` / `割草搭配` / `祈愿解析` | 发送当前版本对应专题攻略图 |
| `最新测评` / `测评 <装备名>` | 查看近期新装备测评列表或单篇长图 |
| `垃圾屋` | 发送社区最新一期垃圾屋推荐兑换表 |
| `查询装备<装备名>` | 查询装备图鉴卡；匹配多件时返回编号列表（最多 30 条，1 分钟内发数字查看对应图鉴卡） |
| `自定义列表` | 查看本群当前配置的自定义回复规则 |
| `群指令` | 查看当前可用指令列表（自动合并展示自定义规则） |

## 社团自定义回复

支持**群内指令直接配置**（按群独立保存，数据落入本地 `guild-data/`）与**本地目录放图**两种方式，自定义规则优先级高于默认公共攻略。

### 1. 群内直接配置（群主 / 管理员）

在群内直接发送（可在同一条消息中附图，或引用回复群内已有图片）：

| 指令 | 效果 |
|---|---|
| `有人发关键词<词>你回<文字或附图>` | **包含匹配**：群消息只要包含 `<词>` 即自动回复对应图片/文字（如 `有人发关键词团战作业你回` + 附图） |
| `有人发<词>你回<文字或附图>` | **精确匹配**：群消息完全等于 `<词>` 时回复（可用于覆盖 `垃圾屋`、`水瓶配装` 等默认攻略图） |
| `不再回复关键词<词>` / `不再回复<词>` | 删除对应的自定义回复（覆盖默认指令的规则删除后自动恢复公共攻略） |
| `自定义列表` | 查看本群已配置的精确与关键词规则 |

### 2. 本地文件配置（`guild-data/`）

适合批量维护或挂载独立私有仓库（已在 `.gitignore` 中忽略）：

```bash
cp -R guild-data.example guild-data
```

- 在 `guild-data/images/` 中放入 `团战作业.png`、`垃圾屋.png` 等，文件名即触发词。
- 在 `guild-data/commands.json` 中配置多别名或文字规则，详见 [guild-data.example/README.md](guild-data.example/README.md)。

## 接入 QQ 群

启动任意支持 OneBot v11 正向 WebSocket 的协议端，在 `.env` 中配置连接信息：

```ini
BOT_ADAPTER=onebot
ONEBOT_WS_URL=ws://127.0.0.1:3001
ONEBOT_ACCESS_TOKEN=你的密钥
BOT_ALLOWED_GROUPS=群号1,群号2
BOT_ADMIN_USERS=管理员QQ号
```

运行 `npm run bot` 启动。管理员可在群内发送 `刷新攻略` 主动刷新本地配置与远端攻略缓存。

## 致谢与说明

- 图鉴数据源于 [RedBeanN/HSoD2Illustrate](https://github.com/RedBeanN/HSoD2Illustrate)，默认公共攻略图集来自米游社 [@攻略组崩崩泥头车](https://www.miyoushe.com/bh2/accountCenter/postList?id=291136257) 与 [@旗鱼Rkmydca](https://www.miyoushe.com/bh2/accountCenter/postList?id=76011512)。
- 攻略工坊内置字体为 [得意黑 Smiley Sans](https://github.com/atelier-anchor/smiley-sans) 与站酷快乐体（OFL 许可）。
- 代码采用 [MIT License](LICENSE)。《崩坏学园2》相关游戏数据与美术素材版权归米哈游所有，本项目仅供玩家交流使用。
