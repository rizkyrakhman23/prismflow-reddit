import type { Chamber, Placement } from './prismEngine';

export interface LeaderboardEntry {
  username: string;
  score: number;
  rank: number;
}

export interface SavedRun {
  score: number;
  tier: 'GENIUS' | 'PAR' | 'CLEARED';
  piecesUsed: number;
  secondsElapsed: number;
  placements: Placement[];
  shareText: string;
}

export interface InitResponse {
  type: 'init';
  postId: string;
  username: string;
  todayDateKey: string;
  chamber: Chamber;
  streak: number;
  bestStreak: number;
  totalSolved: number;
  totalSolversToday: number;
  underParToday: number;
  savedRun: SavedRun | null;
  leaderboard: LeaderboardEntry[];
  alreadyShared: boolean;
}

export interface CompleteRequest {
  dateKey: string;
  placements: Placement[];
  secondsElapsed: number;
  hintsUsed: number;
}

export interface CompleteResponse {
  score: number;
  tier: 'GENIUS' | 'PAR' | 'CLEARED';
  rank: number;
  totalSolvers: number;
  underParCount: number;
  streak: number;
  bestStreak: number;
  leaderboard: LeaderboardEntry[];
  shareText: string;
}

export interface ShareRequest {
  dateKey: string;
  shareText: string;
}

export interface ShareResponse {
  shared: boolean;
  alreadyShared: boolean;
  commentId?: string;
}
