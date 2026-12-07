import { Hono } from 'hono';
import { context, reddit, redis } from '@devvit/web/server';
import type {
  CompleteRequest,
  CompleteResponse,
  InitResponse,
  LeaderboardEntry,
  SavedRun,
  ShareRequest,
  ShareResponse
} from '../../shared/api';
import {
  buildShareCard,
  computeScore,
  generateDailyChamber,
  getPreviousDateKey,
  getUtcDateKey,
  traceBeams
} from '../../shared/prismEngine';

export const api = new Hono();

async function getLeaderboard(dateKey: string): Promise<LeaderboardEntry[]> {
  try {
    const rows = await redis.zRange(`pf:lb:${dateKey}`, 0, 9, {
      by: 'rank',
      reverse: true
    });
    return rows.map((r, idx) => ({
      username: r.member,
      score: Math.round(r.score),
      rank: idx + 1
    }));
  } catch (err) {
    console.warn('Leaderboard fetch fallback:', err);
    return [];
  }
}

api.get('/init', async (c) => {
  const postId = context.postId ?? 'local-preview';
  const todayDateKey = getUtcDateKey();
  const requestedDate = c.req.query('date');
  const dateKey =
    requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : todayDateKey;

  try {
    const [usernameRaw, solversRaw, underParRaw, leaderboard] = await Promise.all([
      reddit.getCurrentUsername().catch(() => undefined),
      redis.get(`pf:solvers:${dateKey}`).catch(() => undefined),
      redis.get(`pf:underpar:${dateKey}`).catch(() => undefined),
      getLeaderboard(dateKey)
    ]);

    const username = usernameRaw ?? 'Redditor';
    const [userStats, savedRunRaw, sharedFlag] = await Promise.all([
      redis.hGetAll(`pf:user:${username}`).catch((): Record<string, string> => ({})),
      redis.get(`pf:run:${dateKey}:${username}`).catch(() => undefined),
      redis.get(`pf:shared:${dateKey}:${username}`).catch(() => undefined)
    ]);

    let savedRun: SavedRun | null = null;
    if (savedRunRaw) {
      try {
        savedRun = JSON.parse(savedRunRaw) as SavedRun;
      } catch {
        savedRun = null;
      }
    }

    const chamber = generateDailyChamber(dateKey);
    const streak = parseInt(userStats?.streak ?? '0', 10) || 0;
    const bestStreak = parseInt(userStats?.bestStreak ?? '0', 10) || 0;
    const totalSolved = parseInt(userStats?.totalSolved ?? '0', 10) || 0;

    return c.json<InitResponse>({
      type: 'init',
      postId,
      username,
      todayDateKey,
      chamber,
      streak,
      bestStreak,
      totalSolved,
      totalSolversToday: parseInt(solversRaw ?? '0', 10) || 0,
      underParToday: parseInt(underParRaw ?? '0', 10) || 0,
      savedRun,
      leaderboard,
      alreadyShared: Boolean(sharedFlag)
    });
  } catch (err) {
    console.error('Init error:', err);
    return c.json({ status: 'error', message: 'Failed to initialize PrismFlow' }, 500);
  }
});

