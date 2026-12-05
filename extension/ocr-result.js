// Compare complete, case-sensitive readings. Never manufacture a code character by character.
export function parseOCRCodes(text, parseCodes) {
  // A stray final dot is punctuation, not part of a code accepted by the parser.
  const cleaned = String(text || '').replace(/([A-Za-z0-9])\.+(?=\s|$)/g, '$1');
  return parseCodes(cleaned).filter(code => !/^\d{1,2}[.:]\d{2}$/.test(code));
}

export function looksLikeProse(text) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const ordinary = words.filter(word => /^[A-ZÀ-Þ]?[a-zà-ÿ]{2,}[.,!?:]?$/.test(word));
  return String(text || '').split('\n').some(line => line.trim().split(/\s+/).length >= 4) && ordinary.length >= 3 && ordinary.length > words.length * .45;
}

export function filterProseCodes(codes, text) {
  if (!looksLikeProse(text)) return codes;
  return codes.filter(code => /[A-Za-z]/.test(code) && (/\d|[._&!\-]/.test(code) || (code.match(/[A-Z]/g)?.length || 0) >= 2));
}

export function selectReading(readings, parseCodes) {
  const groups = new Map();
  for (const reading of readings) {
    const text = parseOCRCodes(reading.text, parseCodes).join('\n');
    if (!text) continue;
    const confidence = Number.isFinite(reading.confidence) ? reading.confidence : 0;
    const group = groups.get(text) || {text, votes: 0, total: 0};
    group.votes++; group.total += confidence; groups.set(text, group);
  }
  const ranked = [...groups.values()].sort((a, b) => b.votes - a.votes || b.total / b.votes - a.total / a.votes);
  const best = ranked[0];
  const confidence = best ? Math.round(best.total / best.votes) : 0;
  return {
    text: best?.text || '', confidence,
    alternatives: ranked.slice(1).map(value => value.text),
    needsReview: !best || confidence < 75 || ranked.length > 1 || best.votes !== readings.length
  };
}
