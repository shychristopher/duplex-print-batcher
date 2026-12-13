import { PDFDocument } from 'pdf-lib';

export async function makePass(source, indices, blankFront = source.getPageCount() - 1, treated = new Map()) {
  const output = await PDFDocument.create();
  const pages = await output.copyPages(source, indices.filter(index => index !== null && !treated.has(index)));
  let copiedIndex = 0;
  for (const index of indices) {
    if (index !== null) {
      const treatment = treated.get(index);
      if (treatment) {
        const { width, height, image } = treatment;
        const page = output.addPage([width, height]);
        page.drawImage(await output.embedJpg(image), { x: 0, y: 0, width, height });
      } else {
        output.addPage(pages[copiedIndex++]);
      }
      continue;
    }
    const front = source.getPage(blankFront);
    const blank = output.addPage([front.getWidth(), front.getHeight()]);
    for (const box of ['MediaBox', 'CropBox']) {
      const { x, y, width, height } = front['get' + box]();
      blank['set' + box](x, y, width, height);
    }
    blank.setRotation(front.getRotation());
  }
  return output.save();
}
