'use client';

import React, { useMemo, useState } from 'react';

export interface ChecklistItem {
  id: string;
  text: string;
  sectionTitle: string;
}

interface ChecklistSection {
  id: string;
  title: string;
  level: number;
  items: ChecklistItem[];
  paragraphs: string[];
}

interface ParsedSummary {
  introHeadings: { text: string; level: number }[];
  introParagraphs: string[];
  sections: ChecklistSection[];
  totalItems: number;
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;
    if (token.startsWith('**') && token.endsWith('**')) {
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
          className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--accent-text)]"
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
  onToggleItem,
  onRestoreAll,
}: {
  content: string;
  checkedIds: Set<string>;
  onToggleItem: (itemId: string, itemLabel: string, currentlyChecked: boolean) => void;
  onRestoreAll?: () => void;
}) {
  const [isCompletedOpen, setIsCompletedOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const parsed = useMemo(() => parseSummaryContent(content), [content]);

  const completedItems = useMemo(() => {
    const done: ChecklistItem[] = [];
    for (const section of parsed.sections) {
      for (const item of section.items) {
        if (checkedIds.has(item.id)) {
          done.push(item);
        }
      }
    }
    return done;
  }, [parsed, checkedIds]);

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
    <div className="space-y-3 text-sm">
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
              className="text-xs text-[var(--text-secondary)] leading-relaxed"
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
          <div key={section.id} className="space-y-1.5">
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
                className="text-xs text-[var(--text-secondary)] leading-relaxed"
              >
                {renderInline(p, `${section.id}-p-${idx}`)}
              </p>
            ))}

            {activeItems.length > 0 && (
              <ul className="space-y-1.5">
                {activeItems.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() =>
                        onToggleItem(item.id, shortPlainText(item.text), false)
                      }
                      className="w-full text-left flex items-start gap-2.5 p-2.5 rounded-lg bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] hover:border-[var(--accent-border)] transition-colors group"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-0.5 w-4 h-4 rounded border border-[var(--border-strong)] group-hover:border-[var(--success-border)] group-hover:bg-[var(--success-soft)] flex items-center justify-center flex-shrink-0 transition-colors"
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
                      <span className="text-xs text-[var(--text-secondary)] leading-relaxed flex-1">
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
                  className="flex items-start gap-2.5 p-2 rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] opacity-85"
                >
                  <button
                    type="button"
                    onClick={() =>
                      onToggleItem(item.id, shortPlainText(item.text), true)
                    }
                    title="Uncheck and move back"
                    className="mt-0.5 w-4 h-4 rounded bg-[var(--success-soft)] border border-[var(--success-border)] flex items-center justify-center flex-shrink-0 hover:opacity-80 transition-opacity"
                  >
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
                  </button>
                  <div className="flex-1 min-w-0">
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-0.5">
                      {item.sectionTitle}
                    </span>
                    <span className="text-xs text-[var(--text-muted)] line-through leading-relaxed block">
                      {renderInline(item.text, `done-${item.id}`)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onToggleItem(item.id, shortPlainText(item.text), true)
                    }
                    className="text-[10px] font-bold text-[var(--accent-text)] px-1.5 py-0.5 rounded bg-[var(--accent-soft)] border border-[var(--accent-border)] flex-shrink-0 hover:opacity-85 transition-opacity"
                  >
                    Undo
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
