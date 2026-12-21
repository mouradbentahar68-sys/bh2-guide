# 攻略工坊 · 本地工作区说明

把「管理员手写攻略图」改成「输数据 → AI 排版 → 可编辑文档 → 出 PNG」的工作区。线上 Qoder 站点保持原样，本说明只覆盖本地模式。

## 1. 启动

```bash
cd bh2-guide

# 默认监听 0.0.0.0，手机/平板可以通过 Tailscale 访问（数据落文件，重启不丢）
npm run guide

# 只给本机用
npm run guide:local

# 桌面浏览器
open http://127.0.0.1:4281/editor.html
```

### 手机 / 远程（Tailscale）

- 电脑上 `npm run guide`，手机打开 `http://<这台机器的 Tailscale IP>:4281/`。
  例：`http://<TAILSCALE_IP>:4281/`。
- 手机查看草稿（实时刷新，AI 改完 3 秒内自动更新）：
  `http://<TAILSCALE_IP>:4281/guide.html?draft=<攻略 id>`
- 查看页有「适应 / 缩小 / 放大」和「下载 PNG」；编辑器在手机上会显示「用查看模式」，点按钮跳到同一张攻略。
- 本地模式没有登录，`npm run guide` 会监听所有网卡：只建议在 Tailscale 内网使用，不要在公共 Wi-Fi 下开。
- 查看 Tailscale IP：`/Applications/Tailscale.app/Contents/MacOS/Tailscale ip -4`。

- 不需要账号密码 / 邀请码；所有请求按本地站长处理。
- 数据目录：`guide-studio/dev/.data/`
  - `guides.json` 全部攻略与版本历史（自动保留 `.bak`）
  - `ops-log.json` AI ops 的幂等记录与回滚快照
  - `assets/` 上传的背景/图片
- 线上 Qoder Function 的登录、审核、发布逻辑没有删除，只是本地模式不再使用。

## 2. 文档模型

一份攻略 = 一个可编辑 document：

```json
{ "canvas": {"width":2560,"height":1440},
  "background": {...},
  "layers": [ ... ] }
```

图层仍是 `text / image / rect / line`，但增加了约定字段：

| 字段 | 用途 |
|---|---|
| `slotId` | 母版槽位，如 `combos.1.icon-2`，ops 可直接按槽位定位 |
| `role` | `border`（优先级边框）、`badge-bg` / `badge-text`（来源角标）、`icon-placeholder` |
| `bindTo` | 装饰层绑定的图标 id；移动/缩放图标时自动跟随 |
| `autoHeight` | 文字自适应高度（不再裁切） |

边框与角标不是新图层类型，就是普通 `rect` + `text` 叠在图标上，导出 PNG 和现有校验都不受影响。

## 3. AI 接口（最大缺口已补）

两种调用方式，语义完全一致：

```bash
# CLI（推荐给 AI / 脚本）
GUIDE_URL=http://127.0.0.1:4281 node guide-studio/dev/guide-cli.mjs list
GUIDE_URL=http://127.0.0.1:4281 node guide-studio/dev/guide-cli.mjs get <id|slug> --summary
GUIDE_URL=http://127.0.0.1:4281 node guide-studio/dev/guide-cli.mjs ops <id|slug> --file ops.json
GUIDE_URL=http://127.0.0.1:4281 node guide-studio/dev/guide-cli.mjs ops <id|slug> --ops '[{"op":"addText","text":"...","x":100,"y":100,"opId":"t1"}]'
GUIDE_URL=http://127.0.0.1:4281 node guide-studio/dev/guide-cli.mjs slots <id|slug>
GUIDE_URL=http://127.0.0.1:4281 node guide-studio/dev/guide-cli.mjs undo <id|slug>
GUIDE_URL=http://127.0.0.1:4281 node guide-studio/dev/guide-cli.mjs png <id|slug> --out out.png
GUIDE_URL=http://127.0.0.1:4281 node guide-studio/dev/guide-cli.mjs portrait <id|slug> --file portrait.png
```

