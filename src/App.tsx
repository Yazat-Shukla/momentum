import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  Activity, ArrowUpRight, BookOpen, CalendarDays, Check, CheckCircle2,
  ChevronDown, ChevronRight, Code2, ExternalLink, FileDown, Flame,
  GraduationCap, LayoutDashboard, Link2, Plus, RefreshCw, Search, Settings,
  Target, Trash2, X, Clock3, NotebookPen, Sparkles,
} from 'lucide-react';
import type { ActivityType, AppState, Difficulty, LearningModule, ModuleStatus } from './types';
import { addLearningLog, addProblem, deleteLearningLog, deleteProblem, exportState, importState, loadState, saveSettings, updateModuleStatus } from './lib/storage';
import { formatDuration, makeId, slugFromTitle } from './lib/helpers';
import { localDateKey, prettyDate, shortDate } from './lib/date';
import './styles.css';
import LeetCodeStatsPanel from './components/leetcode/LeetCodeStatsPanel';

type Page = 'overview' | 'leetcode' | 'roadmap' | 'timeline' | 'settings';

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

  const openLog = (moduleId = data?.modules.find((item) => item.status === 'in_progress')?.id ?? '') => {
    setPreselectedModule(moduleId);
    setLogModal(true);
  };

  const runMutation = async (action: () => Promise<void>, success: string) => {
    try {
      await action();
      await refresh();
      setToast(success);
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Something went wrong.');
    }
  };

  const onAddProblem = async (form: { title: string; url: string; difficulty: Difficulty; notes: string }) => {
    const slug = slugFromTitle(form.title);
    const url = form.url.trim() || `https://leetcode.com/problems/${slug}/`;
    await runMutation(() => addProblem({
      id: makeId(), title: form.title.trim(), slug, url,
      difficulty: form.difficulty, solvedOn: selectedDate, notes: form.notes.trim(),
    }), 'LeetCode problem logged.');
    setProblemModal(false);
  };

  const onAddLog = async (form: { moduleId: string; topic: string; activityType: ActivityType; minutes: number; notes: string }) => {
    await runMutation(() => addLearningLog({
      id: makeId(), moduleId: form.moduleId, topic: form.topic.trim(),
      activityType: form.activityType, minutes: form.minutes, logDate: selectedDate, notes: form.notes.trim(),
    }), 'Learning session saved.');
    setLogModal(false);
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
            <button className="primary-button compact" onClick={() => openLog()}><Plus size={16}/> Log learning</button>
          </div>
        </header>

        <div className="page-content">
          {page === 'overview' && <OverviewPage data={data} setPage={setPage} onAddProblem={() => { setSelectedDate(localDateKey()); setProblemModal(true); }} onOpenLog={() => { setSelectedDate(localDateKey()); openLog(); }} onDeleteProblem={(id) => runMutation(() => deleteProblem(id), 'Problem removed.')} onDeleteLog={(id) => runMutation(() => deleteLearningLog(id), 'Learning log removed.')} />}
          {page === 'leetcode' && <LeetCodePage data={data} selectedDate={selectedDate} setSelectedDate={setSelectedDate} onAdd={() => setProblemModal(true)} onDelete={(id) => runMutation(() => deleteProblem(id), 'Problem removed.')} />}
          {page === 'roadmap' && <RoadmapPage data={data} onStatusChange={(id, status) => runMutation(() => updateModuleStatus(id, status), 'Roadmap updated.')} onLog={(id) => openLog(id)} />}
          {page === 'timeline' && <TimelinePage data={data} selectedDate={selectedDate} setSelectedDate={setSelectedDate} onAddProblem={() => setProblemModal(true)} onAddLog={() => openLog()} onDeleteProblem={(id) => runMutation(() => deleteProblem(id), 'Problem removed.')} onDeleteLog={(id) => runMutation(() => deleteLearningLog(id), 'Learning log removed.')} />}
          {page === 'settings' && <SettingsPage data={data} onSave={(settings) => runMutation(() => saveSettings(settings), 'Settings saved.')} onImport={async (state) => runMutation(() => importState(state), 'Backup imported.')} />}
        </div>
      </main>

      {problemModal && <ProblemModal selectedDate={selectedDate} onClose={() => setProblemModal(false)} onSave={onAddProblem}/>}
      {logModal && <LearningLogModal modules={data.modules} selectedDate={selectedDate} initialModule={preselectedModule} onClose={() => setLogModal(false)} onSave={onAddLog}/>}
      {toast && <div className="toast"><CheckCircle2 size={17}/>{toast}</div>}
    </div>
  );
}

