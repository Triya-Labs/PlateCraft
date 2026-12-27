/**
 * Update an element to match new HTML while keeping the nodes that are already
 * there. A form can then be redrawn while someone tabs to the next box or is
 * half way through clicking a button.
 *
 * @module ui/morph
 */

/** @param {Element} el @param {string} html */
export function morph(el, html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  children(el, t.content);
}

function children(to, from) {
  const next = [...from.childNodes];
  next.forEach((n, i) => {
    const cur = to.childNodes[i];
    if (!cur) to.append(n);
    else if (cur.nodeType !== n.nodeType || cur.nodeName !== n.nodeName || key(cur) !== key(n)) cur.replaceWith(n);
    else if (n.nodeType !== Node.ELEMENT_NODE) { if (cur.nodeValue !== n.nodeValue) cur.nodeValue = n.nodeValue; } else same(cur, n);
  });
  while (to.childNodes.length > next.length) to.lastChild.remove();
}

const key = (n) => (n.dataset ? `${n.dataset.key || ''}|${n.dataset.rate || ''}|${n.dataset.act || ''}|${n.dataset.sec || ''}` : '');

function same(cur, n) {
  for (const a of [...cur.attributes]) if (!n.hasAttribute(a.name) && !(cur.nodeName === 'DETAILS' && a.name === 'open')) cur.removeAttribute(a.name);
  for (const a of n.attributes) if (cur.getAttribute(a.name) !== a.value) cur.setAttribute(a.name, a.value);
  children(cur, n);
  if (cur.nodeName === 'INPUT') {
    if (cur.type === 'checkbox') cur.checked = n.checked;
    else if (cur !== document.activeElement && cur.value !== n.value) cur.value = n.value;
  } else if (cur.nodeName === 'SELECT' && cur.value !== n.value) cur.value = n.value;
}
