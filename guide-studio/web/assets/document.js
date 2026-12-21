export const CANVAS_WIDTH = 2560;
export const CANVAS_HEIGHT = 1440;
export const DEFAULT_FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif';

export function uid() {
  return crypto.randomUUID();
}

export function createEmptyDocument({ width = CANVAS_WIDTH, height = CANVAS_HEIGHT } = {}) {
  return {
    canvas: { width, height },
    background: { color: '#f4f1ea', assetId: null, fit: 'cover', overlay: 0, overlayColor: '#000000' },
    layers: [],
  };
}

export function createTextLayer(text, options = {}) {
  return {
    id: uid(),
    type: 'text',
    name: options.name || '文字',
    x: options.x ?? 120,
    y: options.y ?? 120,
    w: options.w ?? 800,
    h: options.h ?? 100,
    rotation: options.rotation ?? 0,
    opacity: options.opacity ?? 1,
    visible: true,
    locked: false,
    text,
    fontSize: options.fontSize ?? 48,
    color: options.color ?? '#1d2433',
    fontWeight: options.fontWeight ?? 600,
    textAlign: options.textAlign ?? 'left',
    lineHeight: options.lineHeight ?? 1.25,
    fontFamily: options.fontFamily || DEFAULT_FONT,
  };
}

export function createRectLayer(options = {}) {
  return {
    id: uid(),
    type: 'rect',
    name: options.name || '色块',
    x: options.x ?? 120,
    y: options.y ?? 120,
    w: options.w ?? 400,
    h: options.h ?? 240,
    rotation: options.rotation ?? 0,
    opacity: options.opacity ?? 1,
    visible: true,
    locked: false,
    fill: options.fill ?? '#fffdf8',
    stroke: options.stroke ?? '#d9d5cc',
    strokeWidth: options.strokeWidth ?? 2,
    radius: options.radius ?? 24,
  };
}

export function createLineLayer(x1, y1, x2, y2, options = {}) {
  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  const w = Math.max(1, Math.abs(x2 - x1));
  const h = Math.max(1, Math.abs(y2 - y1));
  return {
    id: uid(),
    type: 'line',
    name: options.name || '线条',
    x,
    y,
    w,
    h,
    rotation: options.rotation ?? 0,
    opacity: options.opacity ?? 1,
    visible: true,
    locked: false,
    x1: x1 - x,
    y1: y1 - y,
    x2: x2 - x,
    y2: y2 - y,
    stroke: options.stroke ?? '#3157d5',
    strokeWidth: options.strokeWidth ?? 6,
    arrowEnd: options.arrowEnd ?? false,
  };
}

export function createIconLayer(iconKey, name, options = {}) {
  return {
    id: uid(),
    type: 'image',
    name: (name || '装备图标').slice(0, 32),
    x: options.x ?? 420,
    y: options.y ?? 420,
    w: options.w ?? 180,
    h: options.h ?? 180,
    rotation: options.rotation ?? 0,
    opacity: options.opacity ?? 1,
    visible: true,
    locked: false,
    iconKey,
    fit: options.fit ?? 'contain',
  };
}

export function createUploadedImageLayer(assetId, name, options = {}) {
  return {
    id: uid(),
    type: 'image',
    name: (name || '上传图片').slice(0, 32),
    x: options.x ?? 320,
    y: options.y ?? 320,
    w: options.w ?? 640,
    h: options.h ?? 360,
    rotation: options.rotation ?? 0,
    opacity: options.opacity ?? 1,
    visible: true,
    locked: false,
    assetId,
    fit: options.fit ?? 'contain',
  };
}

