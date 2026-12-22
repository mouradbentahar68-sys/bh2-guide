// The saved choice only lives in this page. Reopening the bench never alters the recording.
let saved;
const slots = [
  ['武器 1', 'weapon', 'weapons', 0], ['武器 2', 'weapon', 'weapons', 1], ['武器 3', 'weapon', 'weapons', 2],
  ['徽章 1', 'passiveSkill', 'badges', 0], ['徽章 2', 'passiveSkill', 'badges', 1], ['徽章 3', 'passiveSkill', 'badges', 2],
  ['服装', 'costume', 'costume'], ['使魔', 'pet', 'pet'],
];
const kinds = { weapon: '武器', passiveSkill: '徽章', costume: '服装', pet: '使魔' };
const status = { modeled: '已建模', partial: '部分建模', base: '仅基础值' };
const paths = {
  lab: 'M9 3h6M10 3v7l-6 9a1.5 1.5 0 0 0 1.5 2h13a1.5 1.5 0 0 0 1.5-2l-6-9V3M8 14h8',
  close: 'm6 6 12 12M18 6 6 18',
  undo: 'M3 5v6h6M4 10a8.5 8.5 0 1 1 1 7',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  copy: 'M9 9h12v12H9zM15 6V3H3v12h3',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  check: 'M4 12l5 5L20 6',
  weapon: 'm4 15 8-9 9-3-3 9-9 8-5-5Zm5-4 4 4m-9 3-2 3m4-12-3 1-1 4m13 4-1 3-4 1',
  passiveSkill: 'm12 2 3.5 6 6.5 1.5-4.5 5L18 21l-6-3-6 3 .5-6.5-4.5-5L8.5 8Z',
  costume: 'M8 3a4 4 0 0 0 8 0l6 4-2 5-3-1v10H7V11l-3 1-2-5z',
  pet: 'M5 4l5 3h4l5-3 2 10c-2 10-16 10-18 0Zm3 8v2m8-2v2',
};
const svg = key => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + paths[key] + '"/></svg>';
const esc = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const normalize = s => String(s).normalize('NFKC').toLowerCase().replace(/[·•\s-]/g, '');
const uid = (config, [, , key, i]) => i === undefined ? config[key] : config[key][i];
function replace(config, [, , key, i], item) {
  const next = structuredClone(config);
  next.label = 'A06 · 换装试算';
  if (i === undefined) next[key] = item.uid;
  else next[key][i] = item.uid;
  return next;
}
const numbers = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
function format(value) {
  if (!Number.isFinite(value)) return '—';
  for (const [amount, unit] of [[1e12, '万亿'], [1e8, '亿'], [1e4, '万']]) {
    if (value >= amount) return numbers.format(value / amount) + unit;
  }
  return numbers.format(value);
}

// The original eight icons are already present in the user's A06 frame.
const crops = {
  21132: [1718, 429], 21112: [1980, 429], 21100: [2242, 429], 1452: [1360, 429],
  40104: [1718, 767], 40287: [1980, 767], 2993: [2242, 767], 7127: [1360, 767],
};
function icon(item) {
  const crop = crops[item.uid];
  if (!crop) return '<span class="b-icon ' + item.type + '">' + svg(item.type) + '</span>';
  const position = 100 * crop[0] / (2622 - 176) + '% ' + 100 * crop[1] / (1206 - 176) + '%';
  return '<span class="b-icon b-real" style="background-position:' + position + '"></span>';
}
function layout() {
  return `
    <header class="b-head">
      <h2 id="b-title">${svg('lab')}换装试算</h2><span class="b-sub">A06 · 金牛火箭</span>
      <div class="b-duration"><label for="b-sec">模拟时长</label>
        <button data-step="-1" aria-label="减少一秒">−</button>
        <input type="number" id="b-sec" min="1" max="120" inputmode="numeric" step="1" value="20">
        <button data-step="1" aria-label="增加一秒">+</button>秒
      </div>
      <button class="b-tool" data-copy disabled>${svg('copy')}复制 JSON</button>
      <button class="b-tool" data-export disabled>${svg('download')}导出</button>
      <button class="b-close" aria-label="关闭试算" title="关闭试算（Esc）" data-close>${svg('close')}</button>
    </header>
    <div class="b-loading" role="status">正在读取本地图鉴…</div>
    <div class="b-panes" hidden>
      <section class="b-load">
        <h3>当前配装<button data-reset>${svg('undo')}恢复原套</button></h3>
        <div class="b-slots"></div>
      </section>
      <section class="b-book">
        <h3><span id="b-book-title"></span><button data-batch></button></h3>
        <label class="b-search">${svg('search')}<input aria-label="搜索图鉴" placeholder="名称、技能、类型或编号" type="search" autocomplete="off"></label>
        <div class="b-count" aria-live="polite"></div>
        <div class="b-list" aria-label="图鉴搜索结果"></div>
      </section>
      <section class="b-report">
        <h3>模拟对比<small>未计入全部机制 · 非实测</small></h3>
        <div class="b-stats" aria-live="polite"></div>
        <div class="b-tabs"><button data-tab="source">伤害来源</button><button data-tab="coverage">建模说明</button></div>
        <div class="b-details" tabindex="0"></div>
      </section>
    </div>
    <div class="b-note" role="status" hidden></div>`;
}