function OverviewPage({ data, setPage, onAddProblem, onOpenLog, onDeleteProblem, onDeleteLog }: {
  data: AppState; setPage: (page: Page) => void;
  onAddProblem: () => void; onOpenLog: () => void; onDeleteProblem: (id: string) => void; onDeleteLog: (id: string) => void;
}) {
  const today = localDateKey();
  const todaysProblems = data.problems.filter((item) => item.solvedOn === today);
  const todaysLogs = data.logs.filter((item) => item.logDate === today);
  const todayMinutes = todaysLogs.reduce((sum, item) => sum + item.minutes, 0);
  const weekStart = new Date(); weekStart.setDate(weekStart.getDate() - 6);
  const weekLogs = data.logs.filter((item) => new Date(`${item.logDate}T00:00:00`) >= new Date(weekStart.toDateString()));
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
      <StatCard icon={<Code2 size={18}/>} label="LeetCode today" value={`${todaysProblems.length}/${data.settings.dailyTarget}`} meta={`${Math.max(0, data.settings.dailyTarget - todaysProblems.length)} to go`} accent="purple"/>
      <StatCard icon={<Clock3 size={18}/>} label="Study time today" value={formatDuration(todayMinutes)} meta={`${formatDuration(weekMinutes)} this week`} accent="blue"/>
      <StatCard icon={<BookOpen size={18}/>} label="Topics completed" value={String(completedModules)} meta={`of ${data.modules.length} roadmap modules`} accent="green"/>
      <StatCard icon={<Flame size={18}/>} label="Sessions this week" value={String(weekLogs.length)} meta="Learned · practiced · built" accent="orange"/>
    </section>

    <section className="main-grid overview-grid">
      <div className="panel daily-panel">
        <div className="panel-heading"><div><span className="section-kicker">DAILY TARGET</span><h2>LeetCode practice</h2></div><button className="text-button" onClick={() => setPage('leetcode')}>View history <ChevronRight size={15}/></button></div>
        <div className="target-summary"><div className="target-number"><strong>{todaysProblems.length}</strong><span> / {data.settings.dailyTarget} solved</span></div><div className="target-ring" style={{ background: `conic-gradient(#9b8cff ${progress}%, #292b3b ${progress}% 100%)` }}><div><strong>{progress}%</strong><span>today</span></div></div></div>
        <div className="progress-track"><div className="progress-fill purple-fill" style={{ width: `${progress}%` }}/></div>
        <div className="problem-list">
          {todaysProblems.slice(0, 4).map((problem) => <div className="problem-row" key={problem.id}><div className="problem-check"><Check size={14}/></div><div className="problem-copy"><strong>{problem.title}</strong><span>{problem.difficulty} · Accepted & logged</span></div><button className="subtle-icon danger-hover" aria-label="Remove problem" onClick={() => onDeleteProblem(problem.id)}><Trash2 size={14}/></button></div>)}
          {todaysProblems.length === 0 && <div className="empty-inline"><Code2 size={19}/><span>No questions logged today yet. Your first one is a start.</span></div>}
        </div>
        <button className="secondary-button full-width" onClick={onAddProblem}><Plus size={16}/> Add solved question</button>
      </div>

      <div className="panel current-panel">
        <div className="panel-heading"><div><span className="section-kicker">CURRENT LEARNING</span><h2>GenAI roadmap</h2></div><button className="icon-button small" onClick={() => setPage('roadmap')} title="Open roadmap"><ArrowUpRight size={16}/></button></div>
        {currentModule ? <>
          <div className="current-module-tag"><span className="pulse-dot"/> IN PROGRESS</div>
          <h3>{currentModule.title}</h3><p className="module-description">{currentModule.description}</p>
          <div className="module-meta"><span>{currentModule.category}</span><span>Next step: log a topic</span></div>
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
          {data.logs.slice(0, 4).map((log) => <div className="recent-row" key={log.id}><div className="recent-icon"><NotebookPen size={15}/></div><div className="recent-copy"><strong>{log.topic}</strong><span>{moduleTitle(data.modules, log.moduleId)} · {shortDate(log.logDate)}</span></div><span className="recent-minutes">{formatDuration(log.minutes)}</span><button className="subtle-icon danger-hover" aria-label="Delete log" onClick={() => onDeleteLog(log.id)}><Trash2 size={13}/></button></div>)}
          {data.logs.length === 0 && <div className="empty-inline"><Activity size={18}/><span>Your study sessions will appear here.</span></div>}
        </div>
      </div>
    </section>
    <div className="bottom-note"><Sparkles size={14}/> Consistency beats intensity. Log the work, even on smaller days.</div>
  </>;
}

function LeetCodePage({ data, selectedDate, setSelectedDate, onAdd, onDelete }: {
  data: AppState; selectedDate: string; setSelectedDate: (date: string) => void; onAdd: () => void; onDelete: (id: string) => void;
}) {
  const entries = data.problems.filter((item) => item.solvedOn === selectedDate);
  const total = data.problems.length;
  const daysActive = new Set(data.problems.map((item) => item.solvedOn)).size;
  const [query, setQuery] = useState('');
  const allFiltered = data.problems.filter((item) => item.title.toLowerCase().includes(query.toLowerCase()) || item.difficulty.toLowerCase().includes(query.toLowerCase()));
  const dailyPercent = Math.min(100, Math.round(entries.length / data.settings.dailyTarget * 100));

  return <>
    <PageTitle kicker="PROBLEM SOLVING" title="LeetCode tracker" subtitle="Three unique accepted problems a day. Record the solve; let the history build." action={<button className="primary-button" onClick={onAdd}><Plus size={16}/> Log a solved problem</button>}/>
    <div className="stat-grid compact-stats">
      <StatCard icon={<Target size={17}/>} label="Daily target" value={String(data.settings.dailyTarget)} meta="Unique accepted problems" accent="purple"/>
      <StatCard icon={<CheckCircle2 size={17}/>} label="Logged solves" value={String(total)} meta="Since tracking began" accent="green"/>
      <StatCard icon={<CalendarDays size={17}/>} label="Active days" value={String(daysActive)} meta="Days with a logged solve" accent="blue"/>
    </div>
    <LeetCodeStatsPanel profileUrl={data.settings.leetcodeProfile}/>
    <section className="panel leetcode-today-panel">
      <div className="panel-heading responsive-heading"><div><span className="section-kicker">DATE-WISE GOAL</span><h2>Daily solve log</h2></div><input className="date-input" type="date" value={selectedDate} min={data.settings.trackingStart} max={localDateKey()} onChange={(event) => setSelectedDate(event.target.value)}/></div>
      <div className="date-progress-head"><div><strong>{entries.length} of {data.settings.dailyTarget}</strong><span> questions completed on {prettyDate(selectedDate)}</span></div><strong className="progress-percent">{dailyPercent}%</strong></div>
      <div className="progress-track tall"><div className="progress-fill purple-fill" style={{ width: `${dailyPercent}%` }}/></div>
      <div className="solve-slots">
        {Array.from({ length: data.settings.dailyTarget }).map((_, index) => {
          const entry = entries[index];
          return <div className={`solve-slot ${entry ? 'filled' : ''}`} key={index}><div className="solve-slot-number">{entry ? <Check size={15}/> : String(index + 1).padStart(2, '0')}</div><div className="solve-slot-copy"><strong>{entry?.title ?? `Question ${index + 1}`}</strong><span>{entry ? `${entry.difficulty} · Accepted` : 'Awaiting a solved problem'}</span></div>{entry && <a className="external-mini" href={entry.url} target="_blank" rel="noreferrer"><ExternalLink size={15}/></a>}</div>;
        })}
        {entries.slice(data.settings.dailyTarget).map((entry) => <div className="solve-slot filled" key={entry.id}><div className="solve-slot-number"><Check size={15}/></div><div className="solve-slot-copy"><strong>{entry.title}</strong><span>{entry.difficulty} · Extra solve</span></div><a className="external-mini" href={entry.url} target="_blank" rel="noreferrer"><ExternalLink size={15}/></a></div>)}
      </div>
      <div className="note-strip"><Activity size={16}/><span>Only one entry per problem per date is counted. Re-submissions do not inflate your daily total.</span></div>
    </section>
    <section className="panel all-problems-panel">
      <div className="panel-heading"><div><span className="section-kicker">YOUR RECORD</span><h2>All logged problems</h2></div><div className="search-box"><Search size={15}/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search problems"/></div></div>
      <ProblemTable entries={allFiltered} onDelete={onDelete}/>
    </section>
    <div className="integration-note"><div className="integration-icon"><Link2 size={17}/></div><div><strong>Saved LeetCode profile link</strong><span>Your public profile link is saved. This version logs solves locally; it does not scrape LeetCode or use private, undocumented endpoints. Use the profile link to verify your accepted submissions.</span></div><a href={data.settings.leetcodeProfile} target="_blank" rel="noreferrer">Open profile <ExternalLink size={13}/></a></div>
  </>;
}

function RoadmapPage({ data, onStatusChange, onLog }: { data: AppState; onStatusChange: (id: string, status: ModuleStatus) => void; onLog: (id: string) => void }) {
  const [filter, setFilter] = useState('All');
  const categories = ['All', ...Array.from(new Set(data.modules.map((module) => module.category)))];
  const modules = data.modules.filter((module) => filter === 'All' || module.category === filter).sort((a, b) => a.position - b.position);
  const complete = data.modules.filter((module) => module.status === 'completed').length;
  const percent = Math.round(complete / Math.max(1, data.modules.length) * 100);
  const current = data.modules.find((module) => module.status === 'in_progress');
  return <>
    <PageTitle kicker="SKILL DEVELOPMENT" title="GenAI learning roadmap" subtitle="Resume-derived skill areas, organized into editable modules. Mark a module complete only when you can apply it." action={<button className="primary-button" onClick={() => onLog(current?.id ?? data.modules[0]?.id ?? '')}><Plus size={16}/> Log learning</button>}/>
    <div className="roadmap-summary panel"><div className="roadmap-summary-copy"><span className="section-kicker">ROADMAP PROGRESS</span><h2>{complete} <span>/ {data.modules.length} modules complete</span></h2><p>Current focus: <strong>{current?.title ?? 'Choose your next module'}</strong></p></div><div className="roadmap-progress"><strong>{percent}%</strong><div className="progress-track"><div className="progress-fill green-fill" style={{ width: `${percent}%` }}/></div></div></div>
    <div className="filter-row">{categories.map((category) => <button key={category} className={`filter-chip ${filter === category ? 'selected' : ''}`} onClick={() => setFilter(category)}>{category}</button>)}</div>
    <div className="roadmap-list">
      {modules.map((module, index) => <RoadmapCard key={module.id} module={module} index={index} onStatusChange={onStatusChange} onLog={onLog}/>) }
    </div>
    <div className="note-strip roadmap-footnote"><BookOpen size={16}/><span>The resume lists these technologies and areas as skills. Their order here is an editable suggested sequence, not a claim about your course syllabus.</span></div>
  </>;
}

function TimelinePage({ data, selectedDate, setSelectedDate, onAddProblem, onAddLog, onDeleteProblem, onDeleteLog }: {
  data: AppState; selectedDate: string; setSelectedDate: (date: string) => void; onAddProblem: () => void; onAddLog: () => void; onDeleteProblem: (id: string) => void; onDeleteLog: (id: string) => void;
}) {
  const problems = data.problems.filter((item) => item.solvedOn === selectedDate);
  const logs = data.logs.filter((item) => item.logDate === selectedDate);
  const minutes = logs.reduce((sum, item) => sum + item.minutes, 0);
  const date = new Date(`${selectedDate}T12:00:00`);
  const moveDate = (amount: number) => { date.setDate(date.getDate() + amount); const next = localDateKey(date); if (next >= data.settings.trackingStart && next <= localDateKey()) setSelectedDate(next); };
  const records = [
    ...problems.map((item) => ({ id: item.id, time: 'LeetCode', title: item.title, subtitle: `${item.difficulty} · Accepted problem`, kind: 'problem' as const })),
    ...logs.map((item) => ({ id: item.id, time: item.activityType, title: item.topic, subtitle: `${moduleTitle(data.modules, item.moduleId)} · ${formatDuration(item.minutes)}`, kind: 'log' as const })),
  ];
  return <>
    <PageTitle kicker="YOUR HISTORY" title="Learning timeline" subtitle="Pick a date to revisit the problems you solved and the topics you worked on."/>
    <section className="timeline-date-panel panel"><button className="date-step" onClick={() => moveDate(-1)} aria-label="Previous day"><ArrowUpRight className="rotate-left" size={17}/></button><div className="timeline-date-center"><input className="date-input large-date" type="date" value={selectedDate} min={data.settings.trackingStart} max={localDateKey()} onChange={(event) => setSelectedDate(event.target.value)}/><strong>{prettyDate(selectedDate)}</strong></div><button className="date-step" onClick={() => moveDate(1)} aria-label="Next day"><ArrowUpRight className="rotate-right" size={17}/></button></section>
    <div className="stat-grid timeline-stats"><StatCard icon={<Code2 size={17}/>} label="Problems solved" value={String(problems.length)} meta={`${data.settings.dailyTarget} per-day target`} accent="purple"/><StatCard icon={<Clock3 size={17}/>} label="Learning time" value={formatDuration(minutes)} meta={`${logs.length} logged sessions`} accent="blue"/><StatCard icon={<NotebookPen size={17}/>} label="Learning entries" value={String(records.length)} meta="Across both tracks" accent="green"/></div>
    <section className="panel timeline-panel"><div className="panel-heading"><div><span className="section-kicker">DAILY RECORD</span><h2>What happened</h2></div><div className="inline-actions"><button className="secondary-button small-button" onClick={onAddProblem}><Plus size={14}/> Problem</button><button className="secondary-button small-button" onClick={onAddLog}><Plus size={14}/> Learning log</button></div></div>
      {records.length ? <div className="timeline-entries">{records.map((record) => <div className="timeline-entry" key={`${record.kind}-${record.id}`}><div className={`timeline-dot ${record.kind}`}/><div className="timeline-entry-copy"><span>{record.time}</span><strong>{record.title}</strong><small>{record.subtitle}</small></div><button className="subtle-icon danger-hover" aria-label="Delete record" onClick={() => record.kind === 'problem' ? onDeleteProblem(record.id) : onDeleteLog(record.id)}><Trash2 size={14}/></button></div>)}</div> : <div className="empty-state"><CalendarDays size={27}/><strong>No activity recorded for this date</strong><span>When you solve a problem or log a learning session, it will appear here.</span></div>}
    </section>
  </>;
}

function SettingsPage({ data, onSave, onImport }: { data: AppState; onSave: (settings: AppState['settings']) => void; onImport: (state: AppState) => void }) {
  const [profile, setProfile] = useState(data.settings.leetcodeProfile);
  const [target, setTarget] = useState(String(data.settings.dailyTarget));
  const fileRef = useRef<HTMLInputElement>(null);
  const handleExport = async () => {
    const state = await exportState();
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = `momentum-backup-${localDateKey()}.json`; link.click(); URL.revokeObjectURL(url);
  };
  const handleImport = async (file?: File) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as AppState;
      if (!Array.isArray(parsed.problems) || !Array.isArray(parsed.modules) || !Array.isArray(parsed.logs) || !parsed.settings) throw new Error('This file is not a Momentum backup.');
      onImport(parsed);
    } catch (error) { window.alert(error instanceof Error ? error.message : 'Could not import backup.'); }
  };
  return <>
    <PageTitle kicker="PREFERENCES" title="Settings" subtitle="Manage your profile link, daily target and local data backups."/>
    <section className="panel settings-panel"><div className="settings-heading"><div className="settings-icon"><Link2 size={18}/></div><div><h2>LeetCode profile</h2><p>Saved as a quick reference in the LeetCode section.</p></div></div><label className="field-label">Public profile URL</label><input className="text-input" type="url" value={profile} onChange={(event) => setProfile(event.target.value)} placeholder="https://leetcode.com/u/username/"/><div className="field-hint">This app does not log in to LeetCode or scrape its website.</div>
      <div className="settings-separator"/><div className="settings-heading"><div className="settings-icon purple-icon"><Target size={18}/></div><div><h2>Daily LeetCode target</h2><p>Number of unique problems you aim to solve each day.</p></div></div><div className="target-setting"><input className="number-input" type="number" min="1" max="20" value={target} onChange={(event) => setTarget(event.target.value)}/><span>problems per day</span></div>
      <div className="settings-separator"/><div className="settings-heading"><div className="settings-icon green-icon"><CalendarDays size={18}/></div><div><h2>Tracking period</h2><p>New tracking starts from the day you created this workspace.</p></div></div><div className="tracking-start">{prettyDate(data.settings.trackingStart)}</div>
      <button className="primary-button save-settings" onClick={() => onSave({ ...data.settings, leetcodeProfile: profile.trim(), dailyTarget: Math.max(1, Math.min(20, Number(target) || 3)) })}><Check size={16}/> Save settings</button>
    </section>
    <section className="panel backup-panel"><div className="panel-heading"><div><span className="section-kicker">YOUR DATA</span><h2>Backup & restore</h2></div><span className="local-badge"><span/> Stored locally</span></div><p className="backup-copy">Your learning history stays on this device. Export a JSON backup periodically so you can move it to another machine or restore it later.</p><div className="backup-actions"><button className="secondary-button" onClick={handleExport}><FileDown size={16}/> Export backup</button><button className="secondary-button" onClick={() => fileRef.current?.click()}><RefreshCw size={16}/> Import backup</button><input ref={fileRef} hidden type="file" accept="application/json,.json" onChange={(event) => handleImport(event.target.files?.[0])}/></div></section>
    <div className="note-strip"><Sparkles size={16}/><span>Local-first by design. No account, cloud sync or third-party analytics are configured in this MVP.</span></div>
  </>;
}