export function createStarterDocument({ title = '攻略标题', subtitle = '版本 / 日期 / 作者' } = {}) {
  const document = createEmptyDocument();
  document.layers.push(
    createRectLayer({ x: 96, y: 76, w: 14, h: 158, fill: '#3157d5', stroke: '#3157d5', strokeWidth: 0, radius: 7, name: '标题色条' }),
    createTextLayer(title, { x: 140, y: 64, w: 1940, h: 120, fontSize: 92, fontWeight: 800, name: '主标题' }),
    createTextLayer(subtitle, { x: 140, y: 194, w: 1600, h: 54, fontSize: 30, fontWeight: 500, color: '#6d7280', name: '副标题' }),
    createTextLayer('GUIDE / 01', { x: 2110, y: 86, w: 340, h: 48, fontSize: 24, fontWeight: 700, color: '#3157d5', textAlign: 'right', name: '栏目标签' }),
  );
  const sections = [
    { x: 96, number: '01', title: '核心装备', note: '把核心装备图标拖到这里，再补一句生效条件。' },
    { x: 896, number: '02', title: '套装示例', note: '放一套完整配装，用编号或箭头说明位置。' },
    { x: 1696, number: '03', title: '其他细节', note: '记录启动顺序、注意事项和可选替换。' },
  ];
  for (const section of sections) {
    document.layers.push(
      createRectLayer({ x: section.x, y: 330, w: 768, h: 850, fill: '#fffdf8', stroke: '#d9d5cc', strokeWidth: 2, radius: 28, name: `${section.title}卡片` }),
      createTextLayer(section.number, { x: section.x + 42, y: 366, w: 120, h: 44, fontSize: 24, fontWeight: 800, color: '#3157d5', name: '章节编号' }),
      createTextLayer(section.title, { x: section.x + 42, y: 418, w: 680, h: 70, fontSize: 46, fontWeight: 800, name: '章节标题' }),
      createLineLayer(section.x + 42, 510, section.x + 720, 510, { stroke: '#d9d5cc', strokeWidth: 2, name: '章节分隔线' }),
      createTextLayer(section.note, { x: section.x + 42, y: 548, w: 680, h: 100, fontSize: 26, fontWeight: 500, color: '#6d7280', lineHeight: 1.5, name: '章节提示' }),
    );
  }
  document.layers.push(
    createLineLayer(96, 1240, 2464, 1240, { stroke: '#d9d5cc', strokeWidth: 2, name: '页脚分隔线' }),
    createTextLayer('内容由社团成员维护；以大活动实装为准。', { x: 96, y: 1280, w: 1900, h: 54, fontSize: 24, fontWeight: 500, color: '#6d7280', name: '页脚说明' }),
    createTextLayer('01', { x: 2250, y: 1280, w: 214, h: 54, fontSize: 24, fontWeight: 700, color: '#3157d5', textAlign: 'right', name: '页码' }),
  );
  return document;
}

