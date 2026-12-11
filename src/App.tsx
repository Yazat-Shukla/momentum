import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import {
  Activity, ArrowUpRight, BookOpen, CalendarDays, Check, CheckCircle2,
  ChevronDown, ChevronRight, Code2, ExternalLink, FileDown, Flame,
  GraduationCap, LayoutDashboard, Link2, Plus, RefreshCw, Search, Settings,
  Target, Trash2, X, Clock3, NotebookPen, Sparkles, Pencil,
} from 'lucide-react';
import type { ActivityType, AppState, Difficulty, LearningLog, LearningModule, LeetCodeEntry, ModuleStatus, ProblemCategory, ProblemStatus, RoadmapSubtopic } from './types';
import { addLearningLog, addProblem, deleteLearningLog, deleteProblem, exportState, importState, loadState, saveSettings, upsertSyncedProblems, updateLearningLog, updateModuleResources, updateModuleStatus, updateModuleSubtopics, updateProblem, validateAppState } from './lib/storage';
import { formatDuration, makeId, slugFromTitle } from './lib/helpers';
import { localDateKey, prettyDate, shortDate } from './lib/date';
import './styles.css';
import LeetCodeStatsPanel from './components/leetcode/LeetCodeStatsPanel';
import { fetchProblemMetadata, suggestProblemCategory } from './services/problemMetaService';
import { fetchDailyAcceptedSubmissions, usernameFromProfileUrl } from './services/leetcodeService';

type Page = 'overview' | 'leetcode' | 'roadmap' | 'timeline' | 'settings';

type ProblemFormValues = {
  title: string;
  url: string;
  slug: string;
  difficulty: Difficulty;
  notes: string;
  category: ProblemCategory;
  topics: string[];
  language: string;
  questionFrontendId: string | null;
  isPaidOnly: boolean;
  status: ProblemStatus;
};

const navItems: { id: Page; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'leetcode', label: 'LeetCode', icon: Code2 },
  { id: 'roadmap', label: 'GenAI roadmap', icon: GraduationCap },
  { id: 'timeline', label: 'Learning timeline', icon: CalendarDays },
];