```http
POST /functions/v1/app/api/admin/guides/:id/ops
{ "baseVersion": 3, "ops": [ ... ] }

→ { "guide": {...}, "results": [{"opId":"...","ids":["..."]}], "version": 4, "undoDepth": 1 }
POST /functions/v1/app/api/admin/guides/:id/ops/undo
```

- 编辑器每 3 秒轮询一次；AI/CLI 改完后，本地编辑器会自动同步新版本（有未保存修改时不会覆盖）。
- 改模板/数据前可以先校验，避免写出坏文档：
  ```bash
  node guide-studio/dev/guide-cli.mjs validate-template
  node guide-studio/dev/guide-cli.mjs validate-data guide-studio/data/examples/shuiping-master.json
  ```
- **幂等**：每个 op 可带 `opId`；重放同一批 op 会跳过并返回第一次的图层 id。
- **可回滚**：每批 op 前保存快照，`undo` 恢复上一版（最近 10 次）。
- **严格失败**：任一 op 非法则整批回滚，不会留下半成品。

### 支持的 op

| op | 关键参数 | 说明 |
|---|---|---|
| `addText` | `text,x,y,w,fontSize,weight,color,align,autoHeight` | 新增文字（默认自适应高度） |
| `setText` | `target,text` | 改文字并重算高度 |
| `addIcon` | `name` 或 `iconKey`，`x,y,w,priority,source` | 查本地图标库；找不到/重名会返回候选，不猜 |
| `replaceIcon` | `target,iconKey/name` | 换图标 |
| `addRect` / `addLine` | 同图层字段 | 色块 / 线条 |
| `setBorder` | `target,priority(核/1/2/3)` 或 `color`，`remove` | 优先级边框（金/红/橙/蓝） |
| `setBadge` | `target,text(A–G)`，`remove` | 来源角标 |
| `move` | `target,x/y` 或 `dx/dy` | 移动，装饰层跟随 |
| `resize` | `target,w,h` | 缩放，装饰层跟随 |
| `update` | `target,patch` | 改任意白名单字段 |
| `remove` | `target` | 删除（连带边框/角标） |
| `duplicate` | `target,dx,dy` | 复制（连带装饰） |
| `reorder` | `target,to: front/back/数字` | 层级 |
| `align` | `targets,mode: left/center/right/top/middle/bottom` | 对齐 |
| `arrange` | `targets,columns,cellW,cellH,gap,stretch` | 重排成 N 列（"这块改成两列"） |

`target` 支持：图层 id、`slotId`、唯一图层名，或 `{id}` / `{slotId}` / `{index}`。

## 4. 母版模板（声明式）

两套母版，共用同一份数据：

| 文件 | 尺寸 | 说明 |
|---|---|---|
| `templates/star-rhythm-portrait.json` | 1440×2560 | **默认**，竖版终稿 |
| `templates/star-rhythm-landscape.json` | 2560×1440 | 横版 baseline，用来对照样张 |

竖版分区顺序：标题/版本 → 警告框 → 立绘 + 喷雾套核心 → 常用组合（一行 ①②③④）→ 套装举例两行 → 装备推荐四行 → 其他细节（主动/被动/Link）→ 页脚。

- 结构：角色立绘 / 警告框 / 大标题 + 版本块 / 喷雾套核心 / 常用组合 / 套装举例 / 四类推荐 / 其他细节 / 备注括线 / 版式来源。
- 扁平 `elements` 列表：每个元素都有绝对坐标与 `data` 绑定，1:1 校准只改 JSON 数字。
- 元素类型：`text` / `rect` / `line` / `ribbon` / `badge` / `iconSlot` / `iconGrid` / `dashedRect` / `bracketNote` / `portrait`。
- 背景：`templates/assets/frost-bg-portrait.png` / `frost-bg.png`（脚本生成，无版权素材），由 `layout` 自动上传并绑定到 document.background。
- 12 张参考样张已缓存到 `../cache/guides/img/`（来自 `cache/guides/posts/73137010.json`），可用于逐星座对照。

