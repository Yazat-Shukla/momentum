import { isTauri } from '@tauri-apps/api/core';
import Database from '@tauri-apps/plugin-sql';
import type {
  AppSettings, AppState, LearningLog, LearningModule, LeetCodeEntry, ModuleStatus, ProblemCategory,
} from '../types';
import { initialModules, initialSettings } from './seed';

const STORAGE_KEY = 'momentum-tracker-v1';
let database: Database | null = null;
let databasePromise: Promise<Database> | null = null;

const CATEGORIES: ProblemCategory[] = ['DSA', 'Database / SQL', 'Shell', 'Other'];

function normalizeProblem(entry: Partial<LeetCodeEntry>): LeetCodeEntry {
  const category = CATEGORIES.includes(entry.category as ProblemCategory)
    ? entry.category as ProblemCategory
    : 'DSA';
  return {
    id: entry.id ?? '',
    title: entry.title ?? 'Untitled problem',
    slug: entry.slug ?? '',
    url: entry.url ?? '',
    difficulty: entry.difficulty ?? 'Medium',
    solvedOn: entry.solvedOn ?? '',
    notes: entry.notes ?? '',
    category,
    topics: Array.isArray(entry.topics) ? entry.topics.filter((topic): topic is string => typeof topic === 'string') : [],
    language: typeof entry.language === 'string' ? entry.language : '',
    questionFrontendId: typeof entry.questionFrontendId === 'string' ? entry.questionFrontendId : null,
    isPaidOnly: Boolean(entry.isPaidOnly),
  };
}

function readLocal(): AppState {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as AppState;
      return {
        problems: (parsed.problems ?? []).map((entry) => normalizeProblem(entry)),
        modules: parsed.modules?.length ? parsed.modules : initialModules,
        logs: parsed.logs ?? [],
        settings: { ...initialSettings, ...(parsed.settings ?? {}) },
      };
    } catch {
      localStorage.removeItem(STORAGE_KEY);
    }
  }
  const fresh: AppState = { problems: [], modules: initialModules, logs: [], settings: initialSettings };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
  return fresh;
}

async function getDatabase(): Promise<Database> {
  if (database) return database;
  if (!databasePromise) {
    databasePromise = (async () => {
      const db = await Database.load('sqlite:momentum.db');
      await db.execute(`CREATE TABLE IF NOT EXISTS leetcode_entries (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, slug TEXT NOT NULL, url TEXT NOT NULL,
        difficulty TEXT NOT NULL, solved_on TEXT NOT NULL, notes TEXT DEFAULT '',
        category TEXT NOT NULL DEFAULT 'DSA',
        topics_json TEXT NOT NULL DEFAULT '[]',
        language TEXT NOT NULL DEFAULT '',
        question_frontend_id TEXT,
        is_paid_only INTEGER NOT NULL DEFAULT 0,
        logged_at INTEGER NOT NULL DEFAULT 0,
        UNIQUE(slug, solved_on)
      )`);

      // Upgrade existing databases in place. Existing manually logged questions
      // remain DSA entries so they continue counting toward the original target.
      const columns = await db.select<{ name: string }[]>('PRAGMA table_info(leetcode_entries)');
      const existingColumns = new Set(columns.map((column) => column.name));
      const migrations: Array<[string, string]> = [
        ['category', "TEXT NOT NULL DEFAULT 'DSA'"],
        ['topics_json', "TEXT NOT NULL DEFAULT '[]'"],
        ['language', "TEXT NOT NULL DEFAULT ''"],
        ['question_frontend_id', 'TEXT'],
        ['is_paid_only', 'INTEGER NOT NULL DEFAULT 0'],
        ['logged_at', 'INTEGER NOT NULL DEFAULT 0'],
      ];
      for (const [name, definition] of migrations) {
        if (!existingColumns.has(name)) {
          await db.execute(`ALTER TABLE leetcode_entries ADD COLUMN ${name} ${definition}`);
        }
      }

      await db.execute(`CREATE TABLE IF NOT EXISTS learning_modules (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL,
        status TEXT NOT NULL, position INTEGER NOT NULL
      )`);
      await db.execute(`CREATE TABLE IF NOT EXISTS learning_logs (
        id TEXT PRIMARY KEY, module_id TEXT NOT NULL, topic TEXT NOT NULL, activity_type TEXT NOT NULL,
        minutes INTEGER NOT NULL, log_date TEXT NOT NULL, notes TEXT DEFAULT ''
      )`);
      await db.execute('CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');

      const existingModules = await db.select<LearningModule[]>('SELECT * FROM learning_modules ORDER BY position');
      if (!existingModules.length) {
        for (const module of initialModules) {
          await db.execute(
            'INSERT INTO learning_modules (id,title,category,description,status,position) VALUES (?,?,?,?,?,?)',
            [module.id, module.title, module.category, module.description, module.status, module.position],
          );
        }
      }
      const existingSettings = await db.select<{ key: string; value: string }[]>('SELECT key,value FROM app_settings');
      if (!existingSettings.some((item) => item.key === 'leetcodeProfile')) {
        for (const [key, value] of Object.entries(initialSettings)) {
          await db.execute('INSERT OR IGNORE INTO app_settings (key,value) VALUES (?,?)', [key, String(value)]);
        }
      }
      database = db;
      return db;
    })();
  }
  return databasePromise;
}

