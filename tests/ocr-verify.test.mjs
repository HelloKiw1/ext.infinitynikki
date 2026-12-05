import test from 'node:test';
import assert from 'node:assert/strict';
import {glyphChecks, numericCorrection, contextCorrection} from '../extension/ocr-verify.js';

function symbols(text, firstHeight = 32) {
  return [...text].map((text, index) => ({text, confidence: 95,
    bbox: {x0: index * 26, x1: index * 26 + 20, y0: 60 - (index === 0 ? firstHeight : /^[A-Z0-9]$/.test(text) ? 32 : 24), y1: 60}}));
}
test('a short N is checked against its neighbors; a full-height N keeps its case', () => {
  assert.equal(glyphChecks('NAtWCode9', symbols('NAtWCode9', 24)).find(check => check.index === 0)?.smallCapital, true);
  assert.equal(glyphChecks('NAtWCode9', symbols('NAtWCode9')).some(check => check.index === 0), false);
  assert.equal(contextCorrection('NAt', 0, 0, 3, [{text: 'nAt', confidence: 94}, {text: 'nAt', confidence: 91}]), 'n');
  assert.equal(contextCorrection('NAt', 0, 0, 3, [{text: 'NAt', confidence: 94}, {text: 'NAt', confidence: 91}]), null);
});
test('extra or overlapping symbol boxes are never used as independent character evidence', () => {
  const glyphs = symbols('NAtWCode9', 24); glyphs[1].bbox.x0 = 12;
  assert.equal(glyphChecks('NAtWCode9', glyphs).some(check => check.index === 0), false);
  assert.deepEqual(glyphChecks('NAtWCode9', [...glyphs, symbols('A')[0]]), []);
});
test('digit correction requires two confident single-character readings in a known ambiguity group', () => {
  assert.equal(numericCorrection('O', [{text: '9', confidence: 95}, {text: '9', confidence: 94}]), '9');
  for (const readings of [
    [{text: '9', confidence: 95}, {text: 'O', confidence: 94}],
    [{text: '9', confidence: 95}, {text: '9', confidence: 40}],
    [{text: '9x', confidence: 95}, {text: '9x', confidence: 94}],
    [{text: 'A', confidence: 95}, {text: 'A', confidence: 94}]
  ]) assert.equal(numericCorrection('O', readings), null);
});
test('context checks reject changes to neighbors even when the center has high confidence', () => {
  const correct = {text: 'E9vW2', confidence: 64, glyphConfidences: [99, 95, 96, 98, 99]};
  assert.equal(contextCorrection('E9VW2', 2, 0, 5, [correct, {...correct, confidence: 87}]), 'v');
  assert.equal(contextCorrection('E9VW2', 2, 0, 5, [correct, {...correct, text: 'E9VW2'}]), null);
  assert.equal(contextCorrection('E9VW2', 2, 0, 5, [{...correct, text: 'E0vW2'}, {...correct, text: 'E0vW2'}]), null);
  assert.equal(contextCorrection('E9VW2', 2, 0, 5, [{...correct, glyphConfidences: [99, 95, 60, 98, 99]}, correct]), null);
});