```bash
# 看默认（竖版）母版结构 / 槽位 / 数据字段
node guide-studio/dev/guide-cli.mjs describe-template
node guide-studio/dev/guide-cli.mjs describe-template guide-studio/templates/star-rhythm-landscape.json
```

`templates/squad-landscape-v1.json` 是更早的三段式通用模板，保留但不再是默认。

### 配装表模板

`templates/star-rhythm-build-portrait.json`（1440×2560）是另一套版式，用来放“衣/主C/辅助 + 徽章/使魔/角色/备注”这类配装笔记：

```bash
node guide-studio/dev/guide-cli.mjs layout guide-studio/data/examples/shuiping-build.json \
  --template guide-studio/templates/star-rhythm-build-portrait.json --png
```

支持 `equipList`（竖列）、`equipGrid`（网格）、`chipList`（带头像的角色条）、`textList`（备注列表）四种元素。

### 角色立绘

母版预留 `portrait` 槽位。数据里写本地图片路径即可自动上传：

```json
{ "portrait": "../assets/portraits/shuiping.png" }
```

没有图时渲染虚线占位，不会拿样张截图冒充。

## 5. 数据 → 底版

数据结构见 `guide-studio/data/examples/shuiping-master.json`：

```json
{
  "title": "空想星灵 · 水瓶",
  "warning": "……",
  "version": { "update": "最后更新版本", "en": "Winter's Promise", "cn": "绒冬之约", "ver": "Ver 13.5" },
  "core": { "label": "喷雾套核心", "items": [{"name":"空想星灵·水瓶β","label":"水瓶β"}, ...] },
  "formula": [{ "name":"枪弹天使","label":"枪弹天使","priority":2,"source":"A" }, ...],
  "sets": [{ "label":"神曲","icons":[...],"note":"……" }, ...],
  "categories": [{ "title":"① 主C武器","icons":[...],"note":"……" }, ...],
  "details": { "groups":[...], "link":[...], "notes":[...] }
}
```

```bash
# 新建一份竖版（默认母版；自动上传背景/立绘、查图标、出 PNG）
node guide-studio/dev/guide-cli.mjs layout guide-studio/data/examples/shuiping-master.json --png --out /tmp/shuiping.png

# 出横版对照
node guide-studio/dev/guide-cli.mjs layout guide-studio/data/examples/shuiping-master.json \
  --template guide-studio/templates/star-rhythm-landscape.json --png --out /tmp/shuiping-landscape.png

# 先干跑，只检查图标/警告，不写库
node guide-studio/dev/guide-cli.mjs layout <data.json> --dry-run

# 覆盖已有草稿
node guide-studio/dev/guide-cli.mjs layout <data.json> --guide <id|slug>

# 给母版补角色立绘（上传并替换虚线占位）
node guide-studio/dev/guide-cli.mjs portrait <id|slug> --file /path/to/portrait.png

# 12 星座批量出图（每份 JSON 新建一张）
node guide-studio/dev/guide-cli.mjs layout-all \
  guide-studio/data/constellations --png --out-dir /tmp/star-rhythm
```

- 图标按 `name` 查 `web/data/icon-index.json` + `data/equip-index.json` + 别名表；重名取最高稀有度，仍不唯一就返回 `ambiguous` + 候选。
- 查不到的装备会放虚线占位并写进 `warnings`，不会用别的图标冒充。
- `priority`（1 红 / 2 黄 / 3 蓝）与 `source`（A–G）会自动生成边框和角标。

## 6. 两步工作流

1. **AI 排底版**：用 `layout` 生成完整文档（约 150 层，可直接编辑）。
2. **自然语言改图**：把「上面再加一行」「这块改成两列」「这个图标换一个」翻译成 ops，通过 CLI 立即改同一份 document，再 `png` 看效果。