function App() {
  const [page, setPage] = useState<Page>('overview');
  const [data, setData] = useState<AppState | null>(null);
  const [selectedDate, setSelectedDate] = useState(localDateKey());
  const [problemModal, setProblemModal] = useState(false);
  const [logModal, setLogModal] = useState(false);
  const [editingProblem, setEditingProblem] = useState<LeetCodeEntry | null>(null);
  const [editingLog, setEditingLog] = useState<LearningLog | null>(null);
  const [preselectedModule, setPreselectedModule] = useState('python-advanced');
  const [toast, setToast] = useState('');
  const [loading, setLoading] = useState(true);

  const refresh = async () => setData(await loadState());

  useEffect(() => {
    loadState().then(setData).catch((error) => setToast(`Storage error: ${String(error)}`)).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(''), 3200);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const runMutation = async (action: () => Promise<void>, success: string): Promise<boolean> => {
    try {
      await action();
      await refresh();
      setToast(success);
      return true;
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Something went wrong.');
      return false;
    }
  };

  const openProblemEditor = (entry?: LeetCodeEntry) => {
    setSelectedDate(entry?.solvedOn ?? localDateKey());
    setEditingProblem(entry ?? null);
    setProblemModal(true);
  };

  const openLearningLogEditor = (entry?: LearningLog, moduleId?: string) => {
    setSelectedDate(entry?.logDate ?? localDateKey());
    setEditingLog(entry ?? null);
    setPreselectedModule(entry?.moduleId ?? moduleId ?? data?.modules.find((item) => item.status === 'in_progress')?.id ?? '');
    setLogModal(true);
  };

  const onSaveProblem = async (form: ProblemFormValues): Promise<boolean> => {
    const existing = editingProblem;
    const slug = form.slug || slugFromTitle(form.title);
    const url = canonicalLeetCodeProblemUrl(form.url, slug);
    if (!url) {
      setToast('Use a LeetCode problem URL or a title slug, not an external link.');
      return false;
    }
    const entry: LeetCodeEntry = {
      id: existing?.id ?? makeId(),
      createdAt: existing?.createdAt ?? Date.now(),
      title: form.title.trim(), slug, url,
      difficulty: form.difficulty, solvedOn: selectedDate, notes: form.notes.trim(),
      category: form.category, topics: form.topics, language: form.language,
      questionFrontendId: form.questionFrontendId, isPaidOnly: form.isPaidOnly, status: form.status,
    };
    const success = await runMutation(
      () => existing ? updateProblem(entry) : addProblem(entry),
      existing ? 'Problem updated.' : 'LeetCode problem logged.',
    );
    if (success) {
      setProblemModal(false);
      setEditingProblem(null);
    }
    return success;
  };

  const onSaveLog = async (form: { moduleId: string; topic: string; activityType: ActivityType; minutes: number; notes: string }): Promise<boolean> => {
    const existing = editingLog;
    const log: LearningLog = {
      id: existing?.id ?? makeId(),
      createdAt: existing?.createdAt ?? Date.now(),
      moduleId: form.moduleId, topic: form.topic.trim(),
      activityType: form.activityType, minutes: form.minutes, logDate: selectedDate, notes: form.notes.trim(),
    };
    const success = await runMutation(
      () => existing ? updateLearningLog(log) : addLearningLog(log),
      existing ? 'Learning session updated.' : 'Learning session saved.',
    );
    if (success) {
      setLogModal(false);
      setEditingLog(null);
    }
    return success;
  };

  const onUpdateSubtopics = (id: string, subtopics: RoadmapSubtopic[]) =>
    runMutation(() => updateModuleSubtopics(id, subtopics), 'Roadmap subtopics updated.');

  const onUpdateResources = (id: string, resources: string[]) =>
    runMutation(() => updateModuleResources(id, resources), 'Roadmap resources updated.');

  const onSyncSelectedDay = async (day: string) => {
    if (!data) throw new Error('Momentum is still loading.');
    const username = usernameFromProfileUrl(data.settings.leetcodeProfile);
    if (!username) throw new Error('Save a valid LeetCode profile URL in Settings before syncing.');
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const result = await fetchDailyAcceptedSubmissions(username, day, timezone);
    const entries: LeetCodeEntry[] = [];
    let metadataFailures = 0;
    // The feed is sorted newest-first. Keep one latest accepted event per question,
    // otherwise an older duplicate later in the response could move its date back.
    const latestBySlug = new Map<string, (typeof result.recentSubmissions)[number]>();
    for (const submission of result.recentSubmissions) {
      const slug = submission.titleSlug.toLowerCase();
      if (!latestBySlug.has(slug)) latestBySlug.set(slug, submission);
    }

    for (const submission of latestBySlug.values()) {
      try {
        const metadata = await fetchProblemMetadata(submission.titleSlug);
        entries.push({
          id: makeId(),
          title: metadata.title,
          slug: metadata.titleSlug,
          url: `https://leetcode.com/problems/${metadata.titleSlug}/`,
          difficulty: metadata.difficulty,
          solvedOn: localDateKey(new Date(submission.timestamp * 1000)),
          createdAt: submission.timestamp * 1000,
          status: 'solved',
          notes: `Synced from LeetCode accepted submissions (submission ${submission.id}).`,
          category: metadata.topicTags.length ? suggestProblemCategory(metadata.topicTags) : 'Other',
          topics: metadata.topicTags.map((tag) => tag.name),
          language: '',
          questionFrontendId: metadata.questionFrontendId,
          isPaidOnly: metadata.isPaidOnly,
        });
      } catch {
        metadataFailures += 1;
      }
    }

    const counts = await upsertSyncedProblems(entries);
    await refresh();
    return {
      fetched: result.submissions.length,
      checked: result.fetchedCount,
      added: counts.added,
      updated: counts.updated,
      unchanged: counts.unchanged,
      metadataFailures,
      limitReached: result.limitReached,
    };
  };

  const onEnrichMissingDetails = async (
    reportProgress: (completed: number, total: number) => void,
  ) => {
    if (!data) throw new Error('Momentum is still loading.');
    const candidates = data.problems.filter((item) =>
      item.topics.length === 0
      || !item.questionFrontendId
      || item.difficulty === 'Unknown'
    );
    let updated = 0;
    let failed = 0;

    for (let index = 0; index < candidates.length; index += 1) {
      const item = candidates[index];
      try {
        const metadata = await fetchProblemMetadata(item.slug);
        await updateProblem({
          ...item,
          title: metadata.title,
          slug: metadata.titleSlug,
          url: `https://leetcode.com/problems/${metadata.titleSlug}/`,
          difficulty: metadata.difficulty,
          category: metadata.topicTags.some((tag) => tag.slug.toLowerCase() === 'database')
            ? 'Database / SQL'
            : metadata.topicTags.some((tag) => tag.slug.toLowerCase() === 'shell')
              ? 'Shell'
              : item.category,
          topics: metadata.topicTags.length ? metadata.topicTags.map((tag) => tag.name) : item.topics,
          questionFrontendId: metadata.questionFrontendId,
          isPaidOnly: metadata.isPaidOnly,
        });
        updated += 1;
      } catch {
        failed += 1;
      }
      reportProgress(index + 1, candidates.length);
    }

    await refresh();
    return { total: candidates.length, updated, failed };
  };

  if (loading || !data) return <div className="loading-screen"><div className="brand-mark large">M</div><span>Opening your learning workspace…</span></div>;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-row">
          <div className="brand-mark">M</div>
          <div><div className="brand-name">momentum</div><div className="brand-caption">LEARNING TRACKER</div></div>
        </div>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="nav-list">
          {navItems.map((item) => {
            const Icon = item.icon;
            return <button key={item.id} className={`nav-item ${page === item.id ? 'active' : ''}`} onClick={() => setPage(item.id)}>
              <Icon size={17} strokeWidth={1.9}/><span>{item.label}</span>{page === item.id && <span className="nav-active-dot"/>}
            </button>;
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-tip"><Sparkles size={16}/><div><strong>Small steps compound.</strong><span>Log what you actually do.</span></div></div>
          <button className={`nav-item ${page === 'settings' ? 'active' : ''}`} onClick={() => setPage('settings')}><Settings size={17}/><span>Settings</span></button>
          <div className="profile-chip"><div className="avatar">YS</div><div className="profile-copy"><strong>Yazat</strong><span>Personal workspace</span></div><span className="online-dot"/></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><ChevronRight size={14}/><strong>{navItems.find((item) => item.id === page)?.label ?? 'Settings'}</strong></div>
          <div className="topbar-right">
            <div className="today-pill"><CalendarDays size={15}/>{prettyDate(localDateKey())}</div>
            <button className="icon-button" title="Open LeetCode profile" onClick={() => window.open(data.settings.leetcodeProfile, '_blank', 'noopener,noreferrer')}><ExternalLink size={17}/></button>
            <button className="primary-button compact" onClick={() => openLearningLogEditor()}><Plus size={16}/> Log learning</button>
          </div>
        </header>

        <div className="page-content">
          {page === 'overview' && <OverviewPage data={data} setPage={setPage} onAddProblem={() => openProblemEditor()} onOpenLog={() => openLearningLogEditor()} onEditProblem={openProblemEditor} onEditLog={openLearningLogEditor} onDeleteProblem={(id) => runMutation(() => deleteProblem(id), 'Problem removed.')} onDeleteLog={(id) => runMutation(() => deleteLearningLog(id), 'Learning log removed.')} />}
          {page === 'leetcode' && <LeetCodePage data={data} selectedDate={selectedDate} setSelectedDate={setSelectedDate} onAdd={() => openProblemEditor()} onEdit={openProblemEditor} onDelete={(id) => runMutation(() => deleteProblem(id), 'Problem removed.')} onSyncSelectedDay={onSyncSelectedDay} onEnrichMissingDetails={onEnrichMissingDetails} />}
          {page === 'roadmap' && <RoadmapPage data={data} onStatusChange={(id, status) => runMutation(() => updateModuleStatus(id, status), 'Roadmap updated.')} onSubtopicsChange={onUpdateSubtopics} onResourcesChange={onUpdateResources} onLog={(id) => openLearningLogEditor(undefined, id)} />}
          {page === 'timeline' && <TimelinePage data={data} selectedDate={selectedDate} setSelectedDate={setSelectedDate} onAddProblem={() => openProblemEditor()} onAddLog={() => openLearningLogEditor()} onEditProblem={openProblemEditor} onEditLog={openLearningLogEditor} onDeleteProblem={(id) => runMutation(() => deleteProblem(id), 'Problem removed.')} onDeleteLog={(id) => runMutation(() => deleteLearningLog(id), 'Learning log removed.')} />}
          {page === 'settings' && <SettingsPage data={data} onSave={(settings) => runMutation(() => saveSettings(settings), 'Settings saved.')} onImport={async (state) => runMutation(async () => {
            await importState(state);
            const stored = await loadState();
            const expected = new Set(state.problems.map((item) => item.id));
            const actual = new Set(stored.problems.map((item) => item.id));
            const missing = [...expected].filter((id) => !actual.has(id));
            if (stored.problems.length !== state.problems.length || missing.length > 0) {
              throw new Error(`Import verification failed: expected ${state.problems.length} problems, but the database contains ${stored.problems.length}. Missing ${missing.length} records. No success was reported.`);
            }
            if (stored.modules.length !== state.modules.length || stored.logs.length !== state.logs.length) {
              throw new Error('Import verification failed: roadmap or learning-log counts do not match the selected backup.');
            }
          }, 'Backup imported and verified.')} />}
        </div>
      </main>

      {problemModal && <ProblemModal key={editingProblem?.id ?? 'new-problem'} selectedDate={selectedDate} initialEntry={editingProblem ?? undefined} onClose={() => { setProblemModal(false); setEditingProblem(null); }} onSave={onSaveProblem}/>}
      {logModal && <LearningLogModal key={editingLog?.id ?? 'new-log'} modules={data.modules} selectedDate={selectedDate} initialModule={preselectedModule} initialEntry={editingLog ?? undefined} onClose={() => { setLogModal(false); setEditingLog(null); }} onSave={onSaveLog}/>}
      {toast && <div className="toast"><CheckCircle2 size={17}/>{toast}</div>}
    </div>
  );
}

function OverviewPage({ data, setPage, onAddProblem, onOpenLog, onEditProblem, onEditLog, onDeleteProblem, onDeleteLog }: {
  data: AppState; setPage: (page: Page) => void;
  onAddProblem: () => void; onOpenLog: () => void;
  onEditProblem: (entry: LeetCodeEntry) => void; onEditLog: (entry: LearningLog) => void;
  onDeleteProblem: (id: string) => void; onDeleteLog: (id: string) => void;
}) {
  const today = localDateKey();
  const todaysProblems = data.problems.filter((item) => item.solvedOn === today && item.category === 'DSA' && item.status === 'solved');
  const todaysAttempts = data.problems.filter((item) => item.solvedOn === today && item.category === 'DSA' && item.status === 'attempted');
  const todaysLogs = data.logs.filter((item) => item.logDate === today);
  const todayMinutes = todaysLogs.reduce((sum, item) => sum + item.minutes, 0);
  const weekStart = new Date(); weekStart.setHours(0, 0, 0, 0); weekStart.setDate(weekStart.getDate() - 6);
  const weekStartKey = localDateKey(weekStart);
  const weekLogs = data.logs.filter((item) => item.logDate >= weekStartKey && item.logDate <= today);
  const weekMinutes = weekLogs.reduce((sum, item) => sum + item.minutes, 0);
  const completedModules = data.modules.filter((item) => item.status === 'completed').length;
  const currentModule = data.modules.find((item) => item.status === 'in_progress');
  const progress = Math.min(100, Math.round(todaysProblems.length / data.settings.dailyTarget * 100));
  const chartData = lastSevenDays(data);

  return <>
    <section className="welcome-row">
      <div><div className="eyebrow"><span className="eyebrow-line"/> YOUR LEARNING, AT A GLANCE</div><h1>Make today <span>count.</span></h1><p>Keep your DSA practice moving and make steady progress on your GenAI roadmap.</p></div>
      <div className="welcome-date"><span>TRACKING SINCE</span><strong>{shortDate(data.settings.trackingStart)}</strong><small>One day at a time</small></div>
    </section>
    <section className="stat-grid">
      <StatCard icon={<Code2 size={18}/>} label="DSA today" value={`${todaysProblems.length}/${data.settings.dailyTarget}`} meta={`${Math.max(0, data.settings.dailyTarget - todaysProblems.length)} to go`} accent="purple"/>
      <StatCard icon={<Clock3 size={18}/>} label="Study time today" value={formatDuration(todayMinutes)} meta={`${formatDuration(weekMinutes)} this week`} accent="blue"/>
      <StatCard icon={<BookOpen size={18}/>} label="Modules completed" value={String(completedModules)} meta={`of ${data.modules.length} roadmap modules`} accent="green"/>
      <StatCard icon={<Flame size={18}/>} label="Sessions this week" value={String(weekLogs.length)} meta="Learned · practiced · built" accent="orange"/>
    </section>
    <section className="main-grid overview-grid">
      <div className="panel daily-panel">
        <div className="panel-heading"><div><span className="section-kicker">DAILY TARGET</span><h2>DSA practice</h2></div><button className="text-button" onClick={() => setPage('leetcode')}>View history <ChevronRight size={15}/></button></div>
        <div className="target-summary"><div className="target-number"><strong>{todaysProblems.length}</strong><span> / {data.settings.dailyTarget} solved</span></div><div className="target-ring" style={{ background: `conic-gradient(#9b8cff ${progress}%, #292b3b ${progress}% 100%)` }}><div><strong>{progress}%</strong><span>today</span></div></div></div>
        <div className="progress-track"><div className="progress-fill purple-fill" style={{ width: `${progress}%` }}/></div>
        <div className="problem-list">
          {todaysProblems.slice(0, 4).map((problem) => <div className="problem-row" key={problem.id}><div className="problem-check"><Check size={14}/></div><div className="problem-copy"><strong>{problem.title}</strong><span>{problem.difficulty} · Accepted & logged</span></div><button className="subtle-icon" onClick={() => onEditProblem(problem)} aria-label="Edit problem"><Pencil size={13}/></button><button className="subtle-icon danger-hover" aria-label="Remove problem" onClick={() => onDeleteProblem(problem.id)}><Trash2 size={14}/></button></div>)}
          {todaysProblems.length === 0 && <div className="empty-inline"><Code2 size={19}/><span>No accepted DSA questions logged today yet. Start with one.</span></div>}
        </div>
        {todaysAttempts.length > 0 && <p className="non-dsa-date-note">{todaysAttempts.length} DSA attempt(s) are saved, but don't count toward the solved target.</p>}
        <button className="secondary-button full-width" onClick={onAddProblem}><Plus size={16}/> Add solved question</button>
      </div>
      <div className="panel current-panel">
        <div className="panel-heading"><div><span className="section-kicker">CURRENT LEARNING</span><h2>GenAI roadmap</h2></div><button className="icon-button small" onClick={() => setPage('roadmap')} title="Open roadmap"><ArrowUpRight size={16}/></button></div>
        {currentModule ? <>
          <div className="current-module-tag"><span className="pulse-dot"/> IN PROGRESS</div>
          <h3>{currentModule.title}</h3><p className="module-description">{currentModule.description}</p>
          <div className="module-meta"><span>{currentModule.category}</span><span>{(currentModule.subtopics ?? []).filter((item) => item.completed).length}/{(currentModule.subtopics ?? []).length} subtopics complete</span></div>
          <button className="primary-button full-width" onClick={onOpenLog}><Plus size={16}/> Log a learning session</button>
        </> : <div className="empty-inline"><BookOpen size={20}/><span>Choose a module on your roadmap to continue.</span></div>}
        <div className="panel-divider"/>
        <div className="mini-roadmap"><div><span className="mini-dot done"/> {completedModules} completed</div><div><span className="mini-dot current"/> {data.modules.filter((m) => m.status === 'in_progress').length} in progress</div><div><span className="mini-dot todo"/> {data.modules.filter((m) => m.status === 'not_started').length} upcoming</div></div>
      </div>
    </section>
    <section className="main-grid lower-grid">
      <div className="panel activity-panel">
        <div className="panel-heading"><div><span className="section-kicker">LAST 7 DAYS</span><h2>Learning activity</h2></div><span className="muted-small">Minutes logged</span></div>
        <div className="bar-chart">
          {chartData.map((day) => <div className="bar-column" key={day.key}><div className="bar-value">{day.minutes ? day.minutes : ''}</div><div className="bar-track"><div className={`bar ${day.key === today ? 'bar-today' : ''}`} style={{ height: `${day.minutes ? Math.max(7, day.minutes / Math.max(1, ...chartData.map((d) => d.minutes)) * 100) : 3}%` }}/></div><span>{day.label}</span></div>)}
        </div>
      </div>
      <div className="panel recent-panel">
        <div className="panel-heading"><div><span className="section-kicker">LATEST ENTRIES</span><h2>Recent learning</h2></div><button className="text-button" onClick={() => setPage('timeline')}>Timeline <ChevronRight size={15}/></button></div>
        <div className="recent-list">
          {data.logs.slice(0, 4).map((log) => <div className="recent-row" key={log.id}><div className="recent-icon"><NotebookPen size={15}/></div><div className="recent-copy"><strong>{log.topic}</strong><span>{moduleTitle(data.modules, log.moduleId)} · {shortDate(log.logDate)}</span></div><span className="recent-minutes">{formatDuration(log.minutes)}</span><button className="subtle-icon" aria-label="Edit log" onClick={() => onEditLog(log)}><Pencil size={13}/></button><button className="subtle-icon danger-hover" aria-label="Delete log" onClick={() => onDeleteLog(log.id)}><Trash2 size={13}/></button></div>)}
          {data.logs.length === 0 && <div className="empty-inline"><Activity size={18}/><span>Your study sessions will appear here.</span></div>}
        </div>
      </div>
    </section>
    <div className="bottom-note"><Sparkles size={14}/> Consistency beats intensity. Log the work, even on smaller days.</div>
  </>;
}

function LeetCodePage({ data, selectedDate, setSelectedDate, onAdd, onEdit, onDelete, onSyncSelectedDay, onEnrichMissingDetails }: {
  data: AppState;
  selectedDate: string;
  setSelectedDate: (date: string) => void;
  onAdd: () => void;
  onEdit: (entry: LeetCodeEntry) => void;
  onDelete: (id: string) => void;
  onSyncSelectedDay: (day: string) => Promise<{
    fetched: number; checked: number; added: number; updated: number; unchanged: number;
    metadataFailures: number; limitReached: boolean;
  }>;
  onEnrichMissingDetails: (reportProgress: (completed: number, total: number) => void) => Promise<{
    total: number; updated: number; failed: number;
  }>;
}) {
  const allDateEntries = data.problems.filter((item) => item.solvedOn === selectedDate);
  const entries = allDateEntries.filter((item) => item.category === 'DSA' && item.status === 'solved');
  const total = data.problems.length;
  const daysActive = new Set(data.problems.map((item) => item.solvedOn)).size;
  const categoryCounts = {
    'DSA': data.problems.filter((item) => item.category === 'DSA').length,
    'Database / SQL': data.problems.filter((item) => item.category === 'Database / SQL').length,
    'Shell': data.problems.filter((item) => item.category === 'Shell').length,
    'Other': data.problems.filter((item) => item.category === 'Other').length,
  };
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<ProblemCategory | 'All'>('All');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  const [metadataBusy, setMetadataBusy] = useState(false);
  const [metadataProgress, setMetadataProgress] = useState({ completed: 0, total: 0 });
  const [showProblemLibrary, setShowProblemLibrary] = useState(false);
  const search = query.trim().toLowerCase();
  const allFiltered = data.problems.filter((item) =>
    (categoryFilter === 'All' || item.category === categoryFilter)
    && [item.title, item.difficulty, item.category, item.language, item.status, ...item.topics]
      .some((value) => value.toLowerCase().includes(search))
  );
  const pageCount = Math.max(1, Math.ceil(allFiltered.length / pageSize));
  const pageEntries = allFiltered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  useEffect(() => {
    if (currentPage > pageCount) setCurrentPage(pageCount);
  }, [currentPage, pageCount]);

  const today = localDateKey();
  const weekStart = new Date(); weekStart.setHours(0, 0, 0, 0); weekStart.setDate(weekStart.getDate() - 6);
  const weekStartKey = localDateKey(weekStart);
  const monthStartKey = `${today.slice(0, 7)}-01`;
  const solvedDsa = data.problems.filter((item) => item.category === 'DSA' && item.status === 'solved');
  const thisWeek = solvedDsa.filter((item) => item.solvedOn >= weekStartKey && item.solvedOn <= today).length;
  const thisMonth = solvedDsa.filter((item) => item.solvedOn >= monthStartKey && item.solvedOn <= today).length;
  const attempted = data.problems.filter((item) => item.status === 'attempted').length;
  const topicCounts = solvedDsa
    .filter((item) => item.solvedOn >= monthStartKey && item.solvedOn <= today)
    .flatMap((item) => Array.from(new Set(item.topics)))
    .reduce<Record<string, number>>((counts, topic) => {
      counts[topic] = (counts[topic] ?? 0) + 1;
      return counts;
    }, {});
  const topicSummary = Object.entries(topicCounts).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const dailyPercent = Math.min(100, Math.round(entries.length / data.settings.dailyTarget * 100));
  const needsMetadataCount = data.problems.filter((item) =>
    item.topics.length === 0 || !item.questionFrontendId || item.difficulty === 'Unknown' || item.category === 'Other'
  ).length;

  const handleSyncSelectedDay = async () => {
    if (syncBusy || metadataBusy) return;
    setSyncBusy(true);
    setSyncMessage('');
    try {
      const result = await onSyncSelectedDay(selectedDate);
      const pieces = [
        `Found ${result.fetched} submission(s) on this date; reconciled ${result.checked} recent accepted submission(s)`,
        `${result.added} added`,
        `${result.updated} updated`,
        `${result.unchanged} unchanged`,
      ];
      if (result.metadataFailures) pieces.push(`${result.metadataFailures} metadata lookup(s) failed`);
      if (result.limitReached) pieces.push('LeetCode returned its 20-item recent-feed limit');
      setSyncMessage(pieces.join(' · '));
    } catch (error) {
      setSyncMessage(error instanceof Error ? error.message : 'Could not sync this date.');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleEnrichMissingDetails = async () => {
    if (metadataBusy || syncBusy || needsMetadataCount === 0) return;
    setMetadataBusy(true);
    setMetadataProgress({ completed: 0, total: needsMetadataCount });
    setSyncMessage('');
    try {
      const result = await onEnrichMissingDetails((completed, totalCount) =>
        setMetadataProgress({ completed, total: totalCount })
      );
      setSyncMessage(`Question details updated for ${result.updated} of ${result.total} records${result.failed ? `; ${result.failed} lookup(s) failed` : ''}. Programming language is not provided by the public problem-details API.`);
    } catch (error) {
      setSyncMessage(error instanceof Error ? error.message : 'Could not fetch missing problem details.');
    } finally {
      setMetadataBusy(false);
    }
  };

  return <>
    <PageTitle kicker="PROBLEM SOLVING" title="LeetCode tracker" subtitle="Track accepted DSA solves toward your daily target while keeping attempts, SQL, Shell and other practice separate." action={<button className="primary-button" onClick={onAdd}><Plus size={16}/> Log a problem</button>}/>
    <div className="stat-grid compact-stats">
      <StatCard icon={<Target size={17}/>} label="Daily DSA target" value={String(data.settings.dailyTarget)} meta="Accepted DSA solves only" accent="purple"/>
      <StatCard icon={<CheckCircle2 size={17}/>} label="All logged problems" value={String(total)} meta="Across every category" accent="green"/>
      <StatCard icon={<CalendarDays size={17}/>} label="Active days" value={String(daysActive)} meta="Days with a log entry" accent="blue"/>
      <StatCard icon={<Code2 size={17}/>} label="DSA this week" value={String(thisWeek)} meta="Accepted solves · last 7 days" accent="orange"/>
      <StatCard icon={<Activity size={17}/>} label="DSA this month" value={String(thisMonth)} meta={`${attempted} attempts saved separately`} accent="purple"/>
    </div>
    <div className="problem-category-summary">
      {Object.entries(categoryCounts).map(([category, count]) => (
        <div className="problem-category-count" key={category}><span>{category}</span><strong>{count}</strong></div>
      ))}
    </div>
    <LeetCodeStatsPanel profileUrl={data.settings.leetcodeProfile}/>
    <section className="panel leetcode-today-panel">
      <div className="panel-heading responsive-heading">
        <div><span className="section-kicker">DSA DAILY GOAL</span><h2>Daily DSA solve log</h2></div>
        <div className="daily-sync-controls">
          <input className="date-input" type="date" value={selectedDate} min={data.settings.trackingStart} max={localDateKey()} onChange={(event) => setSelectedDate(event.target.value)}/>
          <button className="secondary-button small-button" onClick={() => void handleSyncSelectedDay()} disabled={syncBusy || metadataBusy}>
            {syncBusy ? <RefreshCw className="spin" size={13}/> : <RefreshCw size={13}/>}
            {syncBusy ? 'Syncing…' : 'Sync selected day'}
          </button>
        </div>
      </div>
      <div className="date-progress-head"><div><strong>{entries.length} of {data.settings.dailyTarget}</strong><span> accepted DSA questions on {prettyDate(selectedDate)}</span></div><strong className="progress-percent">{dailyPercent}%</strong></div>
      <div className="progress-track tall"><div className="progress-fill purple-fill" style={{ width: `${dailyPercent}%` }}/></div>
      <div className="solve-slots">
        {Array.from({ length: data.settings.dailyTarget }).map((_, index) => {
          const entry = entries[index];
          return <div className={`solve-slot ${entry ? 'filled' : ''}`} key={index}><div className="solve-slot-number">{entry ? <Check size={15}/> : String(index + 1).padStart(2, '0')}</div><div className="solve-slot-copy"><strong>{entry?.title ?? `Question ${index + 1}`}</strong><span>{entry ? `${entry.difficulty} · Accepted · DSA` : 'Awaiting an accepted DSA solve'}</span></div>{entry && <><button className="subtle-icon" aria-label="Edit problem" onClick={() => onEdit(entry)}><Pencil size={13}/></button><a className="external-mini" href={entry.url} target="_blank" rel="noreferrer"><ExternalLink size={15}/></a></>}</div>;
        })}
        {entries.slice(data.settings.dailyTarget).map((entry) => <div className="solve-slot filled" key={entry.id}><div className="solve-slot-number"><Check size={15}/></div><div className="solve-slot-copy"><strong>{entry.title}</strong><span>{entry.difficulty} · Extra DSA solve</span></div><button className="subtle-icon" aria-label="Edit problem" onClick={() => onEdit(entry)}><Pencil size={13}/></button><a className="external-mini" href={entry.url} target="_blank" rel="noreferrer"><ExternalLink size={15}/></a></div>)}
      </div>
      {allDateEntries.some((item) => item.status === 'attempted' && item.category === 'DSA') && <p className="non-dsa-date-note">Attempts not counted: {allDateEntries.filter((item) => item.status === 'attempted' && item.category === 'DSA').map((item) => item.title).join(', ')}</p>}
      {syncMessage && <p className="field-hint" role="status">{syncMessage}</p>}
      <div className="note-strip"><Activity size={16}/><span>Sync selected day fetches LeetCode's recent accepted-submission feed and classifies questions using official problem metadata. The public feed is limited to the latest 20 accepted submissions.</span></div>
    </section>
    <section className="panel topic-practice-panel">
      <div className="panel-heading"><div><span className="section-kicker">THIS MONTH · ACCEPTED DSA</span><h2>Topics you've practised</h2><p className="panel-subtitle">Counts each topic once per accepted problem. This describes your logged practice, not a skill rating.</p></div><span className="topic-practice-total">{topicSummary.length} {topicSummary.length === 1 ? 'topic' : 'topics'}</span></div>
      {topicSummary.length ? <div className="topic-practice-grid">{topicSummary.map(([topic, count]) => <div className="topic-practice-row" key={topic}><span>{topic}</span><strong>{count} {count === 1 ? 'problem' : 'problems'}</strong></div>)}</div> : <div className="empty-inline"><Activity size={17}/><span>No topic-tagged accepted DSA problems logged this month yet.</span></div>}
    </section>
    <section className="panel all-problems-panel">
      <div className="panel-heading problem-list-heading">
        <div>
          <span className="section-kicker">YOUR RECORD</span>
          <h2>Problem library <span className="problem-record-count">({total})</span></h2>
          <p className="panel-subtitle">The full record list lives here. Overview and Timeline keep their date-specific summaries.</p>
        </div>
        <div className="problem-library-actions">
          <button
            className="secondary-button small-button"
            onClick={() => void handleEnrichMissingDetails()}
            disabled={metadataBusy || syncBusy || needsMetadataCount === 0}
          >
            {metadataBusy ? <RefreshCw className="spin" size={13}/> : <Search size={13}/>}
            {metadataBusy ? `Fetching ${metadataProgress.completed}/${metadataProgress.total}…` : `Fetch missing details (${needsMetadataCount})`}
          </button>
          <button
            className="secondary-button small-button library-toggle"
            onClick={() => setShowProblemLibrary((visible) => !visible)}
            aria-expanded={showProblemLibrary}
            aria-controls="problem-library-content"
          >
            {showProblemLibrary ? 'Hide list' : 'Show list'}
            <ChevronDown size={14} className={showProblemLibrary ? 'rotate-up' : ''}/>
          </button>
        </div>
      </div>
      {showProblemLibrary ? (
        <div id="problem-library-content">
          <div className="problem-list-controls">
            <select className="text-input problem-filter-select" aria-label="Filter category" value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value as ProblemCategory | 'All'); setCurrentPage(1); }}>
              <option value="All">All categories</option>
              <option value="DSA">DSA</option>
              <option value="Database / SQL">Database / SQL</option>
              <option value="Shell">Shell</option>
              <option value="Other">Other</option>
            </select>
            <div className="search-box"><Search size={15}/><input value={query} onChange={(event) => { setQuery(event.target.value); setCurrentPage(1); }} placeholder="Search title, topic…"/></div>
          </div>
          {metadataBusy && <div className="metadata-progress-track"><div className="metadata-progress-fill" style={{ width: metadataProgress.total ? `${metadataProgress.completed / metadataProgress.total * 100}%` : '0%' }}/></div>}
          <ProblemTable entries={pageEntries} onEdit={onEdit} onDelete={onDelete}/>
          <div className="problem-pagination">
            <span>Showing {allFiltered.length ? (currentPage - 1) * pageSize + 1 : 0}–{Math.min(currentPage * pageSize, allFiltered.length)} of {allFiltered.length}</span>
            <div className="problem-pagination-actions">
              <label>Per page
                <select className="text-input page-size-select" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setCurrentPage(1); }}>
                  <option value={10}>10</option><option value={20}>20</option><option value={50}>50</option>
                </select>
              </label>
              <button className="secondary-button small-button" disabled={currentPage <= 1} onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}>Previous</button>
              <span>Page {currentPage} of {pageCount}</span>
              <button className="secondary-button small-button" disabled={currentPage >= pageCount} onClick={() => setCurrentPage((page) => Math.min(pageCount, page + 1))}>Next</button>
            </div>
          </div>
        </div>
      ) : (
        <div className="problem-library-collapsed">
          <span>{total} saved record{total === 1 ? '' : 's'} · Expand the library when you need to search, edit, or review them.</span>
        </div>
      )}
    </section>
    <div className="integration-note"><div className="integration-icon"><Link2 size={17}/></div><div><strong>Problem details lookup</strong><span>Fetch missing details makes explicit, rate-limited public LeetCode metadata requests. Language is submission-specific and is not supplied by the public question metadata endpoint.</span></div><a href={data.settings.leetcodeProfile} target="_blank" rel="noreferrer">Open profile <ExternalLink size={13}/></a></div>
  </>;
}

