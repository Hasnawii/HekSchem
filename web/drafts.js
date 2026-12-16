import { html } from './dom.js';
import { readFigure } from './model.js';

const prefix = 'schemhek.draft.';

export function bindDrafts({ restore, current }) {
  const button = document.querySelector('#drafts');
  const dialog = document.querySelector('#draft-dialog');
  const toggle = document.querySelector('#autosave');
  const status = document.querySelector('#draft-status');
  const list = document.querySelector('#draft-list');
  let active = null;
  let pending = null;
  let failed = false;
  let timer;

  function unavailable() {
    clearTimeout(timer);
    pending = null;
    failed = true;
    toggle.checked = false;
    button.textContent = 'Draft error';
    status.textContent = 'Could not access draft storage. Use Save to download your project.';
  }

  function otherKeys() {
    return Object.keys(localStorage).filter(key => key.startsWith(prefix) && key !== active?.key);
  }

  function updateButton() {
    if (failed) return;
    const count = otherKeys().length;
    const title = toggle.checked ? 'Autosave on' : 'Drafts';
    button.textContent = count ? `${title} (${count})` : title;
  }

  function clear() {
    clearTimeout(timer);
    pending = null;
    if (!active) return;
    const { key, raw } = active;
    active = null;
    try {
      if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
      updateButton();
    } catch {
      unavailable();
    }
  }

  function flush() {
    if (!pending) return;
    const { name, source } = pending;
    pending = null;
    try {
      // If another tab edited a restored draft, keep both versions.
      const key = active && localStorage.getItem(active.key) === active.raw
        ? active.key : prefix + crypto.randomUUID();
      const raw = JSON.stringify({ name, time: Date.now(), source });
      localStorage.setItem(key, raw);
      active = { key, raw, source };
      updateButton();
    } catch {
      unavailable();
    }
  }

  function update({ name, source }) {
    if (!source) return clear();
    if (!toggle.checked) return;
    if (pending?.source === source) return;
    clearTimeout(timer);
    pending = null;
    if (source === active?.source) return;
    pending = { name, source };
    timer = setTimeout(flush, 500);
  }

  function draftRow(key) {
    const raw = localStorage.getItem(key);
    let draft;
    try { draft = JSON.parse(raw); } catch { /* A damaged draft can still be deleted. */ }
    const valid = typeof draft?.name === 'string' && typeof draft.source === 'string' && Number.isFinite(draft.time);
    const row = html('li');
    const title = html('span', valid ? draft.name || 'Untitled schematic' : 'Unreadable draft');
    if (valid) title.append(html('time', new Date(draft.time).toLocaleString()));
    const open = html('button', 'Restore', 'button');
    const remove = html('button', 'Delete', 'button');
    open.type = remove.type = 'button';
    open.disabled = !valid;
    open.addEventListener('click', () => {
      let figure;
      try { figure = readFigure(draft.source); } catch {
        status.textContent = 'This draft could not be opened.';
        return;
      }
      if (!restore(figure, draft.name)) return;
      clearTimeout(timer);
      pending = null;
      failed = false;
      toggle.checked = true;
      active = { key, raw, source: JSON.stringify(figure) };
      dialog.close();
      refresh();
    });
    remove.addEventListener('click', () => {
      if (!window.confirm('Delete this local draft?')) return;
      try {
        if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
        refresh();
      } catch {
        unavailable();
      }
    });
    row.append(title, open, remove);
    return row;
  }

  function refresh() {
    try {
      updateButton();
      if (!dialog.open) return;
      const keys = otherKeys();
      if (!failed) {
        status.textContent = active ? 'Current draft saved in this browser.' : keys.length ? 'Available drafts' : 'No drafts yet.';
      }
      list.replaceChildren(...keys.map(draftRow));
    } catch {
      unavailable();
    }
  }

  button.addEventListener('click', () => {
    dialog.showModal();
    flush();
    refresh();
  });
  toggle.addEventListener('change', () => {
    failed = false;
    if (toggle.checked) {
      update(current());
      flush();
      if (!toggle.checked) return;
    } else clear();
    refresh();
  });
  window.addEventListener('storage', event => {
    if (!event.key || event.key.startsWith(prefix)) refresh();
  });
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flush();
  });
  // Browsers with storage disabled can still open and edit projects normally.
  try { updateButton(); } catch { /* Report storage errors when the dialog is opened. */ }
  return { update, clear };
}
