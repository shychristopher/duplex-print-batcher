import { openPdf } from './preview.js';
import { applyInkMode } from './page-options.js';

export async function renderInkPages(bytes, modes, progress) {
  const loading = openPdf(bytes);
  const canvas = document.createElement('canvas');
  try {
    const pdf = await loading.promise;
    const results = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      progress(number, pdf.numPages);
      const page = await pdf.getPage(number);
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(2.5, 3000 / Math.max(size.width, size.height)) });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext('2d', { willReadFrequently: true });
      await page.render({ canvas, viewport, intent: 'print' }).promise;
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      applyInkMode(pixels.data, modes[number - 1], canvas.width, canvas.height);
      context.putImageData(pixels, 0, 0);
      const image = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .92));
      if (!image) throw new Error('An ink-saving page could not be rendered.');
      results.push({ width: size.width, height: size.height, image: await image.arrayBuffer() });
      page.cleanup();
    }
    return results;
  } finally {
    canvas.width = canvas.height = 0;
    await loading.destroy();
  }
}