function RoadmapPage({ data, onStatusChange, onSubtopicsChange, onResourcesChange, onLog }: {
  data: AppState;
  onStatusChange: (id: string, status: ModuleStatus) => void;
  onSubtopicsChange: (id: string, subtopics: RoadmapSubtopic[]) => void;
  onResourcesChange: (id: string, resources: string[]) => void;
  onLog: (id: string) => void;
}) {
  const [filter, setFilter] = useState('All');
  const categories = ['All', ...Array.from(new Set(data.modules.map((module) => module.category)))];
  const modules = data.modules.filter((module) => filter === 'All' || module.category === filter).sort((a, b) => a.position - b.position);
  const complete = data.modules.filter((module) => module.status === 'completed').length;
  const subtopics = data.modules.flatMap((module) => module.subtopics ?? []);
  const completedSubtopics = subtopics.filter((item) => item.completed).length;
  const percent = subtopics.length
    ? Math.round(completedSubtopics / subtopics.length * 100)
    : Math.round(complete / Math.max(1, data.modules.length) * 100);
  const current = data.modules.find((module) => module.status === 'in_progress');
  return <>
    <PageTitle kicker="SKILL DEVELOPMENT" title="GenAI learning roadmap" subtitle="Break modules into concrete subtopics, track what you have covered and log actual study sessions." action={<button className="primary-button" onClick={() => onLog(current?.id ?? data.modules[0]?.id ?? '')}><Plus size={16}/> Log learning</button>}/>
    <div className="roadmap-summary panel"><div className="roadmap-summary-copy"><span className="section-kicker">ROADMAP PROGRESS</span><h2>{completedSubtopics} <span>/ {subtopics.length} subtopics complete</span></h2><p>Current focus: <strong>{current?.title ?? 'Choose your next module'}</strong></p></div><div className="roadmap-progress"><strong>{percent}%</strong><div className="progress-track"><div className="progress-fill green-fill" style={{ width: `${percent}%` }}/></div></div></div>
    <div className="filter-row">{categories.map((category) => <button key={category} className={`filter-chip ${filter === category ? 'selected' : ''}`} onClick={() => setFilter(category)}>{category}</button>)}</div>
    <div className="roadmap-list">
      {modules.map((module, index) => <RoadmapCard key={module.id} module={module} index={index} onStatusChange={onStatusChange} onSubtopicsChange={onSubtopicsChange} onResourcesChange={onResourcesChange} onLog={onLog}/>)}
    </div>
    <div className="note-strip roadmap-footnote"><BookOpen size={16}/><span>The resume lists these technologies and areas as skills. Their order here is an editable suggested sequence, not a claim about your course syllabus.</span></div>
  </>;
}

