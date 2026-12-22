import {surface, hot, place, confirmAction} from './ui.js';

// The numerical results belong to one recording. Keep trial changes separate.
const original = {infinite: false, cooldown: true, hp: 100, wall: false, competition: false,
  tenacity: false, opponent: 0, count: 1, reduction: 1, health: 15, ai: '防守'};
let draft = {...original};

export function configure(start, clear) {
  const panel = document.createElement('div');
  panel.className = 'settings';
  surface.append(panel);
  function draw() {
    panel.replaceChildren();
    function tap(name, box, cb) {
      return hot(name, box, () => { cb(); draw(); }, '', panel);
    }
    function toggle(key, label, x, y) {
      const el = tap(label,[x-30, y-37, 205, 94], () => draft[key] = !draft[key]);
      el.setAttribute('aria-pressed', String(draft[key]));
      if (draft[key] === original[key]) return;
      const state = document.createElement('span');
      state.className = 'field toggle' + (draft[key] ? ' on' : '');
      state.style.pointerEvents = 'none';
      panel.append(place(state,[x-3,y-20,152,60]));
    }
    toggle('infinite','无限弹药',818,464);
    toggle('cooldown','加速冷却',818,641);
    toggle('wall','铁壁',1320,474);
    toggle('competition','竞争意识',1320,632);
    toggle('tenacity','根性',1320,791);

    function arrows(key, name, values, center, y, width = 105) {
      const change = delta => draft[key] = values[(values.indexOf(draft[key])+delta+values.length)%values.length];
      const offset = key === 'hp' ? 113 : 102;
      tap('降低'+name, [center-offset-48,y-48,96,96], () => change(-1));
      tap('提高'+name, [center+offset-48,y-48,96,96], () => change(1));
      const value = document.createElement('output');
      const text = draft[key] + (key === 'hp' ? '%' : '');
      value.className = 'field';
      value.setAttribute('aria-label', name + ' ' + text);
      if (draft[key] !== original[key]) {
        value.classList.add('edited');
        value.textContent = text;
      }
      panel.append(place(value,[center-width/2,y-30,width,60]));
    }
    const levels = Array.from({length:15}, (_,i) => i+1);
    arrows('hp','角色生命值',levels.slice(0,10).map(n=>n*10),905,846,131);
    arrows('count','对手数量', [1,2,3,4,5],1959,451);
    arrows('reduction','减伤等级',levels,1959,566);
    arrows('health','血量等级',levels,1959,681);
    arrows('ai','AI能力',['防守','进攻'],1959,794);
    for (let i=0;i<4;i++) {
      const el = tap('对手 '+(i+1),[1419+i*170,190,149,149], () => draft.opponent=i);
      el.setAttribute('aria-pressed', String(i===draft.opponent));
      if (draft.opponent!==0 && i===draft.opponent) el.style.outline = '.22cqw solid #75eeff';
      if (draft.opponent!==0 && i===0) el.style.boxShadow = 'inset 0 0 0 .22cqw #162743';
    }
    hot('清除',[1190,890,370,119], () => { draft={...original}; clear(); }, '', panel);
    hot('召唤',[1690,890,375,119], () => {
      const reset = () => { draft={...original}; start(); };
      if (Object.keys(original).every(k => draft[k]===original[k])) return reset();
      confirmAction('使用实测设置','当前参数仅供试调。跟练使用原片的单人防守、血量 15 级、减伤 1 级和加速冷却。',reset,null,'恢复并跟练');
    }, '', panel);
  }
  draw();
}
