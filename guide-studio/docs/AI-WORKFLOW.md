# AI 改图工作流（给 Codex / Claude / 任何能跑命令的模型）

目标：AI 不读手写、不猜图标，只做两件事——把结构化数据排成底版，以及按自然语言指令调整可编辑对象。

## 0. 启动

```bash
cd bh2-guide
npm run guide        # http://127.0.0.1:4281
```

CLI 默认连 `127.0.0.1:4280`；本地服务在 4281，所以要带环境变量：

```bash
export GUIDE_URL=http://127.0.0.1:4281
alias gc='node guide-studio/dev/guide-cli.mjs'
```

## 1. 先看有什么

```bash
gc list                       # 所有草稿
gc get <id|slug> --summary    # 画布 + 图层（含 slotId / role / bindTo）
gc slots <id|slug>            # 只列槽位，最适合 AI 读
gc describe-template          # 默认竖版母版的分区/元素/数据字段
gc describe-template guide-studio/templates/star-rhythm-landscape.json
gc validate-template          # 检查模板 JSON（缺字段/重复槽位/越界）
gc validate-data <data.json>  # 检查星座数据结构
```

`slots` 输出示例：

```json
{ "slotId": "categories.1.1", "id": "…", "type": "image",
  "name": "雷鸣萨迦", "x": 1680, "y": 416, "w": 78, "h": 78, "iconKey": "21040" }
```

**定位图层时优先用 `slotId`**（如 `formula.1`、`sets.2.note`），它比坐标稳定；其次用 id，最后才是图层名。

## 2. 工具接口

### 2.1 ops（推荐，增量、幂等、可回滚）

```bash
gc ops <id|slug> --file ops.json
gc ops <id|slug> --ops '[{"op":"addText","text":"…","x":100,"y":100,"opId":"a1"}]'
gc undo <id|slug>
```

HTTP 等价接口：

```http
POST /functions/v1/app/api/admin/guides/:id/ops
{ "baseVersion": 15, "ops": [...] }

POST /functions/v1/app/api/admin/guides/:id/ops/undo
```

- 每个 op 必须带唯一 `opId`（否则按内容+位置自动生成）。重放同一批不会重复添加。
- 任一 op 非法 → 整批回滚，不会写半成品。
- 成功返回 `results[].ids`，后续 op 可以直接引用新 id。

### 2.2 支持的 op

| op | 参数 | 用途 |
|---|---|---|
| `addText` | `text,x,y,w,fontSize,fontWeight,color,align,lineHeight,autoHeight` | 加文字（默认自适应高度） |
| `setText` | `target,text` | 改文字并重算高度 |
| `addIcon` | `name` 或 `iconKey`，`x,y,w,h,priority,source` | 加装备图标 |
| `replaceIcon` | `target,name` 或 `target,iconKey` | 换图标 |
| `addRect` / `addLine` | 同图层字段 | 色块 / 线 |
| `setBorder` | `target,priority(核/1/2/3)` 或 `color`，`remove` | 优先级边框 金/红/橙/蓝 |
| `setBadge` | `target,text(A–G)`，`remove` | 来源角标 |
| `move` | `target,x/y` 或 `dx/dy` | 移动，装饰跟随 |
| `resize` | `target,w,h` | 缩放，装饰跟随 |
| `update` | `target,patch` | 改白名单字段 |
| `remove` | `target` | 删除（连带边框角标） |
| `duplicate` | `target,dx,dy` | 复制（连带装饰） |
| `reorder` | `target,to:front/back/数字` | 层级 |
| `align` | `targets,mode:left/center/right/top/middle/bottom` | 对齐 |
| `arrange` | `targets,columns,cellW,cellH,gap,stretch` | 重排成 N 列 |

`target` 支持：图层 id、`slotId`、唯一图层名、`{id}` / `{slotId}` / `{index}`。

### 2.3 结构数据 → 底版

```bash
gc layout guide-studio/data/examples/shuiping-master.json \
  --guide <id|slug> --png --out /tmp/check.png
```

先 `--dry-run` 检查图标和警告（不写库）：

```bash
gc layout guide-studio/data/examples/shuiping-master.json --dry-run
```

`layout` 会：上传母版背景/角色立绘 → 按名字查图标 → 按 `priority/source` 生成边框角标 → 写整份 document。返回 `warnings`，查不到的装备是虚线占位，不会拿同名图标冒充。

### 2.4 批量 / 立绘

```bash
# 一个目录里每份 JSON = 一张星座图
# 默认竖版；加 --template ...landscape.json 可出横版
gc layout-all guide-studio/data/constellations --png --out-dir /tmp/star-rhythm

# 上传角色立绘，替换母版虚线占位
gc portrait <id|slug> --file /path/to/portrait.png
```

