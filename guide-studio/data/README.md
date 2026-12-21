# 装备语义查表与消歧层

供攻略图 AI 排版工具按装备名查图标使用。只新增本目录及 `guide-studio/dev/` 下的文件，未改动
`guide-studio/web/assets/`、`public/data/merged.json`、`guide-studio/web/data/icon-index.json`。

## 文件

| 文件 | 作用 |
|---|---|
| `build-equip-index.mjs` | 从 `public/data/merged.json` 重建 `equip-index.json`，无 npm 依赖 |
| `equip-index.json` | 运行时精简索引，4255 条，约 676 KiB（单行紧凑 JSON） |
| `equip-lookup.mjs` | Node ESM 查表模块，导出 `loadEquipIndex` / `resolveEquip` / `searchEquips` |
| `equip-aliases.json` | 人工维护的别名表，当前 3 个已核实示例 |
| `guide-studio/dev/equip-lookup.test.mjs` | `node:test` 回归测试 |
| `guide-studio/dev/equip-lookup-samples.mjs` | 10 个真实 title 的抽查打印 |

## 构建

```bash
node guide-studio/data/build-equip-index.mjs
node --test guide-studio/dev/equip-lookup.test.mjs
node guide-studio/dev/equip-lookup-samples.mjs
```

构建脚本按以下规则处理 `merged.json`：

1. `img` 是图标 ID，不是 `uid`/`id`。key 规则与
   `guide-studio/scripts/build-icon-library.py` 一致：`img` 为 `"0"` 或空表示无图标；
   长度小于 4 的短 ID 左侧补零到 3 位（`47` → `047`）；否则原样保留（`1535`）。
2. 只保留 `guide-studio/web/assets/icons/<key>.webp` 真实存在的 key，避免查表返回死图标。
3. 同一个 key 对应多条 `merged.json` 记录时，第一条胜出；后续记录只有 rarity 严格更高时才替换。
   这与现有图标库构建脚本的选行规则一致，因此 `equip-index.json` 与
   `icon-index.json` 的 key 集合完全一致（4255 / 4255）。
4. 输出为单行 JSON；重新运行只会更新 `generatedAt` 和数据内容，不依赖当前工作目录。

### 源数据取舍统计

| 项目 | 数量 |
|---|---:|
| `merged.json` 总记录 | 4440 |
| 无图标（`img` 为 `0` 或空） | 132 |
| 有 key 但缺 WebP 的 key | 16（16 条记录） |
| 同一图标 key 的重复记录（被折叠） | 37 |
| 最终 `equip-index.json` 条目 | **4255** |
| `icon-index.json` key 数 | 4255（key 集合完全一致） |

缺失 WebP 的 16 个 key：`1486, 1487, 21201, 21202, 21203, 21204, 21205, 21206,
28026, 40349, 40350, 40351, 40352, 50040, 50041, 50042`。

被折叠的 37 条记录分布在 29 个图标 key 上；其中 25 个 key 的多条记录 title 相同，
4 个 key 存在不同 title：

- `2260`：`犹大的恩赐` / `[活动专用] 元素誓约恩赐`
- `2546`：`异想·誓约之翼` / `异想·雷魂刻印` / `异想·守护回路` / `异想·Nexus核心` /
  `异想·真实之瞳` / `异想·灵魂盛宴` / `异想·混乱时计` / `异想·聚爆燃魂` /
  `异想·时空星梦` / `异想·赤色辉光`
- `2769`：`牛顿·经典力学` / `[活动专用] 物理力学之灵`
- `2923`：`平衡训练装置` / `[活动专用] 平衡训练装置`

`equips` 每个 key 只保留一个代表 title，因此上述 12 个非代表 title 不会出现在 `byTitle`
中；需要时可按“人工确认事项”用别名补。

## `equip-index.json` 结构

```json
{
  "version": 1,
  "generatedAt": "ISO 时间",
  "count": 4255,
  "equips": {
    "<key>": {
      "title": "装备名",
      "type": "weapon | passiveSkill | costume | pet",
      "baseType": "手枪-手炮（非武器为 null）",
      "rarity": 6,
      "seriesText": "北欧（可能为 null）",
      "damageType": "physic（非武器为 null）",
      "part": "手枪"
    }
  },
  "byTitle": {
    "装备名": ["<key>", "<key>"]
  }
}
```

- `equips` 值不包含 `key`；`resolveEquip` 返回时会补上 `key` 并置于首位。
- `byTitle` 包含索引中仍存在的全部 title（单 key 也保留）；数组按 **rarity 降序、key 字符串升序** 排列。
- 同一 title 的多个 key 通常是进化/升星阶段，rarity 最高的 key 是优先候选。

