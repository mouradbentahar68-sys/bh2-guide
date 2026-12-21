# 角色头像

8 张二代角色头像，从社团提供的截图切分（248×248，圆角透明）。

| key | 短名 | 全名 |
|---|---|---|
| char-karin | 卡琳 | 卡琳·梅莉德 |
| char-akulia | 阿库 | 阿库莉亚·赫萝普特 |
| char-laniet | 拉妮 | 拉妮艾特·戈尔迪乌斯·德·尤米尼斯 |
| char-tiara | 蒂亚拉 | 蒂亚拉·星灯 |
| char-rie | 小红 | 红理惠 |
| char-bronya | 大鸭 | 布洛妮娅·扎伊切克 |
| char-kouran | 煌嵐 | 煌嵐 |
| char-kika | 辉火 | 无色辉火 |

- 源图：`data/characters/<key>.png`
- 站点图标：`web/assets/icons/<key>.webp`
- 索引条目由 `data/characters.json` 维护，`scripts/build-icon-library.py` 会自动合并，不会被装备重建冲掉。
- 替换时保持 key 不变，只换 PNG/WebP 即可，攻略图里的位置/文字不会变。
