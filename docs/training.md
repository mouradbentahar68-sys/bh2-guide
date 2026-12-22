# A06 配装批量试算

用本地图鉴和同一组战斗操作比较配装。结果仅供理论对比。`model: "single-target-v1"` 采用图鉴满级面板，不含录屏里的 +99 强化。按单目标、全程命中、无减伤、暴击期望值估算，`measured: false` 表示未经训练房实测。

**当前 A06 预设的估算结果与录屏差距很大，不能当作实测强度。** 运行 `validate` 查看 `comparison` 中各项的实测值 `observed`、估算值 `predicted` 及两者的比值 `predictedOverObserved`。天使惩戒的 `finish.observedRatio` 即使接近 30%，也不能证明整套伤害已校准。

## 命令行

在仓库根目录运行，建议使用 Node.js 22 或更高版本。若缺少 `public/data/merged.json`，先执行 `npm run update -- --data-only`。试算无需启动网页服务。

```sh
node scripts/training.mjs --help
node scripts/training.mjs preset
node scripts/training.mjs validate
node scripts/training.mjs search 银之幻象 --limit 5
node scripts/training.mjs search 21132
node scripts/training.mjs simulate '{"seconds":20,"trace":true}'
node scripts/training.mjs compare '[{"label":"A"},{"label":"B","badges":[40104,40287,null]}]'
```

| 命令 | 输入 | 成功输出 |
|---|---|---|
| `preset` | 无 | 完整默认配置 |
| `validate` | 无 | 对比 A06 预设与录屏中 20 秒的总伤、命中次数和最高单击，复核天使惩戒比例 |
| `search` | UID、名称、类型或系列关键词，可用 `--limit` 指定 1–200 件，默认 20 | 图鉴条目数组，同名装备按 `uid` 区分 |
| `simulate` | 单个配置对象 | 一套试算结果 |
| `compare` | 1–100 个配置对象组成的数组 | 按输入顺序返回结果数组，附上总伤差值 `delta` 与总伤比值 `ratio` |

第一套是基准。`delta` 等于本套的 `total` 减去基准的 `total`。`ratio` 等于本套总伤除以基准总伤，基准总伤为 0 时返回 `null`。

写攻略前，按以下顺序核对结果。

1. 查看 `config` 和 `assumptions`，核对实际采用的配置、战斗条件和近似规则。
2. 查看 `coverage` 的 `modeled`、`omitted` 和结果中的 `warnings`。若替换装备的主技能尚未覆盖，数值相同不能说明替换没有收益。
3. 用 `total`、`dps`、`peak`、`hits`、`shots` 比较总伤、平均秒伤、最高单段、命中数和发射数。`bySource` 按来源拆分伤害，`history` 按秒记录累计数值。用 `trace: true` 查看动作和发射明细。

`simulate` 和 `compare` 都接受行内 JSON、文件路径或标准输入（`-` 或直接管道）。无输入时 `simulate` 使用预设。也可用 `npm run training -- preset`。脚本或 AI 调用建议直接用 `node scripts/training.mjs`，成功时从 stdout 读取一个 JSON 值，失败时从 stderr 读取 `{"error":"…"}` 并检查非零退出码。

以下示例从同一个基准生成两套配置，只改变第三个徽章槽。将基准保存在文件后，也能单独复跑该配置。

```sh
node scripts/training.mjs preset > baseline.json
node scripts/training.mjs simulate baseline.json
node -e '
  const base = require("./baseline.json");
  const badges = [...base.badges];
  badges[2] = null;
  console.log(JSON.stringify([
    { ...base, label: "原装" },
    { ...base, label: "卸下第三枚徽章", badges }
  ]));
' | node scripts/training.mjs compare -
```

## 配置

省略的顶层字段沿用预设。要替换某个数组，传入整组值，保留空位时写 `null`。以下操作仅演示输入格式，时间是近似的战斗时序，不能直接套用录屏的播放秒数。

```json
{
  "label": "A",
  "weapons": [21132, 21112, 21100],
  "badges": [40104, 40287, 2993],
  "costume": 1452,
  "pet": 7127,
  "backup": [21132],
  "bronya": true,
  "seconds": 20,
  "actions": [
    {"at": 0, "op": "use", "slot": 2},
    {"at": 0.1, "op": "use", "slot": 1},
    {"at": 1, "op": "fire", "slot": 0, "duration": 8},
    {"at": 2, "op": "boost"},
    {"at": 3, "op": "summon"},
    {"at": 4, "op": "pet"},
    {"at": 9, "op": "finish"}
  ],
  "breaks": {"21132": [4, 7]},
  "inField": true,
  "unlimitedAmmo": false,
  "trace": false
}
```

