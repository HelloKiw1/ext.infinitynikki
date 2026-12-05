const numberGroups = ['OQ09', 'S59', 'B8', 'Z2', 'G6'];
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const height = glyph => glyph.bbox.y1 - glyph.bbox.y0;

export function glyphChecks(text, glyphs) {
  if (!glyphs.length || glyphs.map(glyph => glyph.text).join('') !== text) return [];
  const caps = glyphs.filter(glyph => /^[A-Z0-9]$/.test(glyph.text));
  const capHeight = caps.length >= 3 ? median(caps.map(height)) : 0;
  const baseline = caps.length >= 3 ? median(caps.map(glyph => glyph.bbox.y1)) : 0;
  const lower = glyphs.filter(glyph => /^[acemnorsuvwxz]$/.test(glyph.text));
  const lowerHeight = lower.length ? median(lower.map(height)) : 0;
  return glyphs.flatMap((glyph, index) => {
    const box = glyph.bbox, width = box.x1 - box.x0;
    if (width <= 0 || height(glyph) <= 0) return [];
    // Overlapping boxes can be hallucinated extra letters or joined characters.
    const overlap = glyphs.some((other, position) => position !== index &&
      Math.max(0, Math.min(box.x1, other.bbox.x1) - Math.max(box.x0, other.bbox.x0)) > width * .15);
    if (overlap) return [];
    const numeric = /^[A-Z]$/.test(glyph.text) && numberGroups.some(group => group.includes(glyph.text));
    // Height only schedules a context check; it never changes case by itself.
    const smallCapital = capHeight > 0 && (!lowerHeight || lowerHeight >= capHeight * .58 && lowerHeight <= capHeight * .86) &&
      /^[CMNOUVWXZS]$/.test(glyph.text) && height(glyph) < capHeight * .86 && height(glyph) > capHeight * .52 &&
      (!lowerHeight || Math.abs(height(glyph) - lowerHeight) < capHeight * .17) && Math.abs(box.y1 - baseline) < capHeight * .2;
    return numeric || smallCapital ? [{index, numeric, smallCapital}] : [];
  });
}

export function numericCorrection(original, readings) {
  if (readings.length !== 2 || readings.some(reading => reading.text.length !== 1 || reading.confidence < 85)) return null;
  const next = readings[0].text;
  if (next === original || readings[1].text !== next || Math.max(...readings.map(reading => reading.confidence)) < 90) return null;
  return numberGroups.some(group => group.includes(original) && group.includes(next)) ? next : null;
}

export function contextCorrection(current, index, start, end, readings) {
  if (readings.length !== 2) return null;
  const strongWords = readings.every(reading => reading.confidence >= 65) && readings.reduce((sum, reading) => sum + reading.confidence, 0) / readings.length >= 80;
  const strongGlyphs = readings.every(reading => reading.confidence >= 50 && reading.glyphConfidences?.[index - start] >= 90);
  if (!strongWords && !strongGlyphs) return null;
  const text = readings[0].text;
  if (readings[1].text !== text || text.length !== end - start) return null;
  const next = text[index - start];
  if (next === current[index] || next !== current[index].toLowerCase()) return null;
  // Every neighboring character must agree with the current, visually checked reading.
  for (let position = start; position < end; position++) if (position !== index && text[position - start] !== current[position]) return null;
  return next;
}

function binaryVersion(canvas) {
  const copy = document.createElement('canvas'); copy.width = canvas.width; copy.height = canvas.height;
  const ctx = copy.getContext('2d', {willReadFrequently: true}); ctx.drawImage(canvas, 0, 0);
  const pixels = ctx.getImageData(0, 0, copy.width, copy.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const grey = pixels.data[i] * .299 + pixels.data[i + 1] * .587 + pixels.data[i + 2] * .114;
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = grey < 140 ? 0 : 255;
  }
  ctx.putImageData(pixels, 0, 0); return copy.toDataURL('image/png');
}

function crop(canvas, box, single) {
  const left = Math.max(0, box.x0 - (single ? 1 : 2)), right = Math.min(canvas.width, box.x1 + (single ? 1 : 2));
  const top = single ? Math.max(0, box.y0 - 1) : 0, bottom = single ? Math.min(canvas.height, box.y1 + 1) : canvas.height;
  const ratio = single ? 48 / (bottom - top) : 1, pad = single ? 10 : 0;
  const part = document.createElement('canvas');
  part.width = Math.max(1, Math.round((right - left) * ratio)) + pad * 2;
  part.height = Math.max(1, Math.round((bottom - top) * ratio)) + pad * 2;
  const ctx = part.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, part.width, part.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, left, top, right - left, bottom - top, pad, pad, part.width - pad * 2, part.height - pad * 2);
  return [part.toDataURL('image/png'), binaryVersion(part)];
}

export async function verifyReading(result, readings, recognize) {
  if (!result.text || /\s/.test(result.text)) return result;
  const candidates = readings.filter(reading => reading.text.trim() === result.text).sort((a, b) => b.confidence - a.confidence);
  const reading = candidates[0];
  if (!reading) return result;
  const glyphs = (reading.blocks || []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines.flatMap(line => line.words.flatMap(word => word.symbols))));
  const checks = glyphChecks(result.text, glyphs);
  if (!checks.length) return result;
  // Decode independently of image-element rendering in the hidden offscreen document.
  const [header, base64] = reading.verificationSource.split(',');
  const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], {type: header.slice(5, header.indexOf(';'))}));
  const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
  canvas.getContext('2d').drawImage(image, 0, 0); image.close();
  const current = [...result.text], corrections = [];
  async function probe(sources, mode) {
    const results = [];
    for (const source of sources) {
      const data = await recognize(source, mode, mode === '7' ? {text: true, blocks: true} : undefined);
      const symbols = (data.blocks || []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines.flatMap(line => line.words.flatMap(word => word.symbols))));
      const text = data.text.trim();
      results.push({text, confidence: data.confidence,
        glyphConfidences: symbols.map(symbol => symbol.text).join('') === text ? symbols.map(symbol => symbol.confidence) : undefined});
    }
    return results;
  }
  for (const check of checks.filter(check => check.numeric)) {
    const evidence = await probe(crop(canvas, glyphs[check.index].bbox, true), '10');
    const next = numericCorrection(current[check.index], evidence);
    if (next) { corrections.push({index: check.index, from: current[check.index], to: next, method: 'isolated-glyph'}); current[check.index] = next; }
  }
  for (const check of checks.filter(check => check.smallCapital)) {
    if (current[check.index] !== glyphs[check.index].text) continue;
    for (const radius of [1, 2]) {
      const start = Math.max(0, check.index - radius), end = Math.min(glyphs.length, check.index + radius + 1);
      const box = {x0: glyphs[start].bbox.x0, x1: glyphs[end - 1].bbox.x1};
      const evidence = await probe(crop(canvas, box, false), '7');
      const next = contextCorrection(current, check.index, start, end, evidence);
      if (next) {
        corrections.push({index: check.index, from: current[check.index], to: next, method: 'neighbor-context'}); current[check.index] = next; break;
      }
    }
  }
  return corrections.length ? {...result, text: current.join(''), needsReview: true,
    alternatives: [...new Set([result.text, ...result.alternatives])], corrections} : result;
}
