'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { SummaryMarkdown } from '../components/SummaryMarkdown';
import { OnboardingTour } from '../components/OnboardingTour';
import { MessageCard } from '../components/MessageCard';
import { Sidebar } from '../components/Sidebar';
import { FeedToolbar } from '../components/FeedToolbar';
import {
  PasteChatModal,
  PrivacyModal,
  ShortcutsModal,
} from '../components/modals/DashboardModals';
import {
  API_URL,
  MAX_UPLOAD_BYTES,
  SESSION_STORAGE_KEY,
  formatFullDate,
  getOrCreateSessionId,
  readApiError,
} from '../lib/api';
import { SAMPLE_CHAT_CONTENT, SAMPLE_SOURCE_NAME } from '../lib/sample-chat';
import {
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

const THEME_STORAGE_KEY = 'sumiss_theme';
const TOUR_STORAGE_KEY = 'sumiss_tour_seen';
const LEFT_WIDTH_KEY = 'sumiss_left_width';
const RIGHT_WIDTH_KEY = 'sumiss_right_width';

const DEFAULT_LEFT_WIDTH = 290;
const DEFAULT_RIGHT_WIDTH = 460;
const PAGE_SIZE = 50;

type MobileTab = 'sources' | 'inbox' | 'summary';

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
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

function toLocalIsoDate(value: string | Date): string | null {
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getDateSearchTokens(value: string): string {
  const d = new Date(value);
  if (isNaN(d.getTime())) return value.toLowerCase();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = String(d.getFullYear());
  return [
    value,
    toLocalIsoDate(d) || '',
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
  const [mobileTab, setMobileTab] = useState<MobileTab>('inbox');
  const [isTourOpen, setIsTourOpen] = useState(false);
  const [isPrivacyOpen, setIsPrivacyOpen] = useState(false);
  const [isPasteOpen, setIsPasteOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isSummaryPreviewOpen, setIsSummaryPreviewOpen] = useState(false);

  const [leftWidth, setLeftWidth] = useState(DEFAULT_LEFT_WIDTH);
  const [rightWidth, setRightWidth] = useState(DEFAULT_RIGHT_WIDTH);
  const [activeResize, setActiveResize] = useState<'left' | 'right' | null>(null);
  const [serverOffline, setServerOffline] = useState(false);
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null);

  const [activeFilter, setActiveFilter] = useState<SmartFilter>('Inbox');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('All');
  const [dateFilter, setDateFilter] = useState<DateFilter>('Any');
  const [selectedDate, setSelectedDate] = useState('');
  const [sortOrder, setSortOrder] = useState<SortOrder>('score');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [focusedIndex, setFocusedIndex] = useState(-1);

  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set());
  const [checkedSummaryIds, setCheckedSummaryIds] = useState<Set<string>>(() => new Set());
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);

  const [sessionId, setSessionId] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [summary, setSummary] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isGeneratingSummary, setIsGeneratingSummary] = useState(true);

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
    () => customKeywordsInput.split(',').map((k) => k.trim()).filter(Boolean),
    [customKeywordsInput],
  );
  const sources = useMemo(
    () => Array.from(new Set(messages.map((m) => m.sourceName).filter(Boolean))) as string[],
    [messages],
  );

  const dismissUndo = useCallback(() => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = null;
    setUndoToast(null);
  }, []);

  const showUndo = useCallback((message: string, onUndo: () => void) => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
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

  const resetPagination = useCallback(() => {
    setVisibleCount(PAGE_SIZE);
    setFocusedIndex(-1);
  }, []);

  const loadChecklistFor = useCallback((activeSessionId: string, content: string | null) => {
    if (!content) {
      setCheckedSummaryIds(new Set());
      return;
    }
    const key = hashSummaryKey(activeSessionId, content);
    try {
      const parsed = JSON.parse(window.localStorage.getItem(key) || '[]');
      setCheckedSummaryIds(new Set(Array.isArray(parsed) ? parsed : []));
    } catch {
      setCheckedSummaryIds(new Set());
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const id = getOrCreateSessionId();
    Promise.resolve().then(() => {
      if (cancelled) return;
      sessionIdRef.current = id;
      setSessionId(id);

      try {
        const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
        const initial: ThemeMode = saved === 'light' ? 'light' : 'dark';
        setTheme(initial);
        document.documentElement.dataset.theme = initial;

        const lw = Number(window.localStorage.getItem(LEFT_WIDTH_KEY));
        if (Number.isFinite(lw) && lw > 0) setLeftWidth(clamp(lw, 220, 440));
        const rw = Number(window.localStorage.getItem(RIGHT_WIDTH_KEY));
        if (Number.isFinite(rw) && rw > 0) setRightWidth(clamp(rw, 300, 680));
        if (!window.localStorage.getItem(TOUR_STORAGE_KEY)) setIsTourOpen(true);

        const rawDismissed = window.localStorage.getItem(`sumiss_dismissed_${id || 'local'}`);
        if (rawDismissed) {
          const parsed = JSON.parse(rawDismissed);
          if (Array.isArray(parsed)) setDismissedIds(new Set(parsed));
        }
      } catch {
        document.documentElement.dataset.theme = 'dark';
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!activeResize) return;
    const onMove = (e: PointerEvent) => {
      if (activeResize === 'left') {
        const next = clamp(e.clientX, 220, 440);
        setLeftWidth(next);
        try { window.localStorage.setItem(LEFT_WIDTH_KEY, String(next)); } catch {}
      } else {
        const next = clamp(window.innerWidth - e.clientX, 300, 680);
        setRightWidth(next);
        try { window.localStorage.setItem(RIGHT_WIDTH_KEY, String(next)); } catch {}
      }
    };
    const onUp = () => setActiveResize(null);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [activeResize]);

  const applyTheme = useCallback((next: ThemeMode) => {
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try { window.localStorage.setItem(THEME_STORAGE_KEY, next); } catch {}
  }, []);

  const apiFetch = useCallback(async (path: string, init: RequestInit = {}) => {
    if (!sessionIdRef.current) sessionIdRef.current = getOrCreateSessionId();
    const headers = new Headers(init.headers);
    if (sessionIdRef.current) headers.set('x-session-id', sessionIdRef.current);
    const res = await fetch(`${API_URL}${path}`, { ...init, headers, credentials: 'include' });
    const returned = res.headers.get('x-session-id');
    if (returned && /^[a-zA-Z0-9_-]{16,128}$/.test(returned)) {
      if (returned !== sessionIdRef.current) {
        sessionIdRef.current = returned;
        setSessionId(returned);
      }
      try { window.localStorage.setItem(SESSION_STORAGE_KEY, returned); } catch {}
    }
    setServerOffline(false);
    return res;
  }, []);

  const applyQuota = (data: { geminiConfigured?: boolean; quota?: QuotaState }) => {
    if (typeof data?.geminiConfigured === 'boolean') setGeminiConfigured(data.geminiConfigured);
    if (data?.quota) setQuota(data.quota);
  };

  const fetchInitialData = useCallback(async () => {
    const id = getOrCreateSessionId();
    sessionIdRef.current = id;
    try {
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
        loadChecklistFor(sessionIdRef.current || id, data.summary);
        applyQuota(data);
      }
    } catch {
      setServerOffline(true);
    } finally {
      setIsGeneratingSummary(false);
    }
  }, [apiFetch, loadChecklistFor]);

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
        const params = new URLSearchParams({ engine: preferredEngine });
        if (refresh) params.set('refresh', 'true');
        const res = await apiFetch(`/summary?${params.toString()}`);
        if (!res.ok) {
          setErrorBanner(await readApiError(res, 'Failed to load summary.'));
          return;
        }
        const data = await res.json();
        setSummary(data.summary);
        loadChecklistFor(sessionIdRef.current, data.summary);
        applyQuota(data);
      } catch {
        setServerOffline(true);
      } finally {
        setIsGeneratingSummary(false);
      }
    },
    [apiFetch, engine, loadChecklistFor],
  );

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void fetchInitialData();
    });
    return () => {
      cancelled = true;
    };
  }, [fetchInitialData]);

  // Derived from sessionId state (never reads refs during render)
  const dismissedKey = `sumiss_dismissed_${sessionId || 'local'}`;
  const checklistKey = summary ? hashSummaryKey(sessionId, summary) : null;

  const persistSet = (key: string | null, next: Set<string>) => {
    if (!key) return;
    try { window.localStorage.setItem(key, JSON.stringify(Array.from(next))); } catch {}
  };

  useEffect(() => {
    const tick = () => {
      const target = quota.resetAt ? new Date(quota.resetAt).getTime() : NaN;
      const now = Date.now();
      const diff = Number.isFinite(target)
        ? Math.max(0, target - now)
        : Math.max(0, Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 1) - now);
      setResetTimer(
        `${Math.floor(diff / 3600000)}h ${Math.floor((diff % 3600000) / 60000)}m ${Math.floor((diff % 60000) / 1000)}s`,
      );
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
    if (analyzedMessages.length === 0) return [];
    const now = new Date();
    const todayIso = toLocalIsoDate(now);
    const startOf7 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0).getTime();
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();

    return analyzedMessages
      .filter((m) => matchesSmartFilter(m, activeFilter))
      .filter((m) => priorityFilter === 'All' || getPriorityBucket(m.score) === priorityFilter)
      .filter((m) => {
        const msgIso = toLocalIsoDate(m.timestamp);
        const extIsos = (m.datesExtracted ?? []).map((d) => toLocalIsoDate(d)).filter((d): d is string => Boolean(d));
        if (selectedDate) return msgIso === selectedDate || extIsos.includes(selectedDate);
        if (dateFilter === 'Today') return msgIso === todayIso || (todayIso ? extIsos.includes(todayIso) : false);
        if (dateFilter === 'Last 7d') {
          const ts = new Date(m.timestamp).getTime();
          return (ts >= startOf7 && ts <= endOfToday) ||
            (m.datesExtracted ?? []).some((d) => { const dt = new Date(d).getTime(); return dt >= startOf7 && dt <= endOfToday; });
        }
        if (dateFilter === 'Deadlines') return extIsos.length > 0;
        return true;
      })
      .filter((m) => {
        if (!normalizedQuery) return true;
        return (
          m.rawText.toLowerCase().includes(normalizedQuery) ||
          Boolean(m.sender?.toLowerCase().includes(normalizedQuery)) ||
          Boolean(m.sourceName?.toLowerCase().includes(normalizedQuery)) ||
          m.tags.some((t) => t.toLowerCase().includes(normalizedQuery)) ||
          getDateSearchTokens(m.timestamp).includes(normalizedQuery) ||
          Boolean(m.datesExtracted?.some((d) => getDateSearchTokens(d).includes(normalizedQuery)))
        );
      })
      .sort((a, b) => {
        if (sortOrder === 'score') {
          return b.score !== a.score
            ? b.score - a.score
            : new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
        }
        return sortOrder === 'newest'
          ? new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
          : new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
      });
  }, [analyzedMessages, activeFilter, priorityFilter, dateFilter, selectedDate, normalizedQuery, sortOrder]);

  const displayedMessages = useMemo(
    () => filteredMessages.slice(0, visibleCount),
    [filteredMessages, visibleCount],
  );

  const counts = useMemo<Record<SmartFilter, number>>(
    () => ({
      Inbox: analyzedMessages.length,
      Urgent: analyzedMessages.filter((m) => m.tags.includes('Urgent')).length,
      Decisions: analyzedMessages.filter((m) => m.tags.includes('Decision')).length,
      Tasks: analyzedMessages.filter((m) => m.tags.includes('Task')).length,
      Mentions: analyzedMessages.filter((m) => m.tags.includes('Mention')).length,
      Meetings: analyzedMessages.filter((m) => m.tags.includes('Scheduling')).length,
      Questions: analyzedMessages.filter((m) => m.tags.includes('Question') || m.tags.includes('CustomKeyword')).length,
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTourOpen || isPrivacyOpen || isPasteOpen || isShortcutsOpen || isSummaryPreviewOpen) return;
      const target = e.target as HTMLElement | null;
      const isTyping = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT';
      if (e.key === 'Escape') {
        if (isTyping) target.blur();
        else if (expandedIds.size > 0) setExpandedIds(new Set());
        return;
      }
      if (isTyping) return;
      const lower = e.key.toLowerCase();
      if (e.key === '/') { e.preventDefault(); searchInputRef.current?.focus(); }
      else if (e.key === '?') { e.preventDefault(); setIsShortcutsOpen(true); }
      else if (lower === 'u' && undoToast) { e.preventDefault(); const fn = undoToast.onUndo; dismissUndo(); fn(); }
      else if (lower === 't') {
        e.preventDefault();
        const prev = theme;
        const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        showUndo(`Warm ${next === 'dark' ? 'Dark' : 'Light'} mode`, () => applyTheme(prev));
      } else if (lower === 'd' && focusedIndex >= 0 && displayedMessages[focusedIndex]) {
        e.preventDefault();
        handleDismissMessage(displayedMessages[focusedIndex]);
      } else if ((lower === 'j' || lower === 'k' || e.key === 'ArrowDown' || e.key === 'ArrowUp') && displayedMessages.length > 0) {
        e.preventDefault();
        const goDown = lower === 'j' || e.key === 'ArrowDown';
        setFocusedIndex((prev) => {
          const next = goDown ? Math.min(displayedMessages.length - 1, prev + 1) : Math.max(0, prev <= 0 ? 0 : prev - 1);
          const id = displayedMessages[next]?.id;
          if (id) {
            setExpandedIds(new Set([id]));
            document.querySelector(`[data-message-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
          return next;
        });
      } else if (/^[1-7]$/.test(e.key)) {
        const view = SMART_FILTERS[Number(e.key) - 1];
        if (view && view !== activeFilter) {
          const prev = activeFilter;
          setActiveFilter(view);
          resetPagination();
          showUndo(`View: ${view}`, () => setActiveFilter(prev));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [displayedMessages, focusedIndex, expandedIds, isTourOpen, isPrivacyOpen, isPasteOpen, isShortcutsOpen, isSummaryPreviewOpen, undoToast, dismissUndo, theme, applyTheme, showUndo, activeFilter, handleDismissMessage, resetPagination]);

  const handleAnalyzeSource = async (sourceName: string, targetEngine: 'lexical' | 'gemini' = engine) => {
    setErrorBanner(null);
    setIsBusy(true);
    setStatusMessage(`Analyzing ${sourceName} with ${targetEngine === 'gemini' ? 'Gemini AI' : 'Lexical (Local)'}…`);
    try {
      const res = await apiFetch('/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceName, engine: targetEngine, username, customKeywords }),
      });
      if (!res.ok) {
        setErrorBanner(await readApiError(res, 'Analysis failed.'));
        return;
      }
      const data = await res.json();
      applyQuota(data);
      setSourceEngines((prev) => ({ ...prev, [sourceName]: targetEngine }));
      setMobileTab('inbox');
      await fetchMessages();
      await fetchSummary(true, targetEngine);
    } catch {
      setErrorBanner('Analysis failed. Please try again.');
    } finally {
      setIsBusy(false);
      setStatusMessage('');
    }
  };

  const handleImportResult = (data: { truncated?: boolean; count?: number; totalParsed?: number; sourceName?: string }) => {
    if (data?.truncated) {
      setNoticeBanner(
        `Large export capped to the most recent ${data.count?.toLocaleString()} of ${data.totalParsed?.toLocaleString()} messages for performance.`,
      );
    } else {
      setNoticeBanner(null);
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
      const data = await res.json();
      handleImportResult(data);
      await fetchMessages();
    } catch {
      setErrorBanner('Upload failed. Ensure the backend is running.');
    } finally {
      setIsBusy(false);
      setStatusMessage('');
      e.target.value = '';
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
        body: JSON.stringify({ sourceName: name.endsWith('.txt') ? name : `${name}.txt`, content: pasteText }),
      });
      if (!res.ok) {
        setErrorBanner(await readApiError(res, 'Failed to import pasted text.'));
        return;
      }
      const data = await res.json();
      handleImportResult(data);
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

  const handleLoadSample = async () => {
    setErrorBanner(null);
    setIsBusy(true);
    setStatusMessage('Loading sample group chat…');
    try {
      const res = await apiFetch('/paste', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceName: SAMPLE_SOURCE_NAME, content: SAMPLE_CHAT_CONTENT }),
      });
      if (!res.ok) {
        setErrorBanner(await readApiError(res, 'Could not load sample chat.'));
        return;
      }
      setNoticeBanner(null);
      await handleAnalyzeSource(SAMPLE_SOURCE_NAME, engine);
    } catch {
      setErrorBanner('Could not load sample chat. Ensure the backend is running.');
      setIsBusy(false);
      setStatusMessage('');
    }
  };

  const removeSource = async (sourceName: string) => {
    if (!confirm(`Remove all messages from ${sourceName}?`)) return;
    setErrorBanner(null);
    try {
      const res = await apiFetch(`/sources/${encodeURIComponent(sourceName)}`, { method: 'DELETE' });
      if (!res.ok) { setErrorBanner(await readApiError(res, 'Failed to remove source.')); return; }
      await fetchMessages();
      await fetchSummary(true, engine);
    } catch {
      setErrorBanner('Failed to remove source.');
    }
  };

  const handleDeleteAllData = async () => {
    try {
      setIsBusy(true);
      setStatusMessage('Deleting your session data…');
      const res = await apiFetch('/session', { method: 'DELETE' });
      if (!res.ok) { setErrorBanner(await readApiError(res, 'Could not delete session data.')); return; }
      setMessages([]);
      setSummary(null);
      setExpandedIds(new Set());
      setDismissedIds(new Set());
      setCheckedSummaryIds(new Set());
      setSourceEngines({});
      setNoticeBanner(null);
      setIsPrivacyOpen(false);
      window.localStorage.removeItem(dismissedKey);
      if (checklistKey) window.localStorage.removeItem(checklistKey);
      showUndo('All session data deleted', () => {});
    } catch {
      setErrorBanner('Could not delete session data.');
    } finally {
      setIsBusy(false);
      setStatusMessage('');
    }
  };

  const hasActiveFilters =
    activeFilter !== 'Inbox' || priorityFilter !== 'All' || dateFilter !== 'Any' || Boolean(selectedDate) || Boolean(normalizedQuery);

  const sidebarProps = {
    theme,
    onToggleTheme: () => {
      const prev = theme;
      const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      showUndo(`Warm ${next === 'dark' ? 'Dark' : 'Light'} mode`, () => applyTheme(prev));
    },
    onOpenShortcuts: () => setIsShortcutsOpen(true),
    onOpenTour: () => setIsTourOpen(true),
    onOpenPrivacy: () => setIsPrivacyOpen(true),
    onUploadClick: () => { setErrorBanner(null); fileInputRef.current?.click(); },
    onOpenPaste: () => { setErrorBanner(null); setIsPasteOpen(true); },
    onLoadSample: handleLoadSample,
    isBusy,
    username,
    setUsername,
    onClearUsername: () => { const p = username; setUsername(''); showUndo(`Cleared username "${p.slice(0, 20)}"`, () => setUsername(p)); },
    customKeywordsInput,
    setCustomKeywordsInput,
    onClearKeywords: () => { const p = customKeywordsInput; setCustomKeywordsInput(''); showUndo('Cleared custom keywords', () => setCustomKeywordsInput(p)); },
    engine,
    setEngine,
    geminiConfigured,
    quota,
    resetTimer,
    activeFilter,
    onSelectFilter: (filter: SmartFilter) => {
      if (filter === activeFilter) { setMobileTab('inbox'); return; }
      const prev = activeFilter;
      setActiveFilter(filter);
      resetPagination();
      setMobileTab('inbox');
      showUndo(`View: ${filter}`, () => { setActiveFilter(prev); resetPagination(); });
    },
    counts,
    sources,
    messages,
    sourceEngines,
    onAnalyzeSource: (src: string) => handleAnalyzeSource(src),
    onRemoveSource: removeSource,
  };

  return (
    <div className="flex flex-col lg:flex-row h-screen w-full overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)] font-sans">
      <input type="file" ref={fileInputRef} className="hidden" accept=".txt,.zip" onChange={handleFileChange} />

      {isTourOpen && (
        <OnboardingTour
          isOpen
          onClose={() => {
            setIsTourOpen(false);
            try { window.localStorage.setItem(TOUR_STORAGE_KEY, '1'); } catch {}
          }}
        />
      )}
      <PasteChatModal isOpen={isPasteOpen} onClose={() => setIsPasteOpen(false)} pasteName={pasteName} setPasteName={setPasteName} pasteText={pasteText} setPasteText={setPasteText} isBusy={isBusy} onSubmit={handlePasteSubmit} />
      <PrivacyModal isOpen={isPrivacyOpen} onClose={() => setIsPrivacyOpen(false)} onDeleteAll={handleDeleteAllData} />
      <ShortcutsModal isOpen={isShortcutsOpen} onClose={() => setIsShortcutsOpen(false)} />

      {/* Mobile / tablet tab bar (< 1024px) */}
      <nav className="lg:hidden flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-2 py-1.5 flex-shrink-0">
        {(['sources', 'inbox', 'summary'] as MobileTab[]).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setMobileTab(tab)}
            className={`flex-1 py-1.5 rounded-lg text-xs font-bold capitalize transition-colors ${
              mobileTab === tab
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent-border)]'
                : 'text-[var(--text-muted)]'
            }`}
          >
            {tab === 'inbox' ? `Inbox (${filteredMessages.length})` : tab}
          </button>
        ))}
      </nav>

      {isBusy && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-strong)] p-8 rounded-2xl shadow-2xl max-w-sm text-center">
            <div className="w-11 h-11 border-4 border-[var(--accent)] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
            <h3 className="text-base font-bold mb-1.5">Working…</h3>
            <p className="text-xs text-[var(--text-muted)]">{statusMessage}</p>
          </div>
        </div>
      )}

      {/* Desktop Left Sidebar */}
      <div className="hidden lg:flex h-full min-h-0 flex-shrink-0">
        <Sidebar {...sidebarProps} width={leftWidth} />
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize left sidebar"
          title="Drag to resize · Double-click to reset"
          onPointerDown={(e) => { e.preventDefault(); setActiveResize('left'); }}
          onDoubleClick={() => { setLeftWidth(DEFAULT_LEFT_WIDTH); try { window.localStorage.setItem(LEFT_WIDTH_KEY, String(DEFAULT_LEFT_WIDTH)); } catch {} }}
          className={`w-1 flex-shrink-0 cursor-col-resize border-r border-[var(--border-subtle)] transition-colors ${activeResize === 'left' ? 'bg-[var(--accent)]' : 'hover:bg-[var(--accent-border)]'}`}
        />
      </div>

      {/* Mobile Left Sidebar */}
      {mobileTab === 'sources' && (
        <div className="lg:hidden flex-1 min-h-0">
          <Sidebar {...sidebarProps} className="w-full" />
        </div>
      )}

      {/* Center Feed */}
      <main className={`${mobileTab === 'inbox' ? 'flex' : 'hidden'} lg:flex flex-1 h-full min-h-0 flex-col min-w-0`}>
        <FeedToolbar
          activeFilter={activeFilter}
          filteredCount={filteredMessages.length}
          dismissedCount={dismissedIds.size}
          onRestoreDismissed={() => {
            const prev = new Set(dismissedIds);
            setDismissedIds(new Set());
            persistSet(dismissedKey, new Set());
            showUndo(`Restored ${prev.size} dismissed`, () => { setDismissedIds(prev); persistSet(dismissedKey, prev); });
          }}
          hasActiveFilters={hasActiveFilters}
          onResetFilters={() => {
            const prev = { activeFilter, priorityFilter, dateFilter, selectedDate, searchQuery, sortOrder };
            setActiveFilter('Inbox'); setPriorityFilter('All'); setDateFilter('Any'); setSelectedDate(''); setSearchQuery(''); setSortOrder('score'); resetPagination();
            showUndo('Reset all filters', () => {
              setActiveFilter(prev.activeFilter); setPriorityFilter(prev.priorityFilter); setDateFilter(prev.dateFilter);
              setSelectedDate(prev.selectedDate); setSearchQuery(prev.searchQuery); setSortOrder(prev.sortOrder); resetPagination();
            });
          }}
          sortOrder={sortOrder}
          onChangeSort={(next) => { const prev = sortOrder; setSortOrder(next); resetPagination(); showUndo(`Sort: ${next}`, () => { setSortOrder(prev); resetPagination(); }); }}
          searchInputRef={searchInputRef}
          searchQuery={searchQuery}
          onChangeSearch={(next) => { setSearchQuery(next); resetPagination(); }}
          onClearSearch={() => { const p = searchQuery; setSearchQuery(''); resetPagination(); showUndo(`Cleared search "${p.slice(0, 20)}"`, () => { setSearchQuery(p); resetPagination(); }); }}
          priorityFilter={priorityFilter}
          priorityCounts={priorityCounts}
          onChangePriority={(next) => { if (next === priorityFilter) return; const prev = priorityFilter; setPriorityFilter(next); resetPagination(); showUndo(`Priority: ${next}`, () => { setPriorityFilter(prev); resetPagination(); }); }}
          dateFilter={dateFilter}
          onChangeDatePreset={(preset) => {
            if (!selectedDate && dateFilter === preset) return;
            const prevP = dateFilter; const prevD = selectedDate;
            setSelectedDate(''); setDateFilter(preset); resetPagination();
            showUndo(`Date filter: ${preset}`, () => { setDateFilter(prevP); setSelectedDate(prevD); resetPagination(); });
          }}
          selectedDate={selectedDate}
          onChangeSelectedDate={(next) => {
            const prevD = selectedDate; const prevP = dateFilter;
            setSelectedDate(next); if (next) setDateFilter('Any'); resetPagination();
            showUndo(next ? `Filtered date: ${next}` : 'Cleared date filter', () => { setSelectedDate(prevD); setDateFilter(prevP); resetPagination(); });
          }}
          onClearSelectedDate={() => { const p = selectedDate; setSelectedDate(''); resetPagination(); showUndo(`Cleared date ${p}`, () => { setSelectedDate(p); resetPagination(); }); }}
        />

        {serverOffline && (
          <div className="mx-4 sm:mx-6 mt-3 px-4 py-2 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-text)] text-xs flex justify-between items-center">
            <span>Backend unreachable — it may still be starting up.</span>
            <button type="button" onClick={fetchInitialData} className="font-bold underline ml-3">Retry</button>
          </div>
        )}
        {noticeBanner && (
          <div className="mx-4 sm:mx-6 mt-3 px-4 py-2 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-text)] text-xs flex justify-between items-center">
            <span>{noticeBanner}</span>
            <button type="button" onClick={() => setNoticeBanner(null)} className="font-bold underline ml-3">Dismiss</button>
          </div>
        )}
        {errorBanner && (
          <div className="mx-4 sm:mx-6 mt-3 px-4 py-2 rounded-lg bg-[var(--danger-soft)] border border-[var(--danger-border)] text-[var(--danger-text)] text-xs flex justify-between items-center">
            <span>{errorBanner}</span>
            <button type="button" onClick={() => setErrorBanner(null)} className="font-bold underline ml-3">Dismiss</button>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto sumiss-scroll px-4 sm:px-6 py-4 space-y-2" data-tour="feed">
          {displayedMessages.length === 0 ? (
            <div className="text-center text-[var(--text-muted)] mt-14 space-y-3">
              {sources.length === 0 ? (
                <>
                  <p className="text-sm text-[var(--text-secondary)] font-semibold">
                    Try a realistic demo chat or upload your own export.
                  </p>
                  <p className="text-xs max-w-xs mx-auto">
                    Your files stay isolated to this browser session and auto-delete after 24 hours.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2 pt-1">
                    <button type="button" onClick={handleLoadSample} className="px-4 py-2 rounded-lg text-xs font-bold bg-[var(--success-soft)] text-[var(--success-text)] border border-[var(--success-border)]">
                      Try Sample Chat
                    </button>
                    <button type="button" onClick={() => fileInputRef.current?.click()} className="px-4 py-2 rounded-lg text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white">
                      Upload .txt / .zip
                    </button>
                    <button type="button" onClick={() => setIsPasteOpen(true)} className="px-4 py-2 rounded-lg text-xs font-bold bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                      Paste Text
                    </button>
                  </div>
                </>
              ) : (
                <p className="text-sm">No messages match your current filters.</p>
              )}
            </div>
          ) : (
            <>
              {displayedMessages.map((msg, idx) => (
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
              ))}
              {filteredMessages.length > visibleCount && (
                <div className="pt-2 pb-4 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                    className="px-4 py-2 rounded-lg text-xs font-bold bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] transition-colors"
                  >
                    Load {Math.min(PAGE_SIZE, filteredMessages.length - visibleCount)} more ({filteredMessages.length - visibleCount} remaining)
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {/* Desktop Right Summary Sidebar */}
      <div className="hidden lg:flex h-full min-h-0 flex-shrink-0">
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize summary panel"
          title="Drag to resize · Double-click to reset"
          onPointerDown={(e) => { e.preventDefault(); setActiveResize('right'); }}
          onDoubleClick={() => { setRightWidth(DEFAULT_RIGHT_WIDTH); try { window.localStorage.setItem(RIGHT_WIDTH_KEY, String(DEFAULT_RIGHT_WIDTH)); } catch {} }}
          className={`w-1 flex-shrink-0 cursor-col-resize border-l border-[var(--border-subtle)] transition-colors ${activeResize === 'right' ? 'bg-[var(--accent)]' : 'hover:bg-[var(--accent-border)]'}`}
        />
        <aside
          style={{ width: rightWidth }}
          className="h-full min-h-0 overflow-y-auto overflow-x-hidden sumiss-scroll flex flex-col p-4 pb-8 bg-[var(--bg-sidebar)] flex-shrink-0"
        >
          <SummaryPanel
            isGeneratingSummary={isGeneratingSummary}
            analyzedCount={analyzedMessages.length}
            summary={summary}
            checkedSummaryIds={checkedSummaryIds}
            customKeywords={customKeywords}
            username={username}
            onRefresh={() => fetchSummary(true, engine)}
            onToggleItem={(itemId, label, checked) => {
              const prev = new Set(checkedSummaryIds);
              const next = new Set(checkedSummaryIds);
              if (checked) next.delete(itemId); else next.add(itemId);
              setCheckedSummaryIds(next); persistSet(checklistKey, next);
              showUndo(checked ? `Restored "${label}"` : `Completed "${label}"`, () => { setCheckedSummaryIds(prev); persistSet(checklistKey, prev); });
            }}
            onRestoreAll={() => {
              const prev = new Set(checkedSummaryIds);
              setCheckedSummaryIds(new Set()); persistSet(checklistKey, new Set());
              showUndo(`Restored ${prev.size} completed items`, () => { setCheckedSummaryIds(prev); persistSet(checklistKey, prev); });
            }}
            onPreviewOpenChange={setIsSummaryPreviewOpen}
          />
        </aside>
      </div>

      {/* Mobile Summary Tab */}
      {mobileTab === 'summary' && (
        <aside className="lg:hidden flex-1 min-h-0 overflow-y-auto overflow-x-hidden sumiss-scroll p-4 pb-8 bg-[var(--bg-sidebar)]">
          <SummaryPanel
            isGeneratingSummary={isGeneratingSummary}
            analyzedCount={analyzedMessages.length}
            summary={summary}
            checkedSummaryIds={checkedSummaryIds}
            customKeywords={customKeywords}
            username={username}
            onRefresh={() => fetchSummary(true, engine)}
            onToggleItem={(itemId, label, checked) => {
              const prev = new Set(checkedSummaryIds);
              const next = new Set(checkedSummaryIds);
              if (checked) next.delete(itemId); else next.add(itemId);
              setCheckedSummaryIds(next); persistSet(checklistKey, next);
              showUndo(checked ? `Restored "${label}"` : `Completed "${label}"`, () => { setCheckedSummaryIds(prev); persistSet(checklistKey, prev); });
            }}
            onRestoreAll={() => {
              const prev = new Set(checkedSummaryIds);
              setCheckedSummaryIds(new Set()); persistSet(checklistKey, new Set());
              showUndo(`Restored ${prev.size} completed items`, () => { setCheckedSummaryIds(prev); persistSet(checklistKey, prev); });
            }}
            onPreviewOpenChange={setIsSummaryPreviewOpen}
          />
        </aside>
      )}

      {/* Non-stackable 5-second Undo toast */}
      {undoToast && (
        <div
          key={undoToast.id}
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-xl shadow-2xl overflow-hidden min-w-[260px] max-w-md"
        >
          <div className="flex items-center justify-between gap-4 px-4 py-2.5">
            <span className="text-xs font-medium text-[var(--text-primary)] truncate">{undoToast.message}</span>
            <div className="flex items-center gap-2 flex-shrink-0">
              <button
                type="button"
                onClick={() => { const fn = undoToast.onUndo; dismissUndo(); fn(); }}
                className="text-xs font-bold text-[var(--accent-text)] px-2.5 py-1 rounded-md bg-[var(--accent-soft)] border border-[var(--accent-border)] flex items-center gap-1.5"
              >
                <span>Undo</span>
                <kbd className="text-[9px] font-mono opacity-80 px-1 rounded bg-black/15">U</kbd>
              </button>
              <button type="button" onClick={dismissUndo} aria-label="Dismiss" className="text-[var(--text-muted)] hover:text-[var(--text-primary)] text-sm leading-none px-1">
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

function SummaryPanel({
  isGeneratingSummary,
  analyzedCount,
  summary,
  checkedSummaryIds,
  customKeywords,
  username,
  onRefresh,
  onToggleItem,
  onRestoreAll,
  onPreviewOpenChange,
}: {
  isGeneratingSummary: boolean;
  analyzedCount: number;
  summary: string | null;
  checkedSummaryIds: Set<string>;
  customKeywords: string[];
  username: string;
  onRefresh: () => void;
  onToggleItem: (itemId: string, label: string, checked: boolean) => void;
  onRestoreAll: () => void;
  onPreviewOpenChange: (open: boolean) => void;
}) {
  return (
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
          onClick={onRefresh}
          disabled={isGeneratingSummary || analyzedCount === 0}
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
          onToggleItem={onToggleItem}
          onRestoreAll={onRestoreAll}
          onPreviewOpenChange={onPreviewOpenChange}
        />
      ) : (
        <p className="text-[var(--text-muted)] italic text-xs">
          Upload and analyze a chat export (or click Try Sample Chat) to generate your checklist summary.
        </p>
      )}
    </div>
  );
}
