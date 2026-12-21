# bh2-guide · 崩坏学园2 攻略与社团群助手

平时打崩崩查装备词条、算配装、给群友找下位替代，再加上团战期间发作业和制图，零零散散攒了一套本地工具，整理脱敏后开源出来。

整个项目用原生 Node.js 写的，**零 npm 第三方依赖**，不用折腾复杂环境，装了 Node.js（建议 v22+）就能直接跑。

## 里头有什么

1. **群机器人 & 命令行速查（`bot/` + `core/`）**
   - 查装备面板和满破技能（支持常见外号，重名同星级会列候选，不会瞎猜图标或词条）
   - 查星灵/体系配装、缺限定时找平民/垃圾屋下位替代
   - 查垃圾屋（共鸣屋）、万神屋换什么，以及使魔 Link 1~15 层数值表
   - 支持挂载各社团自己的团规、当期团战作业和群内自定义问答
2. **本地图鉴 & 配装网页（`server.mjs` + `public/`）**
   - 4400+ 件装备筛选检索、粘贴截图「以图搜图」
   - 一代/二代角色配装模拟、负重与赋予技能检查、水瓶喷雾实测伤害校准
   - 聚合浏览米游社最新一期星灵节奏榜、配装表与装备测评
3. **攻略工坊（`guide-studio/`）**
   - 浏览器里拖图标排配装表，支持优先级边框、获取池标签、容器化面板和高清 PNG 导出
   - 带命令行接口（`guide-cli.mjs`），方便用脚本或 AI 批量生成和微调攻略图
4. **公私分离的社团配置（`guild-data/`）**
   - 公开仓库只放通用代码和公共攻略数据
   - 你们社团自己的团战配装、团规、内部黑话放在本地 `guild-data/`（或者单独建个私有 Git 仓库挂进来），运行时**自动合并且私有内容优先级高于公共攻略**，同时被 `.gitignore` 严格排除，不怕误推到公开库

---

## 快速跑起来

```bash
git clone https://github.com/mouradbentahar68-sys/bh2-guide.git
cd bh2-guide

# 1. 复制一份环境变量配置（按需改端口或机器人参数）
cp .env.example .env

# 2. 拉取完整图鉴数据（只拉 JSON 很快；不带 --data-only 会顺便把 4200+ 张装备图标缓存到本地）
npm run update -- --data-only
# 需要网页看完整装备图标时再跑：
# npm run update
```

### 方式一：本地命令行直接试玩群机器人

不用先配 QQ，直接在终端里就能试所有群聊指令：

```bash
npm run bot:cli
# 或者单次查询：
node bot/cli-repl.mjs "/查 水瓶β"
node bot/cli-repl.mjs "/替代 黑天鹅"
```

### 方式二：打开本地图鉴与配装网页

```bash
npm start
# 浏览器打开 http://127.0.0.1:4273
```
（macOS 上也可以直接双击根目录的 `启动.command` / `停止.command`。）

### 方式三：打开攻略图编辑台

```bash
npm run guide:local
# 浏览器打开 http://127.0.0.1:4281/editor.html
```
详细排版和 CLI 改图说明见 [guide-studio/README.md](guide-studio/README.md)。

---

## 机器人常用指令

默认前缀是 `/`（可在 `.env` 的 `BOT_PREFIX` 修改），群里普通聊天不会乱插嘴：

| 指令 | 例子 | 说明 |
|---|---|---|
| `/查 <装备名或外号>` | `/查 水瓶β`、`/查 雷鸣`、`/查 黑星` | 查星级、负重、获取途径和满级(满破)技能 |
| `/配装 [体系名]` | `/配装`、`/配装 水瓶` | 看核心件、衣/主C/辅助/徽章/使魔/角色与注意事项 |
| `/替代 <装备名>` | `/替代 黑天鹅`、`/替代 冰饮` | 抄作业缺限定时看平民/垃圾屋下位替代 |
| `/垃圾屋 [装备名]` | `/垃圾屋`、`/垃圾屋 闪电杯` | 看共鸣屋 T1~T3 推荐表，或查某件装备在几档 |
| `/万神屋 [装备名]` | `/万神屋` | 看万神屋推荐兑换名单 |
| `/机制 [主题]` | `/link`、`/机制 池子`、`/机制 备用` | 查使魔 Link 1~15 层加成表、池子代号、备用栏规则 |
| `/团规` | `/团规` | 查看本社团团规（挂载 `guild-data/` 后生效） |
| `/作业 [关卡号]` | `/作业`、`/作业 3` | 查看当期团战作业与单关平民打法（挂载 `guild-data/` 后生效） |
| `/问答 <关键词>` | `/问答 请假`、`/问答 垃圾屋换什么` | 优先匹配社团自定义问答，未命中再查公共 FAQ |
| `/重载` | `/重载` | 管理员热刷新攻略与社团配置，改完 JSON/MD 不用重启 |

