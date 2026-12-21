import { api, loginUrl } from './api.js';
import { renderPreview } from './render.js';
import { createDemoDocument } from './document.js?v=2';
import { initLocalBanner, formatDate, errorMessage, toast } from './ui.js';

const roleLabels = { editor: '编辑', reviewer: '审核员', owner: '站长' };
const PREVIEW = new URLSearchParams(location.search).get('preview') === '1';
const grid = document.querySelector('#guide-grid');
const account = document.querySelector('#header-account');
const primary = document.querySelector('#header-primary');

async function updateAccount() {
  if (PREVIEW) {
    account.textContent = '静态预览';
    primary.textContent = '试用编辑台';
    primary.href = '/editor.html?preview=1';
    document.querySelectorAll('a[href="/editor.html?new=starter"]').forEach(link => { link.href = '/editor.html?preview=1'; });
    document.querySelectorAll('a[href="/review.html"]').forEach(link => { link.href = '/review.html?preview=1'; });
    return { role: 'owner', displayName: '静态预览', preview: true };
  }
  try {
    const session = await api.session();
    if (!session?.user) {
      account.textContent = '';
      primary.textContent = '管理员登录';
      primary.href = loginUrl();
      const reviewNav = document.querySelector('.site-nav a[href="/review.html"]');
      if (reviewNav) reviewNav.hidden = true;
      return null;
    }
    account.replaceChildren();
    const dot = document.createElement('span');
    dot.className = 'account-dot';
    account.append(dot, document.createTextNode(`${session.displayName} · ${roleLabels[session.role] || '成员'}`));
    const reviewNav = document.querySelector('.site-nav a[href="/review.html"]');
    if (reviewNav) reviewNav.hidden = false;
    primary.textContent = '新建攻略';
    primary.href = '/editor.html?new=starter';
    return session;
  } catch {
    account.textContent = '';
    primary.textContent = '管理员登录';
    primary.href = loginUrl();
    const reviewNav = document.querySelector('.site-nav a[href="/review.html"]');
    if (reviewNav) reviewNav.hidden = true;
    return null;
  }
}

function card(guide, session) {
  const article = document.createElement('article');
  article.className = 'guide-card';
  const preview = document.createElement('div');
  preview.className = 'guide-card-preview';
  const isSheet = Boolean(guide.document?.sheet);
  if (isSheet) {
    const thumb = document.createElement('div');
    thumb.className = 'sheet-thumb';
    thumb.innerHTML = '<span>配装表</span><small>社团配装表 · 竖版</small>';
    preview.append(thumb);
  } else {
    preview.append(renderPreview(guide.document, window.innerWidth < 480 ? Math.max(220, window.innerWidth - 96) : 320));
  }
  const body = document.createElement('div');
  body.className = 'guide-card-body';
  const titleRow = document.createElement('div');
  titleRow.className = 'guide-card-title';
  const heading = document.createElement('h2');
  heading.textContent = guide.title;
  const published = (guide.status || 'published') === 'published';
  const badge = document.createElement('span');
  badge.className = `status-badge ${published ? 'status-published' : 'status-draft'}`;
  badge.textContent = published ? '已发布' : '草稿';
  titleRow.append(heading, badge);
  const description = document.createElement('p');
  description.textContent = guide.description || '这份攻略还没有填写简介。';
  const footer = document.createElement('div');
  footer.className = 'guide-card-footer';
  const date = document.createElement('span');
  date.textContent = `v${guide.version} · ${formatDate(guide.publishedAt)}`;
  const links = document.createElement('div');
  links.className = 'guide-card-links';
  const open = document.createElement('a');
  open.href = isSheet
    ? `/sheet.html?id=${encodeURIComponent(guide.id)}`
    : published
      ? `/guide.html?${session?.preview ? 'preview=1&' : ''}slug=${encodeURIComponent(guide.slug)}`
      : `/guide.html?${session?.preview ? 'preview=1&' : ''}draft=${encodeURIComponent(guide.id)}`;
  open.textContent = isSheet ? '查看配装表' : published ? '查看攻略' : '查看草稿';
  links.append(open);
  if (session?.role && !isSheet) {
    const edit = document.createElement('a');
    edit.className = 'desktop-only';
    edit.href = `/editor.html?${session?.preview ? 'preview=1&' : ''}id=${encodeURIComponent(guide.id)}`;
    edit.textContent = '桌面编辑';
    links.append(edit);
  }
  footer.append(date, links);
  body.append(titleRow, description, footer);
  article.append(preview, body);
  return article;
}

async function loadGuides(session) {
  if (PREVIEW) {
    const guide = {
      id: 'preview',
      slug: 'sample-guide',
      title: '示例攻略（非正式内容）',
      description: '用于体验排版、预览和 PNG 导出的静态示例，不是正式配装攻略。',
      version: 1,
      publishedAt: '2026-03-05T00:00:00Z',
      document: createDemoDocument(),
    };
    grid.replaceChildren(card(guide, session));
    return;
  }
  grid.replaceChildren();
  const loading = document.createElement('div');
  loading.className = 'loading-state';
  loading.style.gridColumn = '1 / -1';
  loading.innerHTML = '<span class="spinner"></span>正在读取已发布攻略…';
  grid.append(loading);
  try {
    const { guides } = await api.listPublished();
    grid.replaceChildren();
    if (!guides.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.style.gridColumn = '1 / -1';
      empty.innerHTML = '<h2>还没有已发布攻略</h2>';
      grid.append(empty);
      return;
    }
    grid.append(...guides.map(guide => card(guide, session)));
  } catch (error) {
    grid.replaceChildren();
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.style.gridColumn = '1 / -1';
    const heading = document.createElement('h2');
    heading.textContent = '攻略库暂时无法读取';
    const message = document.createElement('p');
    message.textContent = errorMessage(error);
    const retry = document.createElement('button');
    retry.className = 'btn';
    retry.type = 'button';
    retry.textContent = '重试';
    retry.addEventListener('click', () => loadGuides(session));
    empty.append(heading, message, retry);
    grid.append(empty);
  }
}

async function init() {
  initLocalBanner();
  const session = await updateAccount();
  await loadGuides(session);
}

init().catch(error => toast(errorMessage(error), 'error'));