```bash
# 在标题下方加一行
node guide-studio/dev/guide-cli.mjs ops <id> --ops   '[{"op":"addText","text":"补充：只讨论 Ver 13.5 社团环境","x":1150,"y":300,"w":900,"fontSize":24,"opId":"row-1"}]'

# 按槽位换图标
node guide-studio/dev/guide-cli.mjs ops <id> --ops   '[{"op":"replaceIcon","target":"categories.1.1","name":"原初的冰之波","opId":"swap-1"}]'

# 改某一行的文字
node guide-studio/dev/guide-cli.mjs ops <id> --ops   '[{"op":"setText","target":"sets.1.note","text":"新的备注","opId":"note-1"}]'

# 回滚上一批
node guide-studio/dev/guide-cli.mjs undo <id>

# 出图
node guide-studio/dev/guide-cli.mjs png <id> --out /tmp/check.png
```

## 7. 装备语义表

- `guide-studio/data/equip-index.json`：4255 个图标 key → title / type / baseType / rarity / part。
- `guide-studio/data/equip-lookup.mjs`：`resolveEquip(name)` 精确匹配 → 最高稀有度 → 歧义返回候选。
- `guide-studio/data/equip-aliases.json`：俗称表（黑星、索尔锤、水瓶α/β/γ、雷鸣、冰之波、牛奶罐、海中盛宴、执拗情绪…）。
- 优先级/来源图例（竖版内置）：
  - `核` 绝对核心（金色边框，没有不建议玩；星灵章默认核）
  - `①` 获取优先级最高（红）/ `②` 次优先（橙）/ `③` 无强力装备时过渡（蓝）
  - `A` 公主·全神 / `B` 魔女限定 / `C` 绝版联动 / `D` 垃圾屋（共鸣屋）/ `E` 琳琅屋 / `F` 空想（做任务获取，不用抽）/ `G` 魔法少女
  - 额外条件（限定、至少 4 超限、需要白毛、关键圣痕 3/3、限定地图装、萌星）只在数据里出现时再标，不默认画。

### CSS 配装表模板（新版视觉）

`sheet.html` + `assets/sheet.css` + `assets/sheet.js` 是一套独立的 HTML/CSS 配装表模板（Grid/Flex，非绝对定位），用于“衣/主C/辅助 + 徽章/使魔/角色 + 主动/被动/Link”这类攻略图。

```bash
# 数据 → 新模板（写入 guide.document.sheet）
node guide-studio/dev/guide-cli.mjs sheet guide-studio/data/examples/shuiping-sheet.json
# 已有攻略上更新
node guide-studio/dev/guide-cli.mjs sheet <data.json> --guide <id>

# 1200×1600 PNG
node guide-studio/dev/guide-cli.mjs sheet-png <id> --out /tmp/sheet.png
```

- 页面：`/sheet.html?id=<攻略 id>`；手机端自动缩放到屏幕宽度，右上/右下有「下载 PNG」。
- 画布 1200×1600（3:4），内容多时导出高度按页脚实际位置动态计算。
- 数据仍是同一份 JSON：`game / title / sheetLabel / version / portrait / core / columns / badges / familiars / characters / notes / loadout`。
- `loadout.active/passive/link` 放主动、被动、Link 技能图标和两条就近备注。
- 支持 `theme.accent` 覆盖主题色；不写死水瓶。
- 新模板指南页面在首页卡片上显示「配装表 / 社团配装表 · 竖版」，链接到 `sheet.html`。

### GPT 海报版（可编辑图层）

按 GPT 海报重排的 1086×1448 版本，背景只用干净底图，其余全部是普通 `text / rect / image` 图层：

```bash
node guide-studio/dev/compose-gpt-poster.mjs
```

