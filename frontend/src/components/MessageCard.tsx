'use client';

import React, { useMemo } from 'react';
import { formatFullDate, formatShortDate } from '../lib/api';
import { downloadCalendarEvent } from '../lib/ics';
import { buildSmartSnippet } from '../lib/snippet';
import type { Message } from '../lib/types';
import { PriorityBadge } from './ui/primitives';

function getToneStyles(color: string): { card: React.CSSProperties; tag: React.CSSProperties } {
  const map: Record<string, string> = {
    '#EF4444': 'urgent',
    '#F97316': 'task',
    '#F59E0B': 'decision',
    '#3B82F6': 'mention',
    '#10B981': 'meeting',
    '#8B5CF6': 'question',
  };
  const key = map[color];
  if (!key) {
    return {
      card: {
        backgroundColor: 'var(--bg-surface)',
        borderLeftColor: 'var(--border-strong)',
        borderTopColor: 'var(--border-subtle)',
        borderRightColor: 'var(--border-subtle)',
        borderBottomColor: 'var(--border-subtle)',
      },
      tag: {
        backgroundColor: 'var(--bg-surface-muted)',
        color: 'var(--text-secondary)',
      },
    };
  }
  return {
    card: {
      backgroundColor: `var(--tone-${key}-bg)`,
      borderLeftColor: `var(--tone-${key}-border)`,
      borderTopColor: 'var(--border-subtle)',
      borderRightColor: 'var(--border-subtle)',
      borderBottomColor: 'var(--border-subtle)',
    },
    tag: {
      backgroundColor: `var(--tone-${key}-tag-bg)`,
      color: `var(--tone-${key}-tag-text)`,
    },
  };
}

export function MessageCard({
  msg,
  isExpanded,
  isFocused,
  searchQuery,
  username,
  customKeywords,
  onToggleExpand,
  onDismiss,
}: {
  msg: Message;
  isExpanded: boolean;
  isFocused: boolean;
  searchQuery: string;
  username: string;
  customKeywords: string[];
  onToggleExpand: () => void;
  onDismiss: () => void;
}) {
  const tone = getToneStyles(msg.semanticColor);
  const initials = msg.sender ? msg.sender.slice(0, 2).toUpperCase() : '??';

  const snippet = useMemo(
    () =>
      buildSmartSnippet(msg.rawText, {
        tags: msg.tags,
        searchQuery,
        username,
        customKeywords,
      }),
    [msg.rawText, msg.tags, searchQuery, username, customKeywords],
  );

  const visibleTags = isExpanded ? msg.tags : msg.tags.slice(0, 2);
  const hiddenCount = isExpanded ? 0 : Math.max(0, msg.tags.length - 2);

  return (
    <div
      data-message-id={msg.id}
      role="button"
      tabIndex={0}
      aria-expanded={isExpanded}
      onClick={onToggleExpand}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onToggleExpand();
        }
      }}
      style={tone.card}
      className={`rounded-lg border border-l-4 transition-all duration-150 cursor-pointer focus:outline-none ${
        isFocused ? 'ring-2 ring-[var(--accent)]' : 'focus:ring-2 focus:ring-[var(--accent-border)]'
      } ${isExpanded ? 'p-4 shadow-md' : 'px-3.5 py-2.5 shadow-xs hover:brightness-98'}`}
    >
      {!isExpanded ? (
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-7 h-7 rounded-full bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] text-[var(--text-primary)] flex items-center justify-center text-[10px] font-bold flex-shrink-0">
            {initials}
          </div>
          <div className="w-26 flex-shrink-0 min-w-0">
            <h4 className="text-xs font-bold text-[var(--text-primary)] truncate leading-tight">
              {msg.sender}
            </h4>
            <p className="text-[10px] text-[var(--text-muted)] truncate leading-tight">
              {formatShortDate(msg.timestamp)}
            </p>
          </div>
          <p className="flex-1 min-w-0 text-xs text-[var(--text-secondary)] truncate">
            {snippet.before}
            {snippet.match && (
              <mark className="rounded px-1 py-0.2 bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold">
                {snippet.match}
              </mark>
            )}
            {snippet.after}
          </p>
          <div className="flex items-center gap-1 flex-shrink-0">
            {visibleTags.map((tag) => (
              <span
                key={tag}
                style={tone.tag}
                className="px-1.5 py-0.5 text-[9px] uppercase font-bold rounded"
              >
                {tag}
              </span>
            ))}
            {hiddenCount > 0 && (
              <span className="px-1.5 py-0.5 text-[9px] font-bold rounded bg-[var(--bg-surface-muted)] text-[var(--text-muted)]">
                +{hiddenCount}
              </span>
            )}
            <PriorityBadge score={msg.score} />
            <svg
              className="w-3.5 h-3.5 text-[var(--text-muted)] ml-0.5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 9l-7 7-7-7" />
            </svg>
          </div>
        </div>
      ) : (
        <div>
          <div className="flex justify-between items-start mb-3 gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-full bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] text-[var(--text-primary)] flex items-center justify-center text-xs font-bold flex-shrink-0">
                {initials}
              </div>
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-[var(--text-primary)] truncate">
                  {msg.sender}
                </h4>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  {formatFullDate(msg.timestamp)}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap justify-end">
              {msg.tags.map((tag) => (
                <span
                  key={tag}
                  style={tone.tag}
                  className="px-2 py-0.5 text-[10px] uppercase font-bold rounded-md"
                >
                  {tag}
                </span>
              ))}
              <PriorityBadge score={msg.score} showScore />
              <svg
                className="w-4 h-4 text-[var(--text-muted)] rotate-180 ml-0.5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 9l-7 7-7-7" />
              </svg>
            </div>
          </div>

          <p className="text-sm leading-relaxed mb-3 font-medium text-[var(--text-primary)] whitespace-pre-wrap">
            {msg.rawText}
          </p>

          {msg.datesExtracted && msg.datesExtracted.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-3">
              {msg.datesExtracted.map((dateVal, idx) => (
                <button
                  key={`${msg.id}-date-${idx}`}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    downloadCalendarEvent({
                      title: `${msg.sender}: ${msg.tags[0] || 'Chat Event'}`,
                      description: msg.rawText,
                      startIso: dateVal,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--success-soft)] text-[var(--success-text)] border border-[var(--success-border)] hover:opacity-85 transition-opacity"
                  title="Download calendar event (.ics)"
                >
                  <span>{formatFullDate(dateVal)}</span>
                  <span className="text-[9px] font-mono opacity-80">+ .ics</span>
                </button>
              ))}
            </div>
          )}

          <div className="flex justify-between items-center pt-2 border-t border-[var(--border-subtle)] gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="text-[10px] text-[var(--text-muted)] truncate">{msg.sourceName}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDismiss();
                }}
                className="text-[10px] font-semibold text-[var(--text-muted)] hover:text-[var(--danger-text)] transition-colors"
              >
                Dismiss
              </button>
            </div>
            <span className="text-[10px] text-[var(--text-muted)] flex-shrink-0">
              Click to collapse
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