function TimelinePage({ data, selectedDate, setSelectedDate, onAddProblem, onAddLog, onEditProblem, onEditLog, onDeleteProblem, onDeleteLog }: {
  data: AppState; selectedDate: string; setSelectedDate: (date: string) => void;
  onAddProblem: () => void; onAddLog: () => void;
  onEditProblem: (entry: LeetCodeEntry) => void; onEditLog: (entry: LearningLog) => void;
  onDeleteProblem: (id: string) => void; onDeleteLog: (id: string) => void;
}) {
  const problems = data.problems.filter((item) => item.solvedOn === selectedDate);
  const dsaProblems = problems.filter((item) => item.category === 'DSA' && item.status === 'solved');
  const logs = data.logs.filter((item) => item.logDate === selectedDate);
  const minutes = logs.reduce((sum, item) => sum + item.minutes, 0);
  const date = new Date(`${selectedDate}T12:00:00`);
  const moveDate = (amount: number) => { date.setDate(date.getDate() + amount); const next = localDateKey(date); if (next >= data.settings.trackingStart && next <= localDateKey()) setSelectedDate(next); };
  const records = [
    ...problems.map((entry) => ({
      id: entry.id, createdAt: entry.createdAt, kind: 'problem' as const, entry,
      time: entry.status === 'solved' ? 'Accepted solve' : 'Attempted',
      title: entry.title,
      subtitle: [entry.category, entry.difficulty, entry.topics.join(', '), entry.language].filter(Boolean).join(' · '),
    })),
    ...logs.map((entry) => ({
      id: entry.id, createdAt: entry.createdAt, kind: 'log' as const, entry,
      time: entry.activityType,
      title: entry.topic,
      subtitle: `${moduleTitle(data.modules, entry.moduleId)} · ${formatDuration(entry.minutes)}`,
    })),
  ].sort((a, b) => b.createdAt - a.createdAt);
  return <>
    <PageTitle kicker="YOUR HISTORY" title="Learning timeline" subtitle="Your problems and learning sessions are ordered by the time you logged them."/>
    <section className="timeline-date-panel panel"><button className="date-step" onClick={() => moveDate(-1)} aria-label="Previous day"><ArrowUpRight className="rotate-left" size={17}/></button><div className="timeline-date-center"><input className="date-input large-date" type="date" value={selectedDate} min={data.settings.trackingStart} max={localDateKey()} onChange={(event) => setSelectedDate(event.target.value)}/><strong>{prettyDate(selectedDate)}</strong></div><button className="date-step" onClick={() => moveDate(1)} aria-label="Next day"><ArrowUpRight className="rotate-right" size={17}/></button></section>
    <div className="stat-grid timeline-stats"><StatCard icon={<Code2 size={17}/>} label="Accepted DSA solves" value={String(dsaProblems.length)} meta={`${problems.filter((item) => item.status === 'attempted').length} attempts also logged`} accent="purple"/><StatCard icon={<Clock3 size={17}/>} label="Learning time" value={formatDuration(minutes)} meta={`${logs.length} logged sessions`} accent="blue"/><StatCard icon={<NotebookPen size={17}/>} label="Learning entries" value={String(records.length)} meta="Across all tracks" accent="green"/></div>
    <section className="panel timeline-panel"><div className="panel-heading"><div><span className="section-kicker">DAILY RECORD</span><h2>What happened</h2></div><div className="inline-actions"><button className="secondary-button small-button" onClick={onAddProblem}><Plus size={14}/> Problem</button><button className="secondary-button small-button" onClick={onAddLog}><Plus size={14}/> Learning log</button></div></div>
      {records.length ? <div className="timeline-entries">{records.map((record) => <div className="timeline-entry" key={`${record.kind}-${record.id}`}><div className={`timeline-dot ${record.kind}`}/><div className="timeline-entry-copy"><span>{record.time} · {record.createdAt ? new Date(record.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : 'Time unavailable'}</span><strong>{record.title}</strong><small>{record.subtitle}</small></div><button className="subtle-icon" aria-label="Edit record" onClick={() => record.kind === 'problem' ? onEditProblem(record.entry) : onEditLog(record.entry)}><Pencil size={13}/></button><button className="subtle-icon danger-hover" aria-label="Delete record" onClick={() => record.kind === 'problem' ? onDeleteProblem(record.id) : onDeleteLog(record.id)}><Trash2 size={14}/></button></div>)}</div> : <div className="empty-state"><CalendarDays size={27}/><strong>No activity recorded for this date</strong><span>When you solve a problem or log a learning session, it will appear here.</span></div>}
    </section>
  </>;
}

function SettingsPage({ data, onSave, onImport }: {
  data: AppState;
  onSave: (settings: AppState['settings']) => Promise<boolean>;
  onImport: (state: AppState) => Promise<boolean>;
}) {
  const [profile, setProfile] = useState(data.settings.leetcodeProfile);
  const [target, setTarget] = useState(String(data.settings.dailyTarget));
  const [exportBusy, setExportBusy] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const backupBusy = exportBusy || importBusy;

  const downloadJson = (fileName: string, payload: unknown) => {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const saveJson = async (fileName: string, payload: unknown): Promise<string | null> => {
    if (isTauri()) {
      return invoke<string | null>('save_backup_file', {
        contents: JSON.stringify(payload, null, 2),
        fileName,
      });
    }
    downloadJson(fileName, payload);
    return 'Browser downloads';
  };

  const handleExport = async () => {
    if (backupBusy) return;
    setExportBusy(true);
    setBackupMessage('');
    try {
      const state = await exportState();
      const destination = await saveJson(`momentum-backup-${localDateKey()}.json`, {
        schemaVersion: 2,
        exportedAt: new Date().toISOString(),
        appState: state,
      });
      setBackupMessage(destination
        ? `Backup saved successfully: ${destination}`
        : 'Backup export cancelled.');
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Could not export backup.');
    } finally {
      setExportBusy(false);
    }
  };

  const handleImport = async (file?: File) => {
    if (!file || backupBusy) return;
    setImportBusy(true);
    setBackupMessage('');
    try {
      const parsed: unknown = JSON.parse(await file.text());
      let statePayload: unknown = parsed;
      if (parsed && typeof parsed === 'object' && 'schemaVersion' in parsed) {
        const envelope = parsed as { schemaVersion?: unknown; appState?: unknown };
        if (envelope.schemaVersion !== 2 || !envelope.appState) {
          throw new Error('Unsupported Momentum backup version.');
        }
        statePayload = envelope.appState;
      }

      // Fully validate and preview the selected backup before creating a recovery copy
      // or changing storage. This makes it obvious when the wrong file is selected.
      const validated = validateAppState(statePayload);
      const difficultyCounts = validated.problems.reduce<Record<string, number>>((counts, item) => {
        counts[item.difficulty] = (counts[item.difficulty] ?? 0) + 1;
        return counts;
      }, {});
      const categoryCounts = validated.problems.reduce<Record<string, number>>((counts, item) => {
        counts[item.category] = (counts[item.category] ?? 0) + 1;
        return counts;
      }, {});
      const preview = [
        `Problems: ${validated.problems.length}`,
        `Difficulty: Easy ${difficultyCounts.Easy ?? 0}, Medium ${difficultyCounts.Medium ?? 0}, Hard ${difficultyCounts.Hard ?? 0}`,
        `Categories: ${Object.entries(categoryCounts).map(([name, count]) => `${name} ${count}`).join(', ') || 'none'}`,
        `Roadmap modules: ${validated.modules.length}`,
        `Learning logs: ${validated.logs.length}`,
      ].join('\n');
      setBackupMessage(`Selected backup — ${preview.replaceAll('\n', ' · ')}`);
      const confirmed = window.confirm(
        `Import this backup?\n\n${preview}\n\nThis replaces the current Momentum workspace after a recovery backup is saved.`
      );
      if (!confirmed) return;

      const current = await exportState();
      const recoveryDestination = await saveJson(`momentum-recovery-before-import-${localDateKey()}.json`, {
        schemaVersion: 2,
        exportedAt: new Date().toISOString(),
        appState: current,
      });
      if (!recoveryDestination) {
        throw new Error('Import cancelled because the recovery backup was not saved.');
      }

      const success = await onImport(validated);
      if (!success) throw new Error('Import failed. Your existing data was retained.');
      window.alert(`Backup imported and verified: ${validated.problems.length} problems, ${validated.modules.length} roadmap modules and ${validated.logs.length} learning logs. Recovery copy saved to: ${recoveryDestination}`);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Could not import backup.');
    } finally {
      setImportBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return <>
    <PageTitle kicker="PREFERENCES" title="Settings" subtitle="Manage your profile link, daily DSA target and local data backups."/>
    <section className="panel settings-panel">
      <div className="settings-heading"><div className="settings-icon"><Link2 size={18}/></div><div><h2>LeetCode profile</h2><p>Used for the public profile snapshot panel.</p></div></div>
      <label className="field-label">Public profile URL</label>
      <input className="text-input" type="url" value={profile} onChange={(event) => setProfile(event.target.value)} placeholder="https://leetcode.com/u/username/"/>
      <div className="field-hint">Momentum does not log in to LeetCode. Profile data refreshes only when you press Refresh now.</div>
      <div className="settings-separator"/>
      <div className="settings-heading"><div className="settings-icon purple-icon"><Target size={18}/></div><div><h2>Daily DSA target</h2><p>Only accepted DSA problems count toward this goal. Attempts, SQL and Shell do not.</p></div></div>
      <div className="target-setting"><input className="number-input" type="number" min="1" max="20" value={target} onChange={(event) => setTarget(event.target.value)}/><span>accepted DSA problems per day</span></div>
      <div className="settings-separator"/>
      <div className="settings-heading"><div className="settings-icon green-icon"><CalendarDays size={18}/></div><div><h2>Tracking period</h2><p>New tracking starts from the day you created this workspace.</p></div></div>
      <div className="tracking-start">{prettyDate(data.settings.trackingStart)}</div>
      <button className="primary-button save-settings" onClick={() => void onSave({ ...data.settings, leetcodeProfile: profile.trim(), dailyTarget: Math.max(1, Math.min(20, Number(target) || 3)) })}><Check size={16}/> Save settings</button>
    </section>
    <section className="panel backup-panel">
      <div className="panel-heading"><div><span className="section-kicker">YOUR DATA</span><h2>Backup & restore</h2></div><span className="local-badge"><span/> Stored locally</span></div>
      <p className="backup-copy">Backups are versioned and validated before import. Import creates a recovery copy first and replaces the current workspace with one atomic SQLite operation.</p>
      <div className="backup-actions">
        <button className="secondary-button" onClick={() => void handleExport()} disabled={backupBusy}>
          <FileDown size={16}/>{exportBusy ? 'Exporting…' : 'Export backup'}
        </button>
        <button className="secondary-button" onClick={() => fileRef.current?.click()} disabled={backupBusy}>
          <RefreshCw size={16}/>{importBusy ? 'Importing…' : 'Import backup'}
        </button>
        <input ref={fileRef} hidden type="file" accept="application/json,.json" onChange={(event) => void handleImport(event.target.files?.[0])}/>
      </div>
      {backupMessage && <p className="field-hint" role="status">{backupMessage}</p>}
    </section>
    <div className="note-strip"><Sparkles size={16}/><span>Local-first by design. Your records stay on this device unless you explicitly export them.</span></div>
  </>;
}

function StatCard({ icon, label, value, meta, accent }: { icon: ReactNode; label: string; value: string; meta: string; accent: string }) {
  return <div className="stat-card"><div className={`stat-icon ${accent}`}>{icon}</div><span className="stat-label">{label}</span><strong className="stat-value">{value}</strong><span className="stat-meta">{meta}</span></div>;
}

function PageTitle({ kicker, title, subtitle, action }: { kicker: string; title: string; subtitle: string; action?: ReactNode }) {
  return <section className="page-title-row"><div><div className="eyebrow"><span className="eyebrow-line"/> {kicker}</div><h1>{title}</h1><p>{subtitle}</p></div>{action && <div className="page-title-action">{action}</div>}</section>;
}

function ProblemTable({ entries, onEdit, onDelete }: { entries: AppState['problems']; onEdit: (entry: LeetCodeEntry) => void; onDelete: (id: string) => void }) {
  if (!entries.length) return <div className="empty-state compact-empty"><Code2 size={24}/><strong>No problems match this view</strong><span>Log a question and classify it before saving.</span></div>;
  return <div className="table-wrap"><table className="data-table"><thead><tr><th>PROBLEM</th><th>CATEGORY</th><th>TOPICS</th><th>LANGUAGE</th><th>DIFFICULTY</th><th>STATUS</th><th>DATE</th><th>LINK</th><th/></tr></thead><tbody>{entries.map((entry) => <tr key={entry.id}><td><strong>{entry.questionFrontendId ? `#${entry.questionFrontendId} · ` : ''}{entry.title}{entry.isPaidOnly ? ' · Premium' : ''}</strong></td><td><span className={`problem-category-pill ${entry.category === 'DSA' ? 'dsa' : 'non-dsa'}`}>{entry.category}</span></td><td>{entry.topics.length ? entry.topics.join(', ') : '—'}</td><td>{entry.language || '—'}</td><td><span className={`difficulty ${entry.difficulty.toLowerCase()}`}>{entry.difficulty}</span></td><td><span className={`problem-status-pill ${entry.status}`}>{entry.status === 'solved' ? 'Accepted' : 'Attempted'}</span></td><td>{prettyDate(entry.solvedOn)}</td><td><a className="table-link" href={entry.url} target="_blank" rel="noreferrer">Open <ExternalLink size={12}/></a></td><td><div className="inline-actions"><button className="subtle-icon" onClick={() => onEdit(entry)} aria-label={`Edit ${entry.title}`}><Pencil size={13}/></button><button className="subtle-icon danger-hover" onClick={() => onDelete(entry.id)} aria-label={`Delete ${entry.title}`}><Trash2 size={14}/></button></div></td></tr>)}</tbody></table></div>;
}

function RoadmapCard({ module, index, onStatusChange, onSubtopicsChange, onResourcesChange, onLog }: {
  module: LearningModule; index: number;
  onStatusChange: (id: string, status: ModuleStatus) => void;
  onSubtopicsChange: (id: string, subtopics: RoadmapSubtopic[]) => void;
  onResourcesChange: (id: string, resources: string[]) => void;
  onLog: (id: string) => void;
}) {
  const [draft, setDraft] = useState('');
  const [resourceDraft, setResourceDraft] = useState('');
  const subtopics = module.subtopics ?? [];
  const completed = subtopics.filter((item) => item.completed).length;
  const percent = subtopics.length ? Math.round(completed / subtopics.length * 100) : module.status === 'completed' ? 100 : 0;
  const statusLabel = module.status === 'completed' ? 'Completed' : module.status === 'in_progress' ? 'In progress' : 'Not started';
  const addSubtopic = () => {
    const title = draft.trim();
    if (!title || subtopics.some((item) => item.title.toLowerCase() === title.toLowerCase())) return;
    onSubtopicsChange(module.id, [...subtopics, { id: makeId(), title, completed: false }]);
    setDraft('');
  };
  const toggleSubtopic = (id: string, checked: boolean) => onSubtopicsChange(
    module.id,
    subtopics.map((item) => item.id === id ? { ...item, completed: checked, completedAt: checked ? Date.now() : undefined } : item),
  );
  const addResource = () => {
    const raw = resourceDraft.trim();
    if (!raw) return;
    try {
      const url = new URL(raw);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only HTTP and HTTPS links are supported.');
      if (!(module.resources ?? []).includes(url.toString())) {
        onResourcesChange(module.id, [...(module.resources ?? []), url.toString()]);
      }
      setResourceDraft('');
    } catch {
      setResourceDraft(raw);
    }
  };
  return <article className={`roadmap-card ${module.status === 'in_progress' ? 'roadmap-current' : ''}`}>
    <div className={`roadmap-index ${module.status}`}>{module.status === 'completed' ? <Check size={15}/> : String(index + 1).padStart(2, '0')}</div>
    <div className="roadmap-card-content">
      <div className="roadmap-card-top"><div><span className="roadmap-category">{module.category}</span><h3>{module.title}</h3></div><span className={`status-pill ${module.status}`}>{statusLabel}</span></div>
      <p>{module.description}</p>
      {module.lastStudiedAt && <div className="roadmap-last-studied">Last studied {new Date(module.lastStudiedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</div>}
      {subtopics.length > 0 && <>
        <div className="roadmap-subtopic-progress"><span>{completed}/{subtopics.length} subtopics complete</span><strong>{percent}%</strong></div>
        <div className="progress-track"><div className="progress-fill green-fill" style={{ width: `${percent}%` }}/></div>
        <div className="roadmap-subtopics">{subtopics.map((item) => <label className="roadmap-subtopic" key={item.id}><input type="checkbox" checked={item.completed} onChange={(event) => toggleSubtopic(item.id, event.target.checked)}/><span className={item.completed ? 'completed' : ''}>{item.title}</span></label>)}</div>
      </>}
      <div className="roadmap-add-subtopic"><input className="text-input" value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addSubtopic(); } }} placeholder="Add a subtopic or milestone…"/><button className="secondary-button small-button" onClick={addSubtopic} disabled={!draft.trim()}><Plus size={13}/> Add</button></div>
      <div className="roadmap-resource-editor">
        <div className="roadmap-resources">{(module.resources ?? []).map((url) => <div className="roadmap-resource-item" key={url}><a href={url} target="_blank" rel="noreferrer">{url.replace(/^https?:\/\//, '').slice(0, 48)} <ExternalLink size={11}/></a><button className="subtle-icon danger-hover" aria-label="Remove resource" onClick={() => onResourcesChange(module.id, (module.resources ?? []).filter((item) => item !== url))}><X size={12}/></button></div>)}</div>
        <div className="roadmap-add-subtopic"><input className="text-input" value={resourceDraft} onChange={(event) => setResourceDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addResource(); } }} placeholder="Add a learning resource URL…"/><button className="secondary-button small-button" onClick={addResource} disabled={!resourceDraft.trim()}><Plus size={13}/> Add link</button></div>
      </div>
      <div className="roadmap-card-actions"><button className="text-button" onClick={() => onLog(module.id)}><Plus size={14}/> Log topic</button><label className="status-select-wrap"><span>Update status</span><select value={module.status} onChange={(event) => onStatusChange(module.id, event.target.value as ModuleStatus)}><option value="not_started">Not started</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select><ChevronDown size={13}/></label></div>
    </div>
  </article>;
}

function ProblemModal({ selectedDate, initialEntry, onClose, onSave }: {
  selectedDate: string;
  initialEntry?: LeetCodeEntry;
  onClose: () => void;
  onSave: (form: ProblemFormValues) => Promise<boolean>;
}) {
  const [title, setTitle] = useState(initialEntry?.title ?? '');
  const [url, setUrl] = useState(initialEntry?.url ?? '');
  const [slug, setSlug] = useState(initialEntry?.slug ?? '');
  const [difficulty, setDifficulty] = useState<Difficulty>(initialEntry?.difficulty ?? 'Medium');
  const [notes, setNotes] = useState(initialEntry?.notes ?? '');
  const [category, setCategory] = useState<ProblemCategory | ''>(initialEntry?.category ?? '');
  const [topics, setTopics] = useState<string[]>(initialEntry?.topics ?? []);
  const [language, setLanguage] = useState(initialEntry?.language ?? '');
  const [questionFrontendId, setQuestionFrontendId] = useState<string | null>(initialEntry?.questionFrontendId ?? null);
  const [isPaidOnly, setIsPaidOnly] = useState(initialEntry?.isPaidOnly ?? false);
  const [status, setStatus] = useState<ProblemStatus>(initialEntry?.status ?? 'solved');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lookupMessage, setLookupMessage] = useState('');
  const [lookupError, setLookupError] = useState(false);

  const findDetails = async () => {
    if (!url.trim()) {
      setLookupMessage('Paste a LeetCode problem URL or title slug first.');
      setLookupError(true);
      return;
    }
    setLookupLoading(true);
    setLookupMessage('');
    setLookupError(false);
    try {
      const metadata = await fetchProblemMetadata(url);
      setTitle(metadata.title);
      setSlug(metadata.titleSlug);
      setDifficulty(metadata.difficulty);
      setTopics(metadata.topicTags.map((tag) => tag.name));
      setCategory(suggestProblemCategory(metadata.topicTags));
      setQuestionFrontendId(metadata.questionFrontendId);
      setIsPaidOnly(metadata.isPaidOnly);
      setLookupMessage(`Found #${metadata.questionFrontendId} · ${metadata.topicTags.map((tag) => tag.name).join(', ') || 'No topic tags'}${metadata.isPaidOnly ? ' · Premium' : ''}`);
    } catch (error) {
      setLookupMessage(error instanceof Error ? error.message : 'Could not fetch problem details.');
      setLookupError(true);
    } finally {
      setLookupLoading(false);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return;
    if (!category) {
      setLookupMessage('Choose a category before saving. If Find Details is unavailable, classify it manually.');
      setLookupError(true);
      return;
    }
    const normalizedSlug = slug || slugFromTitle(title);
    const normalizedUrl = canonicalLeetCodeProblemUrl(url, normalizedSlug);
    if (!normalizedUrl) {
      setLookupMessage('Use a LeetCode problem URL or a bare title slug.');
      setLookupError(true);
      return;
    }
    setSaving(true);
    try {
      await onSave({
        title, url: normalizedUrl, slug: normalizedSlug, difficulty, notes,
        category, topics, language, questionFrontendId, isPaidOnly, status,
      });
    } finally {
      setSaving(false);
    }
  };

  return <Modal title={initialEntry ? 'Edit problem' : 'Log a problem'} subtitle={`${status === 'solved' ? 'Accepted solve' : 'Attempted problem'} for ${prettyDate(selectedDate)}. Only solved DSA entries count toward the daily target.`} onClose={onClose}>
    <form onSubmit={(event) => void submit(event)} className="modal-form">
      <label>Problem URL
        <span className="optional-label">Paste URL or slug, then find the details</span>
        <div className="problem-url-row">
          <input className="text-input" type="text" value={url} onChange={(event) => {
            setUrl(event.target.value);
            setTitle('');
            setDifficulty('Medium');
            setLookupMessage('');
            setLookupError(false);
            setSlug('');
            setQuestionFrontendId(null);
            setTopics([]);
            setIsPaidOnly(false);
            setCategory('');
            setLanguage('');
          }} placeholder="https://leetcode.com/problems/two-sum/"/>
          <button type="button" className="secondary-button find-details-button" onClick={() => void findDetails()} disabled={lookupLoading || saving}>
            {lookupLoading ? <RefreshCw className="spin" size={14}/> : <Search size={14}/>}
            {lookupLoading ? 'Finding…' : 'Find details'}
          </button>
        </div>
      </label>
      {lookupMessage && <div className={`problem-lookup-message ${lookupError ? 'error' : 'success'}`}>{lookupMessage}</div>}
      <label>Problem title<input autoFocus={!initialEntry} required className="text-input" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Two Sum"/></label>
      <div className="form-two-col">
        <label>Difficulty<select className="text-input" value={difficulty} onChange={(event) => setDifficulty(event.target.value as Difficulty)}><option>Easy</option><option>Medium</option><option>Hard</option></select></label>
        <label>Category<select required className="text-input" value={category} onChange={(event) => setCategory(event.target.value as ProblemCategory | '')}><option value="" disabled>Select category</option><option>DSA</option><option>Database / SQL</option><option>Shell</option><option>Other</option></select></label>
      </div>
      <div className="form-two-col">
        <label>Entry status<select className="text-input" value={status} onChange={(event) => setStatus(event.target.value as ProblemStatus)}><option value="solved">Solved / Accepted</option><option value="attempted">Attempted / Not accepted</option></select></label>
        <label>Language used<select className="text-input" value={language} onChange={(event) => setLanguage(event.target.value)}>
          <option value="">Not specified</option><option>Java</option><option>Python</option><option>C++</option><option>C</option><option>JavaScript</option><option>TypeScript</option><option>SQL</option><option>Shell</option><option>Other</option>
        </select></label>
      </div>
      <label>Topics <span className="optional-label">automatically filled when details are found</span><input className="text-input" value={topics.join(', ')} onChange={(event) => setTopics(event.target.value.split(',').map((item) => item.trim()).filter(Boolean))} placeholder="e.g. Array, Hash Table"/></label>
      {isPaidOnly && <div className="problem-premium-note">This problem is currently marked Premium by LeetCode. Metadata was still retrieved successfully.</div>}
      <label>Notes <span className="optional-label">optional</span><textarea className="text-input textarea" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Approach, pattern or what you learned…" rows={3}/></label>
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose} disabled={saving}>Cancel</button><button type="submit" className="primary-button" disabled={saving || lookupLoading}>{saving ? <RefreshCw size={14} className="spin"/> : <Check size={15}/>} {saving ? 'Saving…' : initialEntry ? 'Save changes' : 'Save problem'}</button></div>
    </form>
  </Modal>;
}

function LearningLogModal({ modules, selectedDate, initialModule, initialEntry, onClose, onSave }: {
  modules: LearningModule[]; selectedDate: string; initialModule: string; initialEntry?: LearningLog;
  onClose: () => void;
  onSave: (form: { moduleId: string; topic: string; activityType: ActivityType; minutes: number; notes: string }) => Promise<boolean>;
}) {
  const [moduleId, setModuleId] = useState(initialEntry?.moduleId ?? initialModule ?? modules[0]?.id ?? '');
  const [topic, setTopic] = useState(initialEntry?.topic ?? '');
  const [activityType, setActivityType] = useState<ActivityType>(initialEntry?.activityType ?? 'Learned');
  const [minutes, setMinutes] = useState(String(initialEntry?.minutes ?? 45));
  const [notes, setNotes] = useState(initialEntry?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!moduleId || !topic.trim()) return;
    setSaving(true);
    try {
      await onSave({ moduleId, topic, activityType, minutes: Math.min(1440, Math.max(1, Number(minutes) || 1)), notes });
    } finally {
      setSaving(false);
    }
  };
  return <Modal title={initialEntry ? 'Edit learning session' : 'Log a learning session'} subtitle={`Add a dated learning entry for ${prettyDate(selectedDate)}.`} onClose={onClose}>
    <form onSubmit={(event) => void submit(event)} className="modal-form">
      <label>Roadmap module<select className="text-input" value={moduleId} onChange={(event) => setModuleId(event.target.value)}>{modules.map((module) => <option value={module.id} key={module.id}>{module.title}</option>)}</select></label>
      <label>Topic or activity<input autoFocus={!initialEntry} required className="text-input" value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="e.g. Python decorators"/></label>
      <div className="form-two-col">
        <label>Activity type<select className="text-input" value={activityType} onChange={(event) => setActivityType(event.target.value as ActivityType)}><option>Learned</option><option>Practiced</option><option>Built</option><option>Reviewed</option></select></label>
        <label>Time spent (minutes)<input className="text-input" type="number" min="1" max="1440" value={minutes} onChange={(event) => setMinutes(event.target.value)}/></label>
      </div>
      <label>Notes <span className="optional-label">optional</span><textarea className="text-input textarea" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Key takeaway, exercise or next step…" rows={3}/></label>
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose} disabled={saving}>Cancel</button><button type="submit" className="primary-button" disabled={saving}>{saving ? <RefreshCw size={14} className="spin"/> : <Check size={15}/>} {saving ? 'Saving…' : initialEntry ? 'Save changes' : 'Save session'}</button></div>
    </form>
  </Modal>;
}

function Modal({ title, subtitle, onClose, children }: { title: string; subtitle: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => { const listener = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); }; window.addEventListener('keydown', listener); return () => window.removeEventListener('keydown', listener); }, [onClose]);
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div className="modal-card"><div className="modal-heading"><div><h2>{title}</h2><p>{subtitle}</p></div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18}/></button></div>{children}</div></div>;
}