export async function openBench() {
  const screen = document.getElementById('screen');
  if (screen.querySelector('.bench')) return;
  const previous = document.activeElement;
  const root = document.createElement('div');
  root.className = 'bench';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'b-title');
  root.innerHTML = layout();
  screen.append(root);
  const find = selector => root.querySelector(selector);
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  let timeout;
  function exit() {
    controller.abort();
    clearTimeout(timeout);
    root.remove();
    previous?.focus({ preventScroll: true });
  }
  function message(text) {
    const note = find('.b-note');
    note.textContent = text;
    note.hidden = false;
    clearTimeout(timeout);
    timeout = setTimeout(() => { note.hidden = true; }, 2600);
  }
  find('[data-close]').onclick = exit;
  find('[data-close]').focus({ preventScroll: true });
  window.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      exit();
    }
    if (ev.key === 'Tab') {
      const nodes = [...root.querySelectorAll('input, button:enabled, [tabindex="0"]')].filter(n => n.offsetWidth);
      const first = nodes[0], last = nodes.at(-1);
      if (!root.contains(ev.target) || (ev.shiftKey ? ev.target === first : ev.target === last)) {
        ev.preventDefault();
        (ev.shiftKey ? last : first).focus();
      }
    }
  }, options);
  root.addEventListener('keydown', ev => ev.stopPropagation());
  window.addEventListener('click', ev => { if (!root.contains(ev.target)) exit(); }, options);
  try {
    const { getLab } = await import('./lab.js');
    const lab = await getLab();
    if (!root.isConnected) return;
    if (!lab.catalog?.length) throw new Error('图鉴为空');
    setup(root, find, lab, message);
    find('.b-loading').hidden = true;
    find('.b-panes').hidden = false;
  } catch (error) {
    if (!root.isConnected) return;
    find('.b-duration').hidden = true;
    find('.b-loading').innerHTML = '<strong>试算台暂时无法使用</strong><span>' + esc(error.message)
      + '</span><span>若缺少图鉴，请在仓库目录运行 <code>npm run update -- --data-only</code> 后重试。</span>';
  }
}

