'use client';

import React from 'react';
import {
  SMART_FILTERS,
  type Message,
  type QuotaState,
  type SmartFilter,
  type ThemeMode,
} from '../lib/types';
import { ClearableInput } from './ui/primitives';

export function Sidebar({
  width,
  className = '',
  theme,
  onToggleTheme,
  onOpenShortcuts,
  onOpenTour,
  onOpenPrivacy,
  onUploadClick,
  onOpenPaste,
  onLoadSample,
  isBusy,
  username,
  setUsername,
  onClearUsername,
  customKeywordsInput,
  setCustomKeywordsInput,
  onClearKeywords,
  engine,
  setEngine,
  geminiConfigured,
  quota,
  resetTimer,
  activeFilter,
  onSelectFilter,
  counts,
  sources,
  messages,
  sourceEngines,
  onAnalyzeSource,
  onRemoveSource,
}: {
  width?: number;
  className?: string;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenShortcuts: () => void;
  onOpenTour: () => void;
  onOpenPrivacy: () => void;
  onUploadClick: () => void;
  onOpenPaste: () => void;
  onLoadSample: () => void;
  isBusy: boolean;
  username: string;
  setUsername: (v: string) => void;
  onClearUsername: () => void;
  customKeywordsInput: string;
  setCustomKeywordsInput: (v: string) => void;
  onClearKeywords: () => void;
  engine: 'lexical' | 'gemini';
  setEngine: (v: 'lexical' | 'gemini') => void;
  geminiConfigured: boolean;
  quota: QuotaState;
  resetTimer: string;
  activeFilter: SmartFilter;
  onSelectFilter: (filter: SmartFilter) => void;
  counts: Record<SmartFilter, number>;
  sources: string[];
  messages: Message[];
  sourceEngines: Record<string, string>;
  onAnalyzeSource: (src: string) => void;
  onRemoveSource: (src: string) => void;
}) {
  const quotaPct = quota.limit > 0 ? Math.min(100, (quota.remaining / quota.limit) * 100) : 0;

  return (
    <aside
      style={width ? { width } : undefined}
      className={`h-full min-h-0 overflow-y-auto sumiss-scroll bg-[var(--bg-sidebar)] flex flex-col gap-4 p-4 pb-8 flex-shrink-0 ${className}`}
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
            onClick={onOpenShortcuts}
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
            className="px-1.5 py-1 rounded-md text-[10px] font-mono font-bold border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            ?
          </button>
          <button
            type="button"
            onClick={onOpenTour}
            className="px-2 py-1 rounded-md text-[11px] font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            Guide
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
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

      {/* Upload / Demo / Paste */}
      <div className="shrink-0 space-y-2" data-tour="upload">
        <button
          type="button"
          onClick={onUploadClick}
          disabled={isBusy}
          className="w-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white py-2.5 rounded-lg font-bold text-sm shadow-sm transition-colors disabled:opacity-50"
        >
          + Upload .txt / .zip
        </button>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onLoadSample}
            disabled={isBusy}
            className="py-2 px-2 rounded-lg text-[11px] font-bold bg-[var(--success-soft)] text-[var(--success-text)] border border-[var(--success-border)] hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            Try Sample Chat
          </button>
          <button
            type="button"
            onClick={onOpenPaste}
            disabled={isBusy}
            className="py-2 px-2 rounded-lg text-[11px] font-bold bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors disabled:opacity-50"
          >
            Paste Text
          </button>
        </div>
        <button
          type="button"
          onClick={onOpenPrivacy}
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
          onClear={onClearUsername}
          placeholder="e.g. Alex"
          clearLabel="Clear username"
        />
        <ClearableInput
          id="sumiss-keywords"
          label="Custom Keywords"
          value={customKeywordsInput}
          onChange={setCustomKeywordsInput}
          onClear={onClearKeywords}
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
                onClick={() => onSelectFilter(filter)}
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
                      onClick={() => onRemoveSource(src)}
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
                      onClick={() => onAnalyzeSource(src)}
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
  );
}
