# A06 训练室 · Mac 本地交接

**接手目标**　用《崩坏学园2》的训练室实测校准配装模拟，让 AI 能按装备 UID 批量比较方案，为攻略提供可复查的数值依据。下一阶段先验证安卓真机画面采集和银之幻象面板，再补全战斗结算。

本分支为 `feat/a06-training-guide`，基于 `mouradbentahar68-sys/bh2-guide` 的 `main@0918257`。在 Mac 已有项目中继续即可。以下步骤可由 Antigravity 本地代理执行，无需安装或启动 ChatGPT 桌面端。

## 1 · 接到已有工作区

先在 Mac 的 bh2-guide 根目录确认 `origin` 指向上述仓库，检查本地修改和同名分支。保留原目录的未提交工作、个人配置、图鉴和社团数据。

```sh
git status --short --branch
git remote get-url origin
git fetch origin feat/a06-training-guide:refs/remotes/origin/feat/a06-training-guide
git branch -avv
git worktree list
```

首次接手且工作区干净，可运行 `git switch --track origin/feat/a06-training-guide`。若原目录还有本地工作，建议用下面的独立工作树，在新目录中继续。两种方式选一种。

```sh
git worktree add --track -b feat/a06-training-guide ../bh2-guide-a06 origin/feat/a06-training-guide
cd ../bh2-guide-a06
```

若已有本地同名分支，进入该分支所在工作树，检查状态后用 `git merge --ff-only origin/feat/a06-training-guide`。若出现分叉，保留两边提交，先检查差异。不要重置或清理原工作树。首次同步后 `git rev-parse HEAD origin/feat/a06-training-guide` 应输出两行相同的提交号。

## 2 · 运行与验收

建议 Node.js 22+，训练室使用原生 Node 和浏览器模块，无需额外 npm 依赖、密钥或原始录屏。以下检查无需图鉴，也无需开网页。

```sh
node --version
node --test core/a06-training.test.mjs core/a06-modifiers.test.mjs
node scripts/check-training-evidence.mjs
```

复算应输出 `sourceCount=34`、`rocketSamples=12`、`bonusRatios=10`、`calibrated=false`。全仓检查用 `npm test` 和 `npm run check:secrets`，云端交接时 69 项测试通过。

**换装需要图鉴。** `public/data/merged.json` 被 Git 忽略。若当前目录已有可用版本，先保留。独立工作树可先从原工作区复制该文件。如果两个目录都没有，运行 `npm run update -- --data-only` 获取最新版本。更新也可能改动 `public/data/versions.json`，注意单独检查。勿把生成数据或私人配置一并提交。

原实验使用 4,440 条图鉴。用 `shasum -a 256 public/data/merged.json` 核对，快照哈希为 `9c289e1d93dcf6dba75ffee89288b1cbc313df5790c137b133bcb1c8ebfaec5c`。需要原版本时，交接附件中的 `A06-merged.json.gz` 可解压到独立工作树下缺失的 `public/data/merged.json`。不同快照应分开记录结果。

```sh
node scripts/training.mjs validate
node scripts/training.mjs search 银之幻象
node scripts/training.mjs compare '[{"label":"原装"},{"label":"移除第三枚徽章","badges":[40104,40287,null]}]'
node scripts/training.mjs sweep '{"slot":"weapons.0","query":"单兵火箭"}' > "$TMPDIR/A06-rockets.json"
WEB_HOST=127.0.0.1 PORT=4273 npm start
```

