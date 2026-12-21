import { api, ApiError, loginUrl } from './api.js';
import { renderDocument } from './render.js';
import { createDemoDocument, createStarterDocument } from './document.js?v=2';
import { initLocalBanner, uiIcon, toast, errorMessage, formatDate, setBusy } from './ui.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const PREVIEW = new URLSearchParams(location.search).get('preview') === '1';
const PREVIEW_TIME = '2026-03-05T00:00:00Z';
const state = { session: null, guides: [], selected: null, history: null, previewDocument: null, requestToken: 0 };
const statusLabels = { draft: '草稿', in_review: '待审核', published: '已发布' };
const roleLabels = { editor: '编辑', reviewer: '审核员', owner: '站长' };

function showAccess(heading, message, linkText = '前往登录', href = loginUrl()) {
  $('#review-workspace').hidden = true;
  $('#review-access').hidden = false;
  $('#review-access h2').textContent = heading;
  $('#review-access p').textContent = message;
  $('#review-login').textContent = linkText;
  $('#review-login').href = href;
}

function statusBadge(status) {
  const badge = document.createElement('span');
  badge.className = `status-badge status-${status}`;
  badge.textContent = statusLabels[status] || status;
  return badge;
}

function previewGuides() {
  return [
    {
      id: 'preview', slug: 'sample-guide', title: '示例攻略（非正式内容）',
      description: '静态预览示例；用于查看审核界面，不会真实发布。',
      status: 'in_review', version: 3, publishedVersion: null, publishedSlug: null, publishedTitle: null,
      createdBy: '编辑', updatedBy: '编辑', createdAt: PREVIEW_TIME, updatedAt: PREVIEW_TIME, publishedAt: null,
      hasUnpublished: true, document: createDemoDocument(),
    },
    {
      id: 'preview-published', slug: 'sample-guide', title: '示例攻略（非正式内容）',
      description: '已经发布的静态示例。',
      status: 'published', version: 2, publishedVersion: 2, publishedSlug: 'sample-guide', publishedTitle: '示例攻略（非正式内容）',
      createdBy: '房主', updatedBy: '房主', createdAt: PREVIEW_TIME, updatedAt: PREVIEW_TIME, publishedAt: PREVIEW_TIME,
      hasUnpublished: false, document: createDemoDocument(),
    },
  ];
}

function previewHistory(guide) {
  const current = {
    version: guide.version, title: guide.title, description: guide.description,
    document: guide.document, actor: guide.updatedBy, savedAt: guide.updatedAt,
  };
  const previous = {
    version: Math.max(1, guide.version - 1), title: '新攻略草稿', description: '上一个静态示例版本。',
    document: createStarterDocument({ title: '新攻略草稿', subtitle: '版本 / 日期 / 作者' }),
    actor: '编辑', savedAt: '2026-03-04T00:00:00Z',
  };
  return { draft: [current, previous], published: guide.status === 'published' ? [current] : [] };
}

function renderGuideList(guides) {
  const list = $('#review-list');
  list.replaceChildren();
  if (!guides.length) {
    const empty = document.createElement('div');
    empty.className = 'no-selection';
    empty.textContent = '暂无草稿';
    list.append(empty);
    return;
  }
  const rank = { in_review: 0, draft: 1, published: 2 };
  const sorted = guides.slice().sort((a, b) => (rank[a.status] - rank[b.status]) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
  for (const guide of sorted) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = `review-item${state.selected?.id === guide.id ? ' selected' : ''}`;
    item.dataset.guideId = guide.id;
    const title = document.createElement('strong');
    title.textContent = guide.title;
    const meta = document.createElement('span');
    meta.textContent = `v${guide.version} · ${formatDate(guide.updatedAt)} · ${guide.updatedBy}`;
    const flags = document.createElement('span');
    flags.append(statusBadge(guide.status));
    if (guide.hasUnpublished) {
      const unpublished = document.createElement('span');
      unpublished.textContent = '有未发布修改';
      unpublished.style.marginLeft = '6px';
      flags.append(unpublished);
    }
    item.append(title, meta, flags);
    item.addEventListener('click', () => selectGuide(guide.id));
    list.append(item);
  }
}

async function loadGuides() {
  if (PREVIEW) {
    state.guides = previewGuides();
    renderGuideList(state.guides);
    return;
  }
  const list = $('#review-list');
  list.replaceChildren();
  const loading = document.createElement('div');
  loading.className = 'loading-state';
  loading.innerHTML = '<span class="spinner"></span>正在读取草稿…';
  list.append(loading);
  try {
    const { guides } = await api.listAdminGuides();
    state.guides = guides;
    renderGuideList(guides);
  } catch (error) {
    list.replaceChildren();
    const empty = document.createElement('div');
    empty.className = 'no-selection';
    empty.textContent = errorMessage(error);
    list.append(empty);
  }
}