### 2.5 GPT 海报版（可编辑图层）

```bash
node guide-studio/dev/compose-gpt-poster.mjs
```

读 `data/examples/shuiping-gpt.json`，上传 `data/backgrounds/shuiping-gpt-bg.png` 作为 background.assetId，其余用 rect/text/image 图层拼；画布 1086×1448。参考图 `data/references/shuiping-gpt-poster.png` 只用于对照。

装饰素材：`scripts/import-decor.py` 把 GPT 绿底素材表去背/裁切/拆三段，写入 `web/assets/decor/`；组件在 `web/assets/decor-components.js`。分区标题用 `sectionTitle`（缎带三段 + text），不要再用 rect 画缎带。

### 2.6 新版 CSS 配装表

```bash
# 数据 → HTML/CSS 模板（写入 guide.document.sheet）
gc sheet guide-studio/data/examples/shuiping-sheet.json
# 已有攻略更新
gc sheet <data.json> --guide <id>
# 1200×1600 PNG
gc sheet-png <id> --out /tmp/sheet.png
```

查看页：`/sheet.html?id=<id>`；支持 `theme.accent`、主动/被动/Link、角色头像；手机自动缩放。

### 2.6 出图

```bash
gc png <id|slug> --out /tmp/check.png
```

浏览器里点“导出 PNG”是同一套渲染；CLI 用 headless Chrome 截图，适合 AI 自查。

## 3. 常见指令怎么翻译

| 用户说 | ops |
|---|---|
| “标题下面再加一行” | 先 `get --summary` 看标题底边，再 `addText` 到 `y = 标题底边 + 16` |
| “这块改成两列” | `arrange {targets:[...], columns:2, cellW:…, gap:[…]}` |
| “这个图标换一个” | `replaceIcon {target:"slotId", name:"装备名"}` |
| “这个要核/红/橙/蓝框” | `setBorder {target, priority:"核"/1/2/3}` |
| “加个 A 来源角标” | `setBadge {target, text:"A"}` |
| “把备注往右挪 40” | `move {target:"sets.1.note", dx:40}` |
| “删掉这一块” | `remove {target}`（连带边框/角标） |
| “这层放最上面” | `reorder {target, to:"front"}` |

改完用 `gc png` 或浏览器实时同步看效果。编辑器在本地模式下每 3 秒轮询一次，检测到外部新版本会自动刷新（有未保存修改时不会覆盖）。

## 4. 规则（重要）

1. **改模板/数据先校验**：`validate-template` / `validate-data`，比 layout 报错更具体。
2. **不要猜图标**。`addIcon` 只给名字时，重名会返回 `ambiguous_icon` + 候选；此时改用 `iconKey` 或更精确的标题。
3. **不要用同名装备冒充缺失图标**。查不到就是 `not_found`，会放占位并警告。
4. **优先 slotId**。母版槽位见 `gc slots`；改完不要重排整份文档。
5. **一批一个主题**。一次 ops 只做一件事，方便 undo；失败整批回滚。
6. **改母版只改 JSON**。`templates/star-rhythm-landscape.json` 里所有坐标/字号/颜色都是数据；不要改 `master-template.js` 来挪位置。
7. **不要动线上 Qoder**。本地模式通过 `dev/server.mjs` 生效，`functions/routes.mjs` 的 `localMode` 参数线上不传。

## 5. 母版校准

参考样张：`cache/guides/img/`（12 张 12.6 星座图，来源 `cache/guides/posts/73137010.json`）。

```bash
gc describe-template        # 导出全部元素坐标
gc layout <data> --png      # 出图
```

两种对比方式：

1. 编辑器工具栏「参考图」：选样张 → 45% 叠加在画布上（滑杆调透明度，双击按钮清除），不会导出；
2. 命令行：`compare-render.py <样张> <渲染> --out-prefix /tmp/cmp` 输出 blend/diff/side 和 `mean_abs_diff`。

找到偏差后直接改 JSON 里的 `x/y/w/h/fontSize`，重新 layout 即可。当前母版按「水瓶」样张做到 baseline，逐星座只改数据、不改版式。

## 6. 补图 / 校准

- 缺失图标拿到原图后：按 key 命名放进 `guide-studio/data/incoming-icons/`，跑 `npm run guide:icons`。
- 校准母版：`/usr/local/bin/python3 guide-studio/scripts/compare-render.py <样张> <渲染> --out-prefix /tmp/cmp`，看 `-blend.png` / `-diff.png`。

## 7. 自测

```bash
npm run guide:test
```

覆盖 ops 幂等/回滚、母版 compose、本地 API、layout 全链路、装备消歧。
