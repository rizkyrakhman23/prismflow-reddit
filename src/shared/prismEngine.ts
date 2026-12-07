/**
 * PrismFlow Deterministic Optics Engine & Daily Chamber Generator
 * Pure TypeScript — runs identically on React Client, Devvit Hono Server, and Node tests.
 */

export const GRID_SIZE = 7;
export const EPOCH_DATE_KEY = '2026-12-01';

export type Dir = 'N' | 'E' | 'S' | 'W';
export type BeamColor = 'white' | 'cyan' | 'gold' | 'magenta';
export type PieceType = 'mirror_slash' | 'mirror_backslash' | 'splitter';

export type FixedTileKind = 'wall' | 'filter' | 'target' | 'mote';

export interface FixedTile {
  x: number;
  y: number;
  kind: FixedTileKind;
  color?: BeamColor;
}

export interface Placement {
  x: number;
  y: number;
  type: PieceType;
}

export interface Chamber {
  dateKey: string;
  chamberNumber: number;
  title: string;
  gridSize: number;
  emitter: {
    x: number;
    y: number;
    dir: Dir;
    color: BeamColor;
  };
  tiles: FixedTile[];
  par: number;
  maxSplitters: number;
  verifiedSolution: Placement[];
}

export interface BeamSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  dir: Dir;
  color: BeamColor;
}

export interface TraceResult {
  segments: BeamSegment[];
  litTargets: string[];
  totalTargets: number;
  collectedMotes: string[];
  totalMotes: number;
  solved: boolean;
  cellColors: Record<string, BeamColor>;
}

const CHAMBER_ADJECTIVES = [
  'Solar',
  'Obsidian',
  'Astral',
  'Velvet',
  'Chromatic',
  'Luminous',
  'Radiant',
  'Zenith',
  'Prism',
  'Crystal',
  'Harmonic',
  'Solstice'
];

const CHAMBER_NOUNS = [
  'Cathedral',
  'Sanctuary',
  'Atrium',
  'Observatory',
  'Refractor',
  'Vault',
  'Spire',
  'Lattice',
  'Nexus',
  'Gallery'
];

export const DIR_DELTA: Record<Dir, { dx: number; dy: number }> = {
  N: { dx: 0, dy: -1 },
  E: { dx: 1, dy: 0 },
  S: { dx: 0, dy: 1 },
  W: { dx: -1, dy: 0 }
};

export function rotateClockwise(dir: Dir): Dir {
  switch (dir) {
    case 'N':
      return 'E';
    case 'E':
      return 'S';
    case 'S':
      return 'W';
    case 'W':
      return 'N';
  }
}

export function reflectSlash(dir: Dir): Dir {
  switch (dir) {
    case 'E':
      return 'N';
    case 'N':
      return 'E';
    case 'W':
      return 'S';
    case 'S':
      return 'W';
  }
}

export function reflectBackslash(dir: Dir): Dir {
  switch (dir) {
    case 'E':
      return 'S';
    case 'S':
      return 'E';
    case 'W':
      return 'N';
    case 'N':
      return 'W';
  }
}

export function inBounds(x: number, y: number): boolean {
  return x >= 0 && x < GRID_SIZE && y >= 0 && y < GRID_SIZE;
}

export function cellKey(x: number, y: number): string {
  return `${x},${y}`;
}

export function getUtcDateKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function getPreviousDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return getUtcDateKey(dt);
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return getUtcDateKey(dt);
}

