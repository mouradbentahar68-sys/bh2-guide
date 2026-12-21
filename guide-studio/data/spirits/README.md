# 12 星灵立绘

来源：`public/data/merged.json` 里每个星灵装备的 `posterId`，通过项目原有的 awaken 立绘接口查询：

```
https://api-1256168079.cos.ap-chengdu.myqcloud.com/images/awaken/<1000 + posterId>.png
```

| 星座 | 立绘角色 | posterId | 文件 |
|---|---|---|---|
| 白羊 | 琉森·白羊座 | 460 | `aries.png / .webp` |
| 金牛 | 塔尔伦特·金牛座 | 461 | `taurus.png / .webp` |
| 双子 | 佩蒂·双子座 | 462 | `gemini.png / .webp` |
| 巨蟹 | 帕亚索·巨蟹座 | 450 | `cancer.png / .webp` |
| 狮子 | 西敏·狮子座 | 449 | `leo.png / .webp` |
| 处女 | 柏塞·处女座 | 442 | `virgo.png / .webp` |
| 天秤 | 安莉埃塔·天秤座 | 656 | `libra.png / .webp` |
| 天蝎 | 萨菲尔·天蝎座 | 544 | `scorpio.png / .webp` |
| 射手 | 华兹·射手座 | 448 | `sagittarius.png / .webp` |
| 摩羯 | 卡珊德拉·摩羯座 | 557 | `capricorn.png / .webp`（CDN 404，取自萌娘百科共享文件） |
| 水瓶 | 莉可·水瓶座 | 581 | `aquarius.png / aquarius-bg.webp` |
| 双鱼 | 格蕾·双鱼座 | 661 | `pisces.png / .webp` |

- 原图 1024×1024，透明背景，右下角带官方 logo。
- 配装表竖版用 `aquarius-bg.webp`：去掉右下角官方 logo、裁掉透明边的全身图，直接作为左侧背景，不装框、不裁掉身体。
- `aquarius-portrait.webp` 仍保留，需要上半身特写时可用。
- 其他星座如果要用于攻略图，建议同样裁上半身，宽度 700–800。
- 数据里写 `"portrait": "/assets/spirits/aquarius-portrait.webp"`，`portraitName` 可带角色名。
