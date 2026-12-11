export interface LeetCodeProfileStats {
  username: string;
  ranking: number;
  totalSolved: number;
  difficulty: {
    easy: number;
    medium: number;
    hard: number;
  };
  streak: number;
  totalActiveDays: number;
  /** Unix timestamp (seconds) -> submission count for that calendar day. */
  submissionCalendar: Record<string, number>;
  tagCounts: Record<string, number>;
  /** ISO timestamp written when the snapshot was refreshed. */
  lastSynced: string;
}

export interface LeetCodeStatsResult {
  stats: LeetCodeProfileStats | null;
  snapshotSource: 'cached' | 'fresh' | 'none';
}

export class LeetCodeApiError extends Error {
  readonly code?: string;
  readonly stale?: LeetCodeProfileStats;

  constructor(message: string, code?: string, stale?: LeetCodeProfileStats) {
    super(message);
    this.name = 'LeetCodeApiError';
    this.code = code;
    this.stale = stale;
  }
}

export interface RecentAcceptedSubmission {
  id: string;
  title: string;
  titleSlug: string;
  /** Unix timestamp in seconds, as returned by LeetCode. */
  timestamp: number;
}

export interface RecentAcceptedSubmissionResult {
  username: string;
  submissions: RecentAcceptedSubmission[];
  limit: number;
  limitReached: boolean;
}

export interface DailyAcceptedSubmissionResult extends RecentAcceptedSubmissionResult {
  day: string;
  timezone: string;
  fetchedCount: number;
  recentSubmissions: RecentAcceptedSubmission[];
}

