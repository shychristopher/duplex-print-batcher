import { applyInkMode, inkModes, parsePageList } from './page-options.js';

const defaults = { skip: false, mode: 'original' };

export function createPageEditor(send, onChange, onApply) {
  const get = id => document.getElementById(id);
  const list = get('page-list');
  const bulkAction = get('bulk-action');
  const bulkScope = get('bulk-scope');
  const bulkPages = get('bulk-pages');
  const bulkButton = get('bulk-apply');
  const jumpInput = get('jump-page');
  const rows = [];
  const edits = new Map();
  const visible = new Set();
  const requested = new Set();
  let generation = 0;
  let timer;
  let busy = false;

  for (const [value, label] of Object.entries(inkModes)) bulkAction.add(new Option(label, value));

  function updateScope() {
    const range = bulkScope.value === 'range';
    get('bulk-range').hidden = !range;
    bulkButton.textContent = range ? 'Apply to page range' : 'Apply to all pages';
  }

  bulkScope.addEventListener('change', updateScope);

  function paint(index) {
    const frame = rows[index].frame;
    const original = rows[index].original;
    if (!original) return;
    const mode = edits.get(index)?.mode ?? defaults.mode;
    if (mode === 'original') {
      frame.replaceChildren(original);
      return;
    }
    const { width, height } = original;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.setAttribute('aria-hidden', 'true');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(original, 0, 0);
    const pixels = context.getImageData(0, 0, width, height);
    applyInkMode(pixels.data, mode, width, height);
    context.putImageData(pixels, 0, 0);
    frame.replaceChildren(canvas);
  }

  function refreshCount() {
    const skipped = [...edits.values()].filter(edit => edit.skip).length;
    get('page-count').textContent = (rows.length - skipped) + ' of ' + rows.length + ' included';
  }

  function update(index, change) {
    const edit = { ...(edits.get(index) ?? defaults), ...change };
    if (edit.skip || edit.mode !== 'original') edits.set(index, edit);
    else edits.delete(index);
    const row = rows[index];
    row.checkbox.checked = !edit.skip;
    row.mode.value = edit.mode;
    row.element.classList.toggle('excluded', edit.skip);
    row.badge.hidden = !edit.skip;
    if (change.mode !== undefined) paint(index);
  }

  function notify() {
    refreshCount();
    onChange();
  }

  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const index = Number(entry.target.dataset.index);
      const row = rows[index];
      if (row?.frame !== entry.target) continue;
      if (entry.isIntersecting) {
        visible.add(index);
      } else {
        visible.delete(index);
        row.original = null;
        row.frame.replaceChildren();
      }
    }
    if (timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      const indices = [...visible].filter(index => !rows[index].original && !requested.has(index));
      if (!indices.length) return;
      for (const index of indices) requested.add(index);
      send({ type: 'editor-pages', generation, indices });
    }, 70);
  }, { root: list, rootMargin: '360px 0px' });

  function reset(count) {
    generation++;
    clearTimeout(timer);
    timer = undefined;
    visible.clear();
    requested.clear();
    observer.disconnect();
    rows.length = 0;
    edits.clear();
    jumpInput.max = count;
    jumpInput.value = '';
    bulkPages.value = '';
    bulkScope.value = 'all';
    bulkAction.value = 'mono';
    updateScope();
    get('bulk-status').hidden = true;

    const fragment = document.createDocumentFragment();
    for (let index = 0; index < count; index++) {
      const page = index + 1;
      const element = document.createElement('section');
      element.className = 'document-page';
      const toolbar = document.createElement('div');
      toolbar.className = 'page-toolbar';
      const title = document.createElement('h4');
      title.textContent = 'Page ' + page;
      title.tabIndex = -1;
      const badge = document.createElement('span');
      badge.className = 'page-skipped';
      badge.textContent = 'Skipped';
      badge.hidden = true;
      const controls = document.createElement('div');
      controls.className = 'page-controls';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = true;
      checkbox.setAttribute('aria-label', 'Include page ' + page);
      checkbox.addEventListener('change', () => {
        update(index, { skip: !checkbox.checked });
        notify();
      });
      const inclusion = document.createElement('label');
      inclusion.className = 'page-inclusion';
      inclusion.append(checkbox, 'Include');
      const mode = document.createElement('select');
      mode.setAttribute('aria-label', 'Color treatment for page ' + page);
      mode.append(...Object.entries(inkModes).map(([value, label]) => new Option(label, value)));
      mode.addEventListener('change', () => {
        update(index, { mode: mode.value });
        notify();
      });
      const frame = document.createElement('div');
      frame.className = 'page-paper';
      frame.dataset.index = index;
      controls.append(inclusion, mode);
      toolbar.append(title, badge, controls);
      element.append(toolbar, frame);
      rows.push({ element, title, checkbox, mode, badge, frame, original: null });
      fragment.append(element);
      observer.observe(frame);
    }
    list.replaceChildren(fragment);
    list.scrollTop = 0;
    refreshCount();
  }

  async function receive(data) {
    if (data.generation !== generation) return;
    try {
      if (data.error) throw new Error(data.error);
      const { renderPreviews } = await import('./preview.js');
      const canvases = await renderPreviews(data.bytes);
      if (data.generation !== generation) return;
      data.indices.forEach((index, position) => {
        if (!visible.has(index)) return;
        const row = rows[index];
        row.original = canvases[position];
        row.frame.style.setProperty('--page-ratio', row.original.width + ' / ' + row.original.height);
        paint(index);
      });
    } catch {
      if (data.generation !== generation) return;
      for (const index of data.indices) {
        if (visible.has(index)) rows[index].frame.textContent = 'Page preview unavailable.';
      }
    } finally {
      if (data.generation === generation) for (const index of data.indices) requested.delete(index);
    }
  }

  get('page-jump').addEventListener('submit', event => {
    event.preventDefault();
    const row = rows[jumpInput.valueAsNumber - 1];
    if (!row) return;
    const offset = row.element.getBoundingClientRect().top - list.getBoundingClientRect().top;
    list.scrollTop += offset - list.clientTop - 8;
    row.title.focus({ preventScroll: true });
  });

  bulkButton.addEventListener('click', () => {
    const action = bulkAction.value;
    const feedback = get('bulk-status');
    feedback.hidden = true;
    try {
      if (bulkScope.value === 'range' && !bulkPages.value.trim()) throw new Error('Enter a page number or range.');
      const indices = bulkScope.value === 'all' ? rows.map((_, index) => index) : parsePageList(bulkPages.value, rows.length);
      const change = action === 'skip' || action === 'include' ? { skip: action === 'skip' } : { mode: action };
      for (const index of indices) update(index, change);
      notify();
      onApply();
    } catch (error) {
      feedback.hidden = false;
      feedback.textContent = error.message;
      feedback.classList.add('error');
    }
  });

  return {
    reset,
    receive,
    snapshot() { return [...edits].sort(([a], [b]) => a - b); },
    setBusy(value) {
      if (value === busy) return;
      busy = value;
      for (const row of rows) {
        row.checkbox.disabled = busy;
        row.mode.disabled = busy;
      }
      for (const control of [bulkButton, bulkAction, bulkScope, bulkPages]) control.disabled = busy;
    },
  };
}
