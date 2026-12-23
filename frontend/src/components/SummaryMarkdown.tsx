'use client';

import React, { useMemo, useState, useEffect, useCallback } from 'react';

export interface ChecklistItem {
  id: string;
  text: string;
  sectionTitle: string;
  isCompleted: boolean;
}

interface ChecklistSection {
  id: string;
  title: string;
  level: number;
  items: Omit<ChecklistItem, 'isCompleted'>[];
  paragraphs: string[];
}

interface ParsedSummary {
  introHeadings: { text: string; level: number }[];
  introParagraphs: string[];
  sections: ChecklistSection[];
  totalItems: number;
}

const DEFAULT_IMPORTANT_TERMS = [
  'urgent',
  'asap',
  'critical',
  'outage',
  'emergency',
  'deadline',
  'mandatory',
  'approved',
  'confirmed',
  'finalized',
  'decided',
  'agreed',
  'action item',
  'review',
  'submit',
  'zoom',
  'meeting',
  'standup',
  'huddle',
  'hotfix',
];

function formatShortUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname.replace(/^www\./, '')}/…`;
  } catch {
    return url.length > 32 ? `${url.slice(0, 29)}…` : url;
  }
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex = /(https?:\/\/[^\s)<>]+|\*\*[^*]+\*\*|`[^`]+`|\*(?!\s)[^*\n]+?(?<!\s)\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;
    if (token.startsWith('http://') || token.startsWith('https://')) {
      nodes.push(
        <a
          key={key}
          href={token}
          target="_blank"
          rel="noopener noreferrer"
          title={token}
          onClick={(e) => e.stopPropagation()}
          className="underline decoration-[var(--accent-border)] text-[var(--accent-text)] hover:opacity-80 break-all"
        >
          {formatShortUrl(token)}
        </a>,
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key} className="font-semibold text-[var(--text-primary)]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={key} className="italic text-[var(--accent-text)]">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--accent-text)] break-all"
        >
          {token.slice(1, -1)}
        </code>,
      );
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function renderHighlightedPreview(
  rawText: string,
  customKeywords: string[],
  username: string,
): React.ReactNode[] {
  const clean = rawText
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1');

  const terms = [
    ...customKeywords.map((k) => k.trim()).filter(Boolean),
    ...(username.trim() && username.trim().toLowerCase() !== 'you'
      ? [`@${username.trim()}`, username.trim()]
      : ['@you']),
    ...DEFAULT_IMPORTANT_TERMS,
  ];
  const uniqueTerms = Array.from(new Set(terms.map((t) => t.toLowerCase())))
    .sort((a, b) => b.length - a.length)
    .map(escapeRegex);

  const combinedRegex = new RegExp(
    `(https?:\\/\\/[^\\s)<>]+|${uniqueTerms.length > 0 ? `(?:^|(?<=[^a-zA-Z0-9]))(?:${uniqueTerms.join('|')})(?=$|[^a-zA-Z0-9]|s\\b)` : '(?!)'})`,
    'gi',
  );

  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = combinedRegex.exec(clean)) !== null) {
    if (match.index > lastIndex) {
      parts.push(clean.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('http://') || token.startsWith('https://')) {
      parts.push(
        <a
          key={`prev-url-${idx++}`}
          href={token}
          target="_blank"
          rel="noopener noreferrer"
          title={token}
          className="underline text-[var(--accent-text)] hover:opacity-80 break-all"
        >
          {formatShortUrl(token)}
        </a>,
      );
    } else {
      parts.push(
        <mark
          key={`prev-hl-${idx++}`}
          className="rounded px-1 py-0.5 bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold"
        >
          {token}
        </mark>,
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < clean.length) {
    parts.push(clean.slice(lastIndex));
  }
  return parts;
}

function shortPlainText(markdown: string): string {
  return markdown
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48);
}

function parseSummaryContent(content: string): ParsedSummary {
  const lines = content.split(/\r?\n/);
  const introHeadings: { text: string; level: number }[] = [];
  const introParagraphs: string[] = [];
  const sections: ChecklistSection[] = [];
  const seenCounts = new Map<string, number>();

  let currentSection: ChecklistSection | null = null;

  const ensureSection = () => {
    if (!currentSection) {
      currentSection = {
        id: 'section-general',
        title: 'Summary Items',
        level: 4,
        items: [],
        paragraphs: [],
      };
      sections.push(currentSection);
    }
    return currentSection;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const headingMatch = /^(#{1,4})\s+(.*)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2].trim();
      if (!currentSection && level <= 3 && sections.length === 0 && introHeadings.length === 0) {
        introHeadings.push({ text, level });
        continue;
      }
      currentSection = {
        id: `section-${sections.length}-${text.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        title: text,
        level,
        items: [],
        paragraphs: [],
      };
      sections.push(currentSection);
      continue;
    }

    const bulletMatch = /^(?:[-*•]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+)(.*)$/.exec(line);
    if (bulletMatch) {
      const text = bulletMatch[1].trim();
      if (!text) continue;
      const section = ensureSection();
      const baseKey = `${section.title.toLowerCase()}::${text.toLowerCase()}`;
      const occ = seenCounts.get(baseKey) ?? 0;
      seenCounts.set(baseKey, occ + 1);
      const id = occ === 0 ? baseKey : `${baseKey}#${occ}`;
      section.items.push({ id, text, sectionTitle: section.title });
      continue;
    }

    if (currentSection) {
      currentSection.paragraphs.push(line);
    } else {
      introParagraphs.push(line);
    }
  }

  const totalItems = sections.reduce((sum, s) => sum + s.items.length, 0);
  return { introHeadings, introParagraphs, sections, totalItems };
}

export function SummaryMarkdown({
  content,
  checkedIds,
  customKeywords = [],
  username = 'you',
  onToggleItem,
  onRestoreAll,
  onPreviewOpenChange,
}: {
  content: string;
  checkedIds: Set<string>;
  customKeywords?: string[];
  username?: string;
  onToggleItem: (itemId: string, itemLabel: string, currentlyChecked: boolean) => void;
  onRestoreAll?: () => void;
  onPreviewOpenChange?: (isOpen: boolean) => void;
}) {
  const [isCompletedOpen, setIsCompletedOpen] = useState(false);
  const [previewItemId, setPreviewItemId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const parsed = useMemo(() => parseSummaryContent(content), [content]);

  const orderedActiveItems = useMemo<ChecklistItem[]>(() => {
    const active: ChecklistItem[] = [];
    for (const section of parsed.sections) {
      for (const item of section.items) {
        if (!checkedIds.has(item.id)) {
          active.push({ ...item, isCompleted: false });
        }
      }
    }
    return active;
  }, [parsed, checkedIds]);

  const completedItems = useMemo<ChecklistItem[]>(() => {
    const done: ChecklistItem[] = [];
    for (const section of parsed.sections) {
      for (const item of section.items) {
        if (checkedIds.has(item.id)) {
          done.push({ ...item, isCompleted: true });
        }
      }
    }
    return done;
  }, [parsed, checkedIds]);

  // All items in display order for ArrowUp/ArrowDown navigation in the preview modal
  const navigableItems = useMemo<ChecklistItem[]>(
    () => [...orderedActiveItems, ...(isCompletedOpen ? completedItems : [])],
    [orderedActiveItems, completedItems, isCompletedOpen],
  );

  const previewIndex = useMemo(
    () => (previewItemId ? navigableItems.findIndex((i) => i.id === previewItemId) : -1),
    [previewItemId, navigableItems],
  );

  const previewItem = useMemo<ChecklistItem | null>(() => {
    if (!previewItemId) return null;
    return (
      orderedActiveItems.find((i) => i.id === previewItemId) ??
      completedItems.find((i) => i.id === previewItemId) ??
      null
    );
  }, [previewItemId, orderedActiveItems, completedItems]);

  const setPreview = useCallback(
    (id: string | null) => {
      setPreviewItemId(id);
      onPreviewOpenChange?.(Boolean(id));
    },
    [onPreviewOpenChange],
  );

  useEffect(() => {
    if (!previewItemId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPreview(null);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (navigableItems.length === 0) return;
        const nextIdx = previewIndex === -1 ? 0 : Math.min(navigableItems.length - 1, previewIndex + 1);
        setPreviewItemId(navigableItems[nextIdx].id);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (navigableItems.length === 0) return;
        const prevIdx = previewIndex <= 0 ? 0 : previewIndex - 1;
        setPreviewItemId(navigableItems[prevIdx].id);
      } else if (e.key.toLowerCase() === 'c' && previewItem) {
        e.preventDefault();
        onToggleItem(previewItem.id, shortPlainText(previewItem.text), previewItem.isCompleted);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewItemId, previewIndex, navigableItems, previewItem, onToggleItem, setPreview]);

  const remainingCount = parsed.totalItems - completedItems.length;

  const buildRemainingMarkdown = () => {
    const lines: string[] = ['# Sumiss Summary', ''];
    for (const section of parsed.sections) {
      const pending = section.items.filter((item) => !checkedIds.has(item.id));
      if (pending.length === 0) continue;
      lines.push(`## ${section.title}`);
      for (const item of pending) {
        lines.push(`- [ ] ${item.text}`);
      }
      lines.push('');
    }
    return lines.join('\n').trim();
  };

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(buildRemainingMarkdown());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const handleDownloadMarkdown = () => {
    const blob = new Blob([buildRemainingMarkdown()], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sumiss-summary.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3 text-sm min-w-0 overflow-hidden">
      {(parsed.introHeadings.length > 0 || parsed.introParagraphs.length > 0) && (
        <div className="space-y-1">
          {parsed.introHeadings.map((h, idx) => (
            <div
              key={`intro-h-${idx}`}
              className="text-sm font-bold text-[var(--text-primary)] tracking-tight"
            >
              {renderInline(h.text, `intro-h-${idx}`)}
            </div>
          ))}
          {parsed.introParagraphs.map((p, idx) => (
            <p
              key={`intro-p-${idx}`}
              className="text-xs text-[var(--text-secondary)] leading-relaxed break-words [overflow-wrap:anywhere]"
            >
              {renderInline(p, `intro-p-${idx}`)}
            </p>
          ))}
        </div>
      )}

      {parsed.totalItems > 0 && (
        <div className="flex items-center justify-between gap-2 text-[10px] font-semibold text-[var(--text-muted)] pb-1.5 border-b border-[var(--border-subtle)]">
          <span>
            {remainingCount} left · {completedItems.length}/{parsed.totalItems} done
          </span>
          {remainingCount > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyMarkdown}
                className="text-[var(--accent-text)] hover:underline"
              >
                {copied ? 'Copied!' : 'Copy .md'}
              </button>
              <button
                type="button"
                onClick={handleDownloadMarkdown}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:underline"
              >
                Export
              </button>
            </div>
          )}
        </div>
      )}

      {parsed.sections.map((section) => {
        const activeItems = section.items.filter((item) => !checkedIds.has(item.id));
        if (activeItems.length === 0 && section.paragraphs.length === 0) return null;

        return (
          <div key={section.id} className="space-y-1.5 min-w-0">
            {section.title && (
              <div className="flex items-center justify-between">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
                  {renderInline(section.title, section.id)}
                </h4>
                {activeItems.length > 0 && (
                  <span className="text-[10px] text-[var(--text-muted)] font-mono">
                    {activeItems.length}
                  </span>
                )}
              </div>
            )}

            {section.paragraphs.map((p, idx) => (
              <p
                key={`${section.id}-p-${idx}`}
                className="text-xs text-[var(--text-secondary)] leading-relaxed break-words [overflow-wrap:anywhere]"
              >
                {renderInline(p, `${section.id}-p-${idx}`)}
              </p>
            ))}

            {activeItems.length > 0 && (
              <ul className="space-y-1.5">
                {activeItems.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-stretch rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] hover:border-[var(--accent-border)] overflow-hidden transition-colors"
                  >
                    {/* Left zone: ONLY clicking here marks done */}
                    <button
                      type="button"
                      onClick={() =>
                        onToggleItem(item.id, shortPlainText(item.text), false)
                      }
                      aria-label={`Mark "${shortPlainText(item.text)}" done`}
                      title="Mark as done"
                      className="w-10 flex items-center justify-center flex-shrink-0 border-r border-[var(--border-subtle)] hover:bg-[var(--success-soft)] transition-colors group"
                    >
                      <span
                        aria-hidden="true"
                        className="w-4 h-4 rounded border border-[var(--border-strong)] group-hover:border-[var(--success-border)] group-hover:bg-[var(--success-soft)] flex items-center justify-center transition-colors"
                      >
                        <svg
                          className="w-2.5 h-2.5 text-[var(--success-text)] opacity-0 group-hover:opacity-100 transition-opacity"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="3.5"
                            d="M5 13l4 4L19 7"
                          />
                        </svg>
                      </span>
                    </button>

                    {/* Right zone: clicking opens fixed-size scrollable preview modal */}
                    <button
                      type="button"
                      onClick={() => setPreview(item.id)}
                      title="Open message preview (↑/↓ to browse)"
                      className="flex-1 min-w-0 text-left px-3 py-2.5 hover:bg-[var(--bg-surface-hover)] transition-colors"
                    >
                      <span className="text-xs text-[var(--text-secondary)] leading-relaxed block break-words [overflow-wrap:anywhere] line-clamp-3">
                        {renderInline(item.text, item.id)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}

      {parsed.totalItems > 0 && remainingCount === 0 && (
        <div className="p-3 rounded-lg bg-[var(--success-soft)] border border-[var(--success-border)] text-[var(--success-text)] text-xs font-semibold text-center">
          All caught up! Every checklist item is done.
        </div>
      )}

      {completedItems.length > 0 && (
        <div className="pt-2 border-t border-[var(--border-subtle)]">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setIsCompletedOpen((prev) => !prev)}
              aria-expanded={isCompletedOpen}
              className="flex items-center gap-2 text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors py-1"
            >
              <svg
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  isCompletedOpen ? 'rotate-90' : ''
                }`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2.5"
                  d="M9 5l7 7-7 7"
                />
              </svg>
              <span>Completed ({completedItems.length})</span>
            </button>
            {isCompletedOpen && onRestoreAll && (
              <button
                type="button"
                onClick={onRestoreAll}
                className="text-[10px] font-semibold text-[var(--accent-text)] hover:underline"
              >
                Restore all
              </button>
            )}
          </div>

          {isCompletedOpen && (
            <ul className="mt-2 space-y-1.5">
              {completedItems.map((item) => (
                <li
                  key={`done-${item.id}`}
                  className="flex items-stretch rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] overflow-hidden opacity-85"
                >
                  <button
                    type="button"
                    onClick={() =>
                      onToggleItem(item.id, shortPlainText(item.text), true)
                    }
                    title="Uncheck and move back"
                    className="w-10 flex items-center justify-center flex-shrink-0 border-r border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)] transition-colors"
                  >
                    <span className="w-4 h-4 rounded bg-[var(--success-soft)] border border-[var(--success-border)] flex items-center justify-center">
                      <svg
                        className="w-2.5 h-2.5 text-[var(--success-text)]"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="3.5"
                          d="M5 13l4 4L19 7"
                        />
                      </svg>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPreview(item.id)}
                    className="flex-1 min-w-0 text-left px-3 py-2 hover:bg-[var(--bg-surface-hover)] transition-colors"
                  >
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-0.5">
                      {item.sectionTitle}
                    </span>
                    <span className="text-xs text-[var(--text-muted)] line-through leading-relaxed block break-words [overflow-wrap:anywhere] line-clamp-2">
                      {renderInline(item.text, `done-${item.id}`)}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onToggleItem(item.id, shortPlainText(item.text), true)
                    }
                    className="px-2.5 text-[10px] font-bold text-[var(--accent-text)] border-l border-[var(--border-subtle)] hover:bg-[var(--accent-soft)] flex-shrink-0 transition-colors"
                  >
                    Undo
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Fixed-size scrollable Summary Item Preview Modal */}
      {previewItem && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Summary message preview"
          onClick={() => setPreview(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl overflow-hidden flex flex-col"
          >
            {/* Header */}
            <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 flex-shrink-0">
              <div className="min-w-0 flex items-center gap-2">
                <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent-border)] truncate">
                  {previewItem.sectionTitle}
                </span>
                {previewIndex !== -1 && (
                  <span className="text-[11px] font-mono text-[var(--text-muted)] flex-shrink-0">
                    {previewIndex + 1} / {navigableItems.length}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] px-2 py-1 rounded hover:bg-[var(--bg-surface-hover)] flex-shrink-0"
              >
                Close (Esc)
              </button>
            </div>

            {/* Uniform fixed-height scrollable message body */}
            <div className="h-[260px] overflow-y-auto sumiss-scroll px-5 py-4 text-sm leading-relaxed text-[var(--text-primary)] break-words [overflow-wrap:anywhere] whitespace-pre-wrap">
              {renderHighlightedPreview(previewItem.text, customKeywords, username)}
            </div>

            {/* Footer with ↑/↓ navigation & Done/Undo */}
            <div className="px-5 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] flex items-center justify-between gap-3 flex-shrink-0">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={previewIndex <= 0}
                  onClick={() => {
                    if (previewIndex > 0) setPreviewItemId(navigableItems[previewIndex - 1].id);
                  }}
                  className="px-2.5 py-1 text-xs font-semibold rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  ↑ Prev
                </button>
                <button
                  type="button"
                  disabled={previewIndex === -1 || previewIndex >= navigableItems.length - 1}
                  onClick={() => {
                    if (previewIndex >= 0 && previewIndex < navigableItems.length - 1) {
                      setPreviewItemId(navigableItems[previewIndex + 1].id);
                    }
                  }}
                  className="px-2.5 py-1 text-xs font-semibold rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  ↓ Next
                </button>
              </div>

              <button
                type="button"
                onClick={() =>
                  onToggleItem(
                    previewItem.id,
                    shortPlainText(previewItem.text),
                    previewItem.isCompleted,
                  )
                }
                className={`px-3 py-1 text-xs font-bold rounded-md border transition-colors ${
                  previewItem.isCompleted
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border-[var(--accent-border)]'
                    : 'bg-[var(--success-soft)] text-[var(--success-text)] border-[var(--success-border)]'
                }`}
              >
                {previewItem.isCompleted ? 'Undo done (C)' : 'Mark done (C)'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