function fitPreview(stage, wrapper, documentValue) {
  const mount = $('#review-preview');
  const canvas = documentValue.canvas;
  const available = Math.max(320, mount.clientWidth - 48);
  const scale = Math.min(0.8, available / canvas.width);
  wrapper.style.width = `${canvas.width * scale}px`;
  wrapper.style.height = `${canvas.height * scale}px`;
  stage.style.transform = `scale(${scale})`;
}

function renderPreview(documentValue, label = '当前草稿') {
  const mount = $('#review-preview');
  mount.replaceChildren();
  const wrapper = document.createElement('div');
  wrapper.className = 'review-canvas';
  const stage = renderDocument(documentValue);
  wrapper.append(stage);
  const badge = document.createElement('div');
  badge.className = 'preview-label';
  badge.textContent = label;
  mount.append(badge, wrapper);
  fitPreview(stage, wrapper, documentValue);
  return { stage, wrapper };
}

function historyButton(label, icon, onClick, className = 'btn btn-small') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.innerHTML = uiIcon(icon, 14);
  button.append(document.createTextNode(label));
  button.addEventListener('click', onClick);
  return button;
}

function renderDetail() {
  const detail = $('#review-detail');
  const guide = state.selected;
  detail.replaceChildren();
  if (!guide) {
    const empty = document.createElement('div');
    empty.className = 'no-selection';
    empty.textContent = '未选择攻略';
    detail.append(empty);
    return;
  }
  const heading = document.createElement('h2');
  heading.textContent = guide.title;
  const badge = statusBadge(guide.status);
  const top = document.createElement('div');
  top.className = 'guide-card-title';
  top.append(heading, badge);
  const meta = document.createElement('div');
  meta.className = 'detail-meta';
  const rows = [
    ['版本', `v${guide.version}${guide.publishedVersion ? ` · 已发布 v${guide.publishedVersion}` : ''}`],
    ['地址', guide.slug],
    ['最后修改', `${formatDate(guide.updatedAt)} · ${guide.updatedBy}`],
  ];
  if (guide.description) rows.push(['简介', guide.description]);
  for (const [label, value] of rows) {
    const row = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = `${label}：`;
    row.append(name, document.createTextNode(value));
    meta.append(row);
  }
  const actions = document.createElement('div');
  actions.className = 'detail-actions';
  const edit = document.createElement('a');
  edit.className = 'btn btn-small';
  edit.href = `/editor.html?${PREVIEW ? 'preview=1&' : ''}id=${encodeURIComponent(guide.id)}`;
  edit.textContent = '打开编辑台';
  actions.append(edit);
  if (guide.publishedSlug) {
    const view = document.createElement('a');
    view.className = 'btn btn-small btn-ghost';
    view.href = `/guide.html?${PREVIEW ? 'preview=1&' : ''}slug=${encodeURIComponent(guide.publishedSlug)}`;
    view.textContent = '查看已发布';
    actions.append(view);
  }
  if (state.previewDocument) {
    const back = historyButton('回到当前草稿', 'eye', () => {
      state.previewDocument = null;
      renderPreview(guide.document);
      renderDetail();
    });
    actions.append(back);
  } else if (!PREVIEW) {
    const publish = historyButton('发布当前草稿', 'send', publishSelected, 'btn btn-small btn-primary');
    publish.id = 'review-publish';
    actions.append(publish);
  } else {
    const note = document.createElement('span');
    note.className = 'status-badge status-draft';
    note.textContent = '静态预览 · 不会发布';
    actions.append(note);
  }
  detail.append(top, meta, actions);

  const historyTitle = document.createElement('h2');
  historyTitle.textContent = '版本记录';
  const history = document.createElement('div');
  history.className = 'history-list';
  for (const kind of ['draft', 'published']) {
    const entries = state.history?.[kind] || [];
    for (const entry of entries) {
      const item = document.createElement('div');
      item.className = 'history-item';
      const text = document.createElement('span');
      const title = document.createElement('strong');
      title.textContent = `${kind === 'draft' ? '草稿' : '发布'} v${entry.version}`;
      const sub = document.createElement('small');
      sub.textContent = `${entry.actor || '—'} · ${formatDate(entry.savedAt)}`;
      text.append(title, sub);
      const preview = historyButton('预览', 'eye', () => {
        state.previewDocument = entry.document;
        renderPreview(entry.document, `${kind === 'draft' ? '草稿' : '发布'} v${entry.version}`);
        renderDetail();
      }, 'btn btn-small btn-ghost');
      const restore = historyButton('恢复', 'undo', () => restoreVersion(kind, entry.version), 'btn btn-small');
      restore.disabled = PREVIEW;
      restore.title = PREVIEW ? '静态预览不可恢复版本' : '恢复为待审核草稿';
      item.append(text, preview, restore);
      history.append(item);
    }
  }
  if (!history.children.length) {
    const empty = document.createElement('div');
    empty.className = 'no-selection';
    empty.textContent = '保存或发布后会出现版本记录。';
    history.append(empty);
  }
  detail.append(historyTitle, history);
}