api.post('/complete', async (c) => {
  try {
    const body = await c.req.json<CompleteRequest>();
    const dateKey =
      body.dateKey && /^\d{4}-\d{2}-\d{2}$/.test(body.dateKey) ? body.dateKey : getUtcDateKey();
    const placements = Array.isArray(body.placements) ? body.placements : [];
    const secondsElapsed = Math.max(1, Math.round(Number(body.secondsElapsed) || 1));
    const hintsUsed = Math.max(0, Math.round(Number(body.hintsUsed) || 0));

    // Server-side deterministic verification (anti-cheat)
    const chamber = generateDailyChamber(dateKey);
    const trace = traceBeams(chamber, placements);
    if (!trace.solved) {
      return c.json(
        { status: 'error', message: 'Solution did not illuminate all target crystals.' },
        400
      );
    }

    const username = (await reddit.getCurrentUsername().catch(() => undefined)) ?? 'Redditor';
    const { score, tier } = computeScore({
      par: chamber.par,
      piecesUsed: placements.length,
      motesCollected: trace.collectedMotes.length,
      secondsElapsed,
      hintsUsed
    });

    // Update leaderboard if score improved or new
    const existingScore = await redis.zScore(`pf:lb:${dateKey}`, username).catch(() => undefined);
    if (existingScore === undefined || score > existingScore) {
      await redis.zAdd(`pf:lb:${dateKey}`, { member: username, score });
    }

    // Atomic first-solve guard for daily solvers & streak tracking
    const isFirstSolveToday = await redis
      .hSetNX(`pf:solvedset:${dateKey}`, username, '1')
      .catch(() => 0);

    let streak = 1;
    let bestStreak = 1;
    const userKey = `pf:user:${username}`;
    const prevStats = await redis.hGetAll(userKey).catch((): Record<string, string> => ({}));
    const prevStreak = parseInt(prevStats?.streak ?? '0', 10) || 0;
    const prevBest = parseInt(prevStats?.bestStreak ?? '0', 10) || 0;
    const prevTotal = parseInt(prevStats?.totalSolved ?? '0', 10) || 0;
    const lastSolvedDate = prevStats?.lastSolvedDate ?? '';

    if (isFirstSolveToday === 1) {
      await redis.incrBy(`pf:solvers:${dateKey}`, 1);
      if (placements.length < chamber.par) {
        await redis.incrBy(`pf:underpar:${dateKey}`, 1);
      }
      const yesterday = getPreviousDateKey(dateKey);
      if (lastSolvedDate === dateKey) {
        streak = Math.max(1, prevStreak);
      } else if (lastSolvedDate === yesterday) {
        streak = prevStreak + 1;
      } else {
        streak = 1;
      }
      bestStreak = Math.max(prevBest, streak);
      await redis.hSet(userKey, {
        streak: String(streak),
        bestStreak: String(bestStreak),
        lastSolvedDate: dateKey,
        totalSolved: String(prevTotal + 1)
      });
    } else {
      streak = Math.max(1, prevStreak);
      bestStreak = Math.max(prevBest, streak);
    }

    const shareText = buildShareCard(chamber, trace, {
      score,
      piecesUsed: placements.length,
      secondsElapsed,
      streak,
      tier
    });

    const savedRun: SavedRun = {
      score,
      tier,
      piecesUsed: placements.length,
      secondsElapsed,
      placements,
      shareText
    };
    await redis.set(`pf:run:${dateKey}:${username}`, JSON.stringify(savedRun));

    const [leaderboard, solversRaw, underParRaw] = await Promise.all([
      getLeaderboard(dateKey),
      redis.get(`pf:solvers:${dateKey}`).catch(() => '1'),
      redis.get(`pf:underpar:${dateKey}`).catch(() => '0')
    ]);

    const myEntry = leaderboard.find((e) => e.username === username);
    const rank = myEntry ? myEntry.rank : Math.max(1, parseInt(solversRaw ?? '1', 10) || 1);

    return c.json<CompleteResponse>({
      score,
      tier,
      rank,
      totalSolvers: parseInt(solversRaw ?? '1', 10) || 1,
      underParCount: parseInt(underParRaw ?? '0', 10) || 0,
      streak,
      bestStreak,
      leaderboard,
      shareText
    });
  } catch (err) {
    console.error('Complete error:', err);
    return c.json({ status: 'error', message: 'Failed to submit completion' }, 500);
  }
});

api.post('/share', async (c) => {
  const postId = context.postId;
  if (!postId) {
    return c.json({ status: 'error', message: 'Missing postId context' }, 400);
  }

  try {
    const body = await c.req.json<ShareRequest>();
    const dateKey =
      body.dateKey && /^\d{4}-\d{2}-\d{2}$/.test(body.dateKey) ? body.dateKey : getUtcDateKey();
    const username = (await reddit.getCurrentUsername().catch(() => undefined)) ?? 'Redditor';

    const claimed = await redis
      .set(`pf:shared:${dateKey}:${username}`, '1', { nx: true })
      .catch(() => undefined);

    if (!claimed) {
      return c.json<ShareResponse>({ shared: true, alreadyShared: true });
    }

    const cleanText = String(body.shareText || '').slice(0, 1200);
    const commentText = `**u/${username}** solved today's chamber!\n\n\`\`\`\n${cleanText}\n\`\`\``;
    const comment = await reddit.submitComment({
      id: postId,
      text: commentText
    });

    return c.json<ShareResponse>({
      shared: true,
      alreadyShared: false,
      commentId: comment.id
    });
  } catch (err) {
    console.error('Share error:', err);
    return c.json({ status: 'error', message: 'Failed to post score comment' }, 500);
  }
});
