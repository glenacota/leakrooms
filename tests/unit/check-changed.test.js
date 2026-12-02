import test from 'node:test';
import { strict as assert } from 'node:assert';
import { filterCodeFiles } from '../../tools/check-changed.mjs';

test('changed-file checks keep unique JavaScript and module files', () => {
  assert.deepEqual(
    filterCodeFiles(['src/main.js', 'src/main.js', 'tools/check.mjs', 'package.json']),
    ['src/main.js', 'tools/check.mjs']
  );
});
