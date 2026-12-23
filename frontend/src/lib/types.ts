export type ThemeMode = 'dark' | 'light';

export type Message = {
  id: string;
  sender: string;
  timestamp: string;
  rawText: string;
  tags: string[];
  datesExtracted?: string[];
  semanticColor: string;
  score: number;
  sourceName?: string;
};

export type QuotaState = {
  used: number;
  limit: number;
  remaining: number;
  resetAt: string;
};

export const SMART_FILTERS = [
  'Inbox',
  'Urgent',
  'Decisions',
  'Tasks',
  'Mentions',
  'Meetings',
  'Questions',
] as const;

export type SmartFilter = (typeof SMART_FILTERS)[number];

export const PRIORITY_FILTERS = ['All', 'High', 'Medium', 'Low'] as const;
export type PriorityFilter = (typeof PRIORITY_FILTERS)[number];

export const DATE_FILTERS = ['Any', 'Today', 'Last 7d', 'Deadlines'] as const;
export type DateFilter = (typeof DATE_FILTERS)[number];

export type SortOrder = 'score' | 'newest' | 'oldest';

export interface UndoToastState {
  id: number;
  message: string;
  onUndo: () => void;
}