export function getChamberNumber(dateKey: string): number {
  const [ey, em, ed] = EPOCH_DATE_KEY.split('-').map(Number);
  const [y, m, d] = dateKey.split('-').map(Number);
  const epochMs = Date.UTC(ey ?? 2026, (em ?? 12) - 1, ed ?? 1);
  const targetMs = Date.UTC(y ?? 2026, (m ?? 12) - 1, d ?? 1);
  const diff = Math.floor((targetMs - epochMs) / 86_400_000) + 1;
  return Math.max(1, diff);
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function traceBeams(chamber: Chamber, placements: Placement[]): TraceResult {
  const tileMap = new Map<string, FixedTile>();
  const targetKeys: string[] = [];
  const moteKeys: string[] = [];

  for (const tile of chamber.tiles) {
    const k = cellKey(tile.x, tile.y);
    tileMap.set(k, tile);
    if (tile.kind === 'target') targetKeys.push(k);
    if (tile.kind === 'mote') moteKeys.push(k);
  }

  const pieceMap = new Map<string, Placement>();
  for (const p of placements) {
    const k = cellKey(p.x, p.y);
    // Player pieces cannot overwrite fixed tiles or emitter
    if (!tileMap.has(k) && !(p.x === chamber.emitter.x && p.y === chamber.emitter.y)) {
      pieceMap.set(k, p);
    }
  }

  const segments: BeamSegment[] = [];
  const litTargetSet = new Set<string>();
  const collectedMoteSet = new Set<string>();
  const cellColors: Record<string, BeamColor> = {};
  const visitedStates = new Set<string>();

  interface Ray {
    x: number;
    y: number;
    dir: Dir;
    color: BeamColor;
  }

  const queue: Ray[] = [
    {
      x: chamber.emitter.x,
      y: chamber.emitter.y,
      dir: chamber.emitter.dir,
      color: chamber.emitter.color
    }
  ];

  let safetySteps = 0;
  const MAX_STEPS = 256;

  while (queue.length > 0 && safetySteps < MAX_STEPS) {
    safetySteps += 1;
    const ray = queue.shift()!;
    const stateSig = `${ray.x},${ray.y},${ray.dir},${ray.color}`;
    if (visitedStates.has(stateSig)) continue;
    visitedStates.add(stateSig);

    const delta = DIR_DELTA[ray.dir];
    const nx = ray.x + delta.dx;
    const ny = ray.y + delta.dy;

    if (!inBounds(nx, ny)) continue;

    segments.push({
      x1: ray.x,
      y1: ray.y,
      x2: nx,
      y2: ny,
      dir: ray.dir,
      color: ray.color
    });

    const nk = cellKey(nx, ny);
    cellColors[nk] = ray.color;

    const tile = tileMap.get(nk);
    if (tile) {
      if (tile.kind === 'wall') {
        continue;
      }
      if (tile.kind === 'target') {
        if (!tile.color || tile.color === ray.color) {
          litTargetSet.add(nk);
        }
        // Crystals absorb the ray
        continue;
      }
      if (tile.kind === 'mote') {
        collectedMoteSet.add(nk);
        queue.push({ x: nx, y: ny, dir: ray.dir, color: ray.color });
        continue;
      }
      if (tile.kind === 'filter') {
        const nextColor = tile.color ?? ray.color;
        queue.push({ x: nx, y: ny, dir: ray.dir, color: nextColor });
        continue;
      }
    }

    const piece = pieceMap.get(nk);
    if (piece) {
      if (piece.type === 'mirror_slash') {
        queue.push({ x: nx, y: ny, dir: reflectSlash(ray.dir), color: ray.color });
      } else if (piece.type === 'mirror_backslash') {
        queue.push({ x: nx, y: ny, dir: reflectBackslash(ray.dir), color: ray.color });
      } else if (piece.type === 'splitter') {
        const straightColor: BeamColor = ray.color === 'white' ? 'gold' : ray.color;
        const splitColor: BeamColor = ray.color === 'white' ? 'cyan' : ray.color;
        queue.push({ x: nx, y: ny, dir: ray.dir, color: straightColor });
        queue.push({ x: nx, y: ny, dir: rotateClockwise(ray.dir), color: splitColor });
      }
      continue;
    }

    // Empty cell: beam continues straight
    queue.push({ x: nx, y: ny, dir: ray.dir, color: ray.color });
  }

  return {
    segments,
    litTargets: Array.from(litTargetSet),
    totalTargets: targetKeys.length,
    collectedMotes: Array.from(collectedMoteSet),
    totalMotes: moteKeys.length,
    solved: targetKeys.length > 0 && litTargetSet.size === targetKeys.length,
    cellColors
  };
}

function buildHandcraftedFallback(dateKey: string, chamberNumber: number, title: string): Chamber {
  const verifiedSolution: Placement[] = [
    { x: 2, y: 3, type: 'splitter' },
    { x: 5, y: 3, type: 'mirror_slash' },
    { x: 2, y: 5, type: 'mirror_slash' }
  ];
  return {
    dateKey,
    chamberNumber,
    title,
    gridSize: GRID_SIZE,
    emitter: { x: 0, y: 3, dir: 'E', color: 'white' },
    tiles: [
      { x: 5, y: 1, kind: 'target', color: 'gold' },
      { x: 0, y: 5, kind: 'target', color: 'magenta' },
      { x: 1, y: 5, kind: 'filter', color: 'magenta' },
      { x: 4, y: 3, kind: 'mote' },
      { x: 1, y: 1, kind: 'wall' },
      { x: 3, y: 5, kind: 'wall' },
      { x: 4, y: 1, kind: 'wall' },
      { x: 6, y: 5, kind: 'wall' }
    ],
    par: verifiedSolution.length,
    maxSplitters: 1,
    verifiedSolution
  };
}

function tryBuildProceduralChamber(
  dateKey: string,
  chamberNumber: number,
  title: string,
  rand: () => number
): Chamber | null {
  const edges: Array<{ x: number; y: number; dir: Dir }> = [
    { x: 0, y: 1 + Math.floor(rand() * 5), dir: 'E' },
    { x: 6, y: 1 + Math.floor(rand() * 5), dir: 'W' },
    { x: 1 + Math.floor(rand() * 5), y: 0, dir: 'S' },
    { x: 1 + Math.floor(rand() * 5), y: 6, dir: 'N' }
  ];
  const emitterBase = edges[Math.floor(rand() * edges.length)]!;
  const emitter = { ...emitterBase, color: 'white' as BeamColor };

  const occupied = new Set<string>([cellKey(emitter.x, emitter.y)]);
  const d0 = DIR_DELTA[emitter.dir];

  // Walk 1 or 2 steps to place splitter
  const splitDist = 1 + Math.floor(rand() * 2);
  const sx = emitter.x + d0.dx * splitDist;
  const sy = emitter.y + d0.dy * splitDist;
  if (!inBounds(sx, sy)) return null;

  for (let i = 1; i <= splitDist; i++) {
    occupied.add(cellKey(emitter.x + d0.dx * i, emitter.y + d0.dy * i));
  }

  // Straight branch (gold): advance 1-2 steps from splitter, place mirror, turn to target
  const straightDir = emitter.dir;
  const dA = DIR_DELTA[straightDir];
  const aDist = 1 + Math.floor(rand() * 2);
  const amx = sx + dA.dx * aDist;
  const amy = sy + dA.dy * aDist;
  if (!inBounds(amx, amy) || occupied.has(cellKey(amx, amy))) return null;
  for (let i = 1; i <= aDist; i++) {
    const ck = cellKey(sx + dA.dx * i, sy + dA.dy * i);
    if (i < aDist && occupied.has(ck)) return null;
    occupied.add(ck);
  }

  const mirrorTypes: Array<'mirror_slash' | 'mirror_backslash'> =
    rand() > 0.5 ? ['mirror_slash', 'mirror_backslash'] : ['mirror_backslash', 'mirror_slash'];

  let aMirrorType: PieceType | null = null;
  let aTarget: { x: number; y: number } | null = null;
  for (const mType of mirrorTypes) {
    const outDir = mType === 'mirror_slash' ? reflectSlash(straightDir) : reflectBackslash(straightDir);
    const dOut = DIR_DELTA[outDir];
    const tDist = 1 + Math.floor(rand() * 2);
    const tx = amx + dOut.dx * tDist;
    const ty = amy + dOut.dy * tDist;
    if (!inBounds(tx, ty)) continue;
    let clear = true;
    for (let s = 1; s <= tDist; s++) {
      if (occupied.has(cellKey(amx + dOut.dx * s, amy + dOut.dy * s))) {
        clear = false;
        break;
      }
    }
    if (clear) {
      aMirrorType = mType;
      aTarget = { x: tx, y: ty };
      for (let s = 1; s <= tDist; s++) {
        occupied.add(cellKey(amx + dOut.dx * s, amy + dOut.dy * s));
      }
      break;
    }
  }
  if (!aMirrorType || !aTarget) return null;

  // Split branch (cyan -> optional magenta filter): turns clockwise from emitter.dir
  const splitDir = rotateClockwise(emitter.dir);
  const dB = DIR_DELTA[splitDir];
  const bDist = 1 + Math.floor(rand() * 2);
  const bmx = sx + dB.dx * bDist;
  const bmy = sy + dB.dy * bDist;
  if (!inBounds(bmx, bmy) || occupied.has(cellKey(bmx, bmy))) return null;
  for (let i = 1; i <= bDist; i++) {
    const ck = cellKey(sx + dB.dx * i, sy + dB.dy * i);
    if (occupied.has(ck)) return null;
    occupied.add(ck);
  }

  let bMirrorType: PieceType | null = null;
  let bTarget: { x: number; y: number } | null = null;
  let bFilter: { x: number; y: number } | null = null;

  for (const mType of mirrorTypes) {
    const outDir = mType === 'mirror_slash' ? reflectSlash(splitDir) : reflectBackslash(splitDir);
    const dOut = DIR_DELTA[outDir];
    for (const tDist of [2, 3, 1]) {
      const tx = bmx + dOut.dx * tDist;
      const ty = bmy + dOut.dy * tDist;
      if (!inBounds(tx, ty)) continue;
      let clear = true;
      for (let s = 1; s <= tDist; s++) {
        if (occupied.has(cellKey(bmx + dOut.dx * s, bmy + dOut.dy * s))) {
          clear = false;
          break;
        }
      }
      if (clear) {
        bMirrorType = mType;
        bTarget = { x: tx, y: ty };
        if (tDist >= 2) {
          bFilter = { x: bmx + dOut.dx, y: bmy + dOut.dy };
        }
        for (let s = 1; s <= tDist; s++) {
          occupied.add(cellKey(bmx + dOut.dx * s, bmy + dOut.dy * s));
        }
        break;
      }
    }
    if (bTarget) break;
  }
  if (!bMirrorType || !bTarget) return null;

  const tiles: FixedTile[] = [
    { x: aTarget.x, y: aTarget.y, kind: 'target', color: 'gold' },
    { x: bTarget.x, y: bTarget.y, kind: 'target', color: bFilter ? 'magenta' : 'cyan' }
  ];
  if (bFilter) {
    tiles.push({ x: bFilter.x, y: bFilter.y, kind: 'filter', color: 'magenta' });
  }

  // Place 1 optional mote along a guaranteed ray cell not holding a piece or fixed tile
  const verifiedSolution: Placement[] = [
    { x: sx, y: sy, type: 'splitter' },
    { x: amx, y: amy, type: aMirrorType },
    { x: bmx, y: bmy, type: bMirrorType }
  ];
  const solSet = new Set(verifiedSolution.map((p) => cellKey(p.x, p.y)));
  const fixedSet = new Set(tiles.map((t) => cellKey(t.x, t.y)));

  const moteCandidate = { x: emitter.x + d0.dx, y: emitter.y + d0.dy };
  if (
    inBounds(moteCandidate.x, moteCandidate.y) &&
    !solSet.has(cellKey(moteCandidate.x, moteCandidate.y)) &&
    !fixedSet.has(cellKey(moteCandidate.x, moteCandidate.y))
  ) {
    tiles.push({ x: moteCandidate.x, y: moteCandidate.y, kind: 'mote' });
  }

  // Place 4-5 obsidian walls only on unoccupied cells
  const freeCells: Array<{ x: number; y: number }> = [];
  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      if (!occupied.has(cellKey(x, y))) {
        freeCells.push({ x, y });
      }
    }
  }
  const wallCount = Math.min(5, freeCells.length);
  for (let i = 0; i < wallCount; i++) {
    const idx = Math.floor(rand() * freeCells.length);
    const chosen = freeCells.splice(idx, 1)[0]!;
    tiles.push({ x: chosen.x, y: chosen.y, kind: 'wall' });
  }

  const chamber: Chamber = {
    dateKey,
    chamberNumber,
    title,
    gridSize: GRID_SIZE,
    emitter,
    tiles,
    par: verifiedSolution.length,
    maxSplitters: 1,
    verifiedSolution
  };

  const emptyTrace = traceBeams(chamber, []);
  if (emptyTrace.solved) return null;

  const solvedTrace = traceBeams(chamber, verifiedSolution);
  if (!solvedTrace.solved) return null;

  return chamber;
}

