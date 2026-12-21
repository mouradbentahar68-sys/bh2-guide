# 手工补图目录

把拿到的图标原图按 **图标 key** 命名放进这里：

```
1486.png
21201.jpg
50042.webp
```

然后运行：

```bash
node guide-studio/scripts/import-icons.mjs
# 或先看会做什么
node guide-studio/scripts/import-icons.mjs --dry-run
```

脚本会：

1. 用 PIL 转成 96px 长边的 WebP（保持宽高比、保留透明）；
2. 写入 `web/assets/icons/<key>.webp`；
3. 更新 `web/data/icon-index.json`：补/改条目，去掉 `placeholder: true`；
4. 把 `data/missing-icons.json` 对应项标成 `found`。

- 默认只处理缺失/占位 key；已有真实图标不会覆盖，除非加 `--force`。
- 未知 key 默认跳过，确认要加时用 `--all`。
- 每次写索引前会留 `.bak`。
- 16 个缺失 key 的清单位于 `data/missing-icons.json`。

导入后服务端会在下一次查图时自动重载 `icon-index.json`；编辑器页面刷新一次即可看到新图标。