function parseTopics(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string');
  if (typeof value !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export async function loadState(): Promise<AppState> {
  if (!isTauri()) return readLocal();
  const db = await getDatabase();
  const [problemRows, modules, logs, settingRows] = await Promise.all([
    db.select<Array<LeetCodeEntry & { topicsJson: string }>>(
      `SELECT id,title,slug,url,difficulty,solved_on AS solvedOn,notes,
        category,topics_json AS topicsJson,language,
        question_frontend_id AS questionFrontendId,is_paid_only AS isPaidOnly
       FROM leetcode_entries ORDER BY solved_on DESC, logged_at DESC, rowid DESC`,
    ),
    db.select<LearningModule[]>('SELECT * FROM learning_modules ORDER BY position'),
    db.select<LearningLog[]>('SELECT id,module_id AS moduleId,topic,activity_type AS activityType,minutes,log_date AS logDate,notes FROM learning_logs ORDER BY log_date DESC'),
    db.select<{ key: string; value: string }[]>('SELECT key,value FROM app_settings'),
  ]);
  const problems = problemRows.map((row) => {
    const { topicsJson, ...entry } = row;
    return normalizeProblem({ ...entry, topics: parseTopics(topicsJson), isPaidOnly: Boolean(row.isPaidOnly) });
  });
  const stored = Object.fromEntries(settingRows.map((item) => [item.key, item.value]));
  return {
    problems,
    modules,
    logs,
    settings: {
      leetcodeProfile: stored.leetcodeProfile ?? initialSettings.leetcodeProfile,
      dailyTarget: Number(stored.dailyTarget ?? initialSettings.dailyTarget),
      trackingStart: stored.trackingStart ?? initialSettings.trackingStart,
    },
  };
}

function writeLocal(mutator: (state: AppState) => AppState): void {
  const next = mutator(readLocal());
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}

export async function addProblem(rawEntry: LeetCodeEntry): Promise<void> {
  const entry = normalizeProblem(rawEntry);
  if (!isTauri()) {
    writeLocal((state) => {
      const exists = state.problems.some((item) => item.slug === entry.slug && item.solvedOn === entry.solvedOn);
      if (exists) throw new Error('That problem is already logged for this date.');
      return { ...state, problems: [entry, ...state.problems] };
    });
    return;
  }
  const db = await getDatabase();
  try {
    await db.execute(
      `INSERT INTO leetcode_entries
       (id,title,slug,url,difficulty,solved_on,notes,category,topics_json,language,question_frontend_id,is_paid_only,logged_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        entry.id, entry.title, entry.slug, entry.url, entry.difficulty, entry.solvedOn, entry.notes,
        entry.category, JSON.stringify(entry.topics), entry.language, entry.questionFrontendId, entry.isPaidOnly ? 1 : 0,
        Date.now(),
      ],
    );
  } catch (error) {
    throw new Error(String(error).toLowerCase().includes('unique') ? 'That problem is already logged for this date.' : 'Could not save this LeetCode entry.');
  }
}

export async function deleteProblem(id: string): Promise<void> {
  if (!isTauri()) { writeLocal((state) => ({ ...state, problems: state.problems.filter((item) => item.id !== id) })); return; }
  const db = await getDatabase();
  await db.execute('DELETE FROM leetcode_entries WHERE id = ?', [id]);
}

export async function addLearningLog(log: LearningLog): Promise<void> {
  if (!isTauri()) { writeLocal((state) => ({ ...state, logs: [log, ...state.logs] })); return; }
  const db = await getDatabase();
  await db.execute(
    'INSERT INTO learning_logs (id,module_id,topic,activity_type,minutes,log_date,notes) VALUES (?,?,?,?,?,?,?)',
    [log.id, log.moduleId, log.topic, log.activityType, log.minutes, log.logDate, log.notes],
  );
}

export async function deleteLearningLog(id: string): Promise<void> {
  if (!isTauri()) { writeLocal((state) => ({ ...state, logs: state.logs.filter((item) => item.id !== id) })); return; }
  const db = await getDatabase();
  await db.execute('DELETE FROM learning_logs WHERE id = ?', [id]);
}

export async function updateModuleStatus(id: string, status: ModuleStatus): Promise<void> {
  if (!isTauri()) { writeLocal((state) => ({ ...state, modules: state.modules.map((item) => item.id === id ? { ...item, status } : item) })); return; }
  const db = await getDatabase();
  await db.execute('UPDATE learning_modules SET status = ? WHERE id = ?', [status, id]);
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  if (!isTauri()) { writeLocal((state) => ({ ...state, settings })); return; }
  const db = await getDatabase();
  for (const [key, value] of Object.entries(settings)) {
    await db.execute('INSERT OR REPLACE INTO app_settings (key,value) VALUES (?,?)', [key, String(value)]);
  }
}

export async function exportState(): Promise<AppState> {
  return loadState();
}

export async function importState(state: AppState): Promise<void> {
  const normalizedProblems = (state.problems ?? []).map((entry) => normalizeProblem(entry));
  if (!isTauri()) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, problems: normalizedProblems }));
    return;
  }
  const db = await getDatabase();
  await db.execute('DELETE FROM leetcode_entries');
  await db.execute('DELETE FROM learning_logs');
  await db.execute('DELETE FROM learning_modules');
  await db.execute('DELETE FROM app_settings');
  for (const item of state.modules) await db.execute('INSERT INTO learning_modules (id,title,category,description,status,position) VALUES (?,?,?,?,?,?)', [item.id,item.title,item.category,item.description,item.status,item.position]);
  for (const [index, item] of normalizedProblems.entries()) {
    await db.execute(
      `INSERT INTO leetcode_entries
       (id,title,slug,url,difficulty,solved_on,notes,category,topics_json,language,question_frontend_id,is_paid_only,logged_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [item.id,item.title,item.slug,item.url,item.difficulty,item.solvedOn,item.notes,item.category,JSON.stringify(item.topics),item.language,item.questionFrontendId,item.isPaidOnly ? 1 : 0,Date.now() - index],
    );
  }
  for (const item of state.logs) await db.execute('INSERT INTO learning_logs (id,module_id,topic,activity_type,minutes,log_date,notes) VALUES (?,?,?,?,?,?,?)', [item.id,item.moduleId,item.topic,item.activityType,item.minutes,item.logDate,item.notes]);
  for (const [key,value] of Object.entries(state.settings)) await db.execute('INSERT INTO app_settings (key,value) VALUES (?,?)', [key,String(value)]);
}