- `weapons`、`badges` 各最多 3 项，`backup` 最多 8 项。装备 UID 填数字。备用栏目前仅判断银之幻象的双持条件。
- `bronya` 控制是否启用二代布洛妮娅的已建模加成，`inField` 表示目标是否在天使领域内。
- `seconds` 取 1–120 的整数。`actions` 最多 500 项，按 `at` 升序排列，`at`、`duration` 单位均为战斗秒。达到或超过 `seconds` 的动作忽略。停火后，统计窗口内仍可计入场上残留伤害。
- `slot` 是 `weapons` 从 0 开始的下标。`use` 用于切换型或激活型喷雾，目前支持 Rh-null 和恰卡纳的通道。`fire` 在指定时长内按武器攻速触发，`duration` 允许 0.01–120 秒。
- `boost` 使用狂热满溢，`summon` 召唤，`pet` 使用使魔技能，`finish` 以目标已损失生命值的 30% 估算天使惩戒收尾。
- `breaks` 以装备 UID 为键，按技能顺序填写 0–10 的整数破数，省略的技能默认满破。`unlimitedAmmo` 默认为 `false`，改为 `true` 可测试零弹药消耗的假设。对照试验应保持两边的时长、动作和弹药规则一致。

## 浏览器

启动 `npm start`，打开 [训练室](http://127.0.0.1:4273/a06/) 或 [换装试算](http://127.0.0.1:4273/a06/#bench)，在该页面控制台调用同一套接口。

```js
const lab = await window.bh2Lab.ready();
lab.preset;
lab.validate();
lab.search('银之幻象', 5);
lab.simulate({ seconds: 20, trace: true });
lab.compare([{ label: '原装' }, { label: '不带使魔', pet: null }]);
```

## 一次只换一个槽位

`sweep` 保持其余装备和操作时序一致，逐件替换一个槽位。它会保留图鉴或输入顺序。以下例子分别遍历全部单兵火箭和指定的两枚徽章。

```sh
node scripts/training.mjs sweep '{"slot":"weapons.0","query":"单兵火箭"}'
node scripts/training.mjs sweep '{"slot":"badges.2","uids":[2992,2993],"base":{"seconds":15}}'
```

浏览器中也可用 `lab.sweep({ slot: 'weapons.0', query: '单兵火箭' })`。可选槽位有 `weapons.0` 至 `weapons.2`、`badges.0` 至 `badges.2`、`costume` 和 `pet`。省略 `base` 时使用 A06 预设。省略 `uids` 和 `query` 时遍历该槽位的所有图鉴条目。

先检查返回值中 `reference` 的假设和遗漏，再看 `rows` 中每件候选的 `status`、`omitted`、新增的 `warnings` 和相对总伤 `ratio`。比值为 1 也可能源于技能没有进入模型。模拟窗内不同套装的触发条件不同，不能仅按这个比值排序后写成配装推荐。要复核某一件，可将对应 UID 填入 `reference.config` 再用 `simulate` 和 `trace: true` 查看逐次发射时间、面板与弹药。

## 实测画面与计算的分工

网页使用录屏画面做 A06 操作演示。双瓶、主武器、赋予、重装大兔、使魔以按键闪动、冷却变化及剩余次数定位。连续闪动合并为一个操作段，无法用它准确推断手指按下和松开的时刻。跟练按录屏时间停顿，试算用独立的战斗时钟，按 0.01 秒步进。

算法不会读取实测总伤作为乘区。切换为其它装备后，数值会在试算界面和命令行重新计算，录屏保持原配装画面。真实装备描述可能涉及命中判定、弹道、叠层、随机事件、角色养成、同种装备限制与未知乘区。试算尚未补全这些机制。图鉴由更新脚本生成，不包含在 Git 版本中。复现实验时请保留当时的图鉴快照和输出中的配置。

星灵和 A06 面板复算见[米游社机制研究](training-research.md)与[原帖、分支 UID 和录屏读数](training-evidence.json)。运行 `node scripts/check-training-evidence.mjs` 可离线核对研究中的计算。
