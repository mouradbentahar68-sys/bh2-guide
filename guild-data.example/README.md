# 社团私有配置示例（`guild-data.example`）

本目录演示如何为你们自己的社团挂载**团规、团战作业、私有配装覆盖与群内自定义问答**，同时保证这些内部资料**绝不会被提交到公开 GitHub 仓库**。

## 怎么启用

方式 A（直接在本地复制一份）：
```bash
cp -R guild-data.example guild-data
```

方式 B（推荐多人维护：用独立的 GitHub / Gitee **私有仓库**挂载）：
```bash
git clone git@github.com:<你的账号>/<你的社团私有库>.git guild-data
```
或者把私有库放在任意目录，在 `.env` 里指定：
```ini
GUILD_DATA_DIR=/path/to/your-private-guild-data
```

`guild-data/` 已经写死在主仓库的 `.gitignore` 和提交前安全检查脚本里，公开库 `git status` 不会追踪它。

## 目录文件与覆盖优先级

运行时会自动合并公开库（`data/`）和私有库（`guild-data/`），**私有内容优先级高于公共攻略**：

| 文件 / 目录 | 作用 | 覆盖规则 |
|---|---|---|
| `guild.json` | 社团名称、简介、招新文案、海报默认署名与看板娘配置 | 社团独有 |
| `rules.md` | 团规全文（群内直接发 `团规` 查询） | 社团独有 |
| `war-assignments/*.json` | 团战作业（`current.json` 为当期默认，支持发 `团战作业` 或 `作业 3`） | 社团独有 |
| `builds/*.json` 或 `builds/*.png` | 社团内部配装表或自制配装图（如 `水瓶.png`） | **自动覆盖泥头车公开配装图**与公共库同 `id` 配装；未覆盖星灵仍自动走泥头车最新图 |
| `qa.json` | 群内自定义口令问答（如直接发 `团战时间`、`请假`） | **优先于**公开 `data/faq.json` 匹配 |
| `aliases.json` | 社团内部装备外号 / 简称 | 同名外号**优先覆盖**公共别名表 |
| `assets/` | 社团私有看板娘、水印等图片素材 | 仅供本地海报/工坊读取 |

修改 `guild-data/` 下的文件后，无需重启服务，管理员在群里发 `重载攻略`（或本地文件时间戳变化时自动刷新）即可生效。
