# 12 星座数据目录

每个星座一份 JSON，结构照抄 `../examples/shuiping-master.json`：

```
constellations/
  aries.json      # 白羊
  taurus.json     # 金牛
  ...
```

批量出图（每份 JSON 新建一张攻略图）：

```bash
GUIDE_URL=http://127.0.0.1:4281 node guide-studio/dev/guide-cli.mjs layout-all \
  guide-studio/data/constellations --png --out-dir /tmp/star-rhythm
```

- 不加 `--png` 只写文档，快很多。
- 默认母版是竖版 `templates/star-rhythm-portrait.json`；加 `--template templates/star-rhythm-landscape.json` 可出横版。
- 想覆盖已有攻略而不是新建，先用 `layout <data> --guide <id>` 单份处理。
