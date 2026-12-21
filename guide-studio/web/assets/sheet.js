const params = new URLSearchParams(location.search);
const EXPORT_MODE = params.get('export') === '1';
const GUIDE_ID = params.get('id');
const root = document.querySelector('#sheet-root');
const scaleEl = document.querySelector('#sheet-scale');
const tools = document.querySelector('#sheet-tools');

const SOURCE_COLORS = {
  A: '#b0603a', B: '#a57a23', C: '#3f8a5c', D: '#2f8296',
  E: '#5268c9', F: '#7e56b8', G: '#b04a70',
};
const PRIORITY = {
  0: { mark: '核', cls: 'p0' }, core: { mark: '核', cls: 'p0' }, '核': { mark: '核', cls: 'p0' },
  1: { mark: '①', cls: 'p1' }, 2: { mark: '②', cls: 'p2' }, 3: { mark: '③', cls: 'p3' },
};

const ICONS = {
  shirt: '<path d="M8 4 4 7l2 4 3-1v10h6V10l3 1 2-4-4-3-2 2h-4L8 4Z"/>',
  sword: '<path d="m14 3 7 0 0 7-9 9-4-4 9-9Z"/><path d="m7 14 -3 3 3 3 3-3"/>',
  sparkle: '<path d="M12 3v6m0 6v6M3 12h6m6 0h6M6 6l3 3m6 6 3 3M18 6l-3 3M9 15l-3 3"/>',
  badge: '<path d="M12 3l2.6 2.2 3.4.2.2 3.4L20.4 12l-2.2 2.6-.2 3.4-3.4.2L12 20.4l-2.6-2.2-3.4-.2-.2-3.4L3.6 12l2.2-2.6.2-3.4 3.4-.2L12 3Z"/><path d="m9 12 2 2 4-4"/>',
  paw: '<circle cx="7" cy="9" r="2"/><circle cx="12" cy="7" r="2"/><circle cx="17" cy="9" r="2"/><path d="M12 11c-3 0-5 2-5 4.5S9 20 12 20s5-2 5-4.5S15 11 12 11Z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  note: '<path d="M5 4h14v16l-4-3-3 3-3-3-4 3V4Z"/><path d="M9 9h6M9 13h6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1l2-1.5-2-3.4-2.4 1A7 7 0 0 0 15 6l-.3-2.5h-4L10.4 6a7 7 0 0 0-1.5 1.1l-2.4-1-2 3.4 2 1.5a7 7 0 0 0 0 2l-2 1.5 2 3.4 2.4-1A7 7 0 0 0 10.4 18l.3 2.5h4L15 18a7 7 0 0 0 1.5-1.1l2.4 1 2-3.4-2-1.5a7 7 0 0 0 .1-1Z"/>',
};

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));

const icon = (name, cls = 'icon') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

function priorityOf(value) {
  if (value === undefined || value === null || value === '') return null;
  return PRIORITY[String(value).toLowerCase()] || null;
}

function tile(item, { large = false, extraClass = '' } = {}) {
  const name = esc(item?.label || item?.name || item?.title || '');
  const key = item?.key ? String(item.key) : '';
  const priority = priorityOf(item?.priority);
  const stars = item?.stars ? `<span class="eq-stars">${esc(item.stars)}★</span>` : '';
  const source = item?.source ? `<span class="eq-src" style="--src:${SOURCE_COLORS[String(item.source).toUpperCase()] || '#8d78d2'}">${esc(item.source)}</span>` : '';
  const note = item?.note ? `<div class="eq-note">${esc(item.note)}</div>` : '';
  return `<div class="eq ${large ? 'lg' : ''} ${extraClass}">
    <div class="eq-icon${key ? '' : ' missing'}">
      ${key ? `<img src="/assets/icons/${encodeURIComponent(key)}.webp" alt="" loading="eager">` : ''}
      ${source}
    </div>
    <div class="eq-name"><span>${name}</span></div>
    <div class="eq-meta">${stars}${priority ? `<span class="pri ${priority.cls}">${priority.mark}</span>` : ''}</div>
    ${note}
  </div>`;
}

function sectionHead(title, iconName) {
  return `<div class="section-head">${icon(iconName)}<h2>${esc(title)}</h2><span class="line"></span></div>`;
}

function groupBlock(group, index) {
  const title = group?.title || '';
  const count = (group?.items || []).length;
  const columns = index === 1 ? (count > 4 ? 2 : 1) : 2;
  const iconName = ['shirt', 'sword', 'sparkle'][index] || 'sparkle';
  return `<section class="group">
    <div class="group-head">${icon(iconName)}<span>${esc(title)}</span></div>
    <div class="group-tiles" style="--cols:${columns}">
      ${(group?.items || []).map(item => tile(item)).join('')}
    </div>
  </section>`;
}

