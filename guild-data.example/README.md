# 社团自定义配置（`guild-data`）

将本目录复制为 `guild-data`（或将社团自己的私有仓库克隆到 `guild-data`），即可配置社团专属指令或覆盖默认攻略图：

```bash
cp -R guild-data.example guild-data
```

## 两种配置方式

1. **直接放图片（无需改 JSON）**
   把图片放入 `guild-data/images/`，**文件名就是触发指令**：
   - `guild-data/images/团战作业.png` → 群内发 `团战作业` 直接发送该图
   - `guild-data/images/垃圾屋.png` → 群内发 `垃圾屋` 优先发送本团内部图（覆盖默认社区图）
   - `guild-data/images/水瓶配装.png` → 群内发 `水瓶配装` 优先发送本团配装图

2. **配置 `commands.json`（支持多触发词或纯文字回复）**
   ```json
   [
     {
       "triggers": ["团规", "社团规则"],
       "text": "团战期间请按公告出刀，有事提前请假。"
     },
     {
       "triggers": ["垃圾屋", "共鸣屋"],
       "image": "images/垃圾屋.png"
     }
   ]
   ```
   若某条指令不希望出现在 `群指令` 列表中，可加上 `"hidden": true`。

`aliases.json` 可补充装备外号（供 `查询装备<名称>` 检索使用）。文件修改后自动生效，也可由管理员在群内发送 `刷新攻略` 立即重载。
