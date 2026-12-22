import {$, button, hot, surface, overlay, tell, confirmAction} from './ui.js';
import {origin, steps, phase, keys, timeLabel} from './sequence.js';

const video = $('footage');
const timeline = $('timeline');
const rate = $('rate');
const mode = $('mode');
const play = $('play');
const cue = $('cue');
const icons = {
  play: 'M6 4 19 12 6 20Z',
  pause: 'M8 5v14m8-14v14',
  reset: 'M4 10a8 8 0 1 1 1 7M4 4v6h6',
};

export function makePlayer(go) {
  let active = false, practice = false, waiting = false, index = 0, ran = false;
  let raf, layer, buttons = {}, previousFocus;
  let speed = 1;
  const now = () => origin + video.currentTime;
  function setStep(t) {
    index = steps.findIndex(step => step.stop >= t - .04);
    if (index < 0) index = steps.length;
    waiting = false;
  }

  function update() {
    if (!active) return;
    const t = now();
    const expected = steps[index];
    if (practice && !waiting && expected && t >= expected.stop) {
      waiting = true;
      video.pause();
      // A slow device may have decoded past a short input window.
      if (t > expected.stop + .07) video.currentTime = expected.stop - origin;
    }
    const wait = waiting && practice && expected;
    const marker = wait || steps.find(step => t >= step.at - .06 && t < step.until);
    for (const [key, el] of Object.entries(buttons)) {
      el.classList.toggle('next', Boolean(wait && wait.key === key));
      el.classList.toggle('current', Boolean(!wait && marker?.key === key));
      el.disabled = Boolean(layer);
    }
    const label = wait ? (index+1)+'/'+steps.length+' · '+wait.label : phase(t);
    if (cue.textContent !== label) cue.textContent = label;
    const time = timeLabel(t);
    $('clock').textContent = time;
    timeline.value = video.currentTime;
    timeline.setAttribute('aria-valuetext', time);
    const status = video.ended ? 'reset' : video.paused ? 'play' : 'pause';
    if (play.dataset.status !== status) {
      play.dataset.status = status;
      play.querySelector('path').setAttribute('d', icons[status]);
      play.setAttribute('aria-label', {reset:'重新播放',play:'播放',pause:'暂停回放'}[status]);
    }
    mode.textContent = practice ? '跟练中' : '跟练';
    mode.setAttribute('aria-pressed', String(practice));
    mode.title = practice ? '切换为连续回放' : '在按键前暂停，点击对应按键继续';
  }
  function tick() {
    update();
    if (active && !video.paused) raf = requestAnimationFrame(tick);
  }
  function resume() {
    if (!active || waiting || layer) return;
    video.playbackRate = speed;
    video.play().catch(err => {
      if (err.name === 'NotAllowedError') tell('点击播放开始');
      else if (err.name !== 'AbortError') tell('浏览器未能播放实测片段，请重试');
    });
  }
  function seek(t, autoplay = false) {
    video.pause();
    setStep(t);
    video.currentTime = Math.max(0,t-origin);
    update();
    if (autoplay) resume();
  }
  function toggle() {
    if (!active || layer) return;
    if (video.ended) return seek(origin, true);
    if (waiting) { tell('请点亮圈内的「'+steps[index].label+'」继续'); return; }
    if (video.paused) resume();
    else video.pause();
  }
  function press(key) {
    if (layer) return;
    if (!practice) {
      // During continuous playback each button doubles as a chapter shortcut.
      const next = steps.find(s => s.key===key && s.at>now()+.12) || steps.find(s => s.key===key);
      seek(next.stop, true);
      return;
    }
    if (!waiting) { tell('观察画面，等下一次亮圈',750); return; }
    if (steps[index].key !== key) { tell('当前步骤 · '+steps[index].label,950); return; }
    tell('');
    index++;
    waiting = false;
    resume();
    update();
  }
  function freeze(title) {
    ran = !video.paused;
    video.pause();
    previousFocus = document.activeElement;
    layer = overlay(title);
    $('bar').inert = true;
    update();
  }
  function close() {
    if (!layer) return;
    layer.remove();
    layer = null;
    $('bar').inert = false;
    update();
    previousFocus?.focus({preventScroll:true});
    if (ran) resume();
  }
  function chapters() {
    if (!active || layer) return;
    freeze('按键时间线');
    layer.innerHTML = '<section class="chapters"><header>按键时间线</header><div></div><p>时间为原片进度。亮圈按按钮反馈和次数变化标注，连续闪动合并为一段。</p></section>';
    button(layer.querySelector('header'),'关闭时间线',close).textContent = '返回 ×';
    const marks = [...steps, {at:110.635, stop:110.30, label:'最高单击'}];
    for (const step of marks) {
      const item = button(layer.querySelector('section div'), step.label+' '+timeLabel(step.at), () => {
        ran = false;
        close();
        seek(step.stop, true);
      });
      item.innerHTML = '<time>'+timeLabel(step.at)+'</time>'+step.label;
      item.setAttribute('aria-current', String(steps[index]===step));
    }
    layer.onclick = event => { if (event.target===layer) close(); };
    layer.querySelector('button').focus({preventScroll:true});
  }
  function pauseMenu() {
    if (layer) return;
    freeze('暂停');
    // No estimate of a live score. Only the final challenge time appears in this source.
    const finished = video.ended || now() >= 114.13;
    layer.innerHTML = '<strong class="pauseTitle">暂停</strong><div class="totals"><div>' +
      (finished ? '挑战时间<b>21 s' : '录屏进度<b>'+timeLabel(now())) +
      '</b></div><div>最大连击<b>0</b></div><div>受击次数<b>0</b></div></div>';
    hot('返回',[263,1094,523,89],close,'blue',layer).textContent = '返回';
    hot('退出',[879,1094,523,89],() => {
      layer.hidden = true;
      const prompt = confirmAction('退出关卡','确定要退出本次训练吗？',() => go('victory'), () => {layer.hidden=false;});
      prompt.dataset.confirm = 'true';
    },'blue',layer).textContent = '退出';
    layer.querySelector('button').focus({preventScroll:true});
  }
  function showStats() {
    freeze('本场实测');
    layer.innerHTML = '<section class="chapters"><header>本场实测 · 金牛火箭</header><p>暂停时训练室计时 20 秒，累计 15,460 次伤害，共 58.05502 万京。</p><p>武器攻击力从 157,834,608 升至 473,503,808，约为此前的 3 倍。</p><p>01:50.635 出现单次最高伤害 12.40889 万京，占本场总伤害 21.37%。</p><p>该击约为上一帧累计伤害的 29.996%，与「天使惩戒」的描述相符。画面未标明伤害来源。</p></section>';
    button(layer.querySelector('header'),'返回回放',close).textContent='返回 ×';
    layer.onclick = event => { if (event.target===layer) close(); };
    layer.querySelector('button').focus({preventScroll:true});
  }
  function start(guided) {
    active = true;
    practice = guided;
    video.hidden = false;
    $('frame').src = 'frames/ready.webp';
    $('player').hidden = false;
    $('browse').hidden = true;
    buttons = {};
    for (const [key,[label,...rect]] of Object.entries(keys)) {
      const el = hot(label,rect,() => press(key),'round');
      el.dataset.tip = label;
      buttons[key] = el;
    }
    hot('暂停训练',[2384,0,143,122],pauseMenu);
    hot('设置',[2301,275,236,104],() => go('settings'));
    hot('本场实测',[1790,275,498,104],showStats);
    hot('查看伤害分析',[1718,388,805,206],showStats,'blank');
    seek(origin, true);
    if (guided) tell('跟练 · 点击金色圈内的按键继续',1450);
  }
  function stop() {
    active = false;
    cancelAnimationFrame(raf);
    video.pause();
    video.hidden = true;
    layer = null;
    $('bar').inert = false;
    $('player').hidden = true;
    $('browse').hidden = false;
  }
  video.addEventListener('play', () => {cancelAnimationFrame(raf); tick();});
  for (const event of ['pause','seeked','loadedmetadata']) video.addEventListener(event,update);
  video.addEventListener('ended', () => { if (active) {update();pauseMenu();} });
  play.onclick = toggle;
  mode.onclick = () => {
    practice = !practice;
    if (practice) {
      setStep(now());
      if (index===steps.length) return seek(origin,true);
      tell('按键亮起时，点击它继续',1350);
    } else {
      waiting = false;
      tell('连续回放',850);
    }
    update();
    resume();
  };
  cue.onclick = chapters;
  rate.onclick = () => {
    const rates = [1,.75,.5,.25,1.5];
    speed = rates[(rates.indexOf(speed)+1)%rates.length];
    rate.textContent=speed+'×';
    video.playbackRate=speed;
  };
  let dragging = false;
  timeline.onpointerdown = () => {dragging=!video.paused;video.pause();};
  timeline.oninput = () => seek(origin+Number(timeline.value));
  timeline.onchange = timeline.onpointerup = () => { if (dragging) resume(); dragging=false; };
  return {start, stop, toggle, close, hasOverlay: () => !!layer};
}
