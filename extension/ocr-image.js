// Keep layout detection separate from the images sent to the recognizer.
function thresholdFor(data) {
  const histogram = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 4) histogram[data[i]]++;
  const total = data.length / 4;
  let sum = 0, weight = 0, partial = 0, best = -1, threshold = 128;
  for (let i = 0; i < 256; i++) sum += i * histogram[i];
  for (let i = 0; i < 255; i++) {
    weight += histogram[i]; partial += i * histogram[i];
    if (!weight || weight === total) continue;
    const difference = partial / weight - (sum - partial) / (total - weight);
    const variance = weight * (total - weight) * difference * difference;
    if (variance > best) { best = variance; threshold = i; }
  }
  return threshold;
}

function canvasPart(canvas, left, top, width, height, targetHeight) {
  const ratio = targetHeight / height, pad = 10;
  const part = document.createElement('canvas');
  part.width = Math.max(1, Math.round(width * ratio)) + pad * 2;
  part.height = Math.max(1, Math.round(targetHeight)) + pad * 2;
  const ctx = part.getContext('2d', {willReadFrequently: true});
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, part.width, part.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, left, top, width, height, pad, pad, part.width - pad * 2, part.height - pad * 2);
  return part;
}

export async function prepareImage(source, columns = 0) {
  const [header, base64] = source.split(',');
  const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], {type: header.slice(5, header.indexOf(';'))}));
  if (image.width * image.height > 40_000_000) { image.close(); throw new Error('Imagem grande demais. Recorte a área dos códigos.'); }
  const scale = Math.min(1, 2800 / image.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale);
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height); image.close();
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let darkPixels = 0;
  for (let i = 0; i < pixels.data.length; i += 4) {
    const grey = Math.round(pixels.data[i] * .299 + pixels.data[i + 1] * .587 + pixels.data[i + 2] * .114);
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = grey;
    if (grey < 128) darkPixels++;
  }
  // Normalize chat bubbles and dark screenshots before looking for dark text strokes.
  if (darkPixels > pixels.data.length / 4 * .6) {
    for (let i = 0; i < pixels.data.length; i += 4) pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = 255 - pixels.data[i];
  }
  ctx.putImageData(pixels, 0, 0);
  // The whole-image pass recognizes paragraphs, chat messages and scattered text.
  const pageScale = Math.min(3, 2400 / canvas.width, Math.sqrt(12_000_000 / (canvas.width * canvas.height)));
  const page = canvasPart(canvas, 0, 0, canvas.width, canvas.height, canvas.height * pageScale).toDataURL('image/png');
  const {width, height} = canvas, dark = (x, y) => pixels.data[(y * width + x) * 4] < 100;
  const ink = Array.from({length: width}, () => 0);
  for (let x = 0; x < width; x++) for (let y = 0; y < height; y++) if (dark(x, y)) ink[x]++;
  function gaps(from, to) {
    const result = []; let start = null;
    for (let x = from; x <= to; x++) {
      if (x < to && ink[x] <= Math.max(1, height * .003)) { if (start === null) start = x; }
      else if (start !== null) { result.push({width: x - start, center: Math.round((start + x) / 2)}); start = null; }
    }
    return result;
  }
  if (columns === 0) {
    const candidates = gaps(Math.round(width * .12), Math.round(width * .88)).filter(g => g.width > width * .02);
    if (candidates.length >= 1 && candidates.length <= 3) {
      const bounds = [0, ...candidates.map(g => g.center), width], sizes = bounds.slice(1).map((v, i) => v - bounds[i]);
      if (Math.max(...sizes) / Math.min(...sizes) < 1.7) columns = candidates.length + 1;
    }
  }
  columns = Math.min(4, Math.max(1, Math.trunc(columns) || 1));
  const bounds = [0];
  for (let i = 1; i < columns; i++) {
    const ideal = i * width / columns, radius = width / columns * .2;
    const candidates = gaps(Math.round(ideal - radius), Math.round(ideal + radius)).sort((a, b) => b.width - a.width);
    bounds.push(candidates[0]?.width > width * .008 ? candidates[0].center : Math.round(ideal));
  }
  bounds.push(width);
  const output = [];
  for (let index = 0; index < columns; index++) {
    const left = bounds[index], right = bounds[index + 1], rows = [];
    for (let y = 0; y < height; y++) {
      let count = 0;
      for (let x = left; x < right; x++) if (dark(x, y)) count++;
      rows.push(count > Math.max(5, (right - left) * .025));
    }
    const lines = []; let start = null, last = null;
    const gap = Math.max(3, scale * 2);
    for (let y = 0; y <= height + gap + 1; y++) {
      if (rows[y]) { if (start === null) start = y; last = y; }
      else if (start !== null && y - last > gap) {
        if (last - start >= Math.max(6, scale * 6) && last - start < scale * 55) lines.push({top: start, bottom: last + 1});
        start = null;
      }
    }
    const segments = lines.length ? lines : [{top: 0, bottom: height}];
    for (const [lineIndex, segment] of segments.entries()) {
      // The white OCR border must never contain neighboring letters.
      const margin = Math.max(1, Math.round(scale));
      // The strong row projection can omit dots and descenders. Cut in the gap between lines.
      const top = lines.length ? Math.max(0, Math.floor(lineIndex ? (lines[lineIndex - 1].bottom + segment.top) / 2 : segment.top - (segment.bottom - segment.top) * .4)) : 0;
      const bottom = lines.length ? Math.min(height, Math.ceil(lineIndex + 1 < lines.length ? (segment.bottom + lines[lineIndex + 1].top) / 2 : segment.bottom + (segment.bottom - segment.top) * .4)) : height;
      let x0 = right, x1 = left;
      for (let x = left; x < right; x++) {
        let count = 0;
        for (let y = top; y < bottom; y++) if (dark(x, y)) count++;
        if (count >= Math.max(2, (bottom - top) * .06)) { x0 = Math.min(x0, x); x1 = x + 1; }
      }
      if (x1 <= x0) { x0 = left; x1 = right; }
      x0 = Math.max(left, x0 - margin); x1 = Math.min(right, x1 + margin);
      const targetHeight = lines.length ? (bottom - top) * 32 / (segment.bottom - segment.top) : bottom - top;
      const part = canvasPart(canvas, x0, top, x1 - x0, bottom - top, targetHeight);
      const source = part.toDataURL('image/png'), mode = lines.length ? '7' : columns > 1 ? '6' : '11';
      const p = part.getContext('2d'), binary = p.getImageData(0, 0, part.width, part.height);
      const threshold = thresholdFor(binary.data);
      for (let i = 0; i < binary.data.length; i += 4) binary.data[i] = binary.data[i + 1] = binary.data[i + 2] = binary.data[i] <= threshold ? 0 : 255;
      p.putImageData(binary, 0, 0);
      output.push({source, mode, variants: [
        {source, mode},
        {source: part.toDataURL('image/png'), mode},
        {source: canvasPart(canvas, x0, top, x1 - x0, bottom - top, lines.length ? targetHeight * 1.5 : targetHeight).toDataURL('image/png'), mode: lines.length ? '8' : mode}
      ]});
    }
  }
  return {segments: output, page};
}
