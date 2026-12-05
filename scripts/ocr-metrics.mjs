// Evaluation only: the extension never imports reference codes or these metrics.
export function characterEdits(expected, actual) {
  const rows = Array.from({length: expected.length + 1}, () => new Uint32Array(actual.length + 1));
  for (let i = 0; i <= expected.length; i++) rows[i][0] = i;
  for (let j = 0; j <= actual.length; j++) rows[0][j] = j;
  for (let i = 1; i <= expected.length; i++) for (let j = 1; j <= actual.length; j++) {
    rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + Number(expected[i - 1] !== actual[j - 1]));
  }
  const edits = []; let i = expected.length, j = actual.length;
  while (i || j) {
    if (i && j && rows[i][j] === rows[i - 1][j - 1] + Number(expected[i - 1] !== actual[j - 1])) {
      if (expected[i - 1] !== actual[j - 1]) edits.push({position: i, type: expected[i - 1].toLowerCase() === actual[j - 1].toLowerCase() ? 'case' : 'substitution', expected: expected[i - 1], actual: actual[j - 1]});
      i--; j--;
    } else if (i && rows[i][j] === rows[i - 1][j] + 1) { edits.push({position: i, type: 'deletion', expected: expected[--i], actual: ''}); }
    else { edits.push({position: i + 1, type: 'insertion', expected: '', actual: actual[--j]}); }
  }
  return edits.reverse();
}

export function compareCodes(expected, actual) {
  // Align complete entries first, so a missing code does not make all following codes look wrong.
  const rows = Array.from({length: expected.length + 1}, () => Array(actual.length + 1));
  rows[0][0] = {cost: 0, matches: 0};
  for (let i = 0; i <= expected.length; i++) for (let j = 0; j <= actual.length; j++) {
    if (!i && !j) continue;
    const options = [];
    if (i && j) { const equal = expected[i - 1] === actual[j - 1]; options.push({cost: rows[i - 1][j - 1].cost + Number(!equal), matches: rows[i - 1][j - 1].matches + Number(equal), move: 'pair'}); }
    if (i) options.push({...rows[i - 1][j], cost: rows[i - 1][j].cost + 1, move: 'missing'});
    if (j) options.push({...rows[i][j - 1], cost: rows[i][j - 1].cost + 1, move: 'extra'});
    rows[i][j] = options.sort((a, b) => a.cost - b.cost || b.matches - a.matches)[0];
  }
  const differences = []; let i = expected.length, j = actual.length, correct = 0;
  while (i || j) {
    const move = rows[i][j].move;
    if (move === 'pair') {
      if (expected[i - 1] === actual[j - 1]) correct++;
      else differences.push({line: i, actualLine: j, expected: expected[i - 1], actual: actual[j - 1], edits: characterEdits(expected[i - 1], actual[j - 1])});
      i--; j--;
    } else if (move === 'missing') { differences.push({line: i, actualLine: null, expected: expected[i - 1], actual: '', edits: characterEdits(expected[i - 1], '')}); i--; }
    else { differences.push({line: null, actualLine: j, expected: '', actual: actual[j - 1], edits: characterEdits('', actual[j - 1])}); j--; }
  }
  differences.reverse();
  const errorsByType = {case: 0, substitution: 0, insertion: 0, deletion: 0}, confusions = new Map();
  for (const row of differences) for (const edit of row.edits) {
    errorsByType[edit.type]++;
    const key = `${edit.expected || '∅'} → ${edit.actual || '∅'}`;
    confusions.set(key, (confusions.get(key) || 0) + 1);
  }
  const characters = expected.join('').length, characterErrors = Object.values(errorsByType).reduce((sum, count) => sum + count, 0);
  return {expected: expected.length, actual: actual.length, correct,
    codeAccuracy: Math.max(expected.length, actual.length) ? Number((correct / Math.max(expected.length, actual.length) * 100).toFixed(2)) : null,
    characters, characterErrors, characterErrorRate: characters ? Number((characterErrors / characters * 100).toFixed(2)) : null,
    errorsByType, confusions: [...confusions].map(([change, count]) => ({change, count})).sort((a, b) => b.count - a.count), differences};
}
