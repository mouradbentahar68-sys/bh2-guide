# 社团配置目录说明（`guild-data`）

将本目录复制为 `guild-data`（或将社团自己的私有仓库克隆到 `guild-data`）即可启用社团自定义内容：

```bash
cp -R guild-data.example guild-data
```

也可在 `.env` 中通过 `GUILD_DATA_DIR` 指定其他路径。

## 文件结构

| 文件 / 目录 | 说明 |
|---|---|
| `guild.json` | 社团名称、简介、招新文案、海报默认署名与看板娘配置 |
| `rules.md` | 团规正文（对应指令 `团规`） |
| `war-assignments/*.json` | 团战作业，`current.json` 为当期默认（对应指令 `团战作业`、`作业 1`） |
| `builds/*.json` 或 `builds/*.png` | 社团配装表或配装图（如 `水瓶.png`），优先于默认公共配装 |
| `qa.json` | 群内自定义问答，优先于公共 `data/faq.json` |
| `aliases.json` | 装备简称补充，同名条目优先于公共别名表 |
| `assets/` | 社团自用图片素材 |

修改文件后自动按文件时间戳刷新，也可由管理员在群内发送 `重载攻略` 立即重载。
