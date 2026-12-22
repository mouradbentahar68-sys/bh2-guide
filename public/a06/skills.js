// 热区沿用录屏的 2622 × 1206 坐标。相同 group 内的页签切换共用一次返回。
const back = (target, label) => [target, label, 106, 195, 180, 110];
const help = [':missing', '帮助', 2388, 180, 115, 117];

const grants = [
  ['grant', '狂热满溢', 6.56, 273],
  ['grant1', '冲击链接', 7.302, 570],
  ['grant2', '重音链接', 8.19, 770],
  ['grant3', '无序链接', 8.435, 970],
];
function grantPage([id, title, at]) {
  const areas = [
    back(':back', '返回配装'),
    ...grants.filter(([other]) => other !== id)
      .map(([other, name, , y]) => [other, name, 476, y, 225, 198]),
    [':missing', '卸下技能', 1500, 1058, 640, 87],
    [':missing', '筛选技能', 1940, 214, 108, 75],
    [':missing', '搜索技能', 2050, 214, 100, 75],
    [':missing', '赋予技能帮助', 2414, 200, 105, 102],
  ];
  // 前两个被动页的仓库顶部也显示已装备的三项，第三页滚动到了下方。
  if (id === 'grant1' || id === 'grant2') {
    areas.push(id === 'grant1'
      ? ['grant2', '仓库 · 重音链接', 1500, 300, 148, 146]
      : ['grant1', '仓库 · 冲击链接', 1800, 300, 148, 146]);
    areas.push(['grant3', '仓库 · 无序链接', 1500, 452, 148, 146]);
  }
  return [id, { title: '赋予技能 · ' + title, at, group: 'grants', areas }];
}

function dialog(title, at, modalBox, areas = []) {
  return { title, at, modal: true, modalBox, areas };
}

// 长说明按录屏滚动位置分页，可滑动，也可点说明的上半部或下半部。
function pages(group, box, records) {
  const [x, y, w, h] = box;
  return Object.fromEntries(records.map(([id, title, at], i) => {
    const up = records[i - 1]?.[0];
    const down = records[i + 1]?.[0];
    const areas = [];
    if (up) areas.push([up, '上一页', x, y, w, h / 2]);
    if (down) areas.push([down, '下一页', x, y + h / 2, w, h / 2]);
    return [id, { ...dialog(title, at, box, areas), group, up, down }];
  }));
}

const passives = [
  ['passive1', '兼收并蓄·灵魂', 67.345],
  ['passive2', '倒转命运·灵魂', 68.345],
  ['passive3', '地脉战略·β', 69.345],
  ['passive4', '天使之羽·灵魂', 70.75],
];
function levelPage(isBase, at) {
  const title = isBase ? '基础等级' : '精通等级';
  return {
    title: '布洛妮娅 · ' + title, at, group: 'levels',
    areas: [
      back('profile', '返回角色'),
      ['limit1', '限解', 1540, 225, 165, 225],
      isBase ? ['mastery', '精通等级', 2088, 296, 363, 96] : ['base', '基础等级', 1735, 296, 350, 96],
      [isBase ? 'base1' : 'masteryInfo', title + '明细', 1735, 470, 726, 100],
      ['ultimate', '终结技 · 挣脱宿命', 1730, 592, 730, 266],
      ...passives.map(([id, label], index) => [id, label, 1748 + 173 * index, 878, 170, 225]),
      [':missing', '特训任务', 149, 876, 481, 136],
      help,
    ],
  };
}

const limits = [
  ['limit1', '赎罪的天使', 54.343],
  ['limit2', '崛起的天使', 54.81],
  ['limit3', '渴爱的天使', 55.343],
  ['limit4', '庇护回路', 55.795],
];
function limitPage([id, name, at]) {
  const areas = [
    back(':back', '返回角色等级'),
    ...limits.map(([target, label], i) => [target, label, 210, 330 + 196 * i, 225, 193])
      .filter(([target]) => target !== id),
    help,
  ];
  return [id, { title: '限解 · ' + name, at, group: 'limits', areas }];
}

