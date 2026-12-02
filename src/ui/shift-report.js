import { SCORE } from '../config/constants.js';
import { scoreRun } from '../game/score.js';
import { recordLeaderboardResult } from '../settings/leaderboard-store.js';

/** Scores, records, and prepares one terminal shift report for presentation. */
export function buildShiftReport(report, won, timestamp = new Date().toISOString()) {
  const score = scoreRun(report, won);
  const lines = [
    {
      description: 'Leaks sealed',
      qty: report.sealed,
      rate: SCORE.LEAK_PAY,
      amount: score.leaks,
    },
  ];
  if (won) {
    lines.push({
      description: 'Floors secured',
      qty: report.floors,
      rate: SCORE.FLOOR_PAY,
      amount: score.floors,
    });
    lines.push({
      description: 'Early-completion premium',
      qty: 1,
      rate: score.premium,
      amount: score.premium,
    });
  }
  lines.push({
    description: 'Casualties Costs',
    qty: report.deaths,
    rate: SCORE.CASUALTY_COST,
    amount: -score.casualties,
    isCost: true,
  });
  if (!won)
    lines.push({
      description: 'Incomplete Deliverable Fee',
      qty: 1,
      rate: SCORE.BREACH_FEE,
      amount: -score.breach,
      isCost: true,
    });

  const saved = recordLeaderboardResult({
    terms: report.terms,
    total: score.total,
    status: won ? 'COMPLETED' : 'FAILED',
    elapsedSeconds: Math.floor(report.time),
    timestamp,
  });
  if (!saved.ok) console.warn('Leaderboard result could not be saved:', saved.error);

  return { score, lines, timestamp };
}
