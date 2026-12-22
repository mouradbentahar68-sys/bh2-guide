export const $ = id => document.getElementById(id);
export const surface = $('controls');

export function place(el, [x, y, w, h]) {
  Object.assign(el.style, {
    left: x / 26.22 + '%', top: y / 12.06 + '%',
    width: w / 26.22 + '%', height: h / 12.06 + '%',
  });
  return el;
}

export function button(parent, label, action, className = '') {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = className;
  el.setAttribute('aria-label', label);
  el.title = label;
  el.addEventListener('click', action);
  parent.append(el);
  return el;
}

export function hot(label, rect, action, cls = '', parent = surface) {
  return place(button(parent, label, action, 'hot ' + cls), rect);
}

let timer;
export function tell(text, duration = 1850) {
  clearTimeout(timer);
  $('toast').textContent = text;
  $('toast').classList.toggle('visible', Boolean(text));
  if (text) timer = setTimeout(() => tell(''), duration);
}

export function overlay(name) {
  const layer = document.createElement('div');
  layer.className = 'overlay';
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('aria-label', name);
  surface.append(layer);
  return layer;
}

export function confirmAction(title, body, accept, cancel, ok = '确定') {
  const pop = overlay(title);
  pop.innerHTML = '<section class="dialog"><strong></strong><p></p><footer></footer></section>';
  pop.querySelector('strong').textContent = title;
  pop.querySelector('p').textContent = body;
  for (const [label, fn] of [[ok, accept], ['返回', cancel]]) {
    button(pop.querySelector('footer'), label, () => { pop.remove(); fn?.(); }, 'blue').textContent = label;
  }
  pop.querySelector('button').focus({preventScroll:true});
  return pop;
}