export function createPortraitStarterDocument({ title = '××配装', subtitle = '版本 / 日期 / 作者' } = {}) {
  const document = createEmptyDocument({ width: 1440, height: 2560 });
  const slot = (name, x, y, w = 190, h = 190) => [
    createRectLayer({ x, y, w, h, fill: '#fffdf8', stroke: '#d9d5cc', strokeWidth: 2, radius: 18, name: `${name}槽位` }),
    createTextLayer(name, { x, y: y + h / 2 - 16, w, h: 40, fontSize: 20, fontWeight: 600, color: '#6d7280', textAlign: 'center', name: `${name}标签` }),
  ];
  document.layers.push(
    createRectLayer({ x: 72, y: 58, w: 12, h: 122, fill: '#3157d5', stroke: '#3157d5', strokeWidth: 0, radius: 6, name: '标题色条' }),
    createTextLayer(title, { x: 110, y: 46, w: 1120, h: 126, fontSize: 72, fontWeight: 800, name: '主标题' }),
    createTextLayer(subtitle, { x: 110, y: 182, w: 1000, h: 50, fontSize: 28, fontWeight: 500, color: '#6d7280', name: '副标题' }),
    createTextLayer('GUIDE / 02', { x: 1120, y: 198, w: 248, h: 40, fontSize: 20, fontWeight: 700, color: '#3157d5', textAlign: 'right', name: '栏目标签' }),
    createRectLayer({ x: 72, y: 260, w: 460, h: 500, fill: '#fffdf8', stroke: '#d9d5cc', strokeWidth: 2, radius: 28, name: '星灵看板卡片' }),
    createTextLayer('角色', { x: 104, y: 294, w: 396, h: 54, fontSize: 30, fontWeight: 800, name: '角色标题' }),
    createTextLayer('星灵看板 / 角色立绘', { x: 104, y: 454, w: 396, h: 110, fontSize: 36, fontWeight: 700, color: '#6d7280', textAlign: 'center', name: '看板占位' }),
    createRectLayer({ x: 560, y: 260, w: 360, h: 240, fill: '#e9edff', stroke: '#9fb0f2', strokeWidth: 2, radius: 120, name: '核心配件椭圆' }),
    createTextLayer('核心配件', { x: 600, y: 348, w: 280, h: 70, fontSize: 36, fontWeight: 800, color: '#3157d5', textAlign: 'center', name: '核心配件标题' }),
    createRectLayer({ x: 560, y: 530, w: 808, h: 230, fill: '#fffdf8', stroke: '#d9d5cc', strokeWidth: 2, radius: 24, name: '被动 Link 卡片' }),
    createTextLayer('空想被动 / Link', { x: 600, y: 566, w: 728, h: 64, fontSize: 38, fontWeight: 800, name: '被动 Link 标题' }),
    createTextLayer('放被动、Link 和触发条件说明', { x: 600, y: 646, w: 728, h: 70, fontSize: 26, fontWeight: 500, color: '#6d7280', name: '被动 Link 提示' }),
    createTextLayer('装备栏', { x: 72, y: 814, w: 1296, h: 70, fontSize: 46, fontWeight: 800, name: '装备栏标题' }),
    ...slot('装备 1', 72, 930), ...slot('装备 2', 300, 930), ...slot('装备 3', 528, 930),
    ...slot('装备 4', 72, 1160), ...slot('装备 5', 300, 1160), ...slot('装备 6', 528, 1160),
    createRectLayer({ x: 760, y: 930, w: 608, h: 420, fill: '#fffdf8', stroke: '#d9d5cc', strokeWidth: 2, radius: 24, name: '可替换项卡片' }),
    createTextLayer('下位替代 / 可替换项', { x: 800, y: 966, w: 528, h: 64, fontSize: 34, fontWeight: 800, name: '可替换项标题' }),
    createTextLayer('把可替换装备、优先级和适用环境写在这里', { x: 800, y: 1050, w: 528, h: 150, fontSize: 26, fontWeight: 500, color: '#6d7280', lineHeight: 1.5, name: '可替换项提示' }),
    createTextLayer('不同环境配装', { x: 72, y: 1404, w: 1296, h: 70, fontSize: 46, fontWeight: 800, name: '环境配装标题' }),
  );
  const builds = [
    { x: 72, y: 1500, label: '环境 A' },
    { x: 748, y: 1500, label: '环境 B' },
    { x: 72, y: 1990, label: '环境 C' },
    { x: 748, y: 1990, label: '环境 D' },
  ];
  for (const build of builds) {
    document.layers.push(
      createRectLayer({ x: build.x, y: build.y, w: 620, h: 450, fill: '#fffdf8', stroke: '#d9d5cc', strokeWidth: 2, radius: 24, name: `${build.label}卡片` }),
      createTextLayer(build.label, { x: build.x + 30, y: build.y + 26, w: 560, h: 56, fontSize: 32, fontWeight: 800, name: `${build.label}标题` }),
      createTextLayer('应对环境 / 启动顺序', { x: build.x + 30, y: build.y + 86, w: 560, h: 38, fontSize: 20, fontWeight: 500, color: '#6d7280', name: `${build.label}说明` }),
      ...slot('核心', build.x + 30, build.y + 130, 140, 140),
      ...slot('辅助', build.x + 220, build.y + 130, 140, 140),
      ...slot('徽章', build.x + 410, build.y + 130, 140, 140),
      ...slot('核心', build.x + 30, build.y + 290, 140, 140),
      ...slot('辅助', build.x + 220, build.y + 290, 140, 140),
      ...slot('徽章', build.x + 410, build.y + 290, 140, 140),
    );
  }
  document.layers.push(
    createLineLayer(72, 2470, 1368, 2470, { stroke: '#d9d5cc', strokeWidth: 2, name: '页脚分隔线' }),
    createTextLayer('内容由社团成员维护；以大活动实装为准。', { x: 72, y: 2500, w: 1100, h: 46, fontSize: 22, fontWeight: 500, color: '#6d7280', name: '页脚说明' }),
    createTextLayer('02', { x: 1240, y: 2500, w: 128, h: 46, fontSize: 22, fontWeight: 700, color: '#3157d5', textAlign: 'right', name: '页码' }),
  );
  return document;
}

export function createDemoDocument() {
  const document = createStarterDocument({ title: '示例攻略（非正式内容）', subtitle: '本地演示 · 正式内容请由社团成员编辑' });
  document.layers.push(
    createIconLayer('2769', '示例图标', { x: 250, y: 720, w: 190, h: 190 }),
    createIconLayer('1539', '示例图标', { x: 510, y: 720, w: 190, h: 190 }),
    createTextLayer('这里只是排版演示，不是配装结论。', { x: 150, y: 1010, w: 640, h: 80, fontSize: 28, fontWeight: 600, color: '#3157d5', textAlign: 'center', name: '演示说明' }),
  );
  return document;
}
