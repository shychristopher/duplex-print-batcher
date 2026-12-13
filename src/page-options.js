export function parsePageList(value, pageCount) {
  if (!value.trim()) return [];
  const pages = new Set();
  for (const item of value.split(',')) {
    const match = item.trim().match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
    if (!match) throw new Error('Use page numbers or ranges separated by commas, like 1, 4–6.');
    const start = Number(match[1]);
    const end = Number(match[2] ?? start);
    if (start < 1 || end > pageCount || start > end) {
      throw new Error('Enter pages from 1 to ' + pageCount + ' and put ranges in ascending order.');
    }
    for (let page = start; page <= end; page++) pages.add(page - 1);
  }
  return [...pages].sort((a, b) => a - b);
}

export function applyInkMode(pixels, mode, width, height) {
  if (mode === 'background') {
    removeDarkBackgrounds(pixels, width, height);
    return;
  }
  for (let offset = 0; offset < pixels.length; offset += 4) {
    if (mode === 'invert') {
      for (let channel = 0; channel < 3; channel++) pixels[offset + channel] = 255 - pixels[offset + channel];
      continue;
    }
    const value = luminance(pixels, offset);
    let tone = value;
    if (mode === 'light') tone = 34 + 221 * (value / 255) ** 0.65;
    if (mode === 'mono') tone = value < 155 ? 0 : 255;
    pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = tone;
  }
}

export const inkModes = {
  original: 'Original color',
  gray: 'Grayscale',
  light: 'Light grayscale',
  mono: 'Black and white',
  background: 'Remove dark backgrounds',
  invert: 'Invert colors',
};

const luminance = (pixels, offset) =>
  0.2126 * pixels[offset] + 0.7152 * pixels[offset + 1] + 0.0722 * pixels[offset + 2];

function removeDarkBackgrounds(pixels, width, height) {
  // Detect broad dark fills on a coarse grid so text and fine strokes are not
  // mistaken for dark backgrounds. The same analysis scales with the preview.
  const tile = Math.max(4, Math.round(Math.min(width, height) / 48));
  const columns = Math.ceil(width / tile);
  const rows = Math.ceil(height / tile);
  const dark = new Uint8Array(columns * rows);
  const levels = new Uint8Array(dark.length);

  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      let count = 0;
      let sum = 0;
      let total = 0;
      const step = Math.max(1, Math.floor(tile / 6));
      for (let y = row * tile; y < Math.min(height, (row + 1) * tile); y += step) {
        for (let x = column * tile; x < Math.min(width, (column + 1) * tile); x += step) {
          const value = luminance(pixels, (y * width + x) * 4);
          total++;
          if (value < 145) {
            count++;
            sum += value;
          }
        }
      }
      const index = row * columns + column;
      if (count / total >= .61) {
        dark[index] = 1;
        levels[index] = sum / count;
      }
    }
  }

  function neighbors(cell) {
    const column = cell % columns;
    return [cell - columns, cell + columns, column > 0 ? cell - 1 : -1,
      column + 1 < columns ? cell + 1 : -1];
  }

  const fills = new Uint8Array(dark.length);
  for (let index = 0; index < dark.length; index++) {
    if (!dark[index]) continue;
    const region = [index];
    dark[index] = 0;
    for (let head = 0; head < region.length; head++) {
      for (const neighbor of neighbors(region[head])) {
        if (!dark[neighbor]) continue;
        dark[neighbor] = 0;
        region.push(neighbor);
      }
    }
    if (region.length >= Math.max(6, dark.length * .012)) {
      for (const cell of region) fills[cell] = 1;
    }
  }

  // Light lettering and artwork enclosed by a dark fill still belong to it.
  const visited = new Uint8Array(fills.length);
  for (let index = 0; index < fills.length; index++) {
    if (fills[index] || visited[index]) continue;
    const region = [index];
    visited[index] = 1;
    let touchesEdge = false;
    let levelTotal = 0;
    let borderCount = 0;
    for (let head = 0; head < region.length; head++) {
      for (const neighbor of neighbors(region[head])) {
        if (neighbor < 0 || neighbor >= fills.length) {
          touchesEdge = true;
        } else if (fills[neighbor] === 1) {
          levelTotal += levels[neighbor];
          borderCount++;
        } else if (!visited[neighbor]) {
          visited[neighbor] = 1;
          region.push(neighbor);
        }
      }
    }
    if (!touchesEdge && borderCount) {
      for (const cell of region) {
        fills[cell] = 2;
        levels[cell] = levelTotal / borderCount;
      }
    }
  }

  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / tile) * columns;
    for (let x = 0; x < width; x++) {
      const cell = row + Math.floor(x / tile);
      if (!fills[cell]) continue;
      const offset = (y * width + x) * 4;
      const cutoff = Math.min(150, levels[cell] + 24);
      const tone = 255 - 255 * Math.max(0, (luminance(pixels, offset) - cutoff) / (255 - cutoff));
      pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = tone;
    }
  }
}