function StatCard({ icon, label, value, meta, accent }: { icon: ReactNode; label: string; value: string; meta: string; accent: string }) {
  return <div className="stat-card"><div className={`stat-icon ${accent}`}>{icon}</div><span className="stat-label">{label}</span><strong className="stat-value">{value}</strong><span className="stat-meta">{meta}</span></div>;
}

function PageTitle({ kicker, title, subtitle, action }: { kicker: string; title: string; subtitle: string; action?: ReactNode }) {
  return <section className="page-title-row"><div><div className="eyebrow"><span className="eyebrow-line"/> {kicker}</div><h1>{title}</h1><p>{subtitle}</p></div>{action && <div className="page-title-action">{action}</div>}</section>;
}

function ProblemTable({ entries, onDelete }: { entries: AppState['problems']; onDelete: (id: string) => void }) {
  if (!entries.length) return <div className="empty-state compact-empty"><Code2 size={24}/><strong>No problems match this view</strong><span>Log a question after you get an Accepted verdict.</span></div>;
  return <div className="table-wrap"><table className="data-table"><thead><tr><th>PROBLEM</th><th>DIFFICULTY</th><th>SOLVED ON</th><th>LINK</th><th/></tr></thead><tbody>{entries.map((entry) => <tr key={entry.id}><td><strong>{entry.title}</strong></td><td><span className={`difficulty ${entry.difficulty.toLowerCase()}`}>{entry.difficulty}</span></td><td>{prettyDate(entry.solvedOn)}</td><td><a className="table-link" href={entry.url} target="_blank" rel="noreferrer">Open <ExternalLink size={12}/></a></td><td><button className="subtle-icon danger-hover" onClick={() => onDelete(entry.id)} aria-label={`Delete ${entry.title}`}><Trash2 size={14}/></button></td></tr>)}</tbody></table></div>;
}

