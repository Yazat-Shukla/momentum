import { isTauri } from '@tauri-apps/api/core';
import Database from '@tauri-apps/plugin-sql';
import type {
  AppSettings, AppState, LearningLog, LearningModule, LeetCodeEntry, ModuleStatus, ProblemCategory, ProblemStatus, RoadmapSubtopic,
} from '../types';
import { initialModules, initialSettings } from './seed';

const STORAGE_KEY = 'momentum-tracker-v1';
let database: Database | null = null;
let databasePromise: Promise<Database> | null = null;

const CATEGORIES: ProblemCategory[] = ['DSA', 'Database / SQL', 'Shell', 'Other'];
const PROBLEM_STATUSES: ProblemStatus[] = ['solved', 'attempted'];
const MODULE_STATUSES: ModuleStatus[] = ['not_started', 'in_progress', 'completed'];

function safeProblemSlug(value: string | undefined, title?: string): string {
  const candidate = (value ?? '').trim().toLowerCase()
    || (title ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return /^[a-z0-9-]{1,120}$/.test(candidate) ? candidate : 'unknown-problem';
}

function safeProblemUrl(value: string | undefined, slug: string): string {
  const match = value?.trim().match(/^https?:\/\/(?:www\.)?leetcode\.com\/problems\/([a-z0-9-]{1,120})(?:\/|[?#]|$)/i);
  return `https://leetcode.com/problems/${(match?.[1] ?? slug).toLowerCase()}/`;
}

function isSafeResourceUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function normalizeProblem(entry: Partial<LeetCodeEntry>): LeetCodeEntry {
  const category = CATEGORIES.includes(entry.category as ProblemCategory)
    ? entry.category as ProblemCategory
    : 'DSA';
  const solvedOn = entry.solvedOn ?? '';
  const title = entry.title ?? 'Untitled problem';
  const slug = safeProblemSlug(entry.slug, title);
  return {
    id: entry.id ?? '',
    title,
    slug,
    url: safeProblemUrl(entry.url, slug),
    difficulty: entry.difficulty ?? 'Medium',
    solvedOn,
    createdAt: Number.isFinite(entry.createdAt) && Number(entry.createdAt) > 0
      ? Number(entry.createdAt)
      : Date.parse(`${solvedOn}T12:00:00`) || 0,
    status: PROBLEM_STATUSES.includes(entry.status as ProblemStatus) ? entry.status as ProblemStatus : 'solved',
    notes: entry.notes ?? '',
    category,
    topics: Array.isArray(entry.topics) ? entry.topics.filter((topic): topic is string => typeof topic === 'string') : [],
    language: typeof entry.language === 'string' ? entry.language : '',
    questionFrontendId: typeof entry.questionFrontendId === 'string' ? entry.questionFrontendId : null,
    isPaidOnly: Boolean(entry.isPaidOnly),
  };
}

function normalizeModule(module: LearningModule): LearningModule {
  return {
    ...module,
    subtopics: Array.isArray(module.subtopics)
      ? module.subtopics.filter((item) => item && typeof item.id === 'string' && typeof item.title === 'string')
      : [],
    resources: Array.isArray(module.resources)
      ? module.resources.filter((item): item is string => typeof item === 'string' && isSafeResourceUrl(item))
      : [],
    lastStudiedAt: Number.isFinite(module.lastStudiedAt) && Number(module.lastStudiedAt) > 0
      ? Number(module.lastStudiedAt)
      : undefined,
  };
}

function normalizeLog(log: Partial<LearningLog>): LearningLog {
  const logDate = log.logDate ?? '';
  return {
    id: log.id ?? '',
    moduleId: log.moduleId ?? '',
    topic: log.topic ?? '',
    activityType: log.activityType ?? 'Learned',
    minutes: Math.max(1, Number(log.minutes) || 1),
    logDate,
    createdAt: Number.isFinite(log.createdAt) && Number(log.createdAt) > 0
      ? Number(log.createdAt)
      : Date.parse(`${logDate}T12:00:00`) || 0,
    notes: log.notes ?? '',
  };
}

function readLocal(): AppState {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as AppState;
      return {
        problems: (parsed.problems ?? []).map((entry) => normalizeProblem(entry)),
        modules: (parsed.modules?.length ? parsed.modules : initialModules).map(normalizeModule),
        logs: (parsed.logs ?? []).map(normalizeLog),
        settings: { ...initialSettings, ...(parsed.settings ?? {}) },
      };
    } catch {
      throw new Error('Momentum local data could not be read. It was left untouched; import a backup to recover.');
    }
  }
  const fresh: AppState = { problems: [], modules: initialModules.map(normalizeModule), logs: [], settings: initialSettings };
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
        created_at INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'solved',
        UNIQUE(slug, solved_on)
      )`);

      const problemColumns = await db.select<{ name: string }[]>('PRAGMA table_info(leetcode_entries)');
      const existingProblemColumns = new Set(problemColumns.map((column) => column.name));
      const problemMigrations: Array<[string, string]> = [
        ['category', "TEXT NOT NULL DEFAULT 'DSA'"],
        ['topics_json', "TEXT NOT NULL DEFAULT '[]'"],
        ['language', "TEXT NOT NULL DEFAULT ''"],
        ['question_frontend_id', 'TEXT'],
        ['is_paid_only', 'INTEGER NOT NULL DEFAULT 0'],
        ['logged_at', 'INTEGER NOT NULL DEFAULT 0'],
        ['created_at', 'INTEGER NOT NULL DEFAULT 0'],
        ['status', "TEXT NOT NULL DEFAULT 'solved'"],
      ];
      for (const [name, definition] of problemMigrations) {
        if (!existingProblemColumns.has(name)) {
          await db.execute(`ALTER TABLE leetcode_entries ADD COLUMN ${name} ${definition}`);
        }
      }
      await db.execute(`UPDATE leetcode_entries
        SET created_at = CASE
          WHEN logged_at > 0 THEN logged_at
          ELSE COALESCE(CAST(strftime('%s', solved_on) AS INTEGER) * 1000, 0)
        END
        WHERE created_at = 0`);

      await db.execute(`CREATE TABLE IF NOT EXISTS learning_modules (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL,
        status TEXT NOT NULL, position INTEGER NOT NULL,
        subtopics_json TEXT NOT NULL DEFAULT '[]',
        resources_json TEXT NOT NULL DEFAULT '[]',
        last_studied_at INTEGER NOT NULL DEFAULT 0
      )`);
      const moduleColumns = await db.select<{ name: string }[]>('PRAGMA table_info(learning_modules)');
      const existingModuleColumns = new Set(moduleColumns.map((column) => column.name));
      if (!existingModuleColumns.has('subtopics_json')) {
        await db.execute("ALTER TABLE learning_modules ADD COLUMN subtopics_json TEXT NOT NULL DEFAULT '[]'");
      }
      if (!existingModuleColumns.has('resources_json')) {
        await db.execute("ALTER TABLE learning_modules ADD COLUMN resources_json TEXT NOT NULL DEFAULT '[]'");
      }
      if (!existingModuleColumns.has('last_studied_at')) {
        await db.execute('ALTER TABLE learning_modules ADD COLUMN last_studied_at INTEGER NOT NULL DEFAULT 0');
      }

      await db.execute(`CREATE TABLE IF NOT EXISTS learning_logs (
        id TEXT PRIMARY KEY, module_id TEXT NOT NULL, topic TEXT NOT NULL, activity_type TEXT NOT NULL,
        minutes INTEGER NOT NULL, log_date TEXT NOT NULL, notes TEXT DEFAULT '',
        created_at INTEGER NOT NULL DEFAULT 0
      )`);
      const logColumns = await db.select<{ name: string }[]>('PRAGMA table_info(learning_logs)');
      const existingLogColumns = new Set(logColumns.map((column) => column.name));
      if (!existingLogColumns.has('created_at')) {
        await db.execute('ALTER TABLE learning_logs ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0');
      }
      await db.execute(`UPDATE learning_logs
        SET created_at = COALESCE(CAST(strftime('%s', log_date) AS INTEGER) * 1000, 0)
        WHERE created_at = 0`);

      await db.execute('CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');

      // Stage imports outside the live tables. A single SQLite trigger swaps all
      // tables in one statement, so SQLite guarantees an atomic restore even
      // though the frontend SQL plugin exposes individual execute calls.
      await db.execute(`CREATE TABLE IF NOT EXISTS import_stage_problems (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, slug TEXT NOT NULL, url TEXT NOT NULL,
        difficulty TEXT NOT NULL, solved_on TEXT NOT NULL, notes TEXT DEFAULT '',
        category TEXT NOT NULL, topics_json TEXT NOT NULL, language TEXT NOT NULL,
        question_frontend_id TEXT, is_paid_only INTEGER NOT NULL, logged_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL, status TEXT NOT NULL
      )`);
      await db.execute(`CREATE TABLE IF NOT EXISTS import_stage_modules (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL,
        status TEXT NOT NULL, position INTEGER NOT NULL, subtopics_json TEXT NOT NULL, resources_json TEXT NOT NULL,
        last_studied_at INTEGER NOT NULL DEFAULT 0
      )`);
      await db.execute(`CREATE TABLE IF NOT EXISTS import_stage_logs (
        id TEXT PRIMARY KEY, module_id TEXT NOT NULL, topic TEXT NOT NULL, activity_type TEXT NOT NULL,
        minutes INTEGER NOT NULL, log_date TEXT NOT NULL, notes TEXT DEFAULT '', created_at INTEGER NOT NULL
      )`);
      await db.execute('CREATE TABLE IF NOT EXISTS import_stage_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
      await db.execute('CREATE TABLE IF NOT EXISTS import_stage_commit (id INTEGER PRIMARY KEY)');
      await db.execute(`CREATE TRIGGER IF NOT EXISTS apply_momentum_import
        AFTER INSERT ON import_stage_commit
        BEGIN
          DELETE FROM leetcode_entries;
          DELETE FROM learning_logs;
          DELETE FROM learning_modules;
          DELETE FROM app_settings;
          INSERT INTO leetcode_entries
            (id,title,slug,url,difficulty,solved_on,notes,category,topics_json,language,question_frontend_id,is_paid_only,logged_at,created_at,status)
            SELECT id,title,slug,url,difficulty,solved_on,notes,category,topics_json,language,question_frontend_id,is_paid_only,logged_at,created_at,status
            FROM import_stage_problems;
          INSERT INTO learning_modules
            (id,title,category,description,status,position,subtopics_json,resources_json,last_studied_at)
            SELECT id,title,category,description,status,position,subtopics_json,resources_json,last_studied_at
            FROM import_stage_modules;
          INSERT INTO learning_logs
            (id,module_id,topic,activity_type,minutes,log_date,notes,created_at)
            SELECT id,module_id,topic,activity_type,minutes,log_date,notes,created_at
            FROM import_stage_logs;
          INSERT INTO app_settings (key,value)
            SELECT key,value FROM import_stage_settings;
          DELETE FROM import_stage_problems;
          DELETE FROM import_stage_modules;
          DELETE FROM import_stage_logs;
          DELETE FROM import_stage_settings;
          DELETE FROM import_stage_commit;
        END
      `);
      const existingModules = await db.select<{ id: string; subtopicsJson: string; resourcesJson: string }[]>(
        'SELECT id,subtopics_json AS subtopicsJson,resources_json AS resourcesJson FROM learning_modules',
      );
      const existingModuleMap = new Map(existingModules.map((item) => [item.id, item]));
      for (const module of initialModules.map(normalizeModule)) {
        const existing = existingModuleMap.get(module.id);
        if (!existing) {
          await db.execute(
            'INSERT OR IGNORE INTO learning_modules (id,title,category,description,status,position,subtopics_json,resources_json) VALUES (?,?,?,?,?,?,?,?)',
            [module.id, module.title, module.category, module.description, module.status, module.position, JSON.stringify(module.subtopics ?? []), JSON.stringify(module.resources ?? [])],
          );
          continue;
        }
        // One-time upgrade: supply starter milestones only for existing modules
        // whose new subtopic field is still empty. Never overwrite user progress.
        if (parseJsonArray<RoadmapSubtopic>(existing.subtopicsJson).length === 0 && (module.subtopics ?? []).length > 0) {
          await db.execute('UPDATE learning_modules SET subtopics_json = ? WHERE id = ?', [JSON.stringify(module.subtopics), module.id]);
        }
      }
      // Keep last-studied values correct for both legacy databases and logs
      // imported by older app versions.
      await db.execute(`UPDATE learning_modules
        SET last_studied_at = COALESCE(
          (SELECT MAX(created_at) FROM learning_logs WHERE module_id = learning_modules.id),
          0
        )`);

      const existingSettings = await db.select<{ key: string; value: string }[]>('SELECT key,value FROM app_settings');
      if (!existingSettings.some((item) => item.key === 'leetcodeProfile' || item.key === 'appSettings')) {
        for (const [key, value] of Object.entries(initialSettings)) {
          await db.execute('INSERT OR IGNORE INTO app_settings (key,value) VALUES (?,?)', [key, String(value)]);
        }
      }
      return db;
    })().catch((error) => {
      databasePromise = null;
      throw error;
    });
  }
  database = await databasePromise;
  return database;
}

function parseJsonArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed as T[] : [];
  } catch {
    return [];
  }
}

export function validateAppState(input: unknown): AppState {
  if (!input || typeof input !== 'object') throw new Error('Backup must contain a JSON object.');
  const candidate = input as Partial<AppState>;
  if (!Array.isArray(candidate.problems) || !Array.isArray(candidate.modules) || !Array.isArray(candidate.logs) || !candidate.settings || typeof candidate.settings !== 'object') {
    throw new Error('Backup is missing problems, modules, logs or settings.');
  }
  const ids = new Set<string>();
  const problemKeys = new Set<string>();
  const moduleIds = new Set(candidate.modules.filter((item) => item && typeof item.id === 'string').map((item) => item.id));
  for (const problem of candidate.problems) {
    if (!problem || typeof problem.id !== 'string' || !problem.id || typeof problem.title !== 'string' || !problem.title.trim() || typeof problem.slug !== 'string' || !problem.slug || typeof problem.solvedOn !== 'string') {
      throw new Error('Backup contains an invalid problem record.');
    }
    if (ids.has(`problem:${problem.id}`)) throw new Error('Backup contains duplicate problem IDs.');
    ids.add(`problem:${problem.id}`);
    if ((problem.category !== undefined && !CATEGORIES.includes(problem.category)) || !['Easy', 'Medium', 'Hard', 'Unknown'].includes(problem.difficulty)) {
      throw new Error(`Problem "${problem.title}" has an invalid category or difficulty.`);
    }
    if (problem.status !== undefined && !PROBLEM_STATUSES.includes(problem.status)) {
      throw new Error(`Problem "${problem.title}" has an invalid solved/attempted status.`);
    }
    const uniqueKey = `${problem.slug.toLowerCase()}|${problem.solvedOn}`;
    if (problemKeys.has(uniqueKey)) throw new Error(`Problem "${problem.title}" is duplicated on the same date.`);
    problemKeys.add(uniqueKey);
  }
  for (const module of candidate.modules) {
    if (!module || typeof module.id !== 'string' || !module.id || typeof module.title !== 'string' || !module.title.trim() || !MODULE_STATUSES.includes(module.status)) {
      throw new Error('Backup contains an invalid roadmap module.');
    }
    if (ids.has(`module:${module.id}`)) throw new Error('Backup contains duplicate module IDs.');
    ids.add(`module:${module.id}`);
    if (Array.isArray(module.subtopics) && module.subtopics.some((item) => !item || typeof item.id !== 'string' || typeof item.title !== 'string' || typeof item.completed !== 'boolean')) {
      throw new Error(`Module "${module.title}" has an invalid subtopic.`);
    }
  }
  for (const log of candidate.logs) {
    if (!log || typeof log.id !== 'string' || !log.id || typeof log.moduleId !== 'string' || typeof log.topic !== 'string' || !log.topic.trim() || typeof log.logDate !== 'string' || !Number.isFinite(Number(log.minutes)) || Number(log.minutes) <= 0) {
      throw new Error('Backup contains an invalid learning log.');
    }
    if (ids.has(`log:${log.id}`)) throw new Error('Backup contains duplicate learning-log IDs.');
    ids.add(`log:${log.id}`);
    if (!moduleIds.has(log.moduleId)) throw new Error(`Learning log "${log.topic}" references a missing roadmap module.`);
  }
  const settings = candidate.settings as AppSettings;
  if (typeof settings.leetcodeProfile !== 'string' || !Number.isInteger(Number(settings.dailyTarget)) || Number(settings.dailyTarget) < 1 || Number(settings.dailyTarget) > 20 || typeof settings.trackingStart !== 'string') {
    throw new Error('Backup contains invalid settings.');
  }
  return {
    problems: candidate.problems.map((entry) => normalizeProblem(entry)),
    modules: candidate.modules.map((entry) => normalizeModule(entry)),
    logs: candidate.logs.map((entry) => normalizeLog(entry)),
    settings: {
      leetcodeProfile: settings.leetcodeProfile,
      dailyTarget: Number(settings.dailyTarget),
      trackingStart: settings.trackingStart,
    },
  };
}

export async function loadState(): Promise<AppState> {
  if (!isTauri()) return readLocal();
  const db = await getDatabase();
  const [problemRows, moduleRows, logRows, settingRows] = await Promise.all([
    db.select<Array<Omit<LeetCodeEntry, 'isPaidOnly'> & { topicsJson: string; isPaidOnly: number }>>(
      `SELECT id,title,slug,url,difficulty,solved_on AS solvedOn,notes,
        category,topics_json AS topicsJson,language,
        question_frontend_id AS questionFrontendId,is_paid_only AS isPaidOnly,
        created_at AS createdAt,status
       FROM leetcode_entries ORDER BY created_at DESC, solved_on DESC, rowid DESC`,
    ),
    db.select<Array<LearningModule & { subtopicsJson: string; resourcesJson: string }>>(
      'SELECT id,title,category,description,status,position,subtopics_json AS subtopicsJson,resources_json AS resourcesJson,last_studied_at AS lastStudiedAt FROM learning_modules ORDER BY position',
    ),
    db.select<Array<LearningLog & { createdAt: number }>>(
      'SELECT id,module_id AS moduleId,topic,activity_type AS activityType,minutes,log_date AS logDate,notes,created_at AS createdAt FROM learning_logs ORDER BY created_at DESC, log_date DESC',
    ),
    db.select<{ key: string; value: string }[]>('SELECT key,value FROM app_settings'),
  ]);
  const problems = problemRows.map((row) => {
    const { topicsJson, ...entry } = row;
    return normalizeProblem({
      ...entry,
      topics: parseJsonArray<string>(topicsJson),
      isPaidOnly: Boolean(row.isPaidOnly),
    });
  });
  const modules = moduleRows.map((row) => normalizeModule({
    ...row,
    subtopics: parseJsonArray<RoadmapSubtopic>(row.subtopicsJson),
    resources: parseJsonArray<string>(row.resourcesJson),
  }));
  const logs = logRows.map((row) => normalizeLog(row));
  const stored = Object.fromEntries(settingRows.map((item) => [item.key, item.value]));
  let groupedSettings: Partial<AppSettings> = {};
  if (typeof stored.appSettings === 'string') {
    try { groupedSettings = JSON.parse(stored.appSettings) as Partial<AppSettings>; } catch { groupedSettings = {}; }
  }
  return {
    problems,
    modules,
    logs,
    settings: {
      leetcodeProfile: groupedSettings.leetcodeProfile ?? stored.leetcodeProfile ?? initialSettings.leetcodeProfile,
      dailyTarget: Number(groupedSettings.dailyTarget ?? stored.dailyTarget ?? initialSettings.dailyTarget),
      trackingStart: groupedSettings.trackingStart ?? stored.trackingStart ?? initialSettings.trackingStart,
    },
  };
}

function writeLocal(mutator: (state: AppState) => AppState): void {
  const next = mutator(readLocal());
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}

async function applyImportAtomically(db: Database, state: AppState): Promise<void> {
  // Remove stale staging records left by an interrupted import. Live tables
  // remain untouched until the final trigger-fired INSERT below.
  await db.execute('DELETE FROM import_stage_problems');
  await db.execute('DELETE FROM import_stage_modules');
  await db.execute('DELETE FROM import_stage_logs');
  await db.execute('DELETE FROM import_stage_settings');
  await db.execute('DELETE FROM import_stage_commit');

  for (const item of state.problems) {
    await db.execute(
      `INSERT INTO import_stage_problems
       (id,title,slug,url,difficulty,solved_on,notes,category,topics_json,language,question_frontend_id,is_paid_only,logged_at,created_at,status)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [item.id,item.title,item.slug,item.url,item.difficulty,item.solvedOn,item.notes,item.category,JSON.stringify(item.topics),item.language,item.questionFrontendId,item.isPaidOnly ? 1 : 0,item.createdAt,item.createdAt,item.status],
    );
  }
  for (const item of state.modules) {
    await db.execute(
      'INSERT INTO import_stage_modules (id,title,category,description,status,position,subtopics_json,resources_json,last_studied_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [item.id,item.title,item.category,item.description,item.status,item.position,JSON.stringify(item.subtopics ?? []),JSON.stringify(item.resources ?? []),item.lastStudiedAt ?? 0],
    );
  }
  for (const item of state.logs) {
    await db.execute(
      'INSERT INTO import_stage_logs (id,module_id,topic,activity_type,minutes,log_date,notes,created_at) VALUES (?,?,?,?,?,?,?,?)',
      [item.id,item.moduleId,item.topic,item.activityType,item.minutes,item.logDate,item.notes,item.createdAt],
    );
  }
  await db.execute(
    'INSERT INTO import_stage_settings (key,value) VALUES (?,?)',
    ['appSettings', JSON.stringify(state.settings)],
  );

  // SQLite executes this INSERT and the complete trigger body atomically. If
  // a constraint fails during replacement, the previous live tables survive.
  await db.execute('INSERT INTO import_stage_commit (id) VALUES (1)');
}

