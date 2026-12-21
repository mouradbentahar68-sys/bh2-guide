# 装饰素材源文件（v2）

- `gpt-decor-green-v2.png`：当前使用的 GPT 纯绿底素材表（1536×1024）。
- `usage-guide.png`：旧版分类说明，仅参考。

## 处理

```bash
python3 scripts/import-decor-v2.py data/decor-source/gpt-decor-green-v2.png
```

- 去 `#00FF00` 绿底、清绿边；
- 按 alpha 包围盒裁切；
- 缎带拆 `-left / -mid / -right` 三段，并记录可见带 `bandTop/bandHeight` 供文字居中；
- **右上角的功能性图标（衣/主C/辅助/徽章/使魔/角色/主动/被动/Link）整块跳过，不裁、不用**；
- 输出到 `web/assets/decor/`，生成 `decor-index.json`。

## 容器

普通装备区用半透明 `rect` 面板，不画粗边框/阴影；只有绝对核心用细金边面板。内容容器不再用素材包里的白底方卡。