export function generateDailyChamber(dateKey: string = getUtcDateKey()): Chamber {
  const chamberNumber = getChamberNumber(dateKey);
  const baseSeed = hashString(`prismflow:${dateKey}`);
  const titleRand = mulberry32(baseSeed);
  const adj = CHAMBER_ADJECTIVES[Math.floor(titleRand() * CHAMBER_ADJECTIVES.length)]!;
  const noun = CHAMBER_NOUNS[Math.floor(titleRand() * CHAMBER_NOUNS.length)]!;
  const title = `The ${adj} ${noun}`;

  for (let salt = 0; salt < 48; salt++) {
    const rand = mulberry32(hashString(`prismflow:${dateKey}:${salt}`));
    const candidate = tryBuildProceduralChamber(dateKey, chamberNumber, title, rand);
    if (candidate) return candidate;
  }

  return buildHandcraftedFallback(dateKey, chamberNumber, title);
}

export function computeScore({
  par,
  piecesUsed,
  motesCollected,
  secondsElapsed,
  hintsUsed
}: {
  par: number;
  piecesUsed: number;
  motesCollected: number;
  secondsElapsed: number;
  hintsUsed: number;
}): { score: number; tier: 'GENIUS' | 'PAR' | 'CLEARED' } {
  const raw =
    1000 +
    (par - piecesUsed) * 250 +
    motesCollected * 150 +
    Math.max(0, 200 - Math.max(0, Math.floor(secondsElapsed))) -
    hintsUsed * 200;

  const score = Math.max(100, Math.round(raw));
  const tier = piecesUsed < par ? 'GENIUS' : piecesUsed === par ? 'PAR' : 'CLEARED';
  return { score, tier };
}