- 数据：`data/examples/shuiping-gpt.json`
- 背景：统一用 `data/backgrounds/shuiping-gpt-bg-v3.jpg`（干净底图）；左下/左上星灵立绘由 `spiritKey` 决定，当前 `aquarius`；右下角可通过 `mascotKey`（或环境变量 `GUILD_MASCOT_KEY`）可选配置社团看板娘
- 排版参考：`data/references/shuiping-gpt-poster.png`（图二，只作对照，不上传）
- 背景 `background.assetId` 上传图一；卡片用 rect（白底/蓝边/圆角），装备用 image（iconKey），名字用 text，优先级边框用透明 rect 叠加，来源角标用小 rect + text。
- 分区标题全部改成 **缎带 image 图层 + text 叠加**，不同层级用不同缎带（主分区深蓝、次分区白蓝、绝对核心金边、备注白金星线、主动/被动/Link 深蓝）。
- 字体：标题/分区名/装备名用 **站酷快乐体**（`web/assets/fonts/ZCOOLKuaiLe-Regular.woff2`），署名用 **得意黑**；都在 `app.css` 里 `@font-face`，`/__local/render` 也加载 `app.css`，否则 CLI 出图会退回系统字体。
- 缎带文字按素材的 `bandTop/bandHeight`（可见带）定位，不再靠猜；徽章、备注已单独验证不压边。
- 主动/被动技能图标不切图，直接用装备图标：主动 = `4405`（水瓶β），被动 = `4401`（灾祸之兽）、`21095`（彩虹冰饮）、`3431`（活力之瓶）。
- Link 图标 14 个已切好放 `data/links/` + `web/assets/icons/link-*.webp`，当前用 `link-caijue`（裁决）、`link-xunshou`（迅手）；索引会合并为 `link` 类型。
- 装备简写表单独保存在 `data/equipment-abbreviations.json`，按装备 key 复用；之后套装里同 key 会优先套用简写。
- 条件标签图例 10 个已切好放 `data/legend-source/` + `web/assets/icons/tag-*.webp`；图例在右上角。设备图标右上角不再用 A–G 字母，按来源挂标签：B→限定、C→绝版联动、D→共鸣屋8000碎、G→魔法少女联动；其他来源不挂。未使用的标签（至少4超限/琳琅屋/白毛/限定地图/萌新池/关键圣痕）保留在图例中，等有数据再挂。
- 缎带用 `web/assets/decor-components.js` 的 `sectionTitle`：左右端帽固定、中间段拉伸，避免直接缩放导致金边/星饰变形。
- 角花、分隔线、皇冠、盾牌、项目符号、流线都从共享装饰库取；笔记项目符号是素材图，不是字符。
- 画布 1086×1448，当前约 219 个图层，编辑器可直接拖动/改字/换图标；compose 时会检查所有图层是否超出画布。
- 左上「崩坏学园2 攻略」和「社团配装推荐」已删；右下角署名可通过 `data.signature` 或环境变量 `GUIDE_SIGNATURE` 可选配置。
- 命令可重复执行，固定 slug `gpt-water-poster` 会更新同一份攻略，不会重复建。

### 装饰素材库（全图共用，v2）

源文件：`data/decor-source/gpt-decor-green-v2.png`（GPT 纯绿底素材表）。

```bash
python3 scripts/import-decor-v2.py data/decor-source/gpt-decor-green-v2.png
```

- 去绿底 → 透明 PNG，清理绿色边缘；按 alpha 包围盒裁切；
- 每条缎带拆 `-left / -mid / -right`，并记录可见带 `bandTop/bandHeight`，文字按可见带居中，不再靠猜；
- **功能性图标（衣/主C/辅助/徽章/使魔/角色/主动/被动/Link）整块跳过，不裁、不用**，这些位置只放文字；
- 输出到 `web/assets/decor/` 的 `ribbons/`、`dividers/`、`corners/`、`emblems/`、`bullets/`、`flourishes/`、`frames/`；
- 索引 `web/assets/decor/decor-index.json`，按 key 全局共用；
- 组件 `web/assets/decor-components.js`：`sectionTitle` / `decorativeDivider` / `cornerFrame` / `decorativeBullet`，支持位置、尺寸、透明度、旋转、镜像。

**容器风格**：普通装备区只用半透明 `rect` 面板（无粗边框/无阴影），核心区用细金边面板；不再使用厚蓝边白卡。

### 星灵立绘

项目本来就能按 `merged.json` 的 `posterId` 查 awaken 立绘：

