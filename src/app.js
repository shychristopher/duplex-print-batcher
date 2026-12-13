import './style.css';
import arrowUpRight from 'lucide/icons/arrow-up-right.svg?raw';
import circleHelp from 'lucide/icons/circle-help.svg?raw';
import downloadIcon from 'lucide/icons/download.svg?raw';
import arrowLeft from 'lucide/icons/arrow-left.svg?raw';
import arrowRight from 'lucide/icons/arrow-right.svg?raw';
import circleCheck from 'lucide/icons/circle-check.svg?raw';
import info from 'lucide/icons/info.svg?raw';
import layers from 'lucide/icons/layers.svg?raw';
import lockKeyhole from 'lucide/icons/lock-keyhole.svg?raw';
import minusIcon from 'lucide/icons/minus.svg?raw';
import plusIcon from 'lucide/icons/plus.svg?raw';
import upload from 'lucide/icons/upload.svg?raw';
import x from 'lucide/icons/x.svg?raw';
import { listPasses, planBatches, recommendedSheets } from './plan.js';
import { inkModes } from './page-options.js';
import { createPageEditor } from './page-editor.js';

const icons = {
  'arrow-up-right': arrowUpRight, 'circle-help': circleHelp, download: downloadIcon,
  'arrow-left': arrowLeft, 'arrow-right': arrowRight, 'circle-check': circleCheck,
  info, layers, 'lock-keyhole': lockKeyhole, minus: minusIcon, plus: plusIcon, upload, x,
};

for (const element of document.querySelectorAll('[data-icon]')) {
  element.innerHTML = icons[element.dataset.icon];
  if (element.tagName !== 'BUTTON') element.setAttribute('aria-hidden', 'true');
}

const get = id => document.getElementById(id);
const fileInput = get('file-input');
const dropZone = get('drop-zone');
const fileNotice = get('file-notice');
const outputStatus = get('output-status');
const sheetsInput = get('sheets');
const automaticSheets = get('automatic-sheets');
const minus = get('minus');
const plus = get('plus');
const sample = get('sample');
const download = get('download');
const list = get('batches');
const summary = get('summary');
const orderInputs = [...document.querySelectorAll('[name="order"]')];
const stages = ['document-stage', 'setup-stage', 'download-stage'].map(get);
const steps = [...document.querySelectorAll('.progress li')];
const previewBatch = get('preview-batch');
const previewPosition = get('preview-position');
const passPreview = get('pass-preview');
const pageStatus = get('page-status');
const previewStatus = get('preview-status');
const thumbnails = ['odd-thumbnail', 'even-thumbnail'].map(get);
const captions = ['odd-caption', 'even-caption'].map(get);
const numberFormat = new Intl.NumberFormat();

let worker;
let current;
let operation;
let stage = 0;
let batches = [];
let useAutomaticSheets = true;
const completedBatches = new Set();
let displayedBatchKeys = [];
let previewId = 0;
let previewKey;
let previewTimer;
let pageEditTimer;
const previewNote = 'Pages shown in print order';
let pageOptions = { skipped: [], ink: new Map(), draft: '[]' };
const editor = createPageEditor(request => worker?.postMessage(request), schedulePageEdits, applyPageOptions);

function schedulePageEdits() {
  clearTimeout(pageEditTimer);
  const changed = pageDraft() !== pageOptions.draft;
  if (!operation && stage === 1) {
    message(pageStatus, changed ? 'Updating page edits…' : 'Page edits are up to date.');
    if (changed) pageEditTimer = setTimeout(applyPageOptions, 300);
  }
  updateControls();
}

function pageDraft() {
  return JSON.stringify(editor.snapshot());
}

function applyPageOptions() {
  clearTimeout(pageEditTimer);
  if (operation || stage !== 1 || pageDraft() === pageOptions.draft) return;
  const edits = editor.snapshot();
  const skipped = edits.filter(([, edit]) => edit.skip).map(([index]) => index);
  if (skipped.length === current.count) {
    message(pageStatus, 'Keep at least one printable page.', true);
    return;
  }
  const ink = new Map(edits.filter(([, edit]) => !edit.skip && edit.mode !== 'original')
    .map(([index, edit]) => [index, edit.mode]));
  const next = { skipped, ink, draft: pageDraft() };
  const indices = [...ink.keys()].filter(index => pageOptions.ink.get(index) !== ink.get(index));
  const kept = [...ink.keys()].filter(index => pageOptions.ink.get(index) === ink.get(index));
  if (indices.length) run({ type: 'ink-source', next, indices, kept, offset: 0 });
  else if (kept.length !== pageOptions.ink.size) run({ type: 'apply-ink', next, kept });
  else commitPageOptions(next);
}