async function selectGuide(id) {
  if (PREVIEW) {
    const guide = state.guides.find(item => item.id === id);
    if (!guide) return;
    state.selected = guide;
    state.history = previewHistory(guide);
    state.previewDocument = null;
    renderPreview(guide.document);
    renderDetail();
    $$('.review-item').forEach(item => item.classList.toggle('selected', item.dataset.guideId === id));
    return;
  }
  const token = ++state.requestToken;
  try {
    const { guide } = await api.getGuide(id);
    if (token !== state.requestToken) return;
    state.selected = guide;
    state.previewDocument = null;
    const history = await api.guideHistory(id);
    if (token !== state.requestToken) return;
    state.history = history;
    renderPreview(guide.document);
    renderDetail();
    $$('.review-item').forEach(item => item.classList.toggle('selected', item.dataset.guideId === id));
  } catch (error) {
    if (token !== state.requestToken) return;
    toast(errorMessage(error), 'error');
  }
}

async function publishSelected() {
  if (PREVIEW) return toast('静态预览不会发布', 'error');
  const guide = state.selected;
  if (!guide) return;
  const button = $('#review-publish');
  setBusy(button, true, '发布中…');
  try {
    await api.publishGuide(guide.id, guide.version);
    toast('攻略已发布', 'success');
    await selectGuide(guide.id);
    await loadGuides();
  } catch (error) {
    toast(errorMessage(error), 'error');
    if (error instanceof ApiError && error.code === 'write_conflict') await selectGuide(guide.id);
  } finally {
    setBusy(button, false);
  }
}

async function restoreVersion(kind, version) {
  if (PREVIEW) return toast('静态预览不会修改版本', 'error');
  const guide = state.selected;
  if (!guide) return;
  if (!confirm(`把${kind === 'draft' ? '草稿' : '发布'} v${version} 恢复为新的待审核草稿？当前已发布版本不会被改动。`)) return;
  try {
    await api.restoreGuide(guide.id, { kind, version, baseVersion: guide.version });
    toast('已恢复为待审核草稿', 'success');
    await selectGuide(guide.id);
    await loadGuides();
  } catch (error) {
    toast(errorMessage(error), 'error');
    if (error instanceof ApiError && error.code === 'write_conflict') await selectGuide(guide.id);
  }
}

async function loadMembers() {
  const list = $('#member-list');
  list.replaceChildren();
  if (PREVIEW) {
    const row = document.createElement('div');
    row.className = 'member-row';
    const name = document.createElement('strong');
    name.textContent = '预览审核员';
    const id = document.createElement('code');
    id.textContent = 'preview';
    const role = document.createElement('select');
    role.className = 'select';
    for (const [value, label] of [['editor', '编辑'], ['reviewer', '审核员'], ['owner', '站长']]) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      role.append(option);
    }
    role.value = 'reviewer';
    role.disabled = true;
    const save = document.createElement('button');
    save.className = 'btn btn-small';
    save.type = 'button';
    save.textContent = '保存';
    save.disabled = true;
    const remove = document.createElement('button');
    remove.className = 'btn btn-small btn-danger';
    remove.type = 'button';
    remove.textContent = '移除';
    remove.disabled = true;
    row.append(name, id, role, save, remove);
    list.append(row);
    const note = document.createElement('p');
    note.className = 'hint';
    note.style.gridColumn = '1 / -1';
    note.textContent = '静态预览不读取或修改真实成员。';
    list.append(note);
    return;
  }
  try {
    const { admins } = await api.listAdmins();
    for (const admin of admins) {
      const row = document.createElement('div');
      row.className = 'member-row';
      const name = document.createElement('strong');
      name.textContent = admin.displayName;
      const id = document.createElement('code');
      id.textContent = admin.userId;
      const role = document.createElement('select');
      role.className = 'select';
      for (const [value, label] of [['editor', '编辑'], ['reviewer', '审核员'], ['owner', '站长']]) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        role.append(option);
      }
      if (state.session.role !== 'owner' && admin.role === 'owner') optionDisabled(role, 'owner');
      role.value = admin.role;
      role.disabled = state.session.role !== 'owner' && admin.role === 'owner';
      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'btn btn-small';
      save.textContent = '保存';
      save.addEventListener('click', async () => {
        setBusy(save, true, '保存中…');
        try {
          await api.saveAdmin(admin.userId, { displayName: name.textContent, role: role.value });
          toast('成员权限已更新', 'success');
          await loadMembers();
        } catch (error) {
          toast(errorMessage(error), 'error');
          setBusy(save, false);
        }
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn btn-small btn-danger';
      remove.textContent = '移除';
      remove.addEventListener('click', async () => {
        if (!confirm(`移除 ${admin.displayName} 的管理员权限？`)) return;
        setBusy(remove, true, '移除中…');
        try {
          await api.deleteAdmin(admin.userId);
          toast('成员已移除', 'success');
          await loadMembers();
        } catch (error) {
          toast(errorMessage(error), 'error');
          setBusy(remove, false);
        }
      });
      row.append(name, id, role, save, remove);
      list.append(row);
    }
  } catch (error) {
    const empty = document.createElement('div');
    empty.className = 'no-selection';
    empty.textContent = errorMessage(error);
    list.append(empty);
  }
}

