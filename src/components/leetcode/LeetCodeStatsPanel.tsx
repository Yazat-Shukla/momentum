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
  const currentMonthActiveDays = monthActivity.filter((day) => day.count > 0).length;
  const historicalCalendar = calendarAvailable ? calendarSummary(calendar) : null;
  const maxDailySubmissions = Math.max(1, ...monthActivity.map((day) => day.count));
  // Keep low-activity days visible without letting one or two submissions
  // fill the chart. For this month, 2 submissions use 50% of the plot height.
  const chartScaleMax = Math.max(4, Math.ceil(maxDailySubmissions * 1.5));
  const chartWidth = 1000;
  const chartLeft = 24;
  const chartRight = 986;
  const chartTop = 18;
  const chartBottom = 168;
  const chartStep = monthActivity.length ? (chartRight - chartLeft) / monthActivity.length : 0;
  const chartPoints = monthActivity.map((day, index) => {
    const rollingWindow = monthActivity.slice(Math.max(0, index - 6), index + 1);
    const rollingAverage = rollingWindow.reduce((total, item) => total + item.count, 0) / rollingWindow.length;
    return {
      ...day,
      x: chartLeft + chartStep * (index + 0.5),
      y: chartBottom - (day.count / chartScaleMax) * (chartBottom - chartTop),
      trendY: chartBottom - (rollingAverage / chartScaleMax) * (chartBottom - chartTop),
    };
  });
  // The bars show exact daily counts; the smoother line is a trailing 7-day average.
  // End the visible trend after the final non-zero rolling-average day instead
  // of drawing a long, meaningless flat line across the rest of the month.
  const lastActiveIndex = chartPoints.reduce(
    (last, point, index) => point.count > 0 ? index : last,
    -1,
  );
  const trendPoints = lastActiveIndex >= 0
    ? chartPoints.slice(0, Math.min(chartPoints.length, lastActiveIndex + 8))
    : [];
  const trendPath = trendPoints.reduce((path, point, index) => {
    if (index === 0) return `M ${point.x} ${point.trendY}`;
    const previous = trendPoints[index - 1];
    const dx = point.x - previous.x;
    return `${path} C ${previous.x + dx / 3} ${previous.trendY}, ${point.x - dx / 3} ${point.trendY}, ${point.x} ${point.trendY}`;
  }, '');
  const firstTrendPoint = trendPoints[0];
  const lastTrendPoint = trendPoints[trendPoints.length - 1];
  const areaPath = trendPoints.length
    ? `${trendPath} L ${lastTrendPoint.x} ${chartBottom} L ${firstTrendPoint.x} ${chartBottom} Z`
    : '';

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

            </div>
            <div className="lc-topics-breakdown">
              <span className="section-kicker">TOP SOLVED TOPICS</span>
              {tags.length ? tags.map(([tag, count]) => <div className="lc-topic-row" key={tag}><span>{tag}</span><strong>{number(count)}</strong></div>) : <span className="lc-empty-tags">No topic breakdown returned.</span>}
            </div>
          </div>
          <div className="lc-monthly-activity lc-monthly-activity-full">
            <div className="lc-monthly-heading">
              <div className="lc-monthly-title">
                <span className="section-kicker">{monthLabel().toUpperCase()} ACTIVITY</span>
                <h3>Submission activity</h3>
                <p>Daily submissions across the current month</p>
              </div>
              <div className="lc-monthly-summary">
                <div><strong>{calendarAvailable ? number(currentMonthSubmissions) : '—'}</strong><span>Submissions</span></div>
                <div><strong>{calendarAvailable ? number(currentMonthActiveDays) : '—'}</strong><span>Active days</span></div>
              </div>
            </div>
            {monthActivity.length ? (
              <div className="lc-hybrid-chart">
                <svg viewBox={`0 0 ${chartWidth} 220`} role="img" aria-label={`Daily LeetCode submissions during ${monthLabel()}`}>
                  <defs>
                    <linearGradient id="lc-hybrid-area" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#a995ff" stopOpacity=".42"/>
                      <stop offset="100%" stopColor="#8a72e6" stopOpacity=".045"/>
                    </linearGradient>
                    <linearGradient id="lc-hybrid-bars" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#c5b3ff"/>
                      <stop offset="100%" stopColor="#735bd2"/>
                    </linearGradient>
                    <linearGradient id="lc-hybrid-line" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor="#c6b4ff"/>
                      <stop offset="100%" stopColor="#8e75ed"/>
                    </linearGradient>
                    <filter id="lc-hybrid-glow" x="-100%" y="-100%" width="300%" height="300%">
                      <feGaussianBlur stdDeviation="2" result="blur"/>
                      <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
                    </filter>
                  </defs>
                  {[chartTop, (chartTop + chartBottom) / 2, chartBottom].map((y) => (
                    <line key={y} x1={chartLeft} y1={y} x2={chartRight} y2={y} className="lc-chart-gridline"/>
                  ))}
                  {chartPoints.map((point) => {
                    const barWidth = Math.min(19, chartStep * 0.62);
                    return (
                      <g key={`track-${point.key}`}>
                        <title>{`${point.day} ${monthLabel()}: ${point.count} submissions`}</title>
                        <rect
                          x={point.x - barWidth / 2}
                          y={chartTop}
                          width={barWidth}
                          height={chartBottom - chartTop}
                          rx={barWidth / 2}
                          fill="#34384d"
                          opacity=".42"
                        />
                      </g>
                    );
                  })}
                  {trendPoints.length > 0 && <path d={areaPath} fill="url(#lc-hybrid-area)"/>}
                  {chartPoints.filter((point) => point.count > 0).map((point) => {
                    const barWidth = Math.min(19, chartStep * 0.62);
                    const barHeight = (point.count / chartScaleMax) * (chartBottom - chartTop);
                    const activityRatio = Math.min(1, point.count / chartScaleMax);
                    const violetOpacity = 0.48 + activityRatio * 0.40;
                    const violetLightness = 68 - activityRatio * 8;
                    const purpleGlow = 0.12 + activityRatio * 0.20;
                    const glowBlur = 2 + activityRatio * 2;
                    return (
                      <g key={`bar-${point.key}`}>
                        <title>{`${point.day} ${monthLabel()}: ${point.count} submissions`}</title>
                        <rect
                          x={point.x - barWidth / 2}
                          y={chartBottom - barHeight}
                          width={barWidth}
                          height={barHeight}
                          rx={barWidth / 2}
                          fill={`hsla(255, 78%, ${violetLightness}%, ${violetOpacity})`}
                          style={{ filter: `drop-shadow(0 0 ${glowBlur}px rgba(165, 143, 255, ${purpleGlow}))` }}
                        />
                      </g>
                    );
                  })}
                  {trendPoints.length > 1 && <path d={trendPath} className="lc-chart-trend"/>}
                  {chartPoints.filter((point) => point.count > 0).map((point) => (
                    <circle key={point.key} cx={point.x} cy={point.trendY} r="4.5" className="lc-chart-point">
                      <title>{`${point.day} ${monthLabel()}: ${point.count} submissions`}</title>
                    </circle>
                  ))}
                  <line x1={chartLeft} y1={chartBottom + 9} x2={chartRight} y2={chartBottom + 9} className="lc-chart-baseline"/>
                  {chartPoints.filter((point) => point.day === 1 || point.day % 5 === 0 || point.day === monthActivity.length).map((point) => (
                    <text key={point.key} x={point.x} y="205" textAnchor="middle" className="lc-chart-day-label">{point.day}</text>
                  ))}
                </svg>
                <div className="lc-chart-legend"><span><i className="lc-legend-bar"/> Daily submissions</span><span><i className="lc-legend-line"/> 7-day average</span><span className="lc-chart-hover-hint">Hover over a day for its count</span></div>
              </div>
            ) : <span className="lc-empty-tags">Calendar data is not in this saved snapshot. Select Refresh now to fetch it.</span>}
            {historicalCalendar && <p className="lc-monthly-caption">
              Returned calendar: {number(historicalCalendar.totalSubmissions)} submissions across {number(historicalCalendar.activeDates)} active dates ({historicalCalendar.range})
            </p>}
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