function showStage(index) {
  stage = index;
  for (const [position, section] of stages.entries()) {
    section.hidden = position !== stage;
    steps[position].classList.toggle('complete', position < stage);
    if (position === stage) steps[position].setAttribute('aria-current', 'step');
    else steps[position].removeAttribute('aria-current');
  }
  renderPlan();
  if (stage === 1 && pageDraft() !== pageOptions.draft) schedulePageEdits();
  stages[stage].querySelector('h2').focus();
}

function settings() {
  return { sheets: sheetsInput.valueAsNumber, reverse: orderInputs[1].checked, skipped: pageOptions.skipped };
}

function message(element, content, error = false) {
  element.textContent = content;
  element.hidden = !content;
  element.classList.toggle('error', error);
}

function updateBatchProgress() {
  const done = displayedBatchKeys.filter(key => completedBatches.has(key)).length;
  summary.textContent = numberFormat.format(done) + ' of ' + numberFormat.format(displayedBatchKeys.length) + ' batches done';
}

function renderBatch(pass, index, key) {
  const row = document.createElement('div');
  row.className = 'batch';
  const details = document.createElement('div');
  const title = document.createElement('strong');
  const label = 'Batch ' + (index + 1);
  title.textContent = label + ' · ' + (pass.side === 'odd' ? 'Odd' : 'Even');
  const range = document.createElement('small');
  const first = pass.pages.find(page => page !== null);
  const last = pass.pages.findLast(page => page !== null);
  const blank = pass.pages.includes(null);
  range.textContent = first === undefined ? 'Blank back'
    : (first === last ? 'Page ' + (first + 1) : 'Pages ' + (first + 1) + ' → ' + (last + 1))
      + (blank ? ' + blank back' : '');
  details.append(title, range);

  const actions = document.createElement('div');
  actions.className = 'batch-actions';
  const done = document.createElement('label');
  done.className = 'batch-done';
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = completedBatches.has(key);
  checkbox.setAttribute('aria-label', 'Mark ' + label.toLowerCase() + ' done');
  row.classList.toggle('done', checkbox.checked);
  checkbox.addEventListener('change', () => {
    if (checkbox.checked) completedBatches.add(key);
    else completedBatches.delete(key);
    row.classList.toggle('done', checkbox.checked);
    updateBatchProgress();
  });
  done.append(checkbox, 'Done');
  actions.append(done);
  for (const action of ['Print', 'Download']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = action;
    button.setAttribute('aria-label', action + ' ' + label.toLowerCase() + ' ' + pass.side + ' pages');
    button.addEventListener('click', () => {
      const request = { type: 'pass', index, ...settings() };
      if (action === 'Download') run(request);
      else {
        const printWindow = window.open('', '_blank');
        if (!printWindow) {
          message(outputStatus, 'Allow pop-ups for this site to print directly, or download the PDF.', true);
          return;
        }
        printWindow.document.title = 'Print ' + label;
        printWindow.document.body.textContent = 'Preparing ' + label.toLowerCase() + ' for printing…';
        run(request, printWindow);
      }
    });
    actions.append(button);
  }
  row.append(details, actions);
  return row;
}

function syncAutomaticSheets() {
  if (current && useAutomaticSheets) {
    sheetsInput.value = recommendedSheets(current.count - pageOptions.skipped.length);
  }
}

function setManualSheets() {
  useAutomaticSheets = false;
  renderPlan();
}

function validSheets() {
  const value = sheetsInput.valueAsNumber;
  return Number.isInteger(value) && value >= Number(sheetsInput.min) && value <= Number(sheetsInput.max);
}

