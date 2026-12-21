const toastRoot = () => {
  let root = document.querySelector('#toast-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'toast-root';
    root.className = 'toast-root';
    root.setAttribute('aria-live', 'polite');
    document.body.append(root);
  }
  return root;
};

export function toast(message, type = 'info', timeout = 3200) {
  const item = document.createElement('div');
  item.className = `toast toast-${type}`;
  item.textContent = message;
  toastRoot().append(item);
  setTimeout(() => item.remove(), timeout);
}

export function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(date);
}

export function formatBytes(value) {
  if (!Number.isFinite(value)) return '—';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

export function errorMessage(error) {
  const messages = {
    login_required: '请先登录。',
    invalid_credentials: '用户名、密码或邀请码不正确。',
    username_taken: '这个用户名已经被注册，请换一个。',
    service_not_configured: '站点服务还没有配置完成，请联系站长。',
    admin_required: '当前账号没有编辑权限。',
    reviewer_required: '只有审核员或站长可以执行这个操作。',
    owner_required: '只有站长可以执行这个操作。',
    write_conflict: '这份草稿刚被其他人更新过。请先读取最新版本，再决定是否覆盖。',
    slug_conflict: '这个攻略地址已经被使用，请换一个。',
    idempotency_conflict: '这次请求和上一次内容不同，请重新读取后再试。',
    invalid_document: '画布内容格式不正确，请检查后重试。',
    invalid_slug: '攻略地址只能使用小写字母、数字和连字符，长度 3–64。',
    invalid_input: '提交内容不完整或格式不正确。',
    invalid_upload: '图片格式或大小不符合要求，请使用 8 MB 以内的 PNG、JPG 或 WebP。',
    upload_pending: '图片还没有上传完成，请重试上传或检查结果。',
    storage_unavailable: '文件服务暂时不可用，请稍后再试。',
    database_error: '数据服务暂时不可用，请稍后再试。',
    not_found: '没有找到这份攻略或图片。',
    already_initialized: '管理台已经初始化，请联系站长添加权限。',
    admin_conflict: '成员状态刚刚被更新，请刷新后重试。',
    last_owner: '站点至少需要保留一位站长。',
    cannot_remove_self: '不能移除当前登录的账号。',
    version_not_found: '这个历史版本已经不存在。',
    payload_too_large: '内容太大，请减少图层或文字后再保存。',
    document_too_large: '画布内容超过 1.5 MB，请精简后重试。',
    request_failed: '操作失败，请稍后重试。',
    internal_error: '服务暂时不可用，请稍后重试。',
  };
  return messages[error?.code] || error?.message || '操作失败，请稍后重试。';
}

export function setBusy(button, busy, busyText = '处理中…') {
  if (!button) return;
  if (busy) {
    button.dataset.originalText = button.textContent;
    button.disabled = true;
    button.textContent = busyText;
  } else {
    button.disabled = false;
    if (button.dataset.originalText !== undefined) button.textContent = button.dataset.originalText;
  }
}

const icons = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  undo: '<path d="m9 7-5 5 5 5"/><path d="M20 17a7 7 0 0 0-7-7H4"/>',
  redo: '<path d="m15 7 5 5-5 5"/><path d="M4 17a7 7 0 0 1 7-7h9"/>',
  cursor: '<path d="m5 3 14 9-7 1-3 7z"/>',
  text: '<path d="M5 6h14M12 6v13M8 19h8"/>',
  rect: '<rect x="4" y="5" width="16" height="14" rx="2"/>',
  line: '<path d="M5 19 19 5"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m4 18 5-5 4 4 3-3 5 5"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1l2-1.5-2-3.4-2.4 1A7 7 0 0 0 15 6l-.3-2.5h-4L10.4 6a7 7 0 0 0-1.5 1.1l-2.4-1-2 3.4 2 1.5a7 7 0 0 0 0 2l-2 1.5 2 3.4 2.4-1A7 7 0 0 0 10.4 18l.3 2.5h4L15 18a7 7 0 0 0 1.5-1.1l2.4 1 2-3.4-2-1.5a7 7 0 0 0 .1-1Z"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 20h16"/>',
  send: '<path d="m4 4 17 8-17 8 3-8z"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  grid: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M10 4v16"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 20h16"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 13v6H4V5h6"/>',
};

export function uiIcon(name, size = 18) {
  return `<svg class="ui-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.rect}</svg>`;
}

export async function initLocalBanner() {
  if (new URLSearchParams(location.search).get('preview') === '1') {
    document.body.classList.add('preview-mode');
    const banner = document.createElement('div');
    banner.className = 'local-banner preview-banner';
    const label = document.createElement('span');
    label.textContent = '静态预览 · 示例数据，不会保存或发布';
    const exit = document.createElement('a');
    const url = new URL(location.href);
    url.searchParams.delete('preview');
    exit.href = `${url.pathname}${url.search}${url.hash}`;
    exit.textContent = '退出预览';
    banner.append(label, exit);
    document.body.append(banner);
    return;
  }
  try {
    const response = await fetch('/__local/config', { credentials: 'same-origin' });
    if (!response.ok) return;
    const config = await response.json();
    if (!config.local) return;
    document.body.classList.add('local-mode');
    // 本地模式没有审核/发布流程，隐藏入口，避免误点。
    document.querySelectorAll('a[href="/review.html"], a[href*="review.html"]').forEach(link => {
      link.hidden = true;
      link.style.display = 'none';
    });
    const banner = document.createElement('div');
    banner.className = 'local-banner';
    const label = document.createElement('span');
    label.textContent = '本地模式 · 数据保存到文件';
    const detail = document.createElement('span');
    detail.textContent = config.dbFile ? `数据文件 ${config.dbFile}` : '无需登录';
    banner.append(label, detail);
    document.body.append(banner);
  } catch {
    return;
  }
}
