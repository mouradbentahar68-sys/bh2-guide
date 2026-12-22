const back = (id, text) => [id, text, 103, 175, 185, 130];
const training = ['world', '多元裂缝', 1480, 595, 870, 396];
const stage = ['stage', '搏击训练室', 1004, 275, 300, 335];
const settings = ['settings', '设置', 2310, 276, 220, 102];

export const rooms = {
  battle: {
    title: '活动 · 上滑查看多元裂缝', at: 76.98, group: 'events', down: 'activity',
    areas: [['activity', '浏览下方活动', 1480, 250, 950, 925], ['activity', '活动列表', 302, 389, 199, 143]],
  },
  activity: {
    title: '活动 · 多元裂缝', at: 77.87, group: 'events', up: 'battle', down: 'fissure',
    areas: [training, ['battle', '向上翻页', 1480, 230, 875, 345], ['fissure', '向下翻页', 1480, 1000, 875, 180]],
  },
  fissure: {
    title: '活动 · 多元裂缝', at: 78.94, group: 'events', up: 'activity',
    areas: [['world', '多元裂缝', 1480, 267, 876, 405]],
  },
  world: {
    title: '多元裂缝', at: 123.45,
    areas: [stage, ['activity', '返回活动', 2095, 185, 427, 135]],
  },
  stage: {
    title: '搏击训练室', at: 80.25,
    areas: [back('world', '返回多元裂缝'), ['assist', '选择助战好友', 1250, 1035, 426, 110], ['loadout', '检查装备', 2082, 282, 128, 120]],
  },
  assist: {
    title: '助战 · 选择备用装备', at: 81.255,
    areas: [['stage', '返回训练室介绍', 178, 195, 190, 135], ['buddy', '备用装备', 632, 330, 724, 258]],
  },
  buddy: {
    title: '备用装备加成', at: 81.59,
    areas: [['assist', '返回助战选择', 178, 195, 190, 135], ['spare', '查看详情', 748, 1054, 511, 120], ['loading', '开战', 1350, 1054, 550, 120]],
  },
  loading: { title: '进入训练室', at: 83.72, areas: [['room', '进入训练室', 0, 0, 2622, 1206]] },
  room: {
    title: '搏击训练室 · 选择设置', at: 87.01, areas: [settings, [':stats', '最大属性', 1790, 276, 254, 102],
      [':stats', '当前属性', 2057, 276, 247, 102]],
  },
  settings: {
    title: '训练室设置 · 金牛火箭实测', at: 86.35, areas: [['room', '关闭设置', 2110, 88, 150, 153]],
  },
  victory: { title: '训练结束 · 点击返回', at: 120.35, areas: [['world', '返回多元裂缝', 0, 0, 2622, 1206]] },
};