```
https://api-1256168079.cos.ap-chengdu.myqcloud.com/images/awaken/<1000 + posterId>.png
```

12 张星灵立绘已经抓下来放在 `data/spirits/`（原图）和 `web/assets/spirits/`（WebP），映射表见 `data/spirits/README.md`。

- 水瓶（莉可·水瓶座）用 `/assets/spirits/aquarius-bg.webp`（去 logo、裁透明边的全身图）作为配装表左侧背景，不装框。
- 摩羯的 CDN 图 404，用萌娘百科共享文件补的。
- 其他星座可照同样方式裁上半身，数据里写 `portrait` + `portraitName` 即可。

### 角色头像

`data/characters/` 里有 8 张二代角色头像（248×248，圆角透明），索引在 `data/characters.json`：

| key | 短名 | 全名 |
|---|---|---|
| char-karin | 卡琳 | 卡琳·梅莉德 |
| char-akulia | 阿库 | 阿库莉亚·赫萝普特 |
| char-laniet | 拉妮 | 拉妮艾特·戈尔迪乌斯·德·尤米尼斯 |
| char-tiara | 蒂亚拉 | 蒂亚拉·星灯 |
| char-rie | 小红 | 红理惠 |
| char-bronya | 大鸭 | 布洛妮娅·扎伊切克 |
| char-kouran | 煌嵐 | 煌嵐 |
| char-kika | 辉火 | 无色辉火 |

- 站点图标：`web/assets/icons/<key>.webp`；编辑器图标类型里会多一个“角色”。
- `build-icon-library.py` 会自动把角色和 16 个缺图占位一起合并，不会被装备重建冲掉。
- 以后替换角色图时保持 key 不变，只换 PNG/WebP，攻略图里的位置和文字都不动。
- 编辑器的图标搜索也会合并别名：输入“水瓶β”“雷鸣”即可直接搜到对应图标。
- 重跑：`node guide-studio/data/build-equip-index.mjs`。

更完整的 AI 指令手册见 [docs/AI-WORKFLOW.md](docs/AI-WORKFLOW.md)（工具表、常见指令翻译、禁止事项）。

## 8. 测试

```bash
npm run guide:test
# 或分别跑
node --test guide-studio/dev/ops.test.mjs
node --test guide-studio/dev/template.test.mjs
node --test guide-studio/dev/local-api.test.mjs
node --test guide-studio/dev/equip-lookup.test.mjs
node --test guide-studio/dev/import-icons.test.mjs
```

覆盖：ops 幂等/回滚/装饰跟随、母版 compose/占位/资产绑定、本地 API（无登录、文件落盘、ops、undo、delete、layout、portrait）、手工补图、模板/数据校验、别名搜索、装备消歧。

## 9. 已知限制 / 待确认

- **竖版是 portrait-1**：1440×2560，按横版样张重排分区；横版保留作对照。坐标都在 JSON 里，可继续微调。
- 预览图：`data/examples/shuiping-master-portrait.preview.png`（竖版）、`data/examples/shuiping-master.preview.png`（横版）。
- **角色立绘需要你自己提供**：母版只放占位；12 张样张里的立绘属于原作者/官方素材，没有直接抠来当模板资产。
- **16 个图标没有公开原图**：`1486/1487/21201–21206/28026/40349–40352/50040–50042`。已逐一核对官方 CDN、GitHub 镜像、官网接口、Wayback、米游社，均无精确 key 的图（13.5 未公开 + 1486/1487 历史脏数据）。处理方式：
  - 生成 96px 占位 WebP（右下角“缺图”），并在 `web/data/icon-index.json` 标 `placeholder: true`；
  - `data/missing-icons.json` 记录每个 key 的来源尝试；
  - 排版时仍会放置占位并返回 `placeholder_icon` 警告，不会拿同名装备冒充；
  - 重跑 `scripts/build-icon-library.py` 会按源 PNG 重建索引，这 16 条占位会消失，需要再跑 `scripts/fetch-missing-icons.mjs`。
  - **以后拿到原图**：按 key 命名丢进 `data/incoming-icons/`，运行 `npm run guide:icons`，会自动转 WebP、更新索引、把缺失表标成 found。