async function insertProblem(db: Database, entry: LeetCodeEntry): Promise<void> {
  await db.execute(
    `INSERT INTO leetcode_entries
     (id,title,slug,url,difficulty,solved_on,notes,category,topics_json,language,question_frontend_id,is_paid_only,logged_at,created_at,status)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [entry.id,entry.title,entry.slug,entry.url,entry.difficulty,entry.solvedOn,entry.notes,entry.category,JSON.stringify(entry.topics),entry.language,entry.questionFrontendId,entry.isPaidOnly ? 1 : 0,entry.createdAt,entry.createdAt,entry.status],
  );
}

async function insertLearningLog(db: Database, log: LearningLog): Promise<void> {
  await db.execute(
    'INSERT INTO learning_logs (id,module_id,topic,activity_type,minutes,log_date,notes,created_at) VALUES (?,?,?,?,?,?,?,?)',
    [log.id,log.moduleId,log.topic,log.activityType,log.minutes,log.logDate,log.notes,log.createdAt],
  );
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
  try { await insertProblem(db, entry); }
  catch (error) {
    throw new Error(String(error).toLowerCase().includes('unique') ? 'That problem is already logged for this date.' : 'Could not save this LeetCode entry.');
  }
}

export interface SyncedProblemCounts {
  added: number;
  updated: number;
  unchanged: number;
}

/**
 * Upsert one latest accepted record per problem slug. If a local record has a stale
 * date, syncing moves it to the accepted submission date without duplicating it.
 * Local notes, language choices and manually added topic tags are never discarded.
 */
export async function upsertSyncedProblems(rawEntries: LeetCodeEntry[]): Promise<SyncedProblemCounts> {
  const counts: SyncedProblemCounts = { added: 0, updated: 0, unchanged: 0 };
  if (rawEntries.length === 0) return counts;

  const current = await loadState();
  const working = [...current.problems];

  for (const raw of rawEntries) {
    const incoming = normalizeProblem(raw);
    // A synced record represents the latest accepted date for this question.
    // Match the existing slug even when its locally entered date is stale, so
    // syncing moves the daily-log date instead of creating a duplicate problem.
    const exactIndex = working.findIndex((item) =>
      item.slug.toLowerCase() === incoming.slug.toLowerCase()
      && item.solvedOn === incoming.solvedOn
    );
    const sameSlugIndexes = working
      .map((item, itemIndex) => ({ item, itemIndex }))
      .filter(({ item }) => item.slug.toLowerCase() === incoming.slug.toLowerCase())
      .sort((a, b) => b.item.createdAt - a.item.createdAt);
    const index = exactIndex >= 0 ? exactIndex : (sameSlugIndexes[0]?.itemIndex ?? -1);

    if (index >= 0) {
      const existing = working[index];
      const merged = normalizeProblem({
        ...existing,
        ...incoming,
        id: existing.id,
        notes: existing.notes,
        language: existing.language,
        topics: incoming.topics.length ? incoming.topics : existing.topics,
        category: incoming.category === 'Other' && existing.category !== 'Other'
          ? existing.category
          : incoming.category,
        difficulty: incoming.difficulty === 'Unknown' && existing.difficulty !== 'Unknown'
          ? existing.difficulty
          : incoming.difficulty,
        questionFrontendId: incoming.questionFrontendId ?? existing.questionFrontendId,
      });
      const changed = existing.title !== merged.title
        || existing.url !== merged.url
        || existing.solvedOn !== merged.solvedOn
        || existing.difficulty !== merged.difficulty
        || existing.category !== merged.category
        || JSON.stringify(existing.topics) !== JSON.stringify(merged.topics)
        || existing.questionFrontendId !== merged.questionFrontendId
        || existing.isPaidOnly !== merged.isPaidOnly
        || existing.status !== merged.status
        || existing.createdAt !== merged.createdAt;

      if (changed) {
        await updateProblem(merged);
        counts.updated += 1;
      } else {
        counts.unchanged += 1;
      }
      working[index] = merged;
    } else {
      await addProblem(incoming);
      working.unshift(incoming);
      counts.added += 1;
    }
  }

  return counts;
}

export async function updateProblem(entry: LeetCodeEntry): Promise<void> {
  const normalized = normalizeProblem(entry);
  if (!isTauri()) {
    writeLocal((state) => {
      const duplicate = state.problems.some((item) => item.id !== normalized.id && item.slug === normalized.slug && item.solvedOn === normalized.solvedOn);
      if (duplicate) throw new Error('That problem is already logged for this date.');
      return { ...state, problems: state.problems.map((item) => item.id === normalized.id ? normalized : item) };
    });
    return;
  }
  const db = await getDatabase();
  try {
    await db.execute(
      `UPDATE leetcode_entries SET title=?,slug=?,url=?,difficulty=?,solved_on=?,notes=?,category=?,
       topics_json=?,language=?,question_frontend_id=?,is_paid_only=?,created_at=?,status=? WHERE id=?`,
      [normalized.title,normalized.slug,normalized.url,normalized.difficulty,normalized.solvedOn,normalized.notes,normalized.category,JSON.stringify(normalized.topics),normalized.language,normalized.questionFrontendId,normalized.isPaidOnly ? 1 : 0,normalized.createdAt,normalized.status,normalized.id],
    );
  } catch (error) {
    throw new Error(String(error).toLowerCase().includes('unique') ? 'That problem is already logged for this date.' : 'Could not update this LeetCode entry.');
  }
}

export async function deleteProblem(id: string): Promise<void> {
  if (!isTauri()) { writeLocal((state) => ({ ...state, problems: state.problems.filter((item) => item.id !== id) })); return; }
  const db = await getDatabase();
  await db.execute('DELETE FROM leetcode_entries WHERE id = ?', [id]);
}

function recomputeLocalLastStudied(modules: LearningModule[], logs: LearningLog[], moduleIds: string[]): LearningModule[] {
  const affected = new Set(moduleIds);
  return modules.map((module) => {
    if (!affected.has(module.id)) return module;
    const latest = logs
      .filter((log) => log.moduleId === module.id)
      .reduce((maximum, log) => Math.max(maximum, log.createdAt), 0);
    return { ...module, lastStudiedAt: latest || undefined };
  });
}

async function recomputeModuleLastStudied(db: Database, moduleId: string): Promise<void> {
  await db.execute(
    'UPDATE learning_modules SET last_studied_at = COALESCE((SELECT MAX(created_at) FROM learning_logs WHERE module_id = ?), 0) WHERE id = ?',
    [moduleId, moduleId],
  );
}

export async function addLearningLog(rawLog: LearningLog): Promise<void> {
  const log = normalizeLog(rawLog);
  if (!isTauri()) {
    writeLocal((state) => {
      const logs = [log, ...state.logs];
      return { ...state, logs, modules: recomputeLocalLastStudied(state.modules, logs, [log.moduleId]) };
    });
    return;
  }
  const db = await getDatabase();
  await insertLearningLog(db, log);
  await recomputeModuleLastStudied(db, log.moduleId);
}

export async function updateLearningLog(rawLog: LearningLog): Promise<void> {
  const log = normalizeLog(rawLog);
  if (!isTauri()) {
    writeLocal((state) => {
      const previous = state.logs.find((item) => item.id === log.id);
      const logs = state.logs.map((item) => item.id === log.id ? log : item);
      return {
        ...state,
        logs,
        modules: recomputeLocalLastStudied(state.modules, logs, [previous?.moduleId ?? '', log.moduleId]),
      };
    });
    return;
  }
  const db = await getDatabase();
  const previous = await db.select<{ moduleId: string }[]>(
    'SELECT module_id AS moduleId FROM learning_logs WHERE id = ?',
    [log.id],
  );
  await db.execute(
    'UPDATE learning_logs SET module_id=?,topic=?,activity_type=?,minutes=?,log_date=?,notes=?,created_at=? WHERE id=?',
    [log.moduleId,log.topic,log.activityType,log.minutes,log.logDate,log.notes,log.createdAt,log.id],
  );
  await recomputeModuleLastStudied(db, log.moduleId);
  if (previous[0]?.moduleId && previous[0].moduleId !== log.moduleId) {
    await recomputeModuleLastStudied(db, previous[0].moduleId);
  }
}

export async function deleteLearningLog(id: string): Promise<void> {
  if (!isTauri()) {
    writeLocal((state) => {
      const previous = state.logs.find((item) => item.id === id);
      const logs = state.logs.filter((item) => item.id !== id);
      return { ...state, logs, modules: recomputeLocalLastStudied(state.modules, logs, [previous?.moduleId ?? '']) };
    });
    return;
  }
  const db = await getDatabase();
  const rows = await db.select<{ moduleId: string }[]>('SELECT module_id AS moduleId FROM learning_logs WHERE id = ?', [id]);
  await db.execute('DELETE FROM learning_logs WHERE id = ?', [id]);
  if (rows[0]?.moduleId) await recomputeModuleLastStudied(db, rows[0].moduleId);
}

export async function updateModuleStatus(id: string, status: ModuleStatus): Promise<void> {
  if (!isTauri()) { writeLocal((state) => ({ ...state, modules: state.modules.map((item) => item.id === id ? { ...item, status } : item) })); return; }
  const db = await getDatabase();
  await db.execute('UPDATE learning_modules SET status = ? WHERE id = ?', [status, id]);
}

export async function updateModuleSubtopics(id: string, subtopics: RoadmapSubtopic[]): Promise<void> {
  if (!isTauri()) {
    writeLocal((state) => ({ ...state, modules: state.modules.map((item) => item.id === id ? { ...item, subtopics } : item) }));
    return;
  }
  const db = await getDatabase();
  await db.execute('UPDATE learning_modules SET subtopics_json = ? WHERE id = ?', [JSON.stringify(subtopics), id]);
}

export async function updateModuleResources(id: string, resources: string[]): Promise<void> {
  const normalized = Array.from(new Set(resources.map((resource) => resource.trim()).filter(Boolean)));
  if (!isTauri()) {
    writeLocal((state) => ({ ...state, modules: state.modules.map((item) => item.id === id ? { ...item, resources: normalized } : item) }));
    return;
  }
  const db = await getDatabase();
  await db.execute('UPDATE learning_modules SET resources_json = ? WHERE id = ?', [JSON.stringify(normalized), id]);
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  if (!isTauri()) { writeLocal((state) => ({ ...state, settings })); return; }
  const db = await getDatabase();
  // Store settings as one JSON value so the three preferences change atomically.
  await db.execute(
    'INSERT OR REPLACE INTO app_settings (key,value) VALUES (?,?)',
    ['appSettings', JSON.stringify(settings)],
  );
}

export async function exportState(): Promise<AppState> {
  return loadState();
}

export async function importState(input: unknown): Promise<void> {
  const state = validateAppState(input);
  if (!isTauri()) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return;
  }
  const db = await getDatabase();
  await applyImportAtomically(db, state);
}
