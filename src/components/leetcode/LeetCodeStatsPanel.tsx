import { useCallback, useEffect, useState } from 'react';
import { Activity, AlertCircle, CheckCircle2, ExternalLink, Flame, RefreshCw, Trophy } from 'lucide-react';
import {
  fetchLeetCodeSnapshot,
  refreshLeetCodeSnapshot,
  usernameFromProfileUrl,
} from '../../services/leetcodeService';
import { LeetCodeApiError } from '../../types/leetcode';
import type { LeetCodeProfileStats, LeetCodeStatsResult } from '../../types/leetcode';

type PanelState = {
  loading: boolean;
  error: string;
  result: LeetCodeStatsResult | null;
};

function number(value: number): string {
  return new Intl.NumberFormat('en-IN').format(value);
}

function formatTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

type MonthActivityDay = { key: string; day: number; count: number };

function activityForCurrentMonth(calendar: Record<string, number>, now = new Date()): MonthActivityDay[] {
  const year = now.getFullYear();
  const month = now.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const counts = new Map<string, number>();

  // LeetCode calendar keys are Unix seconds at midnight UTC. Always read them
  // in UTC so the day never shifts with the computer's local timezone.
  for (const [timestamp, count] of Object.entries(calendar)) {
    const parsedTimestamp = Number(timestamp);
    if (!Number.isFinite(parsedTimestamp)) continue;
    const date = new Date(parsedTimestamp * 1000);
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month) continue;
    const key = `${year}-${month + 1}-${date.getUTCDate()}`;
    counts.set(key, (counts.get(key) ?? 0) + Number(count || 0));
  }

  // Render the entire month, filling omitted zero-activity days with 0.
  return Array.from({ length: daysInMonth }, (_, index) => {
    const day = index + 1;
    const key = `${year}-${month + 1}-${day}`;
    return { key, day, count: counts.get(key) ?? 0 };
  });
}

