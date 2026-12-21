# bh2-guide

《崩坏学园2》本地图鉴、配装工具与社团群机器人。基于原生 Node.js（建议 v22+），无需额外安装依赖。

## 功能概览

- **社团群机器人**：对接 OneBot v11，支持查询 12 星灵配装、节奏榜、使魔 Link、割草搭配、垃圾屋/万神屋兑换建议、装备词条与下位替代，可挂载社团团规与团战作业。
- **本地图鉴与配装页**：4400+ 装备检索、截图以图搜图、一/二代角色配装模拟与伤害校准。
- **攻略工坊**：浏览器可视化排配装表并导出 PNG，详细用法见 [guide-studio/README.md](guide-studio/README.md)。

## 快速开始

```bash
git clone https://github.com/mouradbentahar68-sys/bh2-guide.git
cd bh2-guide
cp .env.example .env

# 拉取装备图鉴数据（不加 --data-only 会同时下载装备图标到本地供网页端使用）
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

## 机器人常用指令

| 指令 | 说明 |
|---|---|
| `水瓶配装`、`处女配装` … | 发送对应星灵配装图（覆盖全部 12 星灵；发 `配装表` 查看列表） |
| `节奏榜` / `使魔link` / `割草搭配` / `祈愿解析` | 发送当前版本对应专题攻略图 |
| `最新测评` / `测评 <装备名>` | 查看近期新装备测评列表或单篇长图 |
| `<装备名>替代` / `<装备名>下位` | 查询常见缺件的下位替代方案（如 `黑天鹅替代`） |
| `垃圾屋 [装备名]` / `万神屋 [装备名]` | 查看兑换分档推荐，或查询单件所在档位 |
| `查 <装备名或简称>` | 查询装备星级、负重、获取途径与满破技能 |
| `link数值` / `机制 备用` | 查询使魔特性链接 1~15 层数值表与基础机制 |
| `团规` / `团战作业 [关卡号]` | 查看社团团规与当期团战作业 |
| `攻略帮助` / `刷新攻略` | 查看指令列表 / 管理员刷新配置与攻略缓存 |

## 社团自定义数据（`guild-data/`）

公开攻略默认拉取米游社最新一期图集。各社团可将团规、团战作业与自制配装放在本地 `guild-data/` 目录（已在 `.gitignore` 中忽略，也可直接挂载独立的私有仓库），同名内容优先于默认公共攻略：

```bash
cp -R guild-data.example guild-data
```

- `rules.md`：团规正文
- `war-assignments/current.json`：当期团战各关推荐配装与平民方案
- `builds/`：社团配装 JSON 或同名配装图（例如放入 `水瓶.png`，群内发 `水瓶配装` 即优先发送该图）
- `qa.json` / `aliases.json`：群内自定义问答与装备简称补充

## 接入 QQ 群

启动任意支持 OneBot v11 正向 WebSocket 的协议端，在 `.env` 中配置连接信息：

```ini
BOT_ADAPTER=onebot
ONEBOT_WS_URL=ws://127.0.0.1:3001
ONEBOT_ACCESS_TOKEN=你的密钥
BOT_ALLOWED_GROUPS=群号1,群号2
BOT_ADMIN_USERS=管理员QQ号
```

运行 `npm run bot` 启动。

## 致谢与说明

- 图鉴数据源于 [RedBeanN/HSoD2Illustrate](https://github.com/RedBeanN/HSoD2Illustrate)，默认公共攻略图集来自米游社 [@攻略组崩崩泥头车](https://www.miyoushe.com/bh2/accountCenter/postList?id=291136257)。
- 攻略工坊内置字体为 [得意黑 Smiley Sans](https://github.com/atelier-anchor/smiley-sans) 与站酷快乐体（OFL 许可）。
- 代码采用 [MIT License](LICENSE)。《崩坏学园2》相关游戏数据与美术素材版权归米哈游所有，本项目仅供玩家交流使用。
