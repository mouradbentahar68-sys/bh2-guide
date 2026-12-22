import {equipment} from './equipment.js';
import {skills} from './skills.js';
import {rooms} from './rooms.js';
import {configure} from './settings.js';
import {makePlayer} from './player.js';
import {$, surface, hot, place, tell} from './ui.js';
import {getLab} from './lab.js';
import {openBench} from './bench.js';

window.bh2Lab = Object.freeze({ready: getLab});

const pages = {...equipment, ...skills, ...rooms};
const tabs = ['首页','战斗','装备','商店','社交','其他'].map((label,i) =>
  [[':missing','battle','menu'][i] || ':missing',label,1316+i*189,5,182,179]);
const player = makePlayer(go);
const frame = $('frame');
const nav = [];
let current, timeout, showHints = false, gesture, lastWheel = 0;
const playing = () => current==='replay' || current==='practice';
const route = () => location.hash.slice(1);
const isPage = id => Object.hasOwn(pages,id) || id==='replay' || id==='practice';

function handle(id, label) {
  if (id===':back') return back();
  if (id===':stats') return tell('先点「设置」召唤对手，再查看实测属性');
  if (id===':missing') return tell('这段录屏没有展示「'+label+'」的下一级页面');
  go(id);
}
function addArea([target,label,...rect]) {
  const node = hot(label,rect,() => handle(target,label), rect[2]===2622 ? 'blank' : '');
  node.dataset.target = target;
  if (target===':missing') node.dataset.missing = '';
}
function back() {
  const modal = surface.querySelector('.overlay:not([hidden])');
  if (modal?.dataset.confirm || (modal && !playing())) {
    modal.querySelector('button:last-child')?.click();
    return;
  }
  if (player.hasOverlay()) return player.close();
  if (current==='menu' && !nav.length) { location.href='../'; return; }
  const fallback = playing() ? 'settings' : current==='loadout' ? 'menu' : 'loadout';
  go(nav.pop() || fallback, true);
}
function go(id, replace=false) {
  if (!isPage(id)) return;
  if (current===id) return;
  const prev = pages[current];
  const spec = pages[id];
  if (!replace && current) {
    const prior = nav.lastIndexOf(id);
    if (prior>=0) nav.length=prior;
    else if (current!=='loading' && !(spec?.group && spec.group===prev?.group)) nav.push(current);
  }
  if (id==='victory') nav.length=0;
  if (playing()) player.stop();
  clearTimeout(timeout);
  current = id;
  tell('');
  history.replaceState(null,'','#'+id);
  surface.replaceChildren();
  $('screen').dataset.page = id;
  surface.classList.toggle('show-hints',showHints);
  for (const el of document.querySelectorAll('#shortcuts [data-page]')) {
    const chosen = el.dataset.page===id || el.dataset.page==='loadout' && spec?.group==='gear';
    el.setAttribute('aria-current',String(chosen));
  }
  if (playing()) return player.start(id==='practice');
  $('title').textContent = spec.title;
  frame.alt = spec.title;
  frame.src = 'frames/'+id+'.webp';
  if (spec.modal) {
    hot('关闭详情',[0,0,2622,1206],back,'blank');
    const box = document.createElement('div');
    box.className = 'block';
    surface.append(place(box,spec.modalBox));
  } else if (!(id in rooms) || ['battle','activity','fissure','world','stage','assist','buddy'].includes(id)) {
    tabs.forEach(addArea);
  }
  spec.areas.forEach(addArea);
  if (id==='settings') configure(() => go('practice'), () => go('room'));
  if (id==='loading') {
    const scene = new Image();
    scene.src='frames/room.webp';
    const next = () => { if (current==='loading') timeout=setTimeout(() => go('room'),750); };
    frame.decode().then(next,next);
  }
}
function turn(delta) {
  const page = pages[current];
  const dest = delta>0 ? page?.down : page?.up;
  if (dest) go(dest,true);
}
surface.addEventListener('wheel',ev => {
  if (!ev.deltaY || performance.now()-lastWheel<280) return;
  lastWheel=performance.now();
  turn(ev.deltaY);
},{passive:true});
surface.addEventListener('pointerdown', ev => {
  const portrait = matchMedia('(orientation: portrait)').matches;
  gesture={id:ev.pointerId, axis:portrait?'clientX':'clientY', origin:portrait?ev.clientX:ev.clientY, sign:portrait?-1:1};
});
surface.addEventListener('pointerup',ev => {
  if (gesture?.id!==ev.pointerId) return;
  const dy = gesture.sign*(gesture.origin-ev[gesture.axis]);
  gesture=null;
  if (Math.abs(dy)>26) turn(dy);
});
surface.addEventListener('click', ev => {
  if (ev.target===surface && !playing()) {
    if (current==='room') go('settings');
    else if (!showHints) {
      surface.classList.add('show-hints');
      setTimeout(() => surface.classList.toggle('show-hints',showHints),1100);
    }
  }
});

$('prev').onclick = back;
$('hints').onclick = () => {
  showHints=!showHints;
  $('hints').setAttribute('aria-pressed', String(showHints));
  surface.classList.toggle('show-hints',showHints);
};
$('fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await $('app').requestFullscreen();
  } catch {
    document.body.classList.toggle('immersive');
    if (document.body.classList.contains('immersive')) tell('点左上角退出沉浸模式');
  }
};
$('app').addEventListener('click', ev => {
  if (!document.body.classList.contains('immersive')) return;
  const box = $('app').getBoundingClientRect();
  if (ev.clientX-box.x < 55 && ev.clientY-box.y < 55) document.body.classList.remove('immersive');
});
for (const el of document.querySelectorAll('#shortcuts [data-page]')) el.onclick = () => go(el.dataset.page);
$('bench-open').onclick = () => {
  if (!document.querySelector('.bench')) openBench();
};
function openRoute() {
  const routeId = route();
  if (routeId === 'bench') {
    if (!current || playing()) go('loadout');
    openBench();
    return;
  }
  document.querySelector('.bench [data-close]')?.click();
  go(isPage(routeId) ? routeId : 'loadout');
}
window.addEventListener('hashchange',openRoute);
window.addEventListener('keydown',ev => {
  if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.target.matches('input') && ev.key!=='Escape') return;
  if (ev.key==='Escape') { if (document.body.classList.contains('immersive')) document.body.classList.remove('immersive'); else back(); }
  if (ev.key==='ArrowDown') turn(1);
  if (ev.key==='ArrowUp') turn(-1);
  if (ev.key===' ' && playing() && !ev.target.matches('button')) { ev.preventDefault(); player.toggle(); }
  if (ev.key.toLowerCase()==='h') $('hints').click();
  if (ev.key.toLowerCase()==='f') $('fullscreen').click();
});
frame.onerror=() => tell('画面载入失败，请刷新重试');
openRoute();