function RoadmapCard({ module, index, onStatusChange, onLog }: { module: LearningModule; index: number; onStatusChange: (id: string, status: ModuleStatus) => void; onLog: (id: string) => void }) {
  const statusLabel = module.status === 'completed' ? 'Completed' : module.status === 'in_progress' ? 'In progress' : 'Not started';
  return <article className={`roadmap-card ${module.status === 'in_progress' ? 'roadmap-current' : ''}`}><div className={`roadmap-index ${module.status}`}>{module.status === 'completed' ? <Check size={15}/> : String(index + 1).padStart(2, '0')}</div><div className="roadmap-card-content"><div className="roadmap-card-top"><div><span className="roadmap-category">{module.category}</span><h3>{module.title}</h3></div><span className={`status-pill ${module.status}`}>{statusLabel}</span></div><p>{module.description}</p><div className="roadmap-card-actions"><button className="text-button" onClick={() => onLog(module.id)}><Plus size={14}/> Log topic</button><label className="status-select-wrap"><span>Update status</span><select value={module.status} onChange={(event) => onStatusChange(module.id, event.target.value as ModuleStatus)}><option value="not_started">Not started</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select><ChevronDown size={13}/></label></div></div></article>;
}

function ProblemModal({ selectedDate, onClose, onSave }: { selectedDate: string; onClose: () => void; onSave: (form: { title: string; url: string; difficulty: Difficulty; notes: string }) => void }) {
  const [title, setTitle] = useState(''); const [url, setUrl] = useState(''); const [difficulty, setDifficulty] = useState<Difficulty>('Medium'); const [notes, setNotes] = useState('');
  const submit = (event: FormEvent) => { event.preventDefault(); if (title.trim()) onSave({ title, url, difficulty, notes }); };
  return <Modal title="Log a solved problem" subtitle={`Record an Accepted question for ${prettyDate(selectedDate)}.`} onClose={onClose}><form onSubmit={submit} className="modal-form"><label>Problem title<input autoFocus required className="text-input" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Two Sum"/></label><label>Problem URL <span className="optional-label">optional</span><input className="text-input" type="url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://leetcode.com/problems/two-sum/"/></label><label>Difficulty<select className="text-input" value={difficulty} onChange={(event) => setDifficulty(event.target.value as Difficulty)}><option>Easy</option><option>Medium</option><option>Hard</option></select></label><label>Notes <span className="optional-label">optional</span><textarea className="text-input textarea" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Approach, pattern or what you learned…" rows={3}/></label><div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button"><Check size={15}/> Save problem</button></div></form></Modal>;
}