export const skills = {
  menu: {
    title: '装备', at: 1,
    areas: [
      ['loadout', '编辑装备', 1362, 233, 493, 157],
      ['profile', '角色', 1901, 233, 489, 157],
      [':missing', '羁绊', 1362, 422, 493, 157],
      [':missing', '装备仓库', 1901, 422, 489, 157],
      [':missing', '空想神话', 1362, 611, 493, 157],
      [':missing', '储物箱', 1901, 611, 489, 157],
      [':missing', '追想故事书', 1362, 800, 493, 157],
    ],
  },
  character: {
    ...dialog('角色选择 · 角色Ⅱ', 3, [420, 270, 1700, 700], [
      ['character1', '角色Ⅰ', 497, 350, 219, 116],
      [':back', '布洛妮娅', 1702, 382, 166, 165],
    ]),
    group: 'characters',
  },
  character1: {
    ...dialog('角色选择 · 角色Ⅰ', 4, [420, 270, 1700, 700], [
      ['character', '角色Ⅱ', 497, 474, 219, 116],
    ]),
    group: 'characters',
  },
  ...Object.fromEntries(grants.map(grantPage)),
  traits: {
    title: '使魔 · 特性总览', at: 11.502,
    areas: [
      back(':back', '返回上一页'),
      ['traitSelect', '使魔配置', 190, 345, 976, 455],
      ['traitDetail', '属性详情', 2133, 214, 258, 88],
      ['traitDetail', '基础特性', 1503, 343, 898, 375],
      ['traitBottom', '属性伤害特性', 1503, 720, 898, 355],
      [':missing', '切换为特性', 925, 210, 288, 96],
      help,
    ],
  },
  traitSelect: {
    title: '使魔 · 总配置', at: 12.618,
    areas: [
      back('traits', '返回特性总览'),
      ['traits', '确认', 1746, 1018, 338, 106],
      ['traitDetail', '特性详情总览', 126, 969, 1306, 197],
      [':missing', '切换为特性', 1998, 219, 266, 95],
      [':missing', '筛选', 2298, 219, 200, 95],
      [':missing', '清除选择', 2118, 1018, 343, 106],
    ],
  },
  ...pages('traitDetails', [796, 92, 1025, 990], [
    ['traitDetail', '使魔 · 特性详情 1/2', 14.668],
    ['traitBottom', '使魔 · 特性详情 2/2', 15.67],
  ]),
  profile: {
    title: '角色 · 布洛妮娅', at: 52.342,
    areas: [
      back(':back', '返回装备'),
      ['mastery', '精通等级', 1845, 1046, 542, 120],
      [':missing', '切换形象', 133, 847, 214, 228],
      [':missing', '角色列表', 140, 338, 140, 139],
      [':missing', '角色语音', 2195, 352, 116, 70],
      [':missing', '角色好感度', 2326, 352, 120, 70],
      help,
    ],
  },
  mastery: levelPage(false, 57.343),
  base: levelPage(true, 71.345),
  masteryInfo: dialog('精通等级 · 解锁明细', 58.343, [877, 300, 858, 632]),
  ...Object.fromEntries(limits.map(limitPage)),
  ...pages('baseLevels', [860, 286, 895, 660], [
    ['base1', '基础等级 · Lv.1–10', 60.343],
    ['base2', '基础等级 · Lv.10–18', 61.07],
    ['base3', '基础等级 · Lv.14–23', 61.343],
    ['base4', '基础等级 · Lv.19–28', 61.67],
    ['baseMid', '基础等级 · Lv.26–34', 61.96],
    ['base5', '基础等级 · Lv.35–43', 62.343],
    ['base6', '基础等级 · Lv.42–50', 63.343],
  ]),
  ...pages('ultimateSkill', [838, 223, 949, 730], [
    ['ultimate', '挣脱宿命 · 终结技 1/2', 64.343],
    ['ultimateEnd', '挣脱宿命 · 终结技 2/2', 65.345],
  ]),
  ...Object.fromEntries(passives.map(([id, title, at]) => [
    id, dialog('被动技能 · ' + title, at, [921, 255, 782, 686], [
      [':missing', '技巧替换', 1420, 374, 217, 84],
    ]),
  ])),
};
