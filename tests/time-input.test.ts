import assert from 'node:assert/strict';
import test from 'node:test';

import { formatTimeInput, TIME_PATTERN } from '../src/data/time-input.ts';

test('inserts the colon automatically while typing digits', () => {
  assert.equal(formatTimeInput('7'), '7');
  assert.equal(formatTimeInput('19'), '19');
  assert.equal(formatTimeInput('193'), '19:3');
  assert.equal(formatTimeInput('1930'), '19:30');
  assert.equal(formatTimeInput('19:30'), '19:30');
  assert.equal(formatTimeInput('19305'), '19:30');
});

test('only full valid times pass', () => {
  assert.ok(TIME_PATTERN.test('07:05'));
  assert.ok(TIME_PATTERN.test('23:59'));
  assert.ok(!TIME_PATTERN.test('24:00'));
  assert.ok(!TIME_PATTERN.test('7:05'));
  assert.ok(!TIME_PATTERN.test('19:3'));
});