function LearningLogModal({ modules, selectedDate, initialModule, onClose, onSave }: { modules: LearningModule[]; selectedDate: string; initialModule: string; onClose: () => void; onSave: (form: { moduleId: string; topic: string; activityType: ActivityType; minutes: number; notes: string }) => void }) {
  const [moduleId, setModuleId] = useState(initialModule || modules[0]?.id || ''); const [topic, setTopic] = useState(''); const [activityType, setActivityType] = useState<ActivityType>('Learned'); const [minutes, setMinutes] = useState('45'); const [notes, setNotes] = useState('');
  const submit = (event: FormEvent) => { event.preventDefault(); if (moduleId && topic.trim()) onSave({ moduleId, topic, activityType, minutes: Math.max(1, Number(minutes) || 1), notes }); };
  return <Modal title="Log a learning session" subtitle={`Add a dated learning entry for ${prettyDate(selectedDate)}.`} onClose={onClose}><form onSubmit={submit} className="modal-form"><label>Roadmap module<select className="text-input" value={moduleId} onChange={(event) => setModuleId(event.target.value)}>{modules.map((module) => <option value={module.id} key={module.id}>{module.title}</option>)}</select></label><label>Topic or activity<input autoFocus required className="text-input" value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="e.g. Python decorators"/></label><div className="form-two-col"><label>Activity type<select className="text-input" value={activityType} onChange={(event) => setActivityType(event.target.value as ActivityType)}><option>Learned</option><option>Practiced</option><option>Built</option><option>Reviewed</option></select></label><label>Time spent (minutes)<input className="text-input" type="number" min="1" max="1440" value={minutes} onChange={(event) => setMinutes(event.target.value)}/></label></div><label>Notes <span className="optional-label">optional</span><textarea className="text-input textarea" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Key takeaway, exercise or next step…" rows={3}/></label><div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button"><Check size={15}/> Save session</button></div></form></Modal>;
}

function Modal({ title, subtitle, onClose, children }: { title: string; subtitle: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => { const listener = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); }; window.addEventListener('keydown', listener); return () => window.removeEventListener('keydown', listener); }, [onClose]);
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div className="modal-card"><div className="modal-heading"><div><h2>{title}</h2><p>{subtitle}</p></div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18}/></button></div>{children}</div></div>;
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