function loItem(item) {
  const key = item?.key ? String(item.key) : '';
  return `<div class="lo-item">
    <div class="lo-icon${key ? '' : ' missing'}">${key ? `<img src="/assets/icons/${encodeURIComponent(key)}.webp" alt="" loading="eager">` : ''}</div>
    <span>${esc(item?.label || '')}</span>
  </div>`;
}

function loGroup(label, items) {
  return `<div class="lo-group">
    <span class="lo-label">${esc(label)}</span>
    <div class="lo-items">${(items || []).map(loItem).join('')}</div>
  </div>`;
}

function loadoutBlock(loadout) {
  return `<section class="loadout-block">
    ${sectionHead('主动 / 被动 / Link', 'gear')}
    <div class="loadout-row">
      ${loGroup('主动', loadout.active)}
      ${loGroup('被动', loadout.passive)}
      ${loGroup('Link', loadout.link)}
      <div class="lo-notes">${(loadout.notes || []).map(note => `<div>${esc(note)}</div>`).join('')}</div>
    </div>
  </section>`;
}

function render(data) {
  const game = data.game || '崩坏学园2';
  const title = data.title || '配装表';
  const version = data.version?.ver || data.version || 'Ver 12.6';
  const core = data.core || { label: '核心', items: [] };
  const columns = data.columns || [];
  const notes = data.notes || [];
  const characters = data.characters || [];
  const familiars = data.familiars || [];
  const loadout = data.loadout || null;

  const portrait = data.portrait
    ? `<img class="spirit-art" src="${esc(data.portrait)}" alt="" loading="eager">`
    : '';

  const priorityLegend = [
    ['#c9a14a', '核', '绝对核心'],
    ['#d95f6a', '①', '最高优先'],
    ['#d68a3e', '②', '次优先'],
    ['#5f7fce', '③', '过渡'],
  ].map(([color, mark, label]) => `<span class="legend-item"><i class="legend-dot" style="--c:${color}"></i>${mark} ${label}</span>`).join('');
  const sourceLegend = [
    ['#b0603a', 'A', '公主·全神'],
    ['#a57a23', 'B', '魔女限定'],
    ['#3f8a5c', 'C', '绝版联动'],
    ['#2f8296', 'D', '垃圾屋'],
    ['#5268c9', 'E', '琳琅屋'],
    ['#7e56b8', 'F', '空想·任务'],
    ['#b04a70', 'G', '魔法少女'],
  ].map(([color, letter, label]) => `<span class="legend-item"><i class="legend-badge" style="--c:${color}">${letter}</i>${label}</span>`).join('');

  if (data.theme?.accent) {
    root.style.setProperty('--lav', data.theme.accent);
    root.style.setProperty('--lav-deep', data.theme.accentDeep || data.theme.accent);
    root.style.setProperty('--lav-soft', data.theme.accentSoft || '#d9cff4');
  }

  root.innerHTML = `
    <i class="deco deco-orb orb-a"></i>
    <i class="deco deco-orb orb-b"></i>
    <i class="deco deco-orb orb-c"></i>
    <i class="deco deco-star star-a">✦</i>
    <i class="deco deco-star star-b">✧</i>
    <i class="deco deco-star star-c">✦</i>
    <i class="deco deco-star star-d">✧</i>
    <i class="deco deco-star star-e">✦</i>
    <i class="deco deco-line line-a"></i>
    <i class="deco deco-line line-b"></i>
    <div class="deco deco-wave">
      <svg viewBox="0 0 460 340" fill="none" stroke="rgba(126,96,196,.4)" stroke-width="1.4">
        <path d="M460 40C360 120 330 210 250 250S90 300-10 340" />
        <path d="M460 80C370 150 340 230 260 268S110 318 10 350" />
        <path d="M460 5C350 80 320 170 230 215S80 270-30 305" opacity=".6" />
      </svg>
    </div>
    <div class="deco deco-flask">
      <svg viewBox="0 0 120 140" fill="none" stroke="rgba(126,96,196,.5)" stroke-width="2">
        <path d="M46 10h28M50 10v34L24 108a14 14 0 0 0 12 21h48a14 14 0 0 0 12-21L70 44V10"/>
        <path d="M38 84h44" opacity=".7"/>
        <circle cx="52" cy="96" r="4" fill="rgba(126,96,196,.45)" stroke="none"/>
        <circle cx="68" cy="88" r="3" fill="rgba(126,96,196,.35)" stroke="none"/>
      </svg>
    </div>

    <header class="sheet-head">
      <div class="eyebrow">${esc(game)} 攻略</div>
      <div class="head-row">
        <i class="title-band"></i>
        <h1 class="sheet-title">${esc(title)}</h1>
      </div>
      <span class="sheet-version">${esc(version)}</span>
      <aside class="legend-box">
        <div class="legend-title">图例</div>
        <div class="legend-row">${priorityLegend}</div>
        <div class="legend-row">${sourceLegend}</div>
      </aside>
      <div class="sheet-rule"></div>
    </header>

    <main class="sheet-main">
      <aside class="left-col${data.portrait ? ' has-art' : ''}">
        ${portrait}
        <div class="core-block">
          <div class="core-head">${esc(core.label || '核心')}</div>
          <div class="core-tiles">${(core.items || []).map(item => tile(item, { large: true })).join('')}</div>
        </div>
      </aside>
      <section class="right-col">
        ${sectionHead('常用组合', 'sparkle')}
        <div class="groups">${columns.map(groupBlock).join('')}</div>
      </section>
    </main>

    <section class="badges-block">
      ${sectionHead('徽章', 'badge')}
      <div class="badges-row">${(data.badges || []).map(item => tile(item)).join('')}</div>
    </section>

    <section class="lower">
      <div>
        ${sectionHead('使魔', 'paw')}
        <div class="fam-row">${familiars.map(item => tile(item)).join('')}</div>
      </div>
      <div>
        ${sectionHead('角色', 'user')}
        <div class="char-row">
          ${characters.map(character => `<span class="char">
            ${character.key ? `<img src="/assets/icons/${encodeURIComponent(character.key)}.webp" alt="" loading="eager">` : ''}
            <span>${esc(character.label || character.name || '')}</span>
          </span>`).join('')}
        </div>
      </div>
    </section>

    <section class="notes-block${loadout ? ' full' : ''}">
      <div>
        ${sectionHead('备注', 'note')}
        <div class="note-list">
          ${notes.map(note => `<div class="note-item"><span class="check">✓</span><span>${esc(note)}</span></div>`).join('')}
        </div>
      </div>
      ${loadout ? '' : `<div class="other-box">
        <div class="other-head">${icon('gear')}<span>其他</span></div>
        <div class="other-text">${esc(data.linkNote || '')}</div>
      </div>`}
    </section>
    ${loadout ? loadoutBlock(loadout) : ''}


  `;

  root.querySelectorAll('img').forEach(image => {
    image.addEventListener('error', () => image.closest('.eq-icon, .char')?.classList.add('missing'), { once: true });
  });
  document.title = title;
}

