import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysToDateKey,
  buildShareCard,
  computeScore,
  generateDailyChamber,
  traceBeams,
  type Chamber
} from '../src/shared/prismEngine.ts';

test('365 consecutive daily chambers are non-trivial and 100% solvable', () => {
  for (let i = 0; i < 365; i++) {
    const dateKey = addDaysToDateKey('2026-12-01', i);
    const chamber = generateDailyChamber(dateKey);

    assert.equal(chamber.dateKey, dateKey);
    assert.ok(chamber.par >= 2, `Chamber ${dateKey} must require at least 2 pieces`);
    assert.ok(chamber.verifiedSolution.length === chamber.par);

    const emptyTrace = traceBeams(chamber, []);
    assert.equal(emptyTrace.solved, false, `Chamber ${dateKey} must NOT be solved with empty board`);

    const solvedTrace = traceBeams(chamber, chamber.verifiedSolution);
    assert.equal(
      solvedTrace.solved,
      true,
      `Chamber ${dateKey} failed verifiedSolution (${solvedTrace.litTargets.length}/${solvedTrace.totalTargets})`
    );
  }
});

test('Chromatic splitter converts white beam into gold straight + cyan clockwise and filter tints to magenta', () => {
  const chamber: Chamber = {
    dateKey: '2026-12-08',
    chamberNumber: 8,
    title: 'Test Optics',
    gridSize: 7,
    emitter: { x: 0, y: 3, dir: 'E', color: 'white' },
    tiles: [
      { x: 5, y: 3, kind: 'target', color: 'gold' },
      { x: 2, y: 5, kind: 'filter', color: 'magenta' },
      { x: 2, y: 6, kind: 'target', color: 'magenta' }
    ],
    par: 1,
    maxSplitters: 1,
    verifiedSolution: [{ x: 2, y: 3, type: 'splitter' }]
  };

  const trace = traceBeams(chamber, chamber.verifiedSolution);
  assert.equal(trace.solved, true);
  assert.equal(trace.cellColors['5,3'], 'gold');
  assert.equal(trace.cellColors['2,4'], 'cyan');
  assert.equal(trace.cellColors['2,6'], 'magenta');
});

test('4-mirror infinite reflection loop terminates safely via visited-state guard', () => {
  const chamber: Chamber = {
    dateKey: '2026-12-09',
    chamberNumber: 9,
    title: 'Loop Guard',
    gridSize: 7,
    emitter: { x: 0, y: 2, dir: 'E', color: 'white' },
    tiles: [{ x: 6, y: 6, kind: 'target', color: 'white' }],
    par: 4,
    maxSplitters: 0,
    verifiedSolution: []
  };

  const trace = traceBeams(chamber, [
    { x: 4, y: 2, type: 'mirror_backslash' },
    { x: 4, y: 4, type: 'mirror_slash' },
    { x: 2, y: 4, type: 'mirror_backslash' },
    { x: 2, y: 2, type: 'mirror_slash' }
  ]);
  assert.equal(trace.solved, false);
  assert.ok(trace.segments.length < 64, 'Loop should terminate cleanly well below MAX_STEPS');
});

test('computeScore rewards under-par efficiency and penalizes hints', () => {
  const genius = computeScore({ par: 3, piecesUsed: 2, motesCollected: 1, secondsElapsed: 20, hintsUsed: 0 });
  const par = computeScore({ par: 3, piecesUsed: 3, motesCollected: 1, secondsElapsed: 20, hintsUsed: 0 });
  const hinted = computeScore({ par: 3, piecesUsed: 3, motesCollected: 1, secondsElapsed: 20, hintsUsed: 1 });

  assert.equal(genius.tier, 'GENIUS');
  assert.equal(par.tier, 'PAR');
  assert.ok(genius.score > par.score);
  assert.ok(par.score > hinted.score);
});

test('buildShareCard produces spoiler-free 7x7 emoji grid with no mirror symbols', () => {
  const chamber = generateDailyChamber('2026-12-08');
  const trace = traceBeams(chamber, chamber.verifiedSolution);
  const card = buildShareCard(chamber, trace, {
    score: 1320,
    piecesUsed: chamber.par,
    secondsElapsed: 32,
    streak: 4,
    tier: 'PAR'
  });

  assert.match(card, /PrismFlow #8/);
  assert.match(card, /🔆/);
  assert.match(card, /💎/);
  const gridSection = card.split('\n\n')[1] ?? '';
  assert.doesNotMatch(gridSection, /[\/\\◇]/, 'Share card grid must never leak mirror or splitter placements');
});