export function buildShareCard(
  chamber: Chamber,
  trace: TraceResult,
  stats: {
    score: number;
    piecesUsed: number;
    secondsElapsed: number;
    streak: number;
    tier: 'GENIUS' | 'PAR' | 'CLEARED';
  }
): string {
  const colorEmoji: Record<BeamColor, string> = {
    gold: '🟨',
    cyan: '🟦',
    magenta: '🟪',
    white: '⬜'
  };
  const tileMap = new Map<string, FixedTile>();
  for (const t of chamber.tiles) tileMap.set(cellKey(t.x, t.y), t);

  const rows: string[] = [];
  for (let y = 0; y < chamber.gridSize; y++) {
    let row = '';
    for (let x = 0; x < chamber.gridSize; x++) {
      const k = cellKey(x, y);
      if (x === chamber.emitter.x && y === chamber.emitter.y) {
        row += '🔆';
      } else if (tileMap.get(k)?.kind === 'target') {
        row += '💎';
      } else if (trace.cellColors[k]) {
        row += colorEmoji[trace.cellColors[k]!];
      } else {
        row += '⬛';
      }
    }
    rows.push(row);
  }

  const tierBadge =
    stats.tier === 'GENIUS' ? '✦ UNDER PAR!' : stats.tier === 'PAR' ? '★ PAR' : '✓ CLEARED';

  return [
    `PrismFlow #${chamber.chamberNumber} (${chamber.title}) — ${tierBadge}`,
    `Score: ${stats.score} | Pieces: ${stats.piecesUsed}/${chamber.par} | Time: ${stats.secondsElapsed}s | 🔥 Streak: ${stats.streak}`,
    '',
    ...rows
  ].join('\n');
}
