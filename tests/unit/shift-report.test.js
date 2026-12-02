import test from 'node:test';
import assert from 'node:assert/strict';
import { buildShiftReport } from '../../src/ui/shift-report.js';
import { LEADERBOARD_KEY } from '../../src/settings/leaderboard-store.js';
import { loadGame } from '../helpers/harness.js';

const { store } = await loadGame();
const timestamp = '2026-11-30T10:15:00.000Z';
const report = {
  sealed: 12,
  deaths: 2,
  floors: 5,
  time: 125.9,
  parTime: 1200,
  terms: 'RELAXED',
};

test('a completed shift returns invoice data and records the matching result', () => {
  store.delete(LEADERBOARD_KEY);
  const result = buildShiftReport(report, true, timestamp);

  assert.equal(result.timestamp, timestamp);
  assert.equal(result.score.total, 1419);
  assert.deepEqual(
    result.lines.map(({ description, qty, rate, amount, isCost }) => ({
      description,
      qty,
      rate,
      amount,
      isCost,
    })),
    [
      { description: 'Leaks sealed', qty: 12, rate: 100, amount: 1200, isCost: undefined },
      { description: 'Floors secured', qty: 5, rate: 50, amount: 250, isCost: undefined },
      {
        description: 'Early-completion premium',
        qty: 1,
        rate: 269,
        amount: 269,
        isCost: undefined,
      },
      { description: 'Casualties Costs', qty: 2, rate: 150, amount: -300, isCost: true },
    ]
  );
  assert.deepEqual(JSON.parse(store.get(LEADERBOARD_KEY)), [
    {
      terms: 'RELAXED',
      total: 1419,
      status: 'COMPLETED',
      elapsedSeconds: 125,
      timestamp,
    },
  ]);
});

test('a failed shift omits win payments and records a failed result', () => {
  store.delete(LEADERBOARD_KEY);
  const result = buildShiftReport({ ...report, time: 70 }, false, timestamp);

  assert.equal(result.score.total, 600);
  assert.deepEqual(
    result.lines.map(({ description, amount }) => [description, amount]),
    [
      ['Leaks sealed', 1200],
      ['Casualties Costs', -300],
      ['Incomplete Deliverable Fee', -300],
    ]
  );
  assert.deepEqual(JSON.parse(store.get(LEADERBOARD_KEY)), [
    {
      terms: 'RELAXED',
      total: 600,
      status: 'FAILED',
      elapsedSeconds: 70,
      timestamp,
    },
  ]);
});

test('leaderboard storage failure still returns a report and logs a warning', () => {
  const setItem = localStorage.setItem;
  const warn = console.warn;
  let warning;
  localStorage.setItem = () => {
    throw new Error('storage unavailable');
  };
  console.warn = (...args) => {
    warning = args;
  };
  try {
    const result = buildShiftReport(report, true, timestamp);
    assert.equal(result.score.total, 1419);
    assert.equal(result.lines.length, 4);
    assert.equal(warning[0], 'Leaderboard result could not be saved:');
    assert.match(warning[1].message, /storage unavailable/);
  } finally {
    localStorage.setItem = setItem;
    console.warn = warn;
  }
});