function contentBottom() {
  const blocks = [...root.querySelectorAll('.loadout-block, .notes-block, .lower, .badges-block, .sheet-main')];
  if (!blocks.length) return root.scrollHeight;
  return Math.max(...blocks.map(block => block.getBoundingClientRect().bottom));
}

function layoutScale() {
  if (EXPORT_MODE) return;
  const scale = Math.min(1, (window.innerWidth - 16) / 1200);
  const contentHeight = Math.max(1600, Math.ceil(contentBottom() + 30));
  scaleEl.style.transform = `scale(${scale})`;
  scaleEl.style.width = `${1200 * scale}px`;
  scaleEl.style.height = `${contentHeight * scale}px`;
}

async function download() {
  const button = document.querySelector('#sheet-download');
  button.disabled = true;
  button.textContent = '正在导出…';
  try {
    await document.fonts?.ready;
    await Promise.all([...root.querySelectorAll('img')].map(image => image.complete ? Promise.resolve() : image.decode().catch(() => {})));
    const previous = root.style.transform;
    root.style.transform = 'none';
    const height = Math.max(1600, Math.ceil(contentBottom() + 30));
    const dataUrl = await window.htmlToImage.toPng(root, {
      pixelRatio: 1,
      width: 1200,
      height,
      backgroundColor: '#f7f3ff',
      cacheBust: true,
      style: { transform: 'none' },
    });
    root.style.transform = previous;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${root.querySelector('.sheet-title')?.textContent || '配装表'}.png`;
    document.body.append(link);
    link.click();
    link.remove();
  } finally {
    button.disabled = false;
    button.textContent = '下载 PNG';
  }
}

async function load() {
  let data = null;
  if (GUIDE_ID) {
    const response = await fetch(`/functions/v1/app/api/admin/guides/${encodeURIComponent(GUIDE_ID)}`);
    if (!response.ok) throw new Error('guide_not_found');
    const payload = await response.json();
    data = payload.guide?.document?.sheet?.data || null;
  }
  if (!data) {
    const response = await fetch('/data/examples/shuiping-build.json');
    data = await response.json();
  }
  return data;
}

async function init() {
  if (EXPORT_MODE) document.body.classList.add('export-mode');
  else tools.hidden = false;
  const data = await load();
  render(data);
  layoutScale();
  window.addEventListener('resize', layoutScale);
  document.querySelector('#sheet-download')?.addEventListener('click', () => download().catch(error => {
    console.error(error);
    alert('导出失败：' + (error?.message || error));
  }));
}

init().catch(error => {
  root.innerHTML = `<div class="sheet-loading">配装表读取失败：${esc(error?.message || error)}</div>`;
});