function updateControls() {
  const busy = Boolean(operation);
  const reading = operation?.type === 'load';
  dropZone.setAttribute('aria-busy', String(reading));
  get('upload-glyph').hidden = reading;
  get('upload-spinner').hidden = !reading;
  get('drop-caption').hidden = reading;
  get('upload-status').textContent = reading ? 'Reading document' : '';
  const value = sheetsInput.valueAsNumber;
  const valid = validSheets();
  dropZone.disabled = sample.disabled = sheetsInput.disabled = busy;
  automaticSheets.hidden = useAutomaticSheets;
  automaticSheets.disabled = busy;
  get('sheets-hint').textContent = useAutomaticSheets
    ? 'Sized automatically for your printable page count.'
    : 'One sheet holds two document pages.';
  minus.disabled = busy || (valid && value <= Number(sheetsInput.min));
  plus.disabled = busy || (valid && value >= Number(sheetsInput.max));
  for (const input of orderInputs) input.disabled = busy;
  download.disabled = busy || !current || !valid;
  for (const button of list.querySelectorAll('button')) button.disabled = busy;
  get('continue-setup').disabled = busy || !current;
  const pageChanges = pageDraft() !== pageOptions.draft;
  get('continue-download').disabled = busy || !valid || !current || pageChanges;
  editor.setBusy(busy && !operation.next);
  get('back-document').disabled = busy;
  get('back-setup').disabled = busy;
  get('download-label').textContent = operation?.type === 'zip' ? 'Preparing ZIP…' : 'Download all as ZIP';
}

function renderPlan() {
  batches = current && validSheets() ? planBatches(current.count, settings().sheets, settings().reverse, pageOptions.skipped) : [];
  const count = numberFormat.format(batches.length) + (batches.length === 1 ? ' pair' : ' pairs');
  const pdfs = numberFormat.format(batches.length * 2) + ' PDF files';
  const blank = (current?.count - pageOptions.skipped.length) % 2 === 1;
  const description = count + ' · ' + pdfs;
  get('setup-summary').textContent = batches.length
    ? description + (blank ? ' · 1 blank back added' : '')
      + (pageOptions.skipped.length ? ' · ' + pageOptions.skipped.length + ' skipped' : '')
      + (pageOptions.ink.size ? ' · ' + pageOptions.ink.size + ' ink-treated' : '')
    : 'Enter a whole number from ' + sheetsInput.min + ' to ' + sheetsInput.max + ' sheets.';
  if (stage === 1) {
    if (previewBatch.options.length !== batches.length) {
      const previous = previewBatch.selectedIndex;
      const options = document.createDocumentFragment();
      for (let index = 0; index < batches.length; index++) {
        options.append(new Option('Batches ' + (index * 2 + 1) + '–' + (index * 2 + 2), index));
      }
      previewBatch.replaceChildren(options);
      previewBatch.selectedIndex = batches.length ? Math.max(0, Math.min(previous, batches.length - 1)) : -1;
    }
    previewBatch.disabled = batches.length < 2;
    if (!passPreview.hidden) requestPreview();
  }
  if (stage === 2) {
    const passes = listPasses(batches);
    displayedBatchKeys = batches.flatMap(batch => {
      const pair = [batch.odd, batch.even].map(pages => pages.map(index => [index, pageOptions.ink.get(index)]));
      const key = JSON.stringify(pair);
      return [key + 'odd', key + 'even'];
    });
    updateBatchProgress();
    const rows = document.createDocumentFragment();
    for (const [index, pass] of passes.entries()) rows.append(renderBatch(pass, index, displayedBatchKeys[index]));
    list.replaceChildren(rows);
  }
  updateControls();
}

function requestPreview() {
  const batch = batches[previewBatch.selectedIndex];
  const count = batch?.odd.length ?? 0;
  if (previewPosition.options.length !== count) {
    const previous = previewPosition.selectedIndex;
    const options = document.createDocumentFragment();
    for (let index = 0; index < count; index++) options.append(new Option('Pass page ' + (index + 1), index));
    previewPosition.replaceChildren(options);
    previewPosition.selectedIndex = count ? Math.max(0, Math.min(previous, count - 1)) : -1;
  }
  previewPosition.disabled = count < 2;
  const position = previewPosition.selectedIndex;
  const indices = batch ? [batch.odd[position], batch.even[position]] : [];
  const blankFront = batches.at(-1)?.odd.at(-1);
  const key = JSON.stringify([indices, blankFront]);
  if (key === previewKey) return;
  previewKey = key;
  clearTimeout(previewTimer);
  const id = ++previewId;
  thumbnails.forEach(thumbnail => thumbnail.replaceChildren());
  captions.forEach((caption, index) => {
    caption.textContent = !batch ? '' : indices[index] === null ? 'Blank back' : 'Page ' + (indices[index] + 1)
      + (pageOptions.ink.has(indices[index]) ? ' · ' + inkModes[pageOptions.ink.get(indices[index])] : '');
  });
  previewStatus.textContent = batch ? 'Loading preview…' : 'Enter a batch size to see a preview.';
  if (batch) {
    previewTimer = setTimeout(() => worker?.postMessage({ type: 'preview', id, indices, blankFront }), 120);
  }
}

