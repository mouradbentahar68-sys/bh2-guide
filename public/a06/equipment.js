// 热区使用原片的 2622 × 1206 坐标，at 是画面所在的秒数。
const loadoutControls = [
  ['menu', '返回装备菜单', 182, 208, 182, 112],
  ['character', '切换角色', 1072, 228, 155, 158],
  ['grant', '赋予技能', 1083, 441, 134, 134],
  ['traits', '使魔特性', 1083, 604, 134, 118],
  ['profile', '查看布洛妮娅的角色资料', 494, 445, 378, 313],
  [':missing', '切换配装方案', 2297, 230, 204, 110],
  [':missing', '上一套配装', 1665, 1102, 113, 104],
  [':missing', '下一套配装', 1912, 1102, 113, 104],
];

function loadoutPage(spare, at) {
  const slots = spare ? [
    [':missing', '备用服装'], [':missing', '备用武器一'], ['rocket', '银之幻象'],
  ] : [
    ['coat', '奈亚拉幻形'], ['rocket', '银之幻象'], ['rhNull', 'Rh-null'], ['passage', '恰卡纳的通道'],
    ['pet', '普洛姆特·午夜狂欢'], ['taurus', '空想星灵·金牛α'], ['love', '萌诶萌诶Q'], ['snow', '圣夜雪人'],
  ];
  const columns = [1338, 1696, 1958, 2220];
  return {
    title: spare ? 'A06 · 备用装备' : 'A06 · 金牛火箭', at, group: 'gear',
    areas: [
      ...loadoutControls,
      ...slots.map(([id, name], i) => [id, name, columns[i % 4], i < 4 ? 404 : 742, 222, 290]),
      [spare ? 'loadout' : 'spare', spare ? '切回原装' : '查看备用装备', 2046, 1109, 402, 97],
    ],
  };
}

const back = [':back', '返回配装', 105, 209, 180, 117];
const petSkills = [
  ['pet', '奥义 · 时空断层', 32.022],
  ['petDaily', '自律 · 扭曲时间流', 32.47],
  ['petPassive', '固有 · 时空层级', 32.83],
  ['petBond', '固有 · 翁德兰权益·爆走', 33.022],
];
function petPage([id, name, at], selected) {
  // 选中的页签会展开显示文字，后续图标随之右移。
  const areas = [back];
  petSkills.forEach(([target, label], i) => {
    if (i === selected) return;
    areas.push([target, label, 1824 + 142 * i + (i > selected ? 54 : 0), 605, 142, 96]);
  });
  areas.push(['traits', '查看使魔特性', 714, 1008, 432, 122]);
  return [id, { title: '普洛姆特 · ' + name, at, group: 'pet', areas }];
}

export const equipment = {
  loadout: loadoutPage(false, 21.5),
  spare: loadoutPage(true, 49.092),
  coat: { title: '服装 · 奈亚拉幻形', at: 22.803, areas: [back] },
  rocket: {
    title: '银之幻象 · 奇迹幻象', at: 24.855, group: 'rocket', down: 'rocketMore',
    areas: [back, ['rocketMore', '查看天使领域全文', 1796, 903, 730, 279]],
  },
  rocketMore: {
    title: '银之幻象 · 天使领域', at: 25.855, group: 'rocket', up: 'rocket',
    areas: [back, ['rocket', '返回奇迹幻象', 1796, 606, 730, 275]],
  },
  rhNull: { title: '喷雾 · Rh-null', at: 27.2, areas: [back] },
  passage: { title: '喷雾 · 恰卡纳的通道', at: 28.955, areas: [back] },
  ...Object.fromEntries(petSkills.map(petPage)),
  taurus: {
    title: '空想星灵·金牛α · 技能', at: 35.023, group: 'taurus',
    areas: [back, ['taurusEx', 'EX技能', 2130, 605, 324, 96]],
  },
  taurusEx: {
    title: '空想星灵·金牛α · EX技能', at: 36.023, group: 'taurus',
    areas: [back, ['taurus', '技能', 1806, 605, 324, 96]],
  },
  love: { title: '徽章 · 萌诶萌诶Q', at: 39.057, areas: [back] },
  snow: { title: '徽章 · 圣夜雪人', at: 42.057, areas: [back] },
};
