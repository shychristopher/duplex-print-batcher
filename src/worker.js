import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { Zip, ZipPassThrough } from 'fflate';
import { makePass } from './batches.js';
import { listPasses, planBatches } from './plan.js';
import { readRtf, textToPdf } from './text-document.js';

let source;
let baseName;
let treated = new Map();
let pendingInk = new Map();

async function sampleDocument() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let number = 1; number <= 47; number++) {
    const page = pdf.addPage([612, 792]);
    page.drawText('Duplex print sample', { x: 54, y: 718, size: 19, font });
    page.drawText(String(number), { x: 54, y: 615, size: 78, font, color: rgb(.34, .26, .89) });
    page.drawText('Page ' + number + ' of 47', { x: 54, y: 575, size: 12, font });
  }
  return pdf;
}

async function openDocument(file) {
  const extension = file.name.split('.').at(-1).toLowerCase();
  if (!['pdf', 'docx', 'rtf', 'txt'].includes(extension)) {
    throw new Error('Choose a PDF, DOCX, RTF, or TXT file.');
  }
  const data = await file.arrayBuffer();
  if (!data.byteLength) throw new Error('This file is empty.');
  if (extension === 'pdf') {
    try { return await PDFDocument.load(data, { updateMetadata: false }); }
    catch (error) {
      if (error.name === 'EncryptedPDFError' || /encrypted/i.test(error.message)) {
        throw new Error('This PDF is encrypted. Save an unlocked copy and try again.');
      }
      throw new Error('This PDF could not be opened. Try exporting a fresh copy.');
    }
  }

  let text;
  if (extension === 'docx') {
    const { default: mammoth } = await import('mammoth/mammoth.browser.js');
    const result = await mammoth.extractRawText({ arrayBuffer: data });
    text = result.value.trimEnd();
  } else if (extension === 'rtf') {
    text = readRtf(new Uint8Array(data)).trimEnd();
  } else {
    const bytes = new Uint8Array(data);
    const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le'
      : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
    text = new TextDecoder(encoding).decode(bytes);
  }
  return textToPdf(text);
}

function fileName(index, count, side) {
  const number = String(index + 1).padStart(Math.max(2, String(count).length), '0');
  return baseName + '-batch-' + number + '-' + side + '.pdf';
}

async function exportZip(passes, blankFront) {
  const chunks = [];
  let failure;
  const zip = new Zip((error, chunk) => {
    if (error) failure = error;
    else chunks.push(chunk);
  });
  for (const [index, pass] of passes.entries()) {
    self.postMessage({ progress: 'Preparing batch ' + (index + 1) + ' of ' + passes.length + '…' });
    const data = await makePass(source, pass.pages, blankFront, treated);
    const entry = new ZipPassThrough(fileName(index, passes.length, pass.side));
    zip.add(entry);
    entry.push(data, true);
    if (failure) throw failure;
  }
  zip.end();
  if (failure) throw failure;
  return new Blob(chunks, { type: 'application/zip' });
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'editor-pages') {
      const indices = data.indices;
      const bytes = await makePass(source, indices);
      self.postMessage({ generation: data.generation, indices, bytes }, [bytes.buffer]);
      return;
    }
    if (data.type === 'ink-source') {
      if (data.offset === 0) pendingInk = new Map(data.kept.map(index => [index, treated.get(index)]));
      const indices = data.indices.slice(data.offset, data.offset + 16);
      const bytes = await makePass(source, indices);
      self.postMessage({ inkSource: bytes, indices }, [bytes.buffer]);
      return;
    }
    if (data.type === 'stage-ink') {
      data.indices.forEach((index, position) => pendingInk.set(index, data.pages[position]));
      if (data.complete) {
        treated = pendingInk;
        pendingInk = new Map();
        self.postMessage({ inkApplied: true });
      }
      return;
    }
    if (data.type === 'discard-ink') {
      pendingInk = new Map();
      return;
    }
    if (data.type === 'apply-ink') {
      treated = new Map(data.kept.map(index => [index, treated.get(index)]));
      self.postMessage({ inkApplied: true });
      return;
    }
    if (data.type === 'preview') {
      const bytes = await makePass(source, data.indices, data.blankFront, treated);
      self.postMessage({ preview: data.id, bytes }, [bytes.buffer]);
      return;
    }
    if (data.type === 'load') {
      const document = data.file ? await openDocument(data.file) : await sampleDocument();
      const count = document.getPageCount();
      if (!count) throw new Error('This PDF has no printable pages.');
      source = document;
      treated = new Map();
      pendingInk = new Map();
      const name = data.file?.name ?? 'Duplex sample.pdf';
      baseName = name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}._-]+/gu, '-').slice(0, 100) || 'document';
      self.postMessage({ count, name, reflowed: !/\.pdf$/i.test(name) });
      return;
    }
    const batches = planBatches(source.getPageCount(), data.sheets, data.reverse, data.skipped);
    const blankFront = batches.at(-1).odd.at(-1);
    const passes = listPasses(batches);
    if (data.type === 'zip') {
      const blob = await exportZip(passes, blankFront);
      self.postMessage({ blob, name: baseName + '-print-batches.zip' });
      return;
    }
    const pass = passes[data.index];
    const pdf = await makePass(source, pass.pages, blankFront, treated);
    self.postMessage({
      blob: new Blob([pdf], { type: 'application/pdf' }),
      name: fileName(data.index, passes.length, pass.side),
    });
  } catch (error) {
    self.postMessage({ generation: data.generation, indices: data.indices, preview: data.type === 'preview' ? data.id : undefined, error: error.message || 'The document could not be processed.' });
  }
};
