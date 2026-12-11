import type { DailyAcceptedSubmissionResult, LeetCodeProfileStats, LeetCodeStatsResult, RecentAcceptedSubmissionResult } from '../types/leetcode';
import { LeetCodeApiError } from '../types/leetcode';

const API_BASE = (import.meta.env.VITE_LEETCODE_API_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');

export function usernameFromProfileUrl(profileUrl: string): string | null {
  try {
    const url = new URL(profileUrl);
    if (url.hostname !== 'leetcode.com' && !url.hostname.endsWith('.leetcode.com')) return null;
    const match = url.pathname.match(/\/u\/([^/]+)/i);
    return match?.[1] ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

function isProfileStats(value: unknown): value is LeetCodeProfileStats {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<LeetCodeProfileStats>;
  return typeof candidate.username === 'string'
    && typeof candidate.totalSolved === 'number'
    && typeof candidate.lastSynced === 'string'
    && !!candidate.difficulty
    && typeof candidate.difficulty.easy === 'number'
    && typeof candidate.difficulty.medium === 'number'
    && typeof candidate.difficulty.hard === 'number'
    && (candidate.totalActiveDays === undefined || typeof candidate.totalActiveDays === 'number');
}

async function requestStats(username: string, forceRefresh: boolean): Promise<LeetCodeStatsResult> {
  const safeUsername = encodeURIComponent(username);
  const endpoint = new URL(`${API_BASE}/api/users/${safeUsername}/stats${forceRefresh ? '/refresh' : ''}`);

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 25_000);
  try {
    const response = await fetch(endpoint, { method: forceRefresh ? 'POST' : 'GET', signal: controller.signal });
    const body = await response.json().catch(() => ({})) as Record<string, unknown>;

    if (!response.ok) {
      const detail = body.detail && typeof body.detail === 'object'
        ? body.detail as Record<string, unknown>
        : {};
      const code = typeof detail.code === 'string' ? detail.code : undefined;

      // First visit: no saved snapshot is a normal empty state, not an error.
      if (response.status === 404 && code === 'no_snapshot' && !forceRefresh) {
        return { stats: null, snapshotSource: 'none' };
      }

      const stale = isProfileStats(detail.stale) ? detail.stale : undefined;
      const message = typeof detail.message === 'string'
        ? detail.message
        : typeof body.detail === 'string'
          ? body.detail
          : code === 'user_not_found'
            ? 'No LeetCode account was found with that username.'
            : `Stats API returned HTTP ${response.status}`;
      throw new LeetCodeApiError(message, code, stale);
    }

    if (!isProfileStats(body)) {
      throw new LeetCodeApiError('The stats API returned an unexpected response.');
    }

    const sourceStats = body as unknown as LeetCodeProfileStats;
    const compatibleStats: LeetCodeProfileStats = {
      ...sourceStats,
      totalActiveDays: typeof body.totalActiveDays === 'number' ? body.totalActiveDays : 0,
      submissionCalendar: body.submissionCalendar
        && typeof body.submissionCalendar === 'object'
        && !Array.isArray(body.submissionCalendar)
        ? body.submissionCalendar as Record<string, number>
        : {},
    };

    return {
      stats: compatibleStats,
      snapshotSource: response.headers.get('X-Snapshot') === 'fresh' ? 'fresh' : 'cached',
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('The request timed out. Check that the Momentum stats API is running.');
    }
    if (error instanceof TypeError) {
      throw new Error('Cannot reach the Momentum stats API. Start it with: npm run leetcode-api');
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

/** Read the saved local snapshot. This function never requests LeetCode. */
export function fetchLeetCodeSnapshot(username: string): Promise<LeetCodeStatsResult> {
  return requestStats(username, false);
}

/** Explicit user action: the only frontend operation that requests a refresh. */
export function refreshLeetCodeSnapshot(username: string): Promise<LeetCodeStatsResult> {
  return requestStats(username, true);
}

export async function deleteLeetCodeSnapshot(username: string): Promise<void> {
  const endpoint = `${API_BASE}/api/users/${encodeURIComponent(username)}/stats`;
  const response = await fetch(endpoint, { method: 'DELETE' });
  if (!response.ok && response.status !== 404) {
    throw new Error(`Could not clear the saved snapshot (HTTP ${response.status}).`);
  }
}

/** Fetch the latest public accepted submissions only after an explicit sync click. */
export async function fetchRecentAcceptedSubmissions(username: string): Promise<RecentAcceptedSubmissionResult> {
  const endpoint = new URL(`${API_BASE}/api/users/${encodeURIComponent(username)}/submissions/recent`);
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 35_000);
  try {
    const response = await fetch(endpoint, { method: 'POST', signal: controller.signal });
    const body = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok) {
      const detail = body.detail && typeof body.detail === 'object'
        ? body.detail as Record<string, unknown>
        : {};
      const message = typeof detail.message === 'string'
        ? detail.message
        : detail.code === 'user_not_found'
          ? 'No LeetCode account was found with that username.'
          : `Recent submissions lookup failed (HTTP ${response.status}).`;
      throw new LeetCodeApiError(message, typeof detail.code === 'string' ? detail.code : undefined);
    }

    if (
      typeof body.username !== 'string'
      || !Array.isArray(body.submissions)
      || typeof body.limit !== 'number'
      || typeof body.limitReached !== 'boolean'
    ) {
      throw new LeetCodeApiError('The recent-submissions API returned an unexpected response.');
    }

    const submissions = body.submissions.filter((item): item is RecentAcceptedSubmissionResult['submissions'][number] => {
      if (!item || typeof item !== 'object') return false;
      const row = item as Record<string, unknown>;
      return typeof row.id === 'string'
        && typeof row.title === 'string'
        && typeof row.titleSlug === 'string'
        && typeof row.timestamp === 'number'
        && Number.isFinite(row.timestamp)
        && row.timestamp > 0;
    });

    return {
      username: body.username,
      submissions,
      limit: body.limit,
      limitReached: body.limitReached,
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('Recent submissions lookup timed out. Check the Momentum API and try again.');
    }
    if (error instanceof TypeError) {
      throw new Error('Cannot reach the Momentum stats API. Start it with: npm run leetcode-api');
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

/** Fetch accepted submissions for one selected local calendar date. */
export async function fetchDailyAcceptedSubmissions(
  username: string,
  day: string,
  timezone: string,
): Promise<DailyAcceptedSubmissionResult> {
  const safeUsername = encodeURIComponent(username);
  const params = new URLSearchParams({ day, timezone });
  const endpoint = new URL(`${API_BASE}/api/users/${safeUsername}/submissions/daily?${params.toString()}`);
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 35_000);
  try {
    const response = await fetch(endpoint, { method: 'POST', signal: controller.signal });
    const body = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok) {
      const detail = body.detail && typeof body.detail === 'object'
        ? body.detail as Record<string, unknown>
        : {};
      throw new LeetCodeApiError(
        typeof detail.message === 'string' ? detail.message : `Daily submissions lookup failed (HTTP ${response.status}).`,
        typeof detail.code === 'string' ? detail.code : undefined,
      );
    }

    if (
      typeof body.username !== 'string'
      || typeof body.day !== 'string'
      || typeof body.timezone !== 'string'
      || typeof body.fetchedCount !== 'number'
      || typeof body.limit !== 'number'
      || typeof body.limitReached !== 'boolean'
      || !Array.isArray(body.submissions)
      || !Array.isArray(body.recentSubmissions)
    ) {
      throw new LeetCodeApiError('The daily submissions API returned an unexpected response.');
    }

    const isSubmission = (item: unknown): item is RecentAcceptedSubmissionResult['submissions'][number] => {
      if (!item || typeof item !== 'object') return false;
      const row = item as Record<string, unknown>;
      return typeof row.id === 'string'
        && typeof row.title === 'string'
        && typeof row.titleSlug === 'string'
        && typeof row.timestamp === 'number'
        && Number.isFinite(row.timestamp)
        && row.timestamp > 0;
    };
    const submissions = body.submissions.filter(isSubmission);
    const recentSubmissions = body.recentSubmissions.filter(isSubmission);

    return {
      username: body.username,
      day: body.day,
      timezone: body.timezone,
      fetchedCount: body.fetchedCount,
      limit: body.limit,
      limitReached: body.limitReached,
      submissions,
      recentSubmissions,
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('Daily submissions lookup timed out. Check the Momentum API and try again.');
    }
    if (error instanceof TypeError) {
      throw new Error('Cannot reach the Momentum stats API. Start it with: npm run leetcode-api');
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