## `part` 推导规则

`part` 是查表用的数据分类，不是对游戏 UI 槽位名称的断言。规则故意保守：只识别已确认的
`type` 和武器 `baseType` 前缀，其余一律 `unknown`。

### 非武器（按 `type`）

| `type` | `part` |
|---|---|
| `costume` | `服装` |
| `pet` | `使魔` |
| `passiveSkill` | `被动技能` |
| 其他 / 缺失 | `unknown` |

`passiveSkill` 直接按字段含义映射为“被动技能”。如果游戏内该槽位实际叫“徽章”，需要人工
确认后再改映射，不能从现有数据直接推断。

### 武器（按 `baseType` 的精确值或 `-` 前缀）

| `baseType` | `part` | 索引条数 |
|---|---|---:|
| `手枪-速射` / `手枪-手炮` | `手枪` | 224 |
| `自动步枪` | `自动步枪` | 184 |
| `狙击枪` | `狙击枪` | 136 |
| `霰弹-多头` / `霰弹-独头` | `霰弹` | 188 |
| `近战-刀剑` / `近战-电锯` | `近战` | 257 |
| `投掷` | `投掷` | 135 |
| `放置-人形` / `放置-特殊` / `放置-炮台` / `放置-地雷` / `放置-远古兵器` / `放置-诱导` | `放置` | 429 |
| `喷雾` / `喷雾-激活` / `喷雾-切换` / `喷雾-附魔` | `喷雾` | 331 |
| `单兵火箭` | `单兵火箭` | 138 |
| `特殊` / `特殊-弓` | `特殊` | 125 |
| 其他 / 缺失 | `unknown` | 0 |

注意：`特殊-弓` 被保守归入 `特殊`，没有单独造“弓”这个 part。当前索引没有 `unknown`。

### `type` 取值统计

源数据 4440 条：

| `type` | 条数 |
|---|---:|
| `weapon` | 2166 |
| `passiveSkill` | 1433 |
| `costume` | 602 |
| `pet` | 239 |

最终索引 4255 条（去掉无图标和重复 key 后）：

| `type` | 条数 |
|---|---:|
| `weapon` | 2147 |
| `passiveSkill` | 1272 |
| `costume` | 598 |
| `pet` | 238 |

### `baseType` 取值统计（源数据 4440 条）

| `baseType` | 条数 |
|---|---:|
| `null`（全部为非武器） | 2274 |
| `近战-刀剑` | 219 |
| `喷雾` | 193 |
| `放置-人形` | 186 |
| `自动步枪` | 185 |
| `手枪-手炮` | 168 |
| `单兵火箭` | 138 |
| `狙击枪` | 138 |
| `投掷` | 135 |
| `霰弹-多头` | 124 |
| `喷雾-激活` | 115 |
| `放置-特殊` | 91 |
| `特殊` | 88 |
| `霰弹-独头` | 66 |
| `手枪-速射` | 56 |
| `放置-炮台` | 56 |
| `放置-地雷` | 55 |
| `近战-电锯` | 44 |
| `特殊-弓` | 38 |
| `放置-远古兵器` | 31 |
| `喷雾-切换` | 24 |
| `放置-诱导` | 14 |
| `喷雾-附魔` | 2 |

### `part` 最终分布

| `part` | 条数 |
|---|---:|
| `被动技能` | 1272 |
| `服装` | 598 |
| `放置` | 429 |
| `喷雾` | 331 |
| `近战` | 257 |
| `使魔` | 238 |
| `手枪` | 224 |
| `霰弹` | 188 |
| `自动步枪` | 184 |
| `单兵火箭` | 138 |
| `狙击枪` | 136 |
| `投掷` | 135 |
| `特殊` | 125 |

## 重名统计

- 最终索引 4255 条，代表 title 共 2342 个。
- **1811 个重名 title**（同一 title 对应 2 个及以上 key），涉及 3724 条索引记录。
- 最大重名组：`N/A`，23 个 key；其余较大的如 `七星陨铁刀`、`M617左轮手枪` 等。
- 仅 **1 个 title** 在最高 rarity 上仍并列：`倪克斯之眼`（6 星，key `554`、`555`）。
  这种情况必须返回 `ambiguous`，不能二选一。

## 查表 API

### `loadEquipIndex({ file } = {})`