function calendarSummary(calendar: Record<string, number>) {
  const entries = Object.entries(calendar)
    .map(([timestamp, count]) => ({ timestamp: Number(timestamp), count: Number(count || 0) }))
    .filter((entry) => Number.isFinite(entry.timestamp))
    .sort((a, b) => a.timestamp - b.timestamp);

  const totalSubmissions = entries.reduce((total, entry) => total + entry.count, 0);
  const first = entries.length ? new Date(entries[0].timestamp * 1000) : null;
  const last = entries.length ? new Date(entries[entries.length - 1].timestamp * 1000) : null;
  const formatUtcDate = (date: Date) => new Intl.DateTimeFormat('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).format(date);

  return {
    totalSubmissions,
    activeDates: entries.length,
    range: first && last ? `${formatUtcDate(first)} – ${formatUtcDate(last)}` : 'No dates returned',
  };
}

function monthLabel(date = new Date()): string {
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(date);
}

export default function LeetCodeStatsPanel({ profileUrl }: { profileUrl: string }) {
  const username = usernameFromProfileUrl(profileUrl);
  const [state, setState] = useState<PanelState>({ loading: false, error: '', result: null });

  const loadSnapshot = useCallback(async () => {
    if (!username) {
      setState({ loading: false, error: 'Save a valid LeetCode profile URL in Settings first.', result: null });
      return;
    }
    setState((current) => ({ ...current, loading: true, error: '' }));
    try {
      // Read-only local API call: no upstream LeetCode request on page open.
      const result = await fetchLeetCodeSnapshot(username);
      setState({ loading: false, error: '', result });
    } catch (error) {
      setState((current) => ({
        ...current,
        loading: false,
        error: error instanceof Error ? error.message : 'Could not load the saved LeetCode snapshot.',
      }));
    }
  }, [username]);

  const onRefresh = useCallback(async () => {
    if (!username) {
      setState((current) => ({ ...current, error: 'Save a valid LeetCode profile URL in Settings first.' }));
      return;
    }
    setState((current) => ({ ...current, loading: true, error: '' }));
    try {
      const result = await refreshLeetCodeSnapshot(username);
      setState({ loading: false, error: '', result });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not refresh LeetCode statistics.';
      setState((current) => ({
        ...current,
        loading: false,
        error: error instanceof LeetCodeApiError && error.code === 'user_not_found'
          ? 'No LeetCode account was found with that username.'
          : `${message}${current.result?.stats || (error instanceof LeetCodeApiError && error.stale) ? ' Showing the last saved snapshot.' : ''}`,
        // The server can attach the previous snapshot on refresh failure. Never clear
        // the existing stats while showing an error.
        result: error instanceof LeetCodeApiError && error.stale
          ? { stats: error.stale, snapshotSource: 'cached' }
          : current.result,
      }));
    }
  }, [username]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const stats: LeetCodeProfileStats | null = state.result?.stats ?? null;
  const tags = stats ? Object.entries(stats.tagCounts).sort((a, b) => b[1] - a[1]).slice(0, 6) : [];
  const calendar = stats?.submissionCalendar ?? {};
  const calendarAvailable = Object.keys(calendar).length > 0;
  const monthActivity = stats && calendarAvailable ? activityForCurrentMonth(calendar) : [];
  const currentMonthSubmissions = monthActivity.reduce((total, day) => total + day.count, 0);
  const historicalCalendar = calendarAvailable ? calendarSummary(calendar) : null;
  const maxDailySubmissions = Math.max(1, ...monthActivity.map((day) => day.count));

  return (
    <section className="panel lc-remote-panel">
      <div className="panel-heading lc-remote-heading">
        <div>
          <span className="section-kicker">PUBLIC PROFILE SNAPSHOT</span>
          <h2>LeetCode account</h2>
          <p className="panel-subtitle">Saved profile statistics. Refresh only when you choose.</p>
        </div>
        <button className="secondary-button lc-sync-button" onClick={() => void onRefresh()} disabled={state.loading || !username}>
          <RefreshCw size={14} className={state.loading ? 'spin' : ''}/>
          {state.loading ? 'Refreshing…' : 'Refresh now'}
        </button>
      </div>

      {state.loading && !stats && (
        <div className="lc-remote-message"><RefreshCw size={16} className="spin"/> Loading saved snapshot…</div>
      )}

      {state.error && (
        <div className="lc-remote-error">
          <AlertCircle size={16}/>
          <div><strong>{stats ? 'Refresh unsuccessful' : 'LeetCode snapshot unavailable'}</strong><span>{state.error}</span></div>
        </div>
      )}

      {stats && (
        <>
          <div className="lc-remote-stat-grid">
            <div className="lc-remote-stat primary"><span>Total solved</span><strong>{number(stats.totalSolved)}</strong><small>@{stats.username}</small></div>
            <div className="lc-remote-stat"><Trophy size={15}/><span>Global ranking</span><strong>{stats.ranking ? `#${number(stats.ranking)}` : '—'}</strong></div>
            <div className="lc-remote-stat"><Flame size={15}/><span>All-time max streak</span><strong>{number(stats.streak)} days</strong></div>
            <div className="lc-remote-stat"><Activity size={15}/><span>Total active days</span><strong>{calendarAvailable ? number(stats.totalActiveDays ?? 0) : '—'}</strong></div>
          </div>
          <div className="lc-remote-lower">
            <div className="lc-profile-left-column">
              <div className="lc-difficulty-breakdown">
                <span className="section-kicker">DIFFICULTY BREAKDOWN</span>
                <div className="lc-difficulty-row"><span>Easy</span><strong>{number(stats.difficulty.easy)}</strong><i><b className="easy" style={{ width: `${stats.totalSolved ? stats.difficulty.easy / stats.totalSolved * 100 : 0}%` }}/></i></div>
                <div className="lc-difficulty-row"><span>Medium</span><strong>{number(stats.difficulty.medium)}</strong><i><b className="medium" style={{ width: `${stats.totalSolved ? stats.difficulty.medium / stats.totalSolved * 100 : 0}%` }}/></i></div>
                <div className="lc-difficulty-row"><span>Hard</span><strong>{number(stats.difficulty.hard)}</strong><i><b className="hard" style={{ width: `${stats.totalSolved ? stats.difficulty.hard / stats.totalSolved * 100 : 0}%` }}/></i></div>
              </div>
              <div className="lc-monthly-activity">
                <div className="lc-monthly-heading">
                  <span className="section-kicker">{monthLabel().toUpperCase()} ACTIVITY</span>
                  <strong>{calendarAvailable ? `${number(currentMonthSubmissions)} submissions` : 'Not synced'}</strong>
                </div>
                {monthActivity.length ? (
                  <div className="lc-month-bars" role="img" aria-label={`Daily LeetCode submissions during ${monthLabel()}`}>
                    {monthActivity.map((day) => (
                      <div className="lc-month-day" key={day.key} title={`${day.day} ${monthLabel()}: ${day.count} submissions`}>
                        <div className="lc-month-bar-track">
                          <div className="lc-month-bar" style={{ height: `${day.count ? Math.max(5, day.count / maxDailySubmissions * 100) : 2}%` }}/>
                        </div>
                        <span>{day.day === 1 || day.day % 5 === 0 || day.day === monthActivity.length ? day.day : ''}</span>
                      </div>
                    ))}
                  </div>
                ) : <span className="lc-empty-tags">Calendar data is not in this saved snapshot. Select Refresh now to fetch it.</span>}
                {historicalCalendar && <p className="lc-monthly-caption">
                  Returned calendar: {number(historicalCalendar.totalSubmissions)} submissions across {number(historicalCalendar.activeDates)} active dates ({historicalCalendar.range})
                </p>}
              </div>
            </div>
            <div className="lc-topics-breakdown">
              <span className="section-kicker">TOP SOLVED TOPICS</span>
              {tags.length ? tags.map(([tag, count]) => <div className="lc-topic-row" key={tag}><span>{tag}</span><strong>{number(count)}</strong></div>) : <span className="lc-empty-tags">No topic breakdown returned.</span>}
            </div>
          </div>
          <div className="lc-remote-footer">
            <span><CheckCircle2 size={13}/> Saved {formatTimestamp(stats.lastSynced)}{state.result?.snapshotSource === 'fresh' ? ' · just refreshed' : ' · local snapshot'}</span>
            <a href={profileUrl} target="_blank" rel="noreferrer">Open profile <ExternalLink size={12}/></a>
          </div>
        </>
      )}

      {!stats && !state.loading && !state.error && (
        <div className="lc-remote-message"><Activity size={16}/> No saved snapshot yet. Select <strong>Refresh now</strong> to fetch your profile statistics.</div>
      )}
      <p className="lc-remote-footnote">Opening this page only reads the saved local snapshot. The Refresh button makes one user-triggered upstream attempt; LeetCode may reject or change its undocumented endpoint. Daily accepted-solve history is tracked separately.</p>
    </section>
  );
}
