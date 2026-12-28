// h('button.main', { onclick }, 'Text') builds an element. Text is always inserted as text, never as HTML.
export function h(sel, props, ...kids) {
  if (props == null || typeof props !== 'object' || props instanceof Node || Array.isArray(props)) { kids.unshift(props); props = {}; }
  const [tag, ...cls] = sel.split('.');
  const e = document.createElement(tag || 'div');
  if (cls.length) e.className = cls.join(' ');
  apply(e, props);
  add(e, kids);
  return e;
}
export function s(tag, props = {}, ...kids) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(props)) if (v != null) e.setAttribute(k, v);
  add(e, kids);
  return e;
}
function apply(e, props) {
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k in e && k !== 'list' && k !== 'style') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
}
function add(e, kids) {
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) e.append(k);
}
export const show = (el, ...kids) => { el.replaceChildren(); add(el, kids); };
export const fmt = (x, unit = '') => {
  if (x == null) return '';
  const t = Math.abs(x).toLocaleString('en-US', { maximumFractionDigits: 2 });
  return (x < 0 ? '-' : '') + (unit === '%' ? t + '%' : unit + t);
};
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const pct = (k, n) => n ? Math.round(100 * k / n) + '%' : '0%';
