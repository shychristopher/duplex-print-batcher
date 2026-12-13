import test from 'node:test';
import assert from 'node:assert/strict';
import { degrees, PDFDocument } from 'pdf-lib';
import { makePass } from '../src/batches.js';
import { planBatches, recommendedSheets } from '../src/plan.js';
import { applyInkMode, parsePageList } from '../src/page-options.js';
import { readRtf } from '../src/text-document.js';

test('batches start on odd pages and pad only the final back', () => {
  const batches = planBatches(11, 2);
  assert.deepEqual(batches, [
    { start: 1, end: 4, odd: [0, 2], even: [1, 3] },
    { start: 5, end: 8, odd: [4, 6], even: [5, 7] },
    { start: 9, end: 11, odd: [8, 10], even: [9, null] },
  ]);
  assert.deepEqual(planBatches(11, 2, true).map(batch => batch.even), [[3, 1], [7, 5], [null, 9]]);
  assert.deepEqual(planBatches(2, 10)[0].even, [1]);
});

test('export keeps even pages in reverse order and matches the blank to its front', async () => {
  const source = await PDFDocument.create();
  source.addPage([500, 700]);
  source.addPage([600, 800]);
  const last = source.addPage([400, 550]);
  last.setCropBox(7, 8, 380, 500);
  last.setRotation(degrees(90));
  const batch = planBatches(3, 2, true)[0];
  const front = await PDFDocument.load(await makePass(source, batch.odd));
  const back = await PDFDocument.load(await makePass(source, batch.even));
  assert.deepEqual(front.getPages().map(page => page.getWidth()), [500, 400]);
  assert.deepEqual(back.getPages().map(page => page.getWidth()), [400, 600]);
  assert.deepEqual(back.getPage(0).getCropBox(), last.getCropBox());
  assert.equal(back.getPage(0).getRotation().angle, 90);
  assert.equal(back.getPage(0).node.Contents(), undefined);
});

test('single-page documents get a printable blank even pass', async () => {
  const source = await PDFDocument.create();
  source.addPage([612, 792]);
  const [{ even }] = planBatches(1, 10);
  const output = await PDFDocument.load(await makePass(source, even));
  assert.equal(output.getPageCount(), 1);
  assert.equal(output.getPage(0).node.Contents(), undefined);
});

test('RTF imports visible text, Unicode, and explicit page breaks', () => {
  const source = String.raw`{\rtf1\ansi{\fonttbl{\f0 Helvetica;}}Client\'92s note: \u8212? ready\par{\*\private ignored}\page Next}`;
  assert.equal(readRtf(new TextEncoder().encode(source)), 'Client’s note: — ready\n\fNext');
});


test('skipped pages shift the duplex pairing and a remaining front sizes its blank back', async () => {
  const source = await PDFDocument.create();
  for (let page = 1; page <= 5; page++) source.addPage([400 + page, 600]);
  const skipped = parsePageList('1, 5, 1', 5);
  const [batch] = planBatches(5, 2, true, skipped);
  assert.deepEqual(batch.odd, [1, 3]);
  assert.deepEqual(batch.even, [null, 2]);
  const backs = await PDFDocument.load(await makePass(source, batch.even, batch.odd.at(-1)));
  assert.deepEqual(backs.getPages().map(page => page.getWidth()), [404, 403]);
  assert.throws(() => parsePageList('3–6', 5), /ascending order/);
  assert.deepEqual(parsePageList('1, 3–5', 5), [0, 2, 3, 4]);
});

test('ink treatment removes color and the light setting brightens dark areas', () => {
  const gray = new Uint8ClampedArray([100, 150, 200, 255, 255, 255, 255, 255]);
  const light = gray.slice();
  applyInkMode(gray, 'gray');
  applyInkMode(light, 'light');
  assert.equal(gray[0], gray[1]);
  assert.equal(gray[1], gray[2]);
  assert.equal(light[0], light[2]);
  assert.ok(light[0] > gray[0]);
  assert.deepEqual([...light.slice(4)], [255, 255, 255, 255]);
});

test('dark-background removal whitens broad dark fills and retains light foreground as dark', () => {
  const width = 240;
  const height = 260;
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const insideFill = x > 24 && x < 216 && y > 24 && y < 236;
      const lightLetter = x > 85 && x < 140 && y > 95 && y < 150;
      const tone = insideFill && !lightLetter ? 38 : 255;
      const offset = (y * width + x) * 4;
      pixels.set([tone, tone, tone, 255], offset);
    }
  }
  applyInkMode(pixels, 'background', width, height);
  const toneAt = (x, y) => pixels[(y * width + x) * 4];
  assert.equal(toneAt(40, 50), 255);
  assert.equal(toneAt(110, 120), 0);
  assert.equal(toneAt(9, 9), 255);
});


test('automatic sheet counts scale with document length and keep a practical cap', () => {
  assert.deepEqual([1, 47, 397, 1000, 1001, 3000].map(recommendedSheets), [10, 10, 20, 50, 55, 100]);
  assert.equal(planBatches(1000, recommendedSheets(1000)).length, 10);
});