打开 [训练室](http://127.0.0.1:4273/a06/) · [按键跟练](http://127.0.0.1:4273/a06/#practice) · [连续回放](http://127.0.0.1:4273/a06/#replay) · [换装试算](http://127.0.0.1:4273/a06/#bench)。若端口已占用，换一个空闲端口，保留已有服务。用 `node scripts/pack-training.mjs` 可在 `cache/A06-training.html` 生成单文件离线版，也可传入一个新的输出文件名。打包脚本会拒绝覆盖现有文件。生成的 HTML 约 19 MB，留在本地。

## 3 · 现在能做什么

| 入口 | 当前能力与边界 |
|---|---|
| [录屏观察](training-observations.md) 和 [操作时间轴](../public/a06/sequence.js) | 页面用录屏取样并加交互热区，回放含 13 个操作段。录像从原片第 87.3 秒开始。按键亮暗只能定位触发区间。换装不会改变录像。 |
| [AI 调用说明](training.md) 和 [实验接口](../public/a06/lab.js) | CLI 与浏览器共用同一套逻辑。浏览器入口为 `await window.bh2Lab.ready()`。按 UID 选择装备，比较前读 `coverage`、`warnings`、`assumptions`。 |
| [模拟器](../public/a06/simulation.js) 和 [装备规则](../public/a06/modifiers.js) | 单目标、10 毫秒步进、暴击期望、默认满破、未计 +99。原快照单兵火箭 138 件中，136 件只用面板，银之幻象两个星级部分覆盖。 |
| [机制研究](training-research.md) 和 [证据索引](training-evidence.json) | 收录 34 篇米游社攻略、12 个星灵的 26 个分支 UID、16 帧属性读数。实读在 `observed`，推断在 `hypothesis`。复算脚本独立于模拟器。 |

**不能直接据试算排强度。** A06 原录屏同一场训练室 20 秒总伤约为 5.805502 × 10²¹，伤害次数 15,460。现有 v1 预设约为 2.079934 × 10¹⁴ 和 8,209 次，64 发在模拟 12.16 秒耗尽。研究中的独立乘区可复现四档攻击力，尚未接入 v1。研究脚本以本场推断层数和分段基准核对面板，不能证明其他配装的完整结算。

## 4 · 建议的第一项本地工作

**先做只读采集。** 本次云端未连接 Mac 或安卓设备，未安装或配置 ADB、scrcpy、OCR。首先确认 Mac 能否稳定获取训练室画面。手机未接入时，先用仓库的 `public/a06/sequence.mp4` 验证字段识别。

1. 检查 `command -v adb`、`command -v scrcpy` 和 `adb devices -l`。可参阅 [Android 真机连接说明](https://developer.android.com/studio/run/device?hl=zh-cn)及 [scrcpy 项目](https://github.com/Genymobile/scrcpy)。USB 调试授权需在手机确认。多设备时用 `adb -s` 指定测试机。账号由持有人在真机上核实同区服、角色和装备。
2. 单台已授权设备打开训练室并展开当前属性时，可用以下命令取样。截图保存在仓库外，公开提交前去掉 UID、聊天和好友信息。
   ```sh
   capture_dir=$(mktemp -d)
   adb exec-out screencap -p > "$capture_dir/a06.png"
   file "$capture_dir/a06.png"
   ```
3. 第一轮只记录原片或采集时间、游戏内秒数、武器攻击力、攻速、暴击、弹药、伤害提升、累计伤害、最高单击和伤害次数。保留显示原文、单位与识别置信度，累计大数用字符串保留。先核对 01:30.865 的 127,770,872 和 01:47.102 的 473,503,808。换分辨率要重新定位面板。自动输入或账号操作尚未验证，先核对游戏规则与授权范围。
4. 数值开发先将录屏破数、追加与亲密度、赋予被动、三位一体分层接入独立的 A06 校准用例。现有单测有旧版加算断言，变更公式时保留回归对照。禁止用整场总伤反推一个倍率充当通用公式。
5. 之后用第二局独立验证。优先分离银之幻象发射、双束持续伤、地脉战略 β 的额外弹头、反弹、爆炸和使魔附伤。天使惩戒的按键与出伤分开记录。统一按训练室计时和相同设置比较。批量换装继续使用本地模拟器，真实客户端用来校验。
