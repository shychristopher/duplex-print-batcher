import { PageSizes, PDFDocument } from 'pdf-lib';

const rtfDestinations = new Set([
  'annotation', 'colortbl', 'datastore', 'filetbl', 'fonttbl', 'footer', 'footerf', 'footerl', 'footerr',
  'footnote', 'header', 'headerf', 'headerl', 'headerr', 'info', 'listtable', 'listoverridetable',
  'object', 'pict', 'shp', 'stylesheet', 'themedata', 'xmlnstbl',
]);
const rtfText = {
  par: '\n', line: '\n', page: '\f', tab: '\t', cell: '\t', row: '\n',
  emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”',
  '~': '\u00a0', '-': '\u00ad', '_': '‑', '\\': '\\', '{': '{', '}': '}',
};

export function readRtf(bytes) {
  // Latin-1 keeps RTF binary offsets and escaped byte values one-to-one.
  let raw = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    raw += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  if (!/^\{\\rtf\d/.test(raw.trimStart())) throw new Error('This file does not appear to be valid RTF.');

  const tokens = /\\(?:([a-z]+)(-?\d+)? ?|'([0-9a-f]{2})|([^\r\n]))|([{}])|([^{}\\\r\n]+)|[\r\n]/gi;
  let state = { hidden: false, unicodeSkip: 1, encoding: 'windows-1252' };
  const groups = [];
  const content = [];
  let fallback = 0;
  let pending = [];

  function flush() {
    if (!pending.length) return;
    let decoder;
    try { decoder = new TextDecoder(state.encoding); }
    catch { decoder = new TextDecoder('windows-1252'); }
    content.push(decoder.decode(Uint8Array.from(pending)));
    pending = [];
  }

  function addBytes(text) {
    if (state.hidden) return;
    for (const char of text) {
      if (fallback) fallback--;
      else pending.push(char.charCodeAt(0));
    }
  }

  for (let match; (match = tokens.exec(raw));) {
    const [, word, value, hex, symbol, brace, text] = match;
    const parameter = Number(value);
    if (text) addBytes(text);
    if (hex) addBytes(String.fromCharCode(parseInt(hex, 16)));
    if (brace) {
      flush();
      fallback = 0;
      if (brace === '{') {
        groups.push(state);
        state = { ...state };
      } else {
        state = groups.pop() ?? state;
      }
    }
    if (word === 'bin') tokens.lastIndex += Math.max(0, parameter || 0);
    if (symbol === '*' || rtfDestinations.has(word)) state.hidden = true;
    if (state.hidden) continue;
    if (word === 'ansicpg') {
      flush();
      state.encoding = parameter === 65001 ? 'utf-8' : parameter === 932 ? 'shift_jis' : 'windows-' + parameter;
    }
    if (word === 'uc' && parameter >= 0) state.unicodeSkip = parameter;
    if (word === 'u' && Number.isFinite(parameter)) {
      flush();
      content.push(String.fromCharCode(parameter & 65535));
      fallback = state.unicodeSkip;
    }
    const replacement = rtfText[word ?? symbol];
    if (typeof replacement === 'string') {
      if (fallback) fallback--;
      else {
        flush();
        content.push(replacement);
      }
    }
  }
  flush();
  return content.join('');
}

function* wrapLines(text, context, limit) {
  for (const paragraph of text.split(/\r\n?|\n/)) {
    let line = '';
    for (const word of paragraph.replaceAll('\t', '    ').match(/\s+|[^\s]+/gu) ?? []) {
      if (context.measureText(line + word).width <= limit) {
        line += word;
        continue;
      }
      if (line.trim()) yield line.trimEnd();
      line = '';
      if (!word.trim()) continue;
      for (const character of word) {
        if (context.measureText(line + character).width > limit) {
          yield line;
          line = '';
        }
        line += character;
      }
    }
    yield line.trimEnd();
  }
}

export async function textToPdf(text) {
  if (!text.trim()) throw new Error('There is no printable text in this document. Export it as a PDF to include images or complex formatting.');
  const [width, height] = PageSizes.Letter;
  const scale = 2;
  const canvas = new OffscreenCanvas(width * scale, height * scale);
  const context = canvas.getContext('2d', { alpha: false });
  context.scale(scale, scale);
  context.font = '11px sans-serif';
  const margin = 54;
  const lineHeight = 15;
  const result = await PDFDocument.create();

  async function finishPage(hasInk) {
    const page = result.addPage([width, height]);
    if (hasInk) {
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const image = await result.embedPng(await blob.arrayBuffer());
      page.drawImage(image, { x: 0, y: 0, width, height });
    }
  }

  for (const section of text.split('\f')) {
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#141414';
    let y = margin + lineHeight;
    let hasInk = false;
    for (const line of wrapLines(section, context, width - 2 * margin)) {
      if (y > height - margin) {
        await finishPage(hasInk);
        context.fillStyle = '#fff';
        context.fillRect(0, 0, width, height);
        context.fillStyle = '#141414';
        y = margin + lineHeight;
        hasInk = false;
      }
      if (line) {
        context.fillText(line, margin, y);
        hasInk = true;
      }
      y += lineHeight;
    }
    await finishPage(hasInk);
  }
  return result;
}
