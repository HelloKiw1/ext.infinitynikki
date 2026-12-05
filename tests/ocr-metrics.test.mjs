import test from 'node:test';
import assert from 'node:assert/strict';
import {characterEdits, compareCodes} from '../scripts/ocr-metrics.mjs';

test('OCR metrics distinguish case errors, substitutions and hallucinated characters', () => {
  const result = compareCodes(['nAtWpmjrXX9B', 'Code2026'], ['NAtWpmjrXX9oB', 'Code2O26']);
  assert.equal(result.correct, 0);
  assert.deepEqual(result.errorsByType, {case: 1, substitution: 1, insertion: 1, deletion: 0});
  assert.equal(result.characterErrors, 3);
  assert.equal(result.differences[0].edits[0].position, 1);
});
test('a missing or duplicated entry does not shift the remaining comparisons', () => {
  const missing = compareCodes(['CodeA', 'CodeB', 'CodeC'], ['CodeA', 'CodeC']);
  assert.equal(missing.correct, 2); assert.equal(missing.differences.length, 1);
  assert.equal(missing.differences[0].line, 2);
  assert.equal(missing.errorsByType.deletion, 5);
  const duplicate = compareCodes(['CodeA', 'CodeB'], ['CodeA', 'CodeA', 'CodeB']);
  assert.equal(duplicate.correct, 2); assert.equal(duplicate.errorsByType.insertion, 5);
  assert.equal(duplicate.codeAccuracy, 66.67);
  assert.equal(duplicate.differences[0].line, null);
});
test('perfect and empty inputs have no invented character errors', () => {
  assert.deepEqual(characterEdits('nAtW', 'nAtW'), []);
  assert.equal(compareCodes(['nAtW'], ['nAtW']).codeAccuracy, 100);
  assert.equal(compareCodes([], []).characterErrorRate, null);
});