async function receivePreview(data) {
  if (data.preview !== previewId) return;
  try {
    if (data.error) throw new Error(data.error);
    const { renderPreviews } = await import('./preview.js');
    if (data.preview !== previewId) return;
    const canvases = await renderPreviews(data.bytes);
    if (data.preview !== previewId) return;
    thumbnails.forEach((thumbnail, index) => thumbnail.replaceChildren(canvases[index]));
    previewStatus.textContent = previewNote;
  } catch {
    if (data.preview === previewId) previewStatus.textContent = 'Page thumbnails are unavailable for this document.';
  }
}

function openPrintPdf(target, blob) {
  if (target.closed) throw new Error('The PDF tab was closed.');
  const url = URL.createObjectURL(blob);
  try {
    target.location.replace(url);
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  const watch = setInterval(() => {
    if (!target.closed) return;
    clearInterval(watch);
    URL.revokeObjectURL(url);
  }, 2000);
  target.focus();
}

function save(blob, name) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function renderFile() {
  get('verified').hidden = !current;
  get('verified-text').textContent = current ? 'Document verified · ' + numberFormat.format(current.count)
    + (current.count === 1 ? ' printable page' : ' printable pages') : '';
  get('drop-title').textContent = current?.name ?? 'Drop your document here';
  get('drop-caption').textContent = current
    ? numberFormat.format(current.count) + (current.count === 1 ? ' page' : ' pages') + ' · Choose another file'
    : 'or ';
  if (!current) {
    const browse = document.createElement('span');
    browse.className = 'browse';
    browse.textContent = 'browse files';
    get('drop-caption').append(browse);
  }
}

async function receivePageOptions(data, finished) {
  if (data.inkSource) {
    try {
      const indices = data.indices;
      const { renderInkPages } = await import('./ink.js');
      const pages = await renderInkPages(data.inkSource, indices.map(index => finished.next.ink.get(index)), index => {
        message(pageStatus, 'Processing page ' + (finished.offset + index) + ' of ' + finished.indices.length + '…');
      });
      if (operation !== finished) return;
      finished.offset += indices.length;
      const complete = finished.offset === finished.indices.length;
      worker.postMessage({ type: 'stage-ink', indices, pages, complete }, pages.map(page => page.image));
      if (!complete) worker.postMessage({ type: 'ink-source', indices: finished.indices, offset: finished.offset });
      return;
    } catch (error) {
      if (operation !== finished) return;
      data = { error: error.message };
    }
  }

  operation = null;
  if (data.error) {
    worker?.postMessage({ type: 'discard-ink' });
    message(pageStatus, data.error, true);
    if (pageDraft() !== finished.next.draft) schedulePageEdits();
    else updateControls();
    return;
  }
  commitPageOptions(finished.next);
}

function commitPageOptions(next) {
  pageOptions = next;
  syncAutomaticSheets();
  previewKey = undefined;
  message(pageStatus, 'Page edits applied.');
  renderPlan();
  if (pageDraft() !== next.draft) schedulePageEdits();
}

async function receive({ data }) {
  if (data.generation !== undefined) {
    void editor.receive(data);
    return;
  }
  if (data.preview !== undefined) {
    void receivePreview(data);
    return;
  }
  if (data.progress) {
    message(outputStatus, data.progress);
    return;
  }
  const finished = operation;
  if (!finished) return;
  if (finished.next) {
    await receivePageOptions(data, finished);
    return;
  }
  if (finished.printWindow && !data.error) {
    try {
      openPrintPdf(finished.printWindow, data.blob);
      message(outputStatus, 'PDF opened. Use the PDF viewer’s Print command, then mark the batch Done.');
    } catch {
      finished.printWindow.close();
      message(outputStatus, 'The PDF tab could not open. Download the PDF to print it.', true);
    } finally {
      operation = null;
      updateControls();
    }
    return;
  }
  operation = null;
  if (data.error) {
    message(finished.type === 'load' ? fileNotice : outputStatus, data.error, true);
    finished.printWindow?.close();
    if (finished.type === 'load') renderFile();
  } else if (finished.type === 'load') {
    current = data;
    completedBatches.clear();
    clearTimeout(pageEditTimer);
    pageOptions = { skipped: [], ink: new Map(), draft: '[]' };
    useAutomaticSheets = true;
    syncAutomaticSheets();
    editor.reset(data.count);
    passPreview.hidden = true;
    get('show-pairs').textContent = 'Preview print passes';
    get('show-pairs').setAttribute('aria-expanded', 'false');
    message(pageStatus, '');
    previewPosition.replaceChildren();
    previewId++;
    previewKey = undefined;
    previewBatch.replaceChildren();
    renderFile();
    message(fileNotice, data.reflowed
      ? 'Imported as plain text on US Letter. Export the original as PDF to preserve its formatting.'
      : '');
    renderPlan();
  } else {
    save(data.blob, data.name);
    message(outputStatus, finished.type === 'zip' ? 'ZIP ready.' : 'PDF ready.');
  }
  updateControls();
}

function run(request, printWindow) {
  if (operation) return;
  if (!worker) {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = receive;
    worker.onerror = () => {
      worker.terminate();
      worker = null;
      operation?.printWindow?.close();
      operation = null;
      current = null;
      renderFile();
      showStage(0);
      message(fileNotice, 'Document processing stopped. Try a smaller file or reload the page.', true);
      message(outputStatus, '');
    };
  }
  operation = { ...request, printWindow };
  if (request.type === 'load') {
    message(fileNotice, '');
    message(outputStatus, '');
    get('verified').hidden = true;
    get('drop-title').textContent = request.file?.name ?? 'Duplex sample.pdf';
  } else if (request.next) {
    message(pageStatus, 'Applying page edits…');
  } else {
    message(outputStatus, printWindow ? 'Preparing PDF…' : 'Preparing download…');
  }
  updateControls();
  worker.postMessage(request);
}

function load(file) {
  if (file) run({ type: 'load', file });
}

dropZone.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  load(fileInput.files[0]);
  fileInput.value = '';
});
window.addEventListener('dragover', event => {
  if (event.dataTransfer.types.includes('Files')) event.preventDefault();
});
window.addEventListener('drop', event => {
  if (event.dataTransfer.types.includes('Files')) event.preventDefault();
});
dropZone.addEventListener('dragover', event => {
  if (operation || !event.dataTransfer.types.includes('Files')) return;
  event.dataTransfer.dropEffect = 'copy';
  dropZone.classList.add('dragging');
});
dropZone.addEventListener('dragleave', event => {
  if (!dropZone.contains(event.relatedTarget)) dropZone.classList.remove('dragging');
});
dropZone.addEventListener('drop', event => {
  dropZone.classList.remove('dragging');
  if (operation) return;
  if (event.dataTransfer.files.length > 1) {
    message(fileNotice, 'Add one document at a time.', true);
    return;
  }
  load(event.dataTransfer.files[0]);
});