同步读取。默认读取与本模块同目录的 `equip-index.json` 并缓存；传入 `file` 时按
`process.cwd()` 解析相对路径并每次重新读取。只支持 Node（模块静态引入 `node:fs`），
浏览器不要 import。

### `resolveEquip(name, { rarity, key, index } = {})`

返回：

```js
{ ok, equip, candidates, reason }
```

解析顺序：

1. `key` 精确命中（最强的身份标识，优先于 name）；
2. title 精确匹配：去首尾空格、`（）` 与 `()` 视为相同、大小写不敏感；
3. 别名匹配：`equip-aliases.json` 中 alias → title 列表。

name 命中后：

- 同名多条时取 rarity 最高；
- 最高 rarity 仍不唯一 → `ok: false, reason: 'ambiguous', equip: null`，
  `candidates` 为按 key 升序的前 5 个 `{ key, title, rarity, type }`；
- 未命中 → `ok: false, reason: 'not_found', candidates: []`；
- 成功时 `reason` 为 `'key'` / `'title'` / `'alias'`，`equip` 含 `key` 及索引中的全部字段。

`rarity` 是**严格过滤**（只在 name/别名命中后生效）：例如
`resolveEquip('M617左轮手枪', { rarity: 1 })` 返回 key `001`；请求不存在的 rarity 返回
`not_found`。`key` 命中时不应用 rarity 过滤。

### `searchEquips(query, { limit = 20 } = {})`

title 子串匹配，同样做 trim/括号/大小写归一化。排序：前缀命中优先 → title 较短优先 →
rarity 降序 → key 升序。返回完整装备对象（含 `key`），最多 `limit` 条。空查询返回 `[]`。

## 别名表

`equip-aliases.json` 结构：

```json
{
  "aliases": {
    "别名": ["merged.json 中核实存在的 title", "可选第二个 title"]
  },
  "notes": "维护说明"
}
```

当前 3 个已核实示例：

| 别名 | 目标 title | 解析结果 |
|---|---|---|
| `黑星` | `誓约的黑星` | key `603`，6 星（该 title 还有 5 星 key `602`，取最高） |
| `索尔锤` | `索尔之锤` | key `134`，6 星（5 星 key `133` 被降级） |
| `水瓶α` | `空想星灵·水瓶α` | key `4404`，6 星 |

别名目标必须是 title（不是 key）；一个别名可指向多个 title，最终仍按 rarity 取最高，
最高 rarity 并列则返回 `ambiguous`。新增前请先在 `merged.json` 中确认 title 存在。

## 测试

`node --test guide-studio/dev/equip-lookup.test.mjs` 覆盖：

- 精确命中；
- 重名取最高稀有度；
- 最高稀有度并列时返回 `candidates` 且不猜；
- 别名命中；
- 全半角括号 / 大小写归一化；
- 显式 key 优先；
- rarity 过滤与未命中；
- 子串搜索与 limit。

最近一次结果：11 个测试全部通过（0 fail）。

## 人工确认事项

1. **`part` 的语义**：当前是数据分类（武器按 `baseType` 归并，非武器按 `type` 归并）。
   `passiveSkill → 被动技能` 是否应改为游戏内实际槽位名（如“徽章”），需要人工确认。
2. **共享图标的替代 title**：`2260`、`2546`、`2769`、`2923` 这 4 个 key 的多条记录 title
   不同，索引只保留代表 title。若 AI 排版需要 `异想·雷魂刻印` 等名字，应人工确认后添加
   别名（指向代表 title），或扩展构建规则。
3. **16 个缺失 WebP 的 key** 已排除；其中包含 `bilibili·22娘`、`凤引云音` 等，运行时
   本来就没有图标，不建议在攻略图中引用。
4. **132 条 `img = 0` 的记录** 无图标，已排除；其中部分是真实装备（如 `加特林·燧烽`、
   `WR750球棒`、`猛士MS-F1军斧`），需要补图后才能进入查表。
5. **title 的空白差异**：`icon-index.json` 有 10 个 title 带首尾空格（如
   `崩坏之灵·fÜnf `、`犹大的圣曲 `），`equip-index.json` 统一 trim；查表也做 trim，
   实际解析不受影响。构建摘要中 `exact=10`、`afterTrimAndParenthesisNormalization=0`。
6. **`N/A` title**：23 条占位数据仍保留在索引中；是否需要从攻略图候选中排除，由使用方决定。
7. **别名真实性**：3 个示例是能在 `merged.json` 中核实的简称，不代表全部社团俗称；新增
   俗称时应避免把不同装备合并到同一个别名。