function setup(root, find, lab, message) {
  const byId = new Map(lab.catalog.map(item => [item.uid, item]));
  const catalog = lab.catalog.map(item => {
    const skills = (item.skills || []).map(s => s.title).join(' ');
    return { item, text: normalize([item.title, item.baseType, item.seriesText, item.uid, item.id, skills].join(' ')) };
  });
  const sec = find('#b-sec'), search = find('.b-search input'), list = find('.b-list'), details = find('.b-details');
  let config = structuredClone(saved?.config || lab.preset);
  let slot = saved?.slot || 0, tab = 'source', results, limit, batch, report;
  const preset = lab.preset;
  const validation = lab.validate();
  const selected = () => slots[slot];
  function paintSlots() {
    const container = find('.b-slots');
    container.innerHTML = slots.map((s, index) => {
      const item = byId.get(uid(config, s));
      if (!item) throw new Error('图鉴缺少 A06 装备，请更新数据');
      const changed = item.uid !== uid(preset, s);
      return `<button data-slot="${index}" aria-pressed="${index === slot}" aria-label="${s[0]} · ${esc(item.title)}" title="${s[0]} · ${esc(item.title)}">
        ${icon(item)}<span class="b-type">${s[0]}</span><strong>${esc(item.title)}</strong>${changed ? '<em>换</em>' : ''}
      </button>`;
    }).join('');
  }
  function filter() {
    batch = null;
    const s = selected(), item = byId.get(uid(preset, s)), type = s[1];
    const terms = search.value.trim().split(/\s+/).map(normalize);
    results = catalog.filter(row => row.item.type === type && terms.every(t => row.text.includes(t))).map(row => row.item);
    // Show exact matches and closely related options first, without ranking simulated damage.
    const score = other => {
      const title = normalize(other.title);
      if (terms[0]) {
        if (terms.length === 1 && [title, String(other.id), String(other.uid)].includes(terms[0])) return 4;
        if (terms.every(t => title.includes(t))) return 3;
      }
      if (other.uid === item.uid) return 2;
      return Number(!!item.baseType && other.baseType === item.baseType);
    };
    results.sort((a, b) => score(b) - score(a) || b.rarity - a.rarity || b.uid - a.uid);
    limit = 40;
    list.scrollTop = 0;
    paintList();
  }
  function paintList() {
    const s = selected(), count = Math.min(10, results.length), done = batch?.length === count;
    find('#b-book-title').textContent = '图鉴 · ' + s[0];
    const run = find('[data-batch]');
    run.disabled = !count || !!batch && !done;
    run.textContent = !batch ? '批量试算' : done ? '返回图鉴' : `试算 ${batch.length}/${count}`;
    find('.b-count').textContent = batch
      ? '模拟 DPS · 含未建模项，仅供参考'
      : `共 ${results.length} 件 · 点击试装` + (count ? ` · 批量试算前 ${count} 件` : '');
    if (!results.length) {
      list.innerHTML = '<div class="b-empty">未找到匹配的' + kinds[s[1]] + '。<br>试试其他名称或编号。</div>';
      return;
    }
    const shown = results.slice(0, batch ? count : limit);
    list.innerHTML = shown.map((item, i) => {
      const picked = item.uid === uid(config, s);
      const info = batch?.[i]?.result;
      const skills = (item.skills || []).map(sk => sk.title).join('、');
      const action = batch ? (info ? format(info.dps) : '…') : picked ? svg('check') + '已装' : '试装';
      const meta = batch && info ? status[info.coverage?.find(c => c.uid === item.uid)?.status] : item.baseType || item.seriesText || kinds[item.type];
      return `<button data-uid="${item.uid}" aria-pressed="${picked}" title="${esc(item.title + ' · UID ' + item.uid + (skills ? ' · ' + skills : ''))}">
        ${icon(item)}<span class="b-item"><strong>${esc(item.title)}</strong>
          <small><b>★${esc(item.rarity)}</b> ${esc(meta)} · UID ${esc(item.uid)}</small>
        </span><span class="b-action">${action}</span></button>`;
    }).join('') + (!batch && results.length > limit ? '<button data-more>显示更多</button>' : '');
  }
  function showDetail() {
    const { result, baseline } = report;
    find('[data-tab=source]').setAttribute('aria-pressed', tab === 'source');
    find('.b-tabs [data-tab=coverage]').setAttribute('aria-pressed', tab === 'coverage');
    if (tab === 'source') {
      const sources = Object.entries(result.bySource || {}).sort((a, b) => b[1] - a[1]);
      details.innerHTML = sources.length ? sources.map(([name, amount]) => {
        const pct = result.total > 0 ? Math.max(0, Math.min(100, amount / result.total * 100)) : 0;
        return `<div class="b-source"><span>${esc(name)}</span><b>${format(amount)}</b><small>${pct > 0 && pct < .1 ? '&lt;0.1' : pct.toFixed(1)}%</small>
          <i style="--share:${pct}%"></i></div>`;
      }).join('') : '<p>所选时段内没有计入伤害。</p>';
    } else {
      const text = v => esc(Array.isArray(v) ? v.join('、') : v);
      function explain(res) {
        const choice = uid(res === result ? report.config : report.reference, selected());
        const coverage = [...res.coverage].sort((a, b) => Number(b.uid === choice) - Number(a.uid === choice));
        return '<details open><summary>模拟条件</summary>' + (res.assumptions || []).map(w => '<p>' + esc(w) + '</p>').join('') +
          '</details><details><summary>全部提示（' + res.warnings.length + '）</summary>' +
          res.warnings.map(w => '<p class="b-warn">' + esc(w) + '</p>').join('') + '</details>' +
          coverage.map(c => `<article><b>${esc(c.title)}</b> · ${status[c.status] || '待核对'}
            ${text(c.modeled) ? '<p>计入 · ' + text(c.modeled) + '</p>' : ''}
            ${text(c.omitted) ? '<p class="b-warn">未计 · ' + text(c.omitted) + '</p>' : ''}</article>`).join('');
      }
      const hits = validation.comparison.hits;
      details.innerHTML = `<p class="b-warn"><strong>A06 原套 20 秒 · 试算命中 ${numbers.format(hits.predicted)} 次，实测 ${numbers.format(hits.observed)} 次。</strong>
        录屏使用 +99 武器，试算采用图鉴满级值。突破等级、动作时刻和技能覆盖也有差异，当前结果不能用于强度排名。</p>`
        + explain(result) + '<details><summary>A06 原套的建模范围</summary>' + explain(baseline) + '</details>';
    }
  }
  function compare() {
    saved = { config, slot };
    sec.value = config.seconds;
    const reference = { ...preset, seconds: config.seconds };
    const baseline = lab.simulate(reference);
    const result = lab.simulate(config);
    report = { reference, baseline, config, result, validation };
    const diff = baseline.dps ? (result.dps / baseline.dps - 1) * 100 : null;
    const delta = diff === null ? '—' : diff < -99.99 && result.dps > 0 ? '≈−100%' :
      diff !== 0 && Math.abs(diff) < .01 ? (diff > 0 ? '+&lt;0.01%' : '−&lt;0.01%') :
      (diff > 0 ? '+' : '') + numbers.format(diff) + '%';
    const missing = result.coverage.filter(c => c.status !== 'modeled').length;
    const counts = [['总伤害', 'total'], ['命中次数', 'hits'], ['发射次数', 'shots'], ['最高单击', 'peak']];
    find('.b-stats').innerHTML = `
      <div class="b-time">两套沿用 A06 手法 · ${config.seconds > 20 ? '20 秒后仅计残留伤害' : '模拟 ' + config.seconds + ' 秒'}</div>
      <div class="b-metric"><span>当前模拟 DPS<b title="${result.dps}">${format(result.dps)}</b></span>
        <span>A06 原套<b title="${baseline.dps}">${format(baseline.dps)}</b></span>
        <span>变化<b>${delta}</b></span></div>
      <table><thead><tr><th>指标</th><th>当前方案</th><th>A06 原套</th></tr></thead>
      <tbody>${counts.map(([name, key]) => `<tr><th>${name}</th><td title="${result[key]}">${format(result[key])}</td><td title="${baseline[key]}">${format(baseline[key])}</td></tr>`).join('')}</tbody></table>
      <button data-tab="coverage" class="b-alert">${missing ? missing + ' 项未完整建模 · ' : ''}${result.warnings.length} 条提示，查看详情 ›</button>`;
    showDetail();
    details.scrollTop = 0;
    find('[data-copy]').disabled = find('[data-export]').disabled = false;
  }
  async function runBatch() {
    if (batch) return filter();
    const records = batch = [], s = selected(), context = config;
    list.scrollTop = 0;
    paintList();
    for (const item of results.slice(0, 10)) {
      await new Promise(resolve => setTimeout(resolve, 0));
      if (!root.isConnected || batch !== records) return;
      const candidate = replace(context, s, item);
      records.push({ uid: item.uid, title: item.title, config: candidate, result: lab.simulate(candidate) });
      paintList();
    }
  }
  async function share(copy) {
    const data = JSON.stringify({
      note: 'A06 图鉴模拟，未包含全部机制。超过 20 秒仅计残留伤害。请核对 warnings 和 coverage。',
      ...report, ...(batch ? { slot: selected()[0], batch } : {}),
    }, null, 2);
    if (copy) {
      try {
        await navigator.clipboard.writeText(data);
        return message('已复制试算 JSON');
      } catch {
        message('浏览器未允许复制，已改为下载 JSON');
      }
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    link.download = 'A06-' + config.seconds + 's.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }
  function duration(value) {
    const seconds = Number.isFinite(value) ? Math.max(1, Math.min(120, Math.round(value))) : config.seconds;
    sec.value = seconds;
    if (seconds === config.seconds) return;
    config = { ...config, seconds };
    if (batch) filter();
    compare();
  }
  sec.onchange = () => duration(sec.valueAsNumber);
  sec.onkeydown = ev => { if (ev.key === 'Enter') sec.blur(); };
  search.oninput = filter;
  root.addEventListener('click', ev => {
    const button = ev.target.closest('button');
    if (!button || button.disabled) return;
    const d = button.dataset;
    if ('step' in d) duration(config.seconds + Number(d.step));
    if ('copy' in d || 'export' in d) share('copy' in d);
    if ('batch' in d) runBatch();
    if ('tab' in d) { tab = d.tab; details.scrollTop = 0; showDetail(); }
    if ('more' in d) { limit += 40; paintList(); }
    if ('reset' in d || 'slot' in d) {
      if ('reset' in d) {
        config = structuredClone(preset);
        slot = 0;
        compare();
      } else {
        slot = Number(d.slot);
        if (tab === 'coverage') { showDetail(); details.scrollTop = 0; }
      }
      search.value = '';
      paintSlots();
      filter();
      find('[data-slot="' + slot + '"]').focus({ preventScroll: true });
    }
    if ('uid' in d) {
      const item = byId.get(Number(d.uid));
      config = replace(config, selected(), item);
      compare();
      paintSlots();
      paintList();
      find('[data-uid="' + d.uid + '"]').focus({ preventScroll: true });
    }
  });
  paintSlots();
  filter();
  compare();
}
