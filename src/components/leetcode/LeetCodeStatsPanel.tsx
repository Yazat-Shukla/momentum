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
            <div className="lc-remote-stat"><Flame size={15}/><span>Current streak</span><strong>{number(stats.streak)} days</strong></div>
          </div>
          <div className="lc-remote-lower">
            <div className="lc-difficulty-breakdown">
              <span className="section-kicker">DIFFICULTY BREAKDOWN</span>
              <div className="lc-difficulty-row"><span>Easy</span><strong>{number(stats.difficulty.easy)}</strong><i><b className="easy" style={{ width: `${stats.totalSolved ? stats.difficulty.easy / stats.totalSolved * 100 : 0}%` }}/></i></div>
              <div className="lc-difficulty-row"><span>Medium</span><strong>{number(stats.difficulty.medium)}</strong><i><b className="medium" style={{ width: `${stats.totalSolved ? stats.difficulty.medium / stats.totalSolved * 100 : 0}%` }}/></i></div>
              <div className="lc-difficulty-row"><span>Hard</span><strong>{number(stats.difficulty.hard)}</strong><i><b className="hard" style={{ width: `${stats.totalSolved ? stats.difficulty.hard / stats.totalSolved * 100 : 0}%` }}/></i></div>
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