---

## 挂载你们社团自己的团战作业和团规

仓库里的 [`guild-data.example/`](guild-data.example/) 是一套脱敏模板，演示了怎么写团规、团战作业和自定义问答：

```bash
# 直接复制模板到本地私有目录（已在 .gitignore 中忽略）
cp -R guild-data.example guild-data

# 如果社团管理组单独建了私有 Git 仓库，也可以直接 clone 进来：
# git clone git@github.com:<你的账号>/<社团私有库>.git guild-data
```

里面几个文件都很直观，直接拿文本编辑器改就行：
- `guild.json`：社团名、欢迎词、海报署名配置
- `rules.md`：团规正文（对应 `/团规`）
- `war-assignments/current.json`：当期团战各关推荐体系、平民下位和注意事项（对应 `/作业`）
- `builds/*.json`：社团内部特调配装（只要 `id` 和公开库 `data/builds/` 里的一样，就会**自动覆盖公共配装**并标上 `[社团私有]`）
- `qa.json` / `aliases.json`：群内自定义问答与团内黑话简称（优先级同样高于公共库）

---

## 接入 QQ 群（NapCat / LLOneBot / OneBot v11）

项目内置了零依赖的 OneBot v11 正向 WebSocket 客户端（兼容 NapCat、LLOneBot、Lagrange 等）和通用 HTTP Webhook。

以 NapCat / LLOneBot 为例：
1. 在客户端里开启**正向 WebSocket Server**（例如端口 `3001`）并设好 Token。
2. 编辑项目根目录 `.env`：
   ```ini
   BOT_ADAPTER=onebot
   BOT_PREFIX=/
   ONEBOT_WS_URL=ws://127.0.0.1:3001
   ONEBOT_ACCESS_TOKEN=你的OneBot密钥
   BOT_ALLOWED_GROUPS=你的社团QQ群号1,你的社团QQ群号2
   BOT_ADMIN_USERS=团长QQ号
   ```
3. 启动机器人：
   ```bash
   npm run bot
   ```

如果想接到其他平台（Discord、飞书或自建转发），把 `BOT_ADAPTER` 设为 `webhook`，向 `POST http://127.0.0.1:4290/webhook` 发 `{ "text": "/查 水瓶β", "groupId": "..." }` 即可拿到 JSON 回复。

---

## 开发与提交前自检

```bash
# 跑全部单元测试（公私合并优先级、指令路由、装备消歧、攻略工坊 API）
npm test

# 推送公开库前跑一次隐私与大文件扫描（检查密钥、个人路径、guild-data 是否泄露）
npm run check:secrets
```

欢迎提 PR 补充其他星灵体系的公共配装（放在 `data/builds/`）或常见下位替代！注意不要把任何个人 Cookie、密钥或社团内部资料写进公开目录。

## 数据来源与说明

- 基础图鉴 JSON 更新源感谢 [RedBeanN/HSoD2Illustrate](https://github.com/RedBeanN/HSoD2Illustrate)，装备图标由脚本从官方公开图床按需缓存到本地。
- 攻略工坊内置字体为开源字体 [得意黑 Smiley Sans](https://github.com/atelier-anchor/smiley-sans) 与站酷快乐体（均附 OFL 许可）。
- 代码与自整理攻略结构采用 [MIT License](LICENSE)；《崩坏学园2》相关游戏数值、名称与美术素材版权归米哈游（miHoYo）所有，本项目仅供玩家学习交流，无任何商业用途。
