'use client';

import React, { useEffect } from 'react';

export function ClearableInput({
  id,
  label,
  value,
  onChange,
  onClear,
  placeholder,
  hint,
  clearLabel,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onClear: () => void;
  placeholder?: string;
  hint?: string;
  clearLabel: string;
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <label
          htmlFor={id}
          className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest"
        >
          {label}
        </label>
        {value && (
          <button
            type="button"
            onClick={onClear}
            className="text-[10px] font-semibold text-[var(--text-muted)] hover:text-[var(--accent-text)] transition-colors"
          >
            Clear
          </button>
        )}
      </div>
      <div className="relative">
        <input
          id={id}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full bg-[var(--bg-input)] border border-[var(--border-subtle)] rounded-md pl-3 pr-7 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] transition-colors"
          placeholder={placeholder}
        />
        {value && (
          <button
            type="button"
            onClick={onClear}
            aria-label={clearLabel}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] text-xs font-bold leading-none"
          >
            ×
          </button>
        )}
      </div>
      {hint && <p className="text-[9px] text-[var(--text-muted)] mt-1">{hint}</p>}
    </div>
  );
}

export function Modal({
  isOpen,
  onClose,
  title,
  ariaLabel,
  maxWidth = 'max-w-lg',
  children,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  ariaLabel?: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-40 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel || title}
      onClick={onClose}
    >
      <div
        className={`w-full ${maxWidth} bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl shadow-2xl overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-4">
          <h3 className="text-base font-bold text-[var(--text-primary)]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] text-xs font-semibold px-2 py-1 rounded hover:bg-[var(--bg-surface-hover)] transition-colors"
          >
            Close
          </button>
        </div>
        <div className="px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

export function PriorityBadge({ score, showScore = false }: { score: number; showScore?: boolean }) {
  const bucket = score >= 50 ? 'High' : score >= 30 ? 'Med' : 'Low';
  const style: React.CSSProperties =
    bucket === 'High'
      ? {
          backgroundColor: 'var(--tone-urgent-tag-bg)',
          color: 'var(--tone-urgent-tag-text)',
          border: '1px solid var(--tone-urgent-border)',
        }
      : bucket === 'Med'
        ? {
            backgroundColor: 'var(--tone-decision-tag-bg)',
            color: 'var(--tone-decision-tag-text)',
            border: '1px solid var(--tone-decision-border)',
          }
        : {
            backgroundColor: 'var(--bg-surface-muted)',
            color: 'var(--text-muted)',
            border: '1px solid var(--border-subtle)',
          };

  return (
    <span
      style={style}
      title={`Priority score: ${score}`}
      className="px-1.5 py-0.5 text-[9px] font-mono font-bold rounded flex-shrink-0"
    >
      {showScore ? `${bucket} (${score})` : bucket}
    </span>
  );
}
