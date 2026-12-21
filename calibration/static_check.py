"""阿库莉亚 + 雷鸣萨迦喷雾套 静态面板校准（站着不动、弹药涨满后的「最大属性」）。
运行：python3 calibration/static_check.py
数据：测试1、测试4、测试5 的截图，以及 2026-11-13 问答确认的 3 组（萨迦+赋予技能 / 萨迦+希露 / 萨迦+闪电杯）。
（a03_check.py 是更早的峰值分析，部分结论已被推翻，仅留作记录）
"""
from math import floor

BASE_AMMO = 21          # 雷鸣萨迦 6★ 基础载弹
LONG_THINK = 38         # 长考γ 26% + 堡垒 12%（进场从 0 开始每秒 +4%）
K = 25.22               # ⚠ 未拆解：阿库莉亚基础 + 苍之幻想诗全伤 + 特性等
FLASH_CUP = 1.6099      # ⚠ 携带闪电杯的被动倍数，来源未知（不需要使用）

# 名称: (游戏伤害提升%, 游戏攻击, 游戏屏幕载弹, 载弹%(不含长考), 枪弹天使件数, 喷雾把数, 携带, 有赋予技能)
CASES = {
    'A03原样':     (7_904_174, 6166, 147, 564, 2, 3, {'诸恶', '群星', '星座', '罗生门', '火力', '闪电杯'}, True),
    '备用换白板':   (2_945_727, 5678, 130, 484, 1, 3, {'诸恶', '群星', '星座', '罗生门', '火力', '闪电杯'}, True),
    '卸火力风暴':   (3_803_876, 5776, 126, 464, 2, 3, {'诸恶', '群星', '星座', '罗生门', '闪电杯'}, True),
    '卸星灵':      (73_631,    6118, 126, 464, 2, 3, {'诸恶', '罗生门', '火力', '闪电杯'}, True),
    '卸罗生门':    (265_075,   6094, 115, 414, 2, 3, {'群星', '星座', '火力', '闪电杯'}, True),
    '只带萨迦':    (3_671,     4576,  73, 214, 2, 1, set(), False),
    '萨迦+赋予':   (3_671,     4676,  73, 214, 2, 1, set(), True),
    '萨迦+希露':   (3_671,     5676,  73, 214, 2, 2, set(), True),
    '萨迦+闪电杯': (5_971,     5676,  73, 214, 2, 2, {'闪电杯'}, True),
}
OTHER_AMMO_BASE = {'萨迦+希露': 30, '萨迦+闪电杯': 20}  # 另一把喷雾的基础载弹，用于「全部武器载弹总量」


def mark(ours, game, tol=0.002):
    return f"{'✅' if abs(ours / game - 1) <= tol else '❌'}{ours / game:.4f}"


for name, (g_dmg, g_atk, g_ammo, pct0, guns, sprays, carry, granted) in CASES.items():
    pct = pct0 + LONG_THINK
    ammo = floor(BASE_AMMO * (1 + pct / 100))          # 屏幕载弹
    extra = (ammo / BASE_AMMO - 1) * 100               # 额外载弹%，按取整后的屏幕载弹算
    total_ammo = ammo + OTHER_AMMO_BASE.get(name, 0) * (1 + pct / 100) + (999 if sprays == 3 else 0)
    # 攻击 = 4576 + 瓶间共鸣 100×喷雾把数 + 战力加持 450×件数（全部武器载弹总量 > 100） + 火力风暴（经验式）
    atk = 4576
    atk += 100 * sprays if granted else 0
    atk += 450 * guns if total_ammo > 100 else 0
    atk += 0.48 * pct0 + 119.3 if '火力' in carry else 0
    atk = floor(atk)
    # 伤害提升：各项连乘
    m = K * (1 + guns * extra / 1000)                  # 能量积蓄：每件 10%×额外载弹/100%，两件同池相加，连续
    if '诸恶' in carry: m *= 1 + 82.5 * 3 / 100         # 诸恶相成：3 件喷雾 × 82.5%（7 破）
    if '罗生门' in carry: m *= 1 + 0.0128 * ammo        # 恶生恶念：1.28%/发（6 破）
    if '群星' in carry: m *= 3.5                         # 群星之力 250%
    if '星座' in carry: m *= 1.144 ** floor(extra / 25 + 1e-9)  # 星座守护：每 25% 额外载弹 ×1.144（8 破）
    if '闪电杯' in carry: m *= FLASH_CUP
    print(f"{name:7s} 载弹 {ammo} {mark(ammo, g_ammo)} | 攻击 {atk} {mark(atk, g_atk)} | "
          f"伤害提升 {(m - 1) * 100:,.0f}% / {g_dmg:,}% {mark((m - 1) * 100, g_dmg)}")

# ---------------- 终结技（全域律令）：只按一次终结技，不攻击 ----------------
# 已确认：终结技本身 = 固定 ×2.4103（和诸恶相成、群星之力都不在同一个池子），另外魔人军略 +12% 载弹带来连带变化
ULT = 2.4103
ULT_CASES = {  # 名称: (游戏伤害提升%, 游戏载弹, 载弹%(含长考，不含魔人), 枪弹件数, 携带)
    'A03原样+大':  (19_387_208, 149, 602, 2, {'诸恶', '群星', '星座', '罗生门', '闪电杯'}),
    '卸星灵+大':   (181_063,    None, 502, 2, {'诸恶', '罗生门', '闪电杯'}),
    '卸罗生门+大': (742_111,    None, 452, 2, {'群星', '星座', '闪电杯'}),
}
print('--- 终结技 ---')
for name, (g_dmg, g_ammo, pct, guns, carry) in ULT_CASES.items():
    ammo = floor(BASE_AMMO * (1 + (pct + 12) / 100))
    extra = (ammo / BASE_AMMO - 1) * 100
    m = K * (1 + guns * extra / 1000) * ULT
    if '诸恶' in carry: m *= 3.475
    if '罗生门' in carry: m *= 1 + 0.0128 * ammo
    if '群星' in carry: m *= 3.5
    if '星座' in carry: m *= 1.144 ** floor(extra / 25 + 1e-9)
    if '闪电杯' in carry: m *= FLASH_CUP
    ammo_txt = f"载弹 {ammo} {mark(ammo, g_ammo)} | " if g_ammo else f"载弹 {ammo} | "
    print(f"{name:7s} {ammo_txt}伤害提升 {(m - 1) * 100:,.0f}% / {g_dmg:,}% {mark((m - 1) * 100, g_dmg)}")
