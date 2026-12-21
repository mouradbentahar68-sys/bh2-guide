"""A03-水瓶-喷雾 校准脚本：用游戏打桩面板逐项核对公式。
运行：python3 calibration/a03_check.py
数值来源见 配装-A03-水瓶喷雾.md；技能值按破数从数据库 X(Y) 线性插值（已用截图核对）。
"""
from math import prod, floor

def brk(lo, hi, n):  # 0 破 lo，10 破 hi，线性插值
    return lo + (hi - lo) * n / 10

GAME = dict(atk=6232, speed=32.8, crit_rate=44, crit_dmg=331, dmg_bonus_pct=117_687_517_184, max_hit=1_729_097_864_577_024)

def check(name, ours, game, tol=0.005):
    ok = abs(ours / game - 1) <= tol
    print(f"{'✅' if ok else '❌'} {name:10s} 计算 {ours:,.4g}  游戏 {game:,.4g}  比值 {ours / game:.4f}")

# ---- 暴击：基础暴击率 + 特性 + 康娜（0 破 30%/50%），暴伤基础 200% ----
crit_rate = 5 + 9 + brk(30, 60, 0)
crit_dmg = 200 + 81 + brk(50, 100, 0)
check('暴击率', crit_rate, GAME['crit_rate'])
check('暴击伤害', crit_dmg, GAME['crit_dmg'])

# ---- 攻速：每个来源独立相乘（加法只能到 11.6/秒）----
speed_src = [30, 50.5 * 3, 6, brk(50, 100, 0), 12, brk(100, 150, 7)]  # 活力 诸恶 迅手 康娜奥义 骑士 惊蛰
check('攻速', 2.4 * prod(1 + p / 100 for p in speed_src), GAME['speed'])

# ---- 载弹（萨迦）：载弹%相加，希露“动态提升 20%”最后单独乘 ----
# 用户实测时间线（2026-11-13）：进场 139 → 长考叠满 147 → 用过另两把喷雾(希露④) 176 → 开终结技 179
BASE_AMMO = 21
stage = [
    ('进场', 80 * 2 + 100 + 50 * 3 + 100 + 54, 1.0, 139),   # 枪弹×2 群星 诸恶 火力 阿库莉亚
    ('长考叠满', 26 + 12, 1.0, 147),                          # 长考γ 26% + 堡垒 12%
    ('希露④', 0, 1.2, 176),                                  # 动态 +20%，单独乘
    ('终结技', 12, 1.2, 179),                                # 魔人军略 +12%
]
pct = 0
for name, add, dyn, game in stage:
    pct += add
    check(f'载弹·{name}', floor(BASE_AMMO * (1 + pct / 100) * dyn), game)
ammo_pct = pct                                   # 614%（终结技中）
ammo_cap = floor(BASE_AMMO * (1 + ammo_pct / 100))  # 149：不含希露动态的载弹上限
print(f'   火力风暴 / 罗生门按 {ammo_cap} 发计算（不含希露动态 20%）')

# ---- 武器攻击力：(+99 面板 + 瓶间共鸣 + 战力加持(只算一次) + 火力风暴 1.6×载弹上限) × (1+骑士 12%) ----
atk = floor((4576 + 300 + 450 + 1.6 * ammo_cap) * 1.12)
check('武器攻击', atk, GAME['atk'])

# ---- 伤害提升%：假设“每个来源独立相乘”（尚未确认）----
dmg_src = {
    '诸恶相成·全伤': 82.5 * 3, '苍之幻想诗·全伤': 442, '惊蛰迸发·全伤': 13.5 * 10, '希露④全伤': 1000,
    'Runload 10层': 200, '全域律令·全伤': 60 * 0.75 * 1.18, '阿库莉亚·喷雾全伤': 135,
    '满溢之瓶': 200, '群星之力': 250, '全域律令·喷雾伤': 60 * 1.18, '幻妄苍境×3': 12,
    '苍之幻想诗×5': 391 * 5, '能量积蓄A': min(200, floor(ammo_pct / 100) * 10), '能量积蓄B': min(200, floor(ammo_pct / 100) * 10),
    '罗生门·弹药': min(ammo_cap, 1000) * 1.28, '奇妙气息10层': 235, '全域律令·易伤': 60 * 1.18, '思维侵入': 10,
    '阿库莉亚·全属性': 54, '星座守护': (1.144 ** floor(min(ammo_pct, 1700) / 25) - 1) * 100,
}
# 奇妙气息是“对该敌人”的层数，面板的伤害提升不含它，但实际命中会吃到
ON_ENEMY = {'奇妙气息10层'}
panel = prod(1 + p / 100 for k, p in dmg_src.items() if k not in ON_ENEMY)
mult = prod(1 + p / 100 for p in dmg_src.values())
check('伤害提升', (panel - 1) * 100, GAME['dmg_bonus_pct'], tol=0.01)
hit = atk * 8.73 * mult * crit_dmg / 100
check('单次最高', hit, GAME['max_hit'], tol=0.01)
