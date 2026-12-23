'use client';

import React from 'react';
import { ClearableInput, Modal } from '../ui/primitives';

export function PasteChatModal({
  isOpen,
  onClose,
  pasteName,
  setPasteName,
  pasteText,
  setPasteText,
  isBusy,
  onSubmit,
}: {
  isOpen: boolean;
  onClose: () => void;
  pasteName: string;
  setPasteName: (v: string) => void;
  pasteText: string;
  setPasteText: (v: string) => void;
  isBusy: boolean;
  onSubmit: (e: React.FormEvent) => void;
}) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Paste Chat Text" maxWidth="max-w-xl">
      <form onSubmit={onSubmit} className="space-y-4">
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
            Exported Messages (WhatsApp or Name: message lines, max 2 MB)
          </label>
          <textarea
            id="paste-text"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            rows={9}
            className="w-full bg-[var(--bg-input)] border border-[var(--border-subtle)] rounded-lg px-3 py-2 text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)] sumiss-scroll"
            placeholder="Alex: Standup moved to 11 AM&#10;Maya: @you please review the PR"
          />
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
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
  );
}

export function PrivacyModal({
  isOpen,
  onClose,
  onDeleteAll,
}: {
  isOpen: boolean;
  onClose: () => void;
  onDeleteAll: () => void;
}) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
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
            onClick={onDeleteAll}
            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[var(--danger-soft)] text-[var(--danger-text)] border border-[var(--danger-border)] hover:opacity-85 transition-opacity"
          >
            Delete all my data
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function ShortcutsModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Keyboard Shortcuts" maxWidth="max-w-md">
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
  );
}