function canonicalLeetCodeProblemUrl(value: string, fallbackSlug: string): string | null {
  const input = value.trim();
  const slugPattern = /^[a-z0-9-]{1,120}$/i;
  const problemPathPattern = /^\/problems\/([a-z0-9-]{1,120})(?:\/|$)/i;

  if (!input) return `https://leetcode.com/problems/${fallbackSlug}/`;
  if (slugPattern.test(input)) return `https://leetcode.com/problems/${input.toLowerCase()}/`;

  try {
    const parsed = new URL(input);
    if (
      !['http:', 'https:'].includes(parsed.protocol)
      || !['leetcode.com', 'www.leetcode.com'].includes(parsed.hostname.toLowerCase())
    ) return null;
    const match = parsed.pathname.match(problemPathPattern);
    return match ? `https://leetcode.com/problems/${match[1].toLowerCase()}/` : null;
  } catch {
    return null;
  }
}

function moduleTitle(modules: LearningModule[], id: string): string { return modules.find((item) => item.id === id)?.title ?? 'Learning module'; }

function lastSevenDays(data: AppState): { key: string; label: string; minutes: number }[] {
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(); date.setHours(12, 0, 0, 0); date.setDate(date.getDate() - (6 - index));
    const key = localDateKey(date);
    return { key, label: date.toLocaleDateString('en-IN', { weekday: 'short' }), minutes: data.logs.filter((item) => item.logDate === key).reduce((sum, item) => sum + item.minutes, 0) };
  });
}

export default App;
