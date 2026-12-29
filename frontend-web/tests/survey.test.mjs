import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SURVEY_DIR = path.resolve(__dirname, '../src/components/modules/survey');

function readSurveyFile(name) {
  return fs.readFileSync(path.join(SURVEY_DIR, name), 'utf8');
}

test('FieldSurveyHub lets main shrink and pins Actions column on the right', () => {
  const source = readSurveyFile('FieldSurveyHub.tsx');

  // Flex child must include min-w-0 so wide tables do not push Resolve off-screen at 1366px.
  assert.match(source, /<main[^>]*min-w-0/);

  // Actions header and cell remain sticky on the right.
  assert.match(source, /<th[^>]*sticky right-0[^>]*>\s*Actions\s*<\/th>/);
  assert.match(source, /<td[^>]*sticky right-0/);

  // Combined columns preserve all required conflict fields.
  assert.match(source, /item\.conflict_code/);
  assert.match(source, /item\.asset_code/);
  assert.match(source, /item\.discrepancy_meters/);
  assert.match(source, /formatCoordPair\(item\.legacy_gis\.coordinates\)/);
  assert.match(source, /formatCoordPair\(item\.field_submission\.coordinates\)/);
  assert.match(source, /item\.field_submission\.surveyor/);
});

test('FieldSurveyHub wires conflict resolution only for PENDING_RESOLUTION rows', () => {
  const source = readSurveyFile('FieldSurveyHub.tsx');

  assert.match(source, /\/sync\/conflicts\/\$\{encodeURIComponent\(/);
  assert.match(source, /item\.status === 'PENDING_RESOLUTION'/);
  // ES5/ES2020 tsconfig compatibility: avoid replaceAll().
  assert.doesNotMatch(source, /\.replaceAll\(/);
});

test('ConflictResolveModal enforces 1000-char notes limit and disables buttons while submitting', () => {
  const modal = readSurveyFile('ConflictResolveModal.tsx');

  assert.match(modal, /maxLength=\{1000\}/);
  assert.match(modal, /ACCEPTED_FIELD/);
  assert.match(modal, /KEPT_LEGACY/);
  assert.match(modal, /disabled=\{submitting\}/);
});
