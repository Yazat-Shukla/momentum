export type Difficulty = 'Easy' | 'Medium' | 'Hard';
export type ModuleStatus = 'not_started' | 'in_progress' | 'completed';
export type ActivityType = 'Learned' | 'Practiced' | 'Built' | 'Reviewed';
export type ProblemCategory = 'DSA' | 'Database / SQL' | 'Shell' | 'Other';

export interface LeetCodeTopic {
  name: string;
  slug: string;
}

export interface LeetCodeProblemMetadata {
  questionFrontendId: string;
  title: string;
  titleSlug: string;
  difficulty: Difficulty;
  topicTags: LeetCodeTopic[];
  isPaidOnly: boolean;
}

export interface LeetCodeEntry {
  id: string;
  title: string;
  slug: string;
  url: string;
  difficulty: Difficulty;
  solvedOn: string;
  notes: string;
  category: ProblemCategory;
  topics: string[];
  language: string;
  questionFrontendId: string | null;
  isPaidOnly: boolean;
}

export interface LearningModule {
  id: string;
  title: string;
  category: string;
  description: string;
  status: ModuleStatus;
  position: number;
}

export interface LearningLog {
  id: string;
  moduleId: string;
  topic: string;
  activityType: ActivityType;
  minutes: number;
  logDate: string;
  notes: string;
}

export interface AppSettings {
  leetcodeProfile: string;
  dailyTarget: number;
  trackingStart: string;
}

export interface AppState {
  problems: LeetCodeEntry[];
  modules: LearningModule[];
  logs: LearningLog[];
  settings: AppSettings;
}
