import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

export function openPdf(bytes) {
  return getDocument({
    data: bytes,
    isEvalSupported: false,
    useSystemFonts: true,
  });
}

export async function renderPreviews(bytes, maxWidth = 1050, maxHeight = 1250) {
  const loading = openPdf(bytes);
  try {
    const pdf = await loading.promise;
    const canvases = [];
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      const original = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(maxWidth / original.width, maxHeight / original.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      canvas.setAttribute('aria-hidden', 'true');
      await page.render({ canvas, viewport }).promise;
      canvases.push(canvas);
    }
    return canvases;
  } finally {
    await loading.destroy();
  }
}