- 本地单进程写：请只开一个 server；CLI 通过 HTTP 调用，不要同时手动改 `guides.json`。
- 编辑器已支持：图标点选替换、优先级/来源下拉、文字改完自适应高度、装饰跟随移动/缩放/复制。
- 线上 Qoder 站点未改动；`functions/routes.mjs` 的改动是向后兼容的可选项（`localMode`），线上不启用。
- 母版校准辅助：`/usr/local/bin/python3 guide-studio/scripts/compare-render.py <样张> <渲染> --out-prefix /tmp/compare`，输出 50% 叠加、并排、差分和 `mean_abs_diff`。
- 编辑器工具栏的「参考图」按钮可以直接把样张按 45% 透明度叠在画布上（右侧滑杆调透明度；再次点击隐藏，双击清除）。参考图不属于 document，不会进 PNG 导出。

## 编辑器装备组

- 装备图标、优先级边框、条件标签、名称现在通过 `bindTo` 绑定成一个整体；拖动/缩放任意一个都会带动整组。双击装备图标打开装备属性，可改名称、池子、标签，或点“替换装备图标”后在左侧图标库原位替换。

## 全局装备资料

- 基础资料：`web/data/equipment-profiles.json`（按装备 key 保存 full / short / source / priority / tags，含 6★/7★ alias）
- 编辑台修改标签后会写入本机 `localStorage` 覆盖表；同一浏览器里新建其他套装时，加入同 key 装备会自动带出标签和名称
- 注意：localStorage 覆盖目前是单浏览器范围，跨设备同步还需要服务端资料表
- compose 保护：`data/.compose-gpt-water.json` 记录上次 compose 版本；编辑台版本更新后直接 compose 会停止，需合并确认后 `FORCE_COMPOSE=1`

## 容器化面板

- 衣 / 主C / 辅助 / 绝对核心 已改为 `role:"container"` 的容器对象，原有装备全部绑定到槽位。
- 拖动容器会带着槽位里的装备、边框、标签、名称一起移动。
- 选中容器后点左侧图标会填入下一个空格；右侧属性可改行列、格宽高、间距、内边距、格内图标大小。
- 编辑器显示槽位虚线参考框，导出 PNG 不包含参考框。
- 徽章 / 使魔 / 角色 / 备注仍保留普通面板；徽章和使魔内容不完全规则，暂未强行套槽位。
- 点击容器里的空槽位会直接弹出「添加装备」框：搜索图标、确认全名/简写/池子/标签后放进该格。

## 在 y=650 处加长

- 背景已拆成 `背景·上段`（0–650）和 `背景·下段`（650–1448）两个图层，不再依赖一张 cover 背景。
- 编辑器中 y=650 有一条红色虚线缝和「＋ 加一行 110px」按钮。
- 点一次：画布高度 +110，插入 `#e1ecfd` 纯色段，下方内容与背景下段整体下移；不会拉伸背景。
- 连续点两下/三下就是加两行/三行；支持撤销。

## 全部装备/角色面板容器化

- 已有 7 个容器：衣、主C、辅助、核心、徽章、使魔、角色。
- 徽章：7 格，结缘也是槽位；原分隔线已移除，按需要手动加短线。
- 使魔：3 格只放使魔；绑定箭头、内心的开关、标签、文字仍是独立附加元素。
- 角色：4 格，角色底/角色名绑定到槽位；左侧选角色会自动补空槽。
- 空槽点击的添加框会根据容器类型只显示装备 / 使魔 / 角色图标。

## iPhone 导出

- iPhone / iPad 上点「导出 PNG」不会在浏览器里走 html-to-image，而是保存后请求 `/__local/export.png?id=...`。
- Mac 服务端用 headless Chrome 渲染成 PNG，再以 attachment 下载；绕开 iOS 的 foreignObject 大图丢失问题。
- 需要电脑端服务运行，并且手机与电脑同一局域网。
