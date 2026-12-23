'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { SummaryMarkdown } from '../components/SummaryMarkdown';
import { OnboardingTour } from '../components/OnboardingTour';
import { MessageCard } from '../components/MessageCard';
import { ClearableInput, Modal } from '../components/ui/primitives';
import {
  API_URL,
  MAX_UPLOAD_BYTES,
  SESSION_STORAGE_KEY,
  formatFullDate,
  getOrCreateSessionId,
  readApiError,
} from '../lib/api';
import {
  DATE_FILTERS,
  PRIORITY_FILTERS,
  SMART_FILTERS,
  type DateFilter,
  type Message,
  type PriorityFilter,
  type QuotaState,
  type SmartFilter,
  type SortOrder,
  type ThemeMode,
  type UndoToastState,
} from '../lib/types';

function toLocalIsoDate(value: string | Date): string | null {
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getDateSearchTokens(value: string): string {
  const d = new Date(value);
  if (isNaN(d.getTime())) return value.toLowerCase();
  const localIso = toLocalIsoDate(d) || '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = String(d.getFullYear());
  return [
    value,
    localIso,
    formatFullDate(value),
    `${dd}/${mm}/${yyyy}`,
    `${mm}/${dd}/${yyyy}`,
    `${dd}/${mm}`,
    `${mm}/${dd}`,
    `${d.getDate()}/${d.getMonth() + 1}`,
    `${d.getMonth() + 1}/${d.getDate()}`,
  ]
    .join(' ')
    .toLowerCase();
}

const THEME_STORAGE_KEY = 'sumiss_theme';
const TOUR_STORAGE_KEY = 'sumiss_tour_seen';
const LEFT_WIDTH_KEY = 'sumiss_left_width';
const RIGHT_WIDTH_KEY = 'sumiss_right_width';

const DEFAULT_LEFT_WIDTH = 290;
const MIN_LEFT_WIDTH = 220;
const MAX_LEFT_WIDTH = 440;

const DEFAULT_RIGHT_WIDTH = 460;
const MIN_RIGHT_WIDTH = 300;
const MAX_RIGHT_WIDTH = 680;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function hashSummaryKey(sessionId: string, content: string): string {
  let hash = 5381;
  for (let i = 0; i < content.length; i++) {
    hash = ((hash << 5) + hash + content.charCodeAt(i)) | 0;
  }
  return `sumiss_checklist_${sessionId || 'local'}_${(hash >>> 0).toString(36)}`;
}

function getPriorityBucket(score: number): Exclude<PriorityFilter, 'All'> {
  if (score >= 50) return 'High';
  if (score >= 30) return 'Medium';
  return 'Low';
}

function matchesSmartFilter(msg: Message, filter: SmartFilter): boolean {
  if (filter === 'Inbox') return true;
  if (filter === 'Urgent') return msg.tags.includes('Urgent');
  if (filter === 'Decisions') return msg.tags.includes('Decision');
  if (filter === 'Tasks') return msg.tags.includes('Task');
  if (filter === 'Mentions') return msg.tags.includes('Mention');
  if (filter === 'Meetings') return msg.tags.includes('Scheduling');
  if (filter === 'Questions')
    return msg.tags.includes('Question') || msg.tags.includes('CustomKeyword');
  return true;
}

export default function Dashboard() {
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [isTourOpen, setIsTourOpen] = useState(false);
  const [isPrivacyOpen, setIsPrivacyOpen] = useState(false);
  const [isPasteOpen, setIsPasteOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isSummaryPreviewOpen, setIsSummaryPreviewOpen] = useState(false);
  const [leftWidth, setLeftWidth] = useState(DEFAULT_LEFT_WIDTH);
  const [rightWidth, setRightWidth] = useState(DEFAULT_RIGHT_WIDTH);
  const [activeResize, setActiveResize] = useState<'left' | 'right' | null>(null);
  const [serverOffline, setServerOffline] = useState(false);

  const [activeFilter, setActiveFilter] = useState<SmartFilter>('Inbox');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('All');
  const [dateFilter, setDateFilter] = useState<DateFilter>('Any');
  const [selectedDate, setSelectedDate] = useState('');
  const [sortOrder, setSortOrder] = useState<SortOrder>('score');
  const [searchQuery, setSearchQuery] = useState('');
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set());
  const [checkedSummaryIds, setCheckedSummaryIds] = useState<Set<string>>(() => new Set());
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);

  const [messages, setMessages] = useState<Message[]>([]);
  const [summary, setSummary] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isGeneratingSummary, setIsGeneratingSummary] = useState(false);

  const [engine, setEngine] = useState<'lexical' | 'gemini'>('lexical');
  const [username, setUsername] = useState('you');
  const [customKeywordsInput, setCustomKeywordsInput] = useState('');
  const [geminiConfigured, setGeminiConfigured] = useState(true);
  const [quota, setQuota] = useState<QuotaState>({
    used: 0,
    limit: 10,
    remaining: 10,
    resetAt: '',
  });
  const [sourceEngines, setSourceEngines] = useState<Record<string, string>>({});
  const [resetTimer, setResetTimer] = useState('');
  const [pasteName, setPasteName] = useState('Chat_Export.txt');
  const [pasteText, setPasteText] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const sessionIdRef = useRef<string>('');
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoSeqRef = useRef(0);

  const customKeywords = useMemo(
    () =>
      customKeywordsInput
        .split(',')
        .map((kw) => kw.trim())
        .filter(Boolean),
    [customKeywordsInput],
  );

  const sources = useMemo(
    () => Array.from(new Set(messages.map((m) => m.sourceName).filter(Boolean))) as string[],
    [messages],
  );

  const dismissUndo = useCallback(() => {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoToast(null);
  }, []);

  const showUndo = useCallback((message: string, onUndo: () => void) => {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    const id = ++undoSeqRef.current;
    setUndoToast({ id, message, onUndo });
    undoTimerRef.current = setTimeout(() => {
      setUndoToast((cur) => (cur?.id === id ? null : cur));
      undoTimerRef.current = null;
    }, 5000);
  }, []);

  useEffect(() => () => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
  }, []);

  // Theme, sidebar widths & first-visit interactive walkthrough
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      const initial: ThemeMode = saved === 'light' ? 'light' : 'dark';
      setTheme(initial);
      document.documentElement.dataset.theme = initial;

      const savedLeft = Number(window.localStorage.getItem(LEFT_WIDTH_KEY));
      if (Number.isFinite(savedLeft) && savedLeft > 0) {
        setLeftWidth(clamp(savedLeft, MIN_LEFT_WIDTH, MAX_LEFT_WIDTH));
      }
      const savedRight = Number(window.localStorage.getItem(RIGHT_WIDTH_KEY));
      if (Number.isFinite(savedRight) && savedRight > 0) {
        setRightWidth(clamp(savedRight, MIN_RIGHT_WIDTH, MAX_RIGHT_WIDTH));
      }

      if (!window.localStorage.getItem(TOUR_STORAGE_KEY)) setIsTourOpen(true);
    } catch {
      document.documentElement.dataset.theme = 'dark';
    }
  }, []);

  // Drag-resize handlers for left and right sidebars
  useEffect(() => {
    if (!activeResize) return;
    const onPointerMove = (e: PointerEvent) => {
      if (activeResize === 'left') {
        const next = clamp(e.clientX, MIN_LEFT_WIDTH, MAX_LEFT_WIDTH);
        setLeftWidth(next);
        try {
          window.localStorage.setItem(LEFT_WIDTH_KEY, String(next));
        } catch {
          // ignore
        }
      } else {
        const next = clamp(window.innerWidth - e.clientX, MIN_RIGHT_WIDTH, MAX_RIGHT_WIDTH);
        setRightWidth(next);
        try {
          window.localStorage.setItem(RIGHT_WIDTH_KEY, String(next));
        } catch {
          // ignore
        }
      }
    };
    const onPointerUp = () => setActiveResize(null);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [activeResize]);

  const applyTheme = useCallback((next: ThemeMode) => {
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const apiFetch = useCallback(async (path: string, init: RequestInit = {}) => {
    if (!sessionIdRef.current) sessionIdRef.current = getOrCreateSessionId();
    const headers = new Headers(init.headers);
    if (sessionIdRef.current) headers.set('x-session-id', sessionIdRef.current);

    const res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers,
      credentials: 'include',
    });

    const returned = res.headers.get('x-session-id');
    if (returned && /^[a-zA-Z0-9_-]{16,128}$/.test(returned)) {
      sessionIdRef.current = returned;
      try {
        window.localStorage.setItem(SESSION_STORAGE_KEY, returned);
      } catch {
        // ignore
      }
    }
    setServerOffline(false);
    return res;
  }, []);

  const applyQuota = (data: { geminiConfigured?: boolean; quota?: QuotaState }) => {
    if (typeof data?.geminiConfigured === 'boolean') setGeminiConfigured(data.geminiConfigured);
    if (data?.quota) setQuota(data.quota);
  };

  const fetchInitialData = useCallback(async () => {
    sessionIdRef.current = getOrCreateSessionId();
    try {
      setIsGeneratingSummary(true);
      const [quotaRes, msgRes, sumRes] = await Promise.all([
        apiFetch('/quota'),
        apiFetch('/messages'),
        apiFetch('/summary?engine=lexical'),
      ]);
      if (quotaRes.ok) applyQuota(await quotaRes.json());
      if (msgRes.ok) setMessages(await msgRes.json());
      if (sumRes.ok) {
        const data = await sumRes.json();
        setSummary(data.summary);
        applyQuota(data);
      }
    } catch {
      setServerOffline(true);
    } finally {
      setIsGeneratingSummary(false);
    }
  }, [apiFetch]);

  const fetchMessages = useCallback(async () => {
    try {
      const res = await apiFetch('/messages');
      if (res.ok) setMessages(await res.json());
    } catch {
      setServerOffline(true);
    }
  }, [apiFetch]);

  const fetchSummary = useCallback(
    async (refresh = false, preferredEngine: 'lexical' | 'gemini' = engine) => {
      try {
        setIsGeneratingSummary(true);
        const params = new URLSearchParams();
        if (refresh) params.set('refresh', 'true');
        params.set('engine', preferredEngine);
        const res = await apiFetch(`/summary?${params.toString()}`);
        if (!res.ok) {
          setErrorBanner(await readApiError(res, 'Failed to load summary.'));
          return;
        }
        const data = await res.json();
        setSummary(data.summary);
        applyQuota(data);
      } catch {
        setServerOffline(true);
      } finally {
        setIsGeneratingSummary(false);
      }
    },
    [apiFetch, engine],
  );

  useEffect(() => {
    fetchInitialData();
  }, [fetchInitialData]);

  // Load persisted dismissed IDs
  const dismissedKey = `sumiss_dismissed_${sessionIdRef.current || 'local'}`;
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(dismissedKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setDismissedIds(new Set(parsed));
      }
    } catch {
      // ignore
    }
  }, [dismissedKey]);

  // Checklist persistence
  const checklistKey = summary ? hashSummaryKey(sessionIdRef.current, summary) : null;
  useEffect(() => {
    if (!checklistKey) {
      setCheckedSummaryIds(new Set());
      return;
    }
    try {
      const raw = window.localStorage.getItem(checklistKey);
      const parsed = raw ? JSON.parse(raw) : [];
      setCheckedSummaryIds(new Set(Array.isArray(parsed) ? parsed : []));
    } catch {
      setCheckedSummaryIds(new Set());
    }
  }, [checklistKey]);

  const persistSet = (key: string | null, next: Set<string>) => {
    if (!key) return;
    try {
      window.localStorage.setItem(key, JSON.stringify(Array.from(next)));
    } catch {
      // ignore
    }
  };

  // Daily quota countdown
  useEffect(() => {
    const tick = () => {
      const target = quota.resetAt ? new Date(quota.resetAt).getTime() : NaN;
      const now = Date.now();
      const diff = Number.isFinite(target)
        ? Math.max(0, target - now)
        : Math.max(0, Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 1) - now);
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      setResetTimer(`${h}h ${m}m ${s}s`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [quota.resetAt]);

  const analyzedMessages = useMemo(
    () => messages.filter((m) => m.score !== -999 && m.score > 0 && !dismissedIds.has(m.id)),
    [messages, dismissedIds],
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredMessages = useMemo(() => {
    const now = new Date();
    const todayIso = toLocalIsoDate(now);
    const startOf7DaysAgo = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - 6,
      0,
      0,
      0,
      0,
    ).getTime();
    const endOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      23,
      59,
      59,
      999,
    ).getTime();

    return analyzedMessages
      .filter((msg) => matchesSmartFilter(msg, activeFilter))
      .filter((msg) => priorityFilter === 'All' || getPriorityBucket(msg.score) === priorityFilter)
      .filter((msg) => {
        const msgIso = toLocalIsoDate(msg.timestamp);
        const extractedIsos = (msg.datesExtracted ?? [])
          .map((d) => toLocalIsoDate(d))
          .filter((d): d is string => Boolean(d));

        if (selectedDate) {
          return msgIso === selectedDate || extractedIsos.includes(selectedDate);
        }
        if (dateFilter === 'Today') {
          return msgIso === todayIso || (todayIso ? extractedIsos.includes(todayIso) : false);
        }
        if (dateFilter === 'Last 7d') {
          const ts = new Date(msg.timestamp).getTime();
          const sentInWindow = Number.isFinite(ts) && ts >= startOf7DaysAgo && ts <= endOfToday;
          const deadlineInWindow = (msg.datesExtracted ?? []).some((d) => {
            const dt = new Date(d).getTime();
            return Number.isFinite(dt) && dt >= startOf7DaysAgo && dt <= endOfToday;
          });
          return sentInWindow || deadlineInWindow;
        }
        if (dateFilter === 'Deadlines') {
          return extractedIsos.length > 0;
        }
        return true;
      })
      .filter((msg) => {
        if (!normalizedQuery) return true;
        if (msg.rawText.toLowerCase().includes(normalizedQuery)) return true;
        if (msg.sender?.toLowerCase().includes(normalizedQuery)) return true;
        if (msg.sourceName?.toLowerCase().includes(normalizedQuery)) return true;
        if (msg.tags.some((t) => t.toLowerCase().includes(normalizedQuery))) return true;
        if (getDateSearchTokens(msg.timestamp).includes(normalizedQuery)) return true;
        return Boolean(
          msg.datesExtracted?.some((d) => getDateSearchTokens(d).includes(normalizedQuery)),
        );
      })
      .sort((a, b) => {
        if (sortOrder === 'score') {
          if (b.score !== a.score) return b.score - a.score;
          return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
        }
        return sortOrder === 'newest'
          ? new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
          : new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
      });
  }, [analyzedMessages, activeFilter, priorityFilter, dateFilter, selectedDate, normalizedQuery, sortOrder]);

  const handleDismissMessage = useCallback(
    (msg: Message) => {
      const prevSet = new Set(dismissedIds);
      const nextSet = new Set(dismissedIds);
      nextSet.add(msg.id);
      setDismissedIds(nextSet);
      persistSet(dismissedKey, nextSet);
      showUndo(`Dismissed message from ${msg.sender}`, () => {
        setDismissedIds(prevSet);
        persistSet(dismissedKey, prevSet);
      });
    },
    [dismissedIds, dismissedKey, showUndo],
  );

  // Keyboard shortcuts: / search, j/k or ↑/↓ navigate, Enter expand, d dismiss, u undo, 1-7 views, t theme, ? help
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTourOpen || isPrivacyOpen || isPasteOpen || isShortcutsOpen || isSummaryPreviewOpen) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if (e.key === 'Escape') {
        if (isTyping) {
          target.blur();
        } else if (expandedIds.size > 0) {
          setExpandedIds(new Set());
        }
        return;
      }

      if (isTyping) return;

      const lower = e.key.toLowerCase();

      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === '?') {
        e.preventDefault();
        setIsShortcutsOpen(true);
      } else if (lower === 'u' && undoToast) {
        e.preventDefault();
        const fn = undoToast.onUndo;
        dismissUndo();
        fn();
      } else if (lower === 't') {
        e.preventDefault();
        const prev = theme;
        const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        showUndo(`Warm ${next === 'dark' ? 'Dark' : 'Light'} mode`, () => applyTheme(prev));
      } else if (lower === 'd' && focusedIndex >= 0 && filteredMessages[focusedIndex]) {
        e.preventDefault();
        handleDismissMessage(filteredMessages[focusedIndex]);
      } else if (
        (e.key === 'Enter' || e.key === ' ') &&
        focusedIndex >= 0 &&
        filteredMessages[focusedIndex] &&
        !(target?.getAttribute('role') === 'button' || target?.tagName === 'BUTTON')
      ) {
        e.preventDefault();
        const id = filteredMessages[focusedIndex].id;
        setExpandedIds((prev) => {
          const next = new Set(prev);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        });
      } else if (
        (lower === 'j' || lower === 'k' || e.key === 'ArrowDown' || e.key === 'ArrowUp') &&
        filteredMessages.length > 0
      ) {
        e.preventDefault();
        const goDown = lower === 'j' || e.key === 'ArrowDown';
        setFocusedIndex((prev) => {
          const next = goDown
            ? Math.min(filteredMessages.length - 1, prev + 1)
            : Math.max(0, prev <= 0 ? 0 : prev - 1);
          const id = filteredMessages[next]?.id;
          if (id) {
            setExpandedIds(new Set([id]));
            document
              .querySelector(`[data-message-id="${id}"]`)
              ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
          return next;
        });
      } else if (/^[1-7]$/.test(e.key)) {
        const view = SMART_FILTERS[Number(e.key) - 1];
        if (view && view !== activeFilter) {
          const prev = activeFilter;
          setActiveFilter(view);
          setFocusedIndex(-1);
          showUndo(`View: ${view}`, () => setActiveFilter(prev));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    filteredMessages,
    focusedIndex,
    expandedIds,
    isTourOpen,
    isPrivacyOpen,
    isPasteOpen,
    isShortcutsOpen,
    isSummaryPreviewOpen,
    undoToast,
    dismissUndo,
    theme,
    applyTheme,
    showUndo,
    activeFilter,
    handleDismissMessage,
  ]);

  const counts = useMemo<Record<SmartFilter, number>>(
    () => ({
      Inbox: analyzedMessages.length,
      Urgent: analyzedMessages.filter((m) => m.tags.includes('Urgent')).length,
      Decisions: analyzedMessages.filter((m) => m.tags.includes('Decision')).length,
      Tasks: analyzedMessages.filter((m) => m.tags.includes('Task')).length,
      Mentions: analyzedMessages.filter((m) => m.tags.includes('Mention')).length,
      Meetings: analyzedMessages.filter((m) => m.tags.includes('Scheduling')).length,
      Questions: analyzedMessages.filter(
        (m) => m.tags.includes('Question') || m.tags.includes('CustomKeyword'),
      ).length,
    }),
    [analyzedMessages],
  );

  const priorityCounts = useMemo<Record<PriorityFilter, number>>(() => {
    const inView = analyzedMessages.filter((m) => matchesSmartFilter(m, activeFilter));
    return {
      All: inView.length,
      High: inView.filter((m) => getPriorityBucket(m.score) === 'High').length,
      Medium: inView.filter((m) => getPriorityBucket(m.score) === 'Medium').length,
      Low: inView.filter((m) => getPriorityBucket(m.score) === 'Low').length,
    };
  }, [analyzedMessages, activeFilter]);

  const handleToggleChecklistItem = (
    itemId: string,
    itemLabel: string,
    currentlyChecked: boolean,
  ) => {
    const prevSet = new Set(checkedSummaryIds);
    const nextSet = new Set(checkedSummaryIds);
    if (currentlyChecked) nextSet.delete(itemId);
    else nextSet.add(itemId);
    setCheckedSummaryIds(nextSet);
    persistSet(checklistKey, nextSet);
    showUndo(
      currentlyChecked ? `Restored "${itemLabel}"` : `Completed "${itemLabel}"`,
      () => {
        setCheckedSummaryIds(prevSet);
        persistSet(checklistKey, prevSet);
      },
    );
  };

  const handleRestoreAllChecklist = () => {
    if (checkedSummaryIds.size === 0) return;
    const prevSet = new Set(checkedSummaryIds);
    const empty = new Set<string>();
    setCheckedSummaryIds(empty);
    persistSet(checklistKey, empty);
    showUndo(`Restored ${prevSet.size} completed items`, () => {
      setCheckedSummaryIds(prevSet);
      persistSet(checklistKey, prevSet);
    });
  };

  const handleRestoreDismissed = () => {
    const prevSet = new Set(dismissedIds);
    const empty = new Set<string>();
    setDismissedIds(empty);
    persistSet(dismissedKey, empty);
    showUndo(`Restored ${prevSet.size} dismissed message${prevSet.size === 1 ? '' : 's'}`, () => {
      setDismissedIds(prevSet);
      persistSet(dismissedKey, prevSet);
    });
  };

  const handleDeleteAllData = async () => {
    try {
      setIsBusy(true);
      setStatusMessage('Deleting your session data…');
      const res = await apiFetch('/session', { method: 'DELETE' });
      if (!res.ok) {
        setErrorBanner(await readApiError(res, 'Could not delete session data.'));
        return;
      }
      setMessages([]);
      setSummary(null);
      setExpandedIds(new Set());
      setDismissedIds(new Set());
      setCheckedSummaryIds(new Set());
      setSourceEngines({});
      setIsPrivacyOpen(false);
      window.localStorage.removeItem(dismissedKey);
      if (checklistKey) window.localStorage.removeItem(checklistKey);
      showUndo('All session data deleted', () => {});
    } catch {
      setErrorBanner('Could not delete session data. Check that the backend is running.');
    } finally {
      setIsBusy(false);
      setStatusMessage('');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorBanner(null);
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.txt') && !lower.endsWith('.zip')) {
      setErrorBanner('Please upload a .txt or .zip chat export.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setErrorBanner('File exceeds the 2 MB upload limit.');
      e.target.value = '';
      return;
    }
    setIsBusy(true);
    setStatusMessage(`Uploading ${file.name}…`);
    const formData = new FormData();
    formData.append('file', file);
    try {
      const res = await apiFetch('/upload', { method: 'POST', body: formData });
      if (!res.ok) {
        setErrorBanner(await readApiError(res, 'Upload failed.'));
        return;
      }
      await fetchMessages();
    } catch {
      setErrorBanner('Upload failed. Ensure the backend is running.');
    } finally {
      setIsBusy(false);
      setStatusMessage('');
      e.target.value = '';
    }
  };

  const handleAnalyzeSource = async (
    sourceName: string,
    targetEngine: 'lexical' | 'gemini' = engine,
  ) => {
    setErrorBanner(null);
    setIsBusy(true);
    setStatusMessage(
      `Analyzing ${sourceName} with ${targetEngine === 'gemini' ? 'Gemini AI' : 'Lexical (Local)'}…`,
    );
    try {
      const res = await apiFetch('/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceName,
          engine: targetEngine,
          username,
          customKeywords,
        }),
      });
      if (!res.ok) {
        setErrorBanner(await readApiError(res, 'Analysis failed.'));
        return;
      }
      const data = await res.json();
      applyQuota(data);
      setSourceEngines((prev) => ({ ...prev, [sourceName]: targetEngine }));
      await fetchMessages();
      await fetchSummary(true, targetEngine);
    } catch {
      setErrorBanner('Analysis failed. Please try again.');
    } finally {
      setIsBusy(false);
      setStatusMessage('');
    }
  };

  const handlePasteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteText.trim()) {
      setErrorBanner('Please paste some chat text first.');
      return;
    }
    setErrorBanner(null);
    setIsBusy(true);
    const name = pasteName.trim() || 'Chat_Export.txt';
    setStatusMessage(`Importing ${name}…`);
    try {
      const res = await apiFetch('/paste', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceName: name.endsWith('.txt') ? name : `${name}.txt`,
          content: pasteText,
        }),
      });
      if (!res.ok) {
        setErrorBanner(await readApiError(res, 'Failed to import pasted text.'));
        return;
      }
      const data = await res.json();
      setIsPasteOpen(false);
      setPasteText('');
      await fetchMessages();
      if (data?.sourceName) await handleAnalyzeSource(data.sourceName, engine);
    } catch {
      setErrorBanner('Failed to import pasted text.');
      setIsBusy(false);
      setStatusMessage('');
    }
  };

  const removeSource = async (sourceName: string) => {
    if (!confirm(`Remove all messages from ${sourceName}?`)) return;
    setErrorBanner(null);
    try {
      const res = await apiFetch(`/sources/${encodeURIComponent(sourceName)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        setErrorBanner(await readApiError(res, 'Failed to remove source.'));
        return;
      }
      await fetchMessages();
      await fetchSummary(true, engine);
    } catch {
      setErrorBanner('Failed to remove source.');
    }
  };

  const hasActiveFilters =
    activeFilter !== 'Inbox' ||
    priorityFilter !== 'All' ||
    dateFilter !== 'Any' ||
    selectedDate.length > 0 ||
    normalizedQuery.length > 0;
  const quotaPct = quota.limit > 0 ? Math.min(100, (quota.remaining / quota.limit) * 100) : 0;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)] font-sans">
      <OnboardingTour
        isOpen={isTourOpen}
        onClose={() => {
          setIsTourOpen(false);
          try {
            window.localStorage.setItem(TOUR_STORAGE_KEY, '1');
          } catch {
            // ignore
          }
        }}
      />

      {/* PASTE MODAL */}
      <Modal
        isOpen={isPasteOpen}
        onClose={() => setIsPasteOpen(false)}
        title="Paste Chat Text"
        maxWidth="max-w-xl"
      >
        <form onSubmit={handlePasteSubmit} className="space-y-4">
          <ClearableInput
            id="paste-name"
            label="Source Name"
            value={pasteName}
            onChange={setPasteName}
            onClear={() => setPasteName('')}
            placeholder="Team_Chat.txt"
            clearLabel="Clear source name"
          />
          <div>
            <label
              htmlFor="paste-text"
              className="block text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)] mb-1.5"
            >
              Exported Messages (max 2 MB)
            </label>
            <textarea
              id="paste-text"
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={9}
              className="w-full bg-[var(--bg-input)] border border-[var(--border-subtle)] rounded-lg px-3 py-2 text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)] sumiss-scroll"
              placeholder="Paste your exported chat lines here…"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsPasteOpen(false)}
              className="px-4 py-2 text-xs font-semibold rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isBusy}
              className="px-4 py-2 text-xs font-bold rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white disabled:opacity-50"
            >
              Import &amp; Analyze
            </button>
          </div>
        </form>
      </Modal>

      {/* PRIVACY & TRUST MODAL */}
      <Modal
        isOpen={isPrivacyOpen}
        onClose={() => setIsPrivacyOpen(false)}
        title="How Your Chats Stay Private"
        maxWidth="max-w-md"
      >
        <div className="space-y-4 text-xs text-[var(--text-secondary)] leading-relaxed">
          <ul className="space-y-2">
            <li className="p-2.5 rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)]">
              <strong className="text-[var(--text-primary)]">Isolated session:</strong> Your browser gets a random session ID. No other visitor can view or delete your uploads.
            </li>
            <li className="p-2.5 rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)]">
              <strong className="text-[var(--text-primary)]">24-hour auto-cleanup:</strong> Uploaded messages and cached summaries are automatically purged after 24 hours.
            </li>
            <li className="p-2.5 rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)]">
              <strong className="text-[var(--text-primary)]">Local-first option:</strong> Lexical mode analyzes everything on the server without sending chat text to any third-party AI.
            </li>
          </ul>
          <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
            <span className="text-[11px] text-[var(--text-muted)]">Need a clean slate?</span>
            <button
              type="button"
              onClick={handleDeleteAllData}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[var(--danger-soft)] text-[var(--danger-text)] border border-[var(--danger-border)] hover:opacity-85 transition-opacity"
            >
              Delete all my data
            </button>
          </div>
        </div>
      </Modal>

      {/* KEYBOARD SHORTCUTS MODAL */}
      <Modal
        isOpen={isShortcutsOpen}
        onClose={() => setIsShortcutsOpen(false)}
        title="Keyboard Shortcuts"
        maxWidth="max-w-md"
      >
        <div className="space-y-2 text-xs">
          {[
            ['/', 'Focus search bar'],
            ['j / ↓', 'Next message (and expand)'],
            ['k / ↑', 'Previous message (and expand)'],
            ['d', 'Dismiss focused message'],
            ['u', 'Undo during 5s toast window'],
            ['1 – 7', 'Jump to Smart View'],
            ['t', 'Toggle Warm Dark / Light mode'],
            ['c', 'Mark done / undo inside summary preview'],
            ['Esc', 'Close modal, blur search, or collapse'],
            ['?', 'Open this shortcuts sheet'],
          ].map(([key, label]) => (
            <div
              key={key}
              className="flex items-center justify-between gap-4 py-1.5 border-b border-[var(--border-subtle)] last:border-b-0"
            >
              <span className="text-[var(--text-secondary)]">{label}</span>
              <kbd className="px-2 py-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] font-mono text-[10px] font-bold text-[var(--accent-text)] flex-shrink-0">
                {key}
              </kbd>
            </div>
          ))}
        </div>
      </Modal>

      {/* LOADING OVERLAY */}
      {isBusy && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-strong)] p-8 rounded-2xl shadow-2xl max-w-sm text-center">
            <div className="w-11 h-11 border-4 border-[var(--accent)] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
            <h3 className="text-base font-bold mb-1.5">Working…</h3>
            <p className="text-xs text-[var(--text-muted)]">{statusMessage}</p>
          </div>
        </div>
      )}

      {/* LEFT SIDEBAR (resizable) */}
      <aside
        style={{ width: leftWidth }}
        className="h-full min-h-0 overflow-y-auto sumiss-scroll bg-[var(--bg-sidebar)] flex flex-col gap-4 p-4 pb-8 flex-shrink-0"
      >
        <div className="shrink-0 flex items-center justify-between gap-2" data-tour="theme">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-[var(--accent)] text-white flex items-center justify-center font-extrabold text-sm flex-shrink-0">
              S
            </div>
            <h2 className="text-lg font-bold tracking-tight truncate">Sumiss</h2>
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            <button
              type="button"
              onClick={() => setIsShortcutsOpen(true)}
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
              className="px-1.5 py-1 rounded-md text-[10px] font-mono font-bold border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              ?
            </button>
            <button
              type="button"
              onClick={() => setIsTourOpen(true)}
              className="px-2 py-1 rounded-md text-[11px] font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Guide
            </button>
            <button
              type="button"
              onClick={() => {
                const prev = theme;
                const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
                applyTheme(next);
                showUndo(`Warm ${next === 'dark' ? 'Dark' : 'Light'} mode`, () =>
                  applyTheme(prev),
                );
              }}
              aria-label={`Switch to Warm ${theme === 'dark' ? 'Light' : 'Dark'} mode`}
              className="p-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {theme === 'dark' ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                </svg>
              ) : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </button>
          </div>
        </div>

        {/* Upload / Paste */}
        <div className="shrink-0 space-y-2" data-tour="upload">
          <input
            type="file"
            ref={fileInputRef}
            className="hidden"
            accept=".txt,.zip"
            onChange={handleFileChange}
          />
          <button
            type="button"
            onClick={() => {
              setErrorBanner(null);
              fileInputRef.current?.click();
            }}
            disabled={isBusy}
            className="w-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white py-2.5 rounded-lg font-bold text-sm shadow-sm transition-colors disabled:opacity-50"
          >
            + Upload .txt / .zip
          </button>
          <button
            type="button"
            onClick={() => {
              setErrorBanner(null);
              setIsPasteOpen(true);
            }}
            disabled={isBusy}
            className="w-full py-2 rounded-lg text-xs font-bold bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors disabled:opacity-50"
          >
            Paste Chat Text
          </button>
          <button
            type="button"
            onClick={() => setIsPrivacyOpen(true)}
            className="w-full text-left text-[10px] text-[var(--text-muted)] hover:text-[var(--accent-text)] flex items-center gap-1.5 px-0.5 transition-colors"
          >
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-[var(--success-text)]" />
            Private session · How your data stays safe
          </button>
        </div>

        {/* Username & Keywords */}
        <div
          className="shrink-0 bg-[var(--bg-surface)] rounded-xl p-3.5 border border-[var(--border-subtle)] space-y-3"
          data-tour="keywords"
        >
          <ClearableInput
            id="sumiss-username"
            label="Your Username"
            value={username}
            onChange={setUsername}
            onClear={() => {
              const prev = username;
              setUsername('');
              showUndo(`Cleared username "${prev.slice(0, 20)}"`, () => setUsername(prev));
            }}
            placeholder="e.g. Alex"
            clearLabel="Clear username"
          />
          <ClearableInput
            id="sumiss-keywords"
            label="Custom Keywords"
            value={customKeywordsInput}
            onChange={setCustomKeywordsInput}
            onClear={() => {
              const prev = customKeywordsInput;
              setCustomKeywordsInput('');
              showUndo('Cleared custom keywords', () => setCustomKeywordsInput(prev));
            }}
            placeholder="e.g. exam, hackathon"
            hint="Comma-separated words to highlight."
            clearLabel="Clear custom keywords"
          />
        </div>

        {/* Engine */}
        <div className="shrink-0 bg-[var(--bg-surface)] rounded-xl p-3.5 border border-[var(--border-subtle)]">
          <h3 className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest mb-2">
            Analysis Engine
          </h3>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setEngine('lexical')}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-md border transition-colors ${
                engine === 'lexical'
                  ? 'bg-[var(--success-soft)] text-[var(--success-text)] border-[var(--success-border)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Lexical
            </button>
            <button
              type="button"
              onClick={() => setEngine('gemini')}
              disabled={!geminiConfigured}
              title={!geminiConfigured ? 'GEMINI_API_KEY is not configured' : undefined}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-md border transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                engine === 'gemini'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border-[var(--accent-border)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Gemini AI
            </button>
          </div>
          {!geminiConfigured && (
            <p className="mt-2 text-[10px] text-[var(--accent-text)] leading-snug">
              Set <code className="font-mono">GEMINI_API_KEY</code> in <code className="font-mono">backend/.env</code> to enable Gemini AI.
            </p>
          )}
          {engine === 'gemini' && (
            <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)]">
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-[var(--text-muted)]">Daily Quota</span>
                <span className="font-bold text-[var(--accent-text)]">
                  {quota.remaining}/{quota.limit}
                </span>
              </div>
              <div className="w-full bg-[var(--bg-surface-muted)] rounded-full h-1.5 overflow-hidden">
                <div
                  className="h-1.5 rounded-full bg-[var(--accent)] transition-all duration-500"
                  style={{ width: `${quotaPct}%` }}
                />
              </div>
              <p className="text-[9px] text-[var(--text-muted)] mt-1 text-right">
                Resets in <span className="font-mono font-bold">{resetTimer}</span>
              </p>
            </div>
          )}
        </div>

        {/* Smart Views */}
        <div className="shrink-0" data-tour="filters">
          <h3 className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest mb-2">
            Smart Views
          </h3>
          <ul className="space-y-1">
            {SMART_FILTERS.map((filter) => {
              const isActive = activeFilter === filter;
              return (
                <li
                  key={filter}
                  onClick={() => {
                    if (filter === activeFilter) return;
                    const prev = activeFilter;
                    setActiveFilter(filter);
                    setFocusedIndex(-1);
                    showUndo(`View: ${filter}`, () => setActiveFilter(prev));
                  }}
                  className={`px-3 py-1.5 rounded-lg cursor-pointer text-xs font-semibold transition-colors flex justify-between items-center border ${
                    isActive
                      ? 'bg-[var(--accent-soft)] text-[var(--text-primary)] border-[var(--accent-border)]'
                      : 'border-transparent hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]'
                  }`}
                >
                  <span>{filter}</span>
                  <span className={`font-mono ${isActive ? 'text-[var(--accent-text)] font-bold' : 'text-[var(--text-muted)]'}`}>
                    {counts[filter]}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Chat Sources */}
        <div className="shrink-0">
          <h3 className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest mb-2">
            Chat Sources
          </h3>
          {sources.length === 0 ? (
            <div className="text-center text-[var(--text-muted)] text-[11px] py-4 border border-dashed border-[var(--border-strong)] rounded-lg bg-[var(--bg-surface)]">
              No files uploaded yet.
            </div>
          ) : (
            <ul className="space-y-2">
              {sources.map((src) => {
                const hasUnanalyzed = messages.some(
                  (m) => m.sourceName === src && m.score === -999,
                );
                const needsAnalysis = hasUnanalyzed || sourceEngines[src] !== engine;
                return (
                  <li
                    key={src}
                    className="px-3 py-2.5 bg-[var(--bg-surface)] rounded-lg border border-[var(--border-subtle)] space-y-2"
                  >
                    <div className="flex justify-between items-center gap-2 text-xs">
                      <span className="truncate font-semibold" title={src}>{src}</span>
                      <button
                        type="button"
                        onClick={() => removeSource(src)}
                        className="text-[var(--text-muted)] hover:text-[var(--danger-text)] text-xs font-bold"
                        title="Remove source"
                      >
                        ×
                      </button>
                    </div>
                    <div className="flex justify-between items-center gap-2">
                      <span className={`text-[10px] font-semibold truncate ${needsAnalysis ? 'text-[var(--text-muted)]' : 'text-[var(--success-text)]'}`}>
                        {hasUnanalyzed
                          ? 'Ready to analyze'
                          : needsAnalysis
                            ? 'Settings changed'
                            : `Analyzed (${engine})`}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleAnalyzeSource(src)}
                        disabled={isBusy || (engine === 'gemini' && quota.remaining <= 0)}
                        className="px-2 py-0.5 text-[10px] font-bold rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white disabled:opacity-45"
                      >
                        {hasUnanalyzed ? 'Analyze' : needsAnalysis ? 'Re-analyze' : 'Re-run'}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* LEFT RESIZE HANDLE */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize left sidebar"
        title="Drag to resize · Double-click to reset"
        onPointerDown={(e) => {
          e.preventDefault();
          setActiveResize('left');
        }}
        onDoubleClick={() => {
          setLeftWidth(DEFAULT_LEFT_WIDTH);
          try {
            window.localStorage.setItem(LEFT_WIDTH_KEY, String(DEFAULT_LEFT_WIDTH));
          } catch {
            // ignore
          }
        }}
        className={`w-1 flex-shrink-0 cursor-col-resize transition-colors border-r border-[var(--border-subtle)] ${
          activeResize === 'left'
            ? 'bg-[var(--accent)]'
            : 'hover:bg-[var(--accent-border)]'
        }`}
      />

      {/* CENTER FEED */}
      <main className="flex-1 h-full min-h-0 flex flex-col min-w-0">
        <header className="border-b border-[var(--border-subtle)] px-6 py-3 flex-shrink-0 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <h1 className="text-lg font-bold tracking-tight truncate">{activeFilter}</h1>
              <span className="text-xs text-[var(--text-muted)] whitespace-nowrap">
                {filteredMessages.length} item{filteredMessages.length === 1 ? '' : 's'}
              </span>
              {dismissedIds.size > 0 && (
                <button
                  type="button"
                  onClick={handleRestoreDismissed}
                  className="text-[10px] font-semibold text-[var(--text-muted)] hover:text-[var(--accent-text)] underline whitespace-nowrap"
                >
                  Restore {dismissedIds.size} dismissed
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    const prev = { activeFilter, priorityFilter, dateFilter, selectedDate, searchQuery, sortOrder };
                    setActiveFilter('Inbox');
                    setPriorityFilter('All');
                    setDateFilter('Any');
                    setSelectedDate('');
                    setSearchQuery('');
                    setSortOrder('score');
                    showUndo('Reset all filters', () => {
                      setActiveFilter(prev.activeFilter);
                      setPriorityFilter(prev.priorityFilter);
                      setDateFilter(prev.dateFilter);
                      setSelectedDate(prev.selectedDate);
                      setSearchQuery(prev.searchQuery);
                      setSortOrder(prev.sortOrder);
                    });
                  }}
                  className="text-[11px] font-semibold text-[var(--accent-text)] px-2.5 py-1 rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)]"
                >
                  Reset
                </button>
              )}
              <select
                value={sortOrder}
                onChange={(e) => {
                  const prev = sortOrder;
                  const next = e.target.value as SortOrder;
                  setSortOrder(next);
                  showUndo(`Sort: ${next}`, () => setSortOrder(prev));
                }}
                aria-label="Sort messages"
                className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-md px-2.5 py-1 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
              >
                <option value="score">Sort: Priority</option>
                <option value="newest">Sort: Newest</option>
                <option value="oldest">Sort: Oldest</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search messages, senders, tags, dates…  (/)"
                className="w-full bg-[var(--bg-input)] border border-[var(--border-subtle)] rounded-lg pl-3 pr-7 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    const prev = searchQuery;
                    setSearchQuery('');
                    showUndo(`Cleared search "${prev.slice(0, 20)}"`, () => setSearchQuery(prev));
                  }}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] text-xs font-bold"
                >
                  ×
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 bg-[var(--bg-surface-muted)] p-0.5 rounded-lg border border-[var(--border-subtle)]">
              {PRIORITY_FILTERS.map((level) => {
                const isActive = priorityFilter === level;
                return (
                  <button
                    key={level}
                    type="button"
                    onClick={() => {
                      if (level === priorityFilter) return;
                      const prev = priorityFilter;
                      setPriorityFilter(level);
                      showUndo(`Priority: ${level}`, () => setPriorityFilter(prev));
                    }}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-strong)] shadow-xs'
                        : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {level}
                    <span className="ml-1 text-[10px] opacity-70">{priorityCounts[level]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Date filter presets + date picker */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 bg-[var(--bg-surface-muted)] p-0.5 rounded-lg border border-[var(--border-subtle)]">
              {DATE_FILTERS.map((preset) => {
                const isActive = !selectedDate && dateFilter === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      if (!selectedDate && dateFilter === preset) return;
                      const prevPreset = dateFilter;
                      const prevDate = selectedDate;
                      setSelectedDate('');
                      setDateFilter(preset);
                      showUndo(`Date filter: ${preset}`, () => {
                        setDateFilter(prevPreset);
                        setSelectedDate(prevDate);
                      });
                    }}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-strong)] shadow-xs'
                        : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  const prevDate = selectedDate;
                  const prevPreset = dateFilter;
                  const nextDate = e.target.value;
                  setSelectedDate(nextDate);
                  if (nextDate) setDateFilter('Any');
                  showUndo(
                    nextDate ? `Filtered date: ${nextDate}` : 'Cleared date filter',
                    () => {
                      setSelectedDate(prevDate);
                      setDateFilter(prevPreset);
                    },
                  );
                }}
                aria-label="Filter by date"
                className="bg-[var(--bg-input)] border border-[var(--border-subtle)] rounded-md px-2.5 py-1 text-[11px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
              />
              {selectedDate && (
                <button
                  type="button"
                  onClick={() => {
                    const prev = selectedDate;
                    setSelectedDate('');
                    showUndo(`Cleared date ${prev}`, () => setSelectedDate(prev));
                  }}
                  aria-label="Clear selected date"
                  className="text-[11px] font-bold text-[var(--text-muted)] hover:text-[var(--text-primary)] px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                >
                  ×
                </button>
              )}
              <span className="text-[10px] text-[var(--text-muted)] hidden sm:inline">
                Matches sent or deadline date
              </span>
            </div>
          </div>
        </header>

        {serverOffline && (
          <div className="mx-6 mt-3 px-4 py-2 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-text)] text-xs flex justify-between items-center">
            <span>Backend unreachable — it may still be starting up.</span>
            <button type="button" onClick={fetchInitialData} className="font-bold underline ml-3">
              Retry
            </button>
          </div>
        )}

        {errorBanner && (
          <div className="mx-6 mt-3 px-4 py-2 rounded-lg bg-[var(--danger-soft)] border border-[var(--danger-border)] text-[var(--danger-text)] text-xs flex justify-between items-center">
            <span>{errorBanner}</span>
            <button type="button" onClick={() => setErrorBanner(null)} className="font-bold underline ml-3">
              Dismiss
            </button>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto sumiss-scroll px-6 py-4 space-y-2" data-tour="feed">
          {filteredMessages.length === 0 ? (
            <div className="text-center text-[var(--text-muted)] mt-14 space-y-3">
              {sources.length === 0 ? (
                <>
                  <p className="text-sm text-[var(--text-secondary)] font-semibold">
                    Upload a chat export to get started.
                  </p>
                  <p className="text-xs max-w-xs mx-auto">
                    Your files stay isolated to this browser session and auto-delete after 24 hours.
                  </p>
                  <div className="flex justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-4 py-2 rounded-lg text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white"
                    >
                      Upload .txt / .zip
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsPasteOpen(true)}
                      className="px-4 py-2 rounded-lg text-xs font-bold bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                    >
                      Paste Text
                    </button>
                  </div>
                </>
              ) : (
                <p className="text-sm">No messages match your current filters.</p>
              )}
            </div>
          ) : (
            filteredMessages.map((msg, idx) => (
              <MessageCard
                key={msg.id}
                msg={msg}
                isExpanded={expandedIds.has(msg.id)}
                isFocused={idx === focusedIndex}
                searchQuery={searchQuery}
                username={username}
                customKeywords={customKeywords}
                onToggleExpand={() => {
                  setFocusedIndex(idx);
                  setExpandedIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(msg.id)) next.delete(msg.id);
                    else next.add(msg.id);
                    return next;
                  });
                }}
                onDismiss={() => handleDismissMessage(msg)}
              />
            ))
          )}
        </div>
      </main>

      {/* RIGHT RESIZE HANDLE */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize summary panel"
        title="Drag to resize · Double-click to reset"
        onPointerDown={(e) => {
          e.preventDefault();
          setActiveResize('right');
        }}
        onDoubleClick={() => {
          setRightWidth(DEFAULT_RIGHT_WIDTH);
          try {
            window.localStorage.setItem(RIGHT_WIDTH_KEY, String(DEFAULT_RIGHT_WIDTH));
          } catch {
            // ignore
          }
        }}
        className={`w-1 flex-shrink-0 cursor-col-resize transition-colors border-l border-[var(--border-subtle)] ${
          activeResize === 'right'
            ? 'bg-[var(--accent)]'
            : 'hover:bg-[var(--accent-border)]'
        }`}
      />

      {/* RIGHT PANE: Checklist Summary (resizable, wider default) */}
      <aside
        style={{ width: rightWidth }}
        className="h-full min-h-0 overflow-y-auto overflow-x-hidden sumiss-scroll flex flex-col p-4 pb-8 bg-[var(--bg-sidebar)] flex-shrink-0"
      >
        <div
          className="shrink-0 min-w-0 overflow-hidden bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 shadow-sm"
          data-tour="summary"
        >
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold tracking-tight flex items-center">
              <span className="w-2 h-2 rounded-full bg-[var(--accent)] mr-2" />
              Executive Summary
            </h3>
            <button
              type="button"
              onClick={() => fetchSummary(true, engine)}
              disabled={isGeneratingSummary || analyzedMessages.length === 0}
              className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent-text)] disabled:opacity-40 px-2 py-1 rounded border border-[var(--accent-border)] bg-[var(--accent-soft)]"
            >
              Refresh
            </button>
          </div>
          {isGeneratingSummary ? (
            <div className="flex items-center gap-2 text-[var(--text-muted)] text-xs py-3">
              <span className="w-2 h-2 rounded-full bg-[var(--accent)] animate-pulse" />
              <span>Generating summary…</span>
            </div>
          ) : summary ? (
            <SummaryMarkdown
              content={summary}
              checkedIds={checkedSummaryIds}
              customKeywords={customKeywords}
              username={username}
              onToggleItem={handleToggleChecklistItem}
              onRestoreAll={handleRestoreAllChecklist}
              onPreviewOpenChange={setIsSummaryPreviewOpen}
            />
          ) : (
            <p className="text-[var(--text-muted)] italic text-xs">
              Upload and analyze a chat export to generate your checklist summary.
            </p>
          )}
        </div>
      </aside>

      {/* NON-STACKABLE 5-SECOND UNDO TOAST */}
      {undoToast && (
        <div
          key={undoToast.id}
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-xl shadow-2xl overflow-hidden min-w-[260px] max-w-md"
        >
          <div className="flex items-center justify-between gap-4 px-4 py-2.5">
            <span className="text-xs font-medium text-[var(--text-primary)] truncate">
              {undoToast.message}
            </span>
            <div className="flex items-center gap-2 flex-shrink-0">
              <button
                type="button"
                onClick={() => {
                  const fn = undoToast.onUndo;
                  dismissUndo();
                  fn();
                }}
                className="text-xs font-bold text-[var(--accent-text)] px-2.5 py-1 rounded-md bg-[var(--accent-soft)] border border-[var(--accent-border)] flex items-center gap-1.5"
              >
                <span>Undo</span>
                <kbd className="text-[9px] font-mono opacity-80 px-1 rounded bg-black/15">U</kbd>
              </button>
              <button
                type="button"
                onClick={dismissUndo}
                aria-label="Dismiss"
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] text-sm leading-none px-1"
              >
                ×
              </button>
            </div>
          </div>
          <div className="h-0.5 w-full bg-[var(--bg-surface-muted)]">
            <div className="h-full w-full bg-[var(--accent)] animate-undo-progress" />
          </div>
        </div>
      )}
    </div>
  );
}