sample.addEventListener('click', () => run({ type: 'load' }));
download.addEventListener('click', () => run({ type: 'zip', ...settings() }));
get('open-help').addEventListener('click', () => get('help').showModal());

get('continue-setup').addEventListener('click', () => showStage(1));
get('continue-download').addEventListener('click', () => showStage(2));
get('back-document').addEventListener('click', () => showStage(0));
get('back-setup').addEventListener('click', () => showStage(1));
previewBatch.addEventListener('change', () => {
  previewPosition.selectedIndex = 0;
  requestPreview();
});
previewPosition.addEventListener('change', requestPreview);
get('show-pairs').addEventListener('click', event => {
  passPreview.hidden = !passPreview.hidden;
  event.currentTarget.textContent = passPreview.hidden ? 'Preview print passes' : 'Hide print passes';
  event.currentTarget.setAttribute('aria-expanded', String(!passPreview.hidden));
  if (!passPreview.hidden) {
    requestPreview();
    passPreview.scrollIntoView({ block: 'nearest' });
  }
});

sheetsInput.addEventListener('input', setManualSheets);
automaticSheets.addEventListener('click', () => {
  useAutomaticSheets = true;
  syncAutomaticSheets();
  renderPlan();
  sheetsInput.focus();
});
minus.addEventListener('click', () => {
  sheetsInput.stepDown();
  setManualSheets();
});
plus.addEventListener('click', () => {
  sheetsInput.stepUp();
  setManualSheets();
});
for (const input of orderInputs) input.addEventListener('change', renderPlan);
renderPlan();