function optionDisabled(select, value) {
  const option = [...select.options].find(item => item.value === value);
  if (option) option.disabled = true;
}

async function init() {
  initLocalBanner();
  if (PREVIEW) {
    state.session = { role: 'reviewer', displayName: '静态预览', user: { id: 'preview', name: '静态预览', picture: '' } };
    $('#header-account').textContent = '静态预览';
    $('#review-access').hidden = true;
    $('#review-workspace').hidden = false;
    document.querySelectorAll('a[href="/editor.html?new=starter"]').forEach(link => { link.href = '/editor.html?preview=1'; });
    ['#member-user-id', '#member-name', '#member-role', '#member-add'].forEach(selector => { $(selector).disabled = true; });
    await loadGuides();
    await loadMembers();
    if (state.guides[0]) await selectGuide(state.guides[0].id);
    return;
  }
  try {
    const session = await api.session();
    state.session = session;
    if (!session.user) {
      $('#header-account').textContent = '';
      showAccess('审核登录', '审核和发布需要先使用账号、密码和邀请码登录。', '前往登录');
      return;
    }
    $('#header-account').textContent = `${session.displayName} · ${roleLabels[session.role] || '成员'}`;
    if (!['reviewer', 'owner'].includes(session.role)) {
      showAccess('没有审核权限', '只有审核员或站长可以预览、恢复版本和发布攻略。', '切换账号');
      return;
    }
    $('#review-access').hidden = true;
    $('#review-workspace').hidden = false;
    if (session.role !== 'owner') {
      const ownerOption = [...$('#member-role').options].find(option => option.value === 'owner');
      if (ownerOption) ownerOption.disabled = true;
    }
    await Promise.all([loadGuides(), loadMembers()]);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) showAccess('审核登录', '审核和发布需要先使用账号、密码和邀请码登录。', '前往登录');
    else showAccess('审核台暂时无法使用', errorMessage(error), '返回攻略库', '/');
  }
}

$$('[data-review-tab]').forEach(button => button.addEventListener('click', () => {
  $$('[data-review-tab]').forEach(item => {
    item.classList.toggle('btn-primary', item === button);
    item.classList.toggle('active', item === button);
  });
  $('#review-pane').hidden = button.dataset.reviewTab !== 'review';
  $('#members-pane').hidden = button.dataset.reviewTab !== 'members';
  if (button.dataset.reviewTab === 'review' && state.selected) renderPreview(state.previewDocument || state.selected.document, state.previewDocument ? '历史预览' : '当前草稿');
}));

$('#member-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (PREVIEW) return toast('静态预览不会修改真实成员', 'error');
  const userId = $('#member-user-id').value.trim().toLowerCase();
  const displayName = $('#member-name').value.trim();
  const role = $('#member-role').value;
  if (!userId || !displayName) return;
  const button = $('#member-add');
  setBusy(button, true, '保存中…');
  try {
    await api.saveAdmin(userId, { displayName, role });
    $('#member-user-id').value = '';
    $('#member-name').value = '';
    toast('成员已添加或更新', 'success');
    await loadMembers();
  } catch (error) {
    toast(errorMessage(error), 'error');
  } finally {
    setBusy(button, false);
  }
});

window.addEventListener('resize', () => {
  if (state.selected && !$('#review-pane').hidden) renderPreview(state.previewDocument || state.selected.document, state.previewDocument ? '历史预览' : '当前草稿');
});

init().catch(error => {
  console.error(error);
  showAccess('审核台加载失败', '页面脚本没有正常启动，请强制刷新。', '刷新页面', location.href);
});
