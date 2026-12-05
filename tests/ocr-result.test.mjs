import test from 'node:test';
import assert from 'node:assert/strict';
import '../extension/core.js';
import {selectReading, parseOCRCodes, filterProseCodes} from '../extension/ocr-result.js';

const select = readings => selectReading(readings, NikkiCore.parseCodes);
test('OCR prefers agreement over a single overconfident hallucinated character', () => {
  const result = select([
    {text: 'nAtWpmjrXX9B', confidence: 62},
    {text: 'nAtWpmjrXX9B', confidence: 68},
    {text: 'NAtWpmjrXX9oB', confidence: 99}
  ]);
  assert.equal(result.text, 'nAtWpmjrXX9B');
  assert.equal(result.confidence, 65);
  assert.deepEqual(result.alternatives, ['NAtWpmjrXX9oB']);
  assert.equal(result.needsReview, true);
});
test('OCR keeps case differences visible and never combines characters from different readings', () => {
  const result = select([
    {text: 'nAtWC997cyua', confidence: 82},
    {text: 'NAtWC997cyua', confidence: 75},
    {text: 'nAtWC997cyuA', confidence: 70}
  ]);
  assert.equal(result.text, 'nAtWC997cyua');
  assert.equal(result.alternatives.length, 2);
  assert.equal(result.needsReview, true);
});
test('missing readings and low confidence still require review when valid readings agree', () => {
  for (const readings of [
    [{text: 'CODE2026', confidence: 90}, {text: '', confidence: 0}],
    [{text: 'CODE2026', confidence: 30}, {text: 'CODE2026', confidence: 40}],
    [{text: '12345', confidence: 90}, {text: '', confidence: NaN}]
  ]) assert.equal(select(readings).needsReview, true);
  assert.equal(select([{text: '', confidence: 0}]).text, '');
  assert.equal(select([{text: '', confidence: 0}]).confidence, 0);
});
test('consistent readings preserve punctuation, order and case of multiple codes', () => {
  const result = select(Array.from({length: 3}, () => ({text: 'Wish&Joy\nLive2026!', confidence: 85})));
  assert.equal(result.text, 'Wish&Joy\nLive2026!');
  assert.deepEqual(result.alternatives, []);
  assert.equal(result.needsReview, false);
});

test('stray final OCR dots do not discard an otherwise readable code', () => {
  const result = select([{text: 'NIKKISEASTORYBOOK.\n', confidence: 0}, {text: 'NIKKISEASTORYBOOK..\n', confidence: 0}]);
  assert.equal(result.text, 'NIKKISEASTORYBOOK');assert.equal(result.needsReview, true);
  assert.deepEqual(NikkiCore.parseCodes('NIKKISEASTORYBOOK.'), [], 'Cleanup must stay in the OCR path.');
});
test('OCR cleanup preserves punctuation inside codes and rejects standalone clock readings', () => {
  assert.deepEqual(parseOCRCodes('infinitynikki3.0LIGHT&DARK. Wish&Joy Live2026! 14:04 14.04 1404', NikkiCore.parseCodes),
    ['infinitynikki3.0LIGHT&DARK', 'Wish&Joy', 'Live2026!']);
});
test('ordinary paragraph words are shown as text rather than added as redemption codes', () => {
  const text = 'Este e um texto de teste para leitura automatica.';
  assert.deepEqual(filterProseCodes(parseOCRCodes(text, NikkiCore.parseCodes), text), []);
  const caption = 'Copie este codigo para receber o presente: NIKKISEASTORYBOOK';
  assert.deepEqual(filterProseCodes(parseOCRCodes(caption, NikkiCore.parseCodes), caption), ['NIKKISEASTORYBOOK']);
  assert.deepEqual(filterProseCodes(['Wish&Joy', 'nAtWAbC9', 'Code2026'], caption), ['Wish&Joy', 'nAtWAbC9', 'Code2026']);
});
