'use client';

import React, { useEffect, useState, useCallback } from 'react';

interface TourStep {
  target: string;
  title: string;
  body: string;
  tryHint: string;
}

const TOUR_STEPS: TourStep[] = [
  {
    target: 'upload',
    title: 'Import a Chat Export',
    body: 'Upload a WhatsApp .txt or .zip export, or paste raw messages directly. Everything stays scoped to your private browser session and auto-deletes after 24 hours.',
    tryHint: 'Tip: .zip files are extracted safely in memory — max 2 MB.',
  },
  {
    target: 'keywords',
    title: 'Tune Mentions & Keywords',
    body: 'Set your username for @mention detection and customize comma-separated keywords. Use the one-click Clear buttons to reset either field instantly.',
    tryHint: 'Tip: Preview rows center directly on the word that triggered priority.',
  },
  {
    target: 'filters',
    title: 'Slice by Smart View',
    body: 'Jump straight to Urgent alerts, Decisions, Tasks, Mentions, Meetings, or Questions. Counts update live as you analyze chats.',
    tryHint: 'Tip: Switch views anytime — Undo catches accidental clicks for 5s.',
  },
  {
    target: 'feed',
    title: 'Search, Prioritize & Scan',
    body: 'Messages start as compact single-line rows highlighting why they matter. Click any row to expand full text, extracted dates, or dismiss it.',
    tryHint: 'Shortcuts: / searches · j/k moves & expands · Esc closes.',
  },
  {
    target: 'summary',
    title: 'Work Through Your Checklist',
    body: 'Check off Executive Summary items as you handle them. Finished items move down into the collapsed Completed list where you can undo or restore anytime.',
    tryHint: 'Tip: Copy remaining items as Markdown for Slack, Notion, or email.',
  },
  {
    target: 'theme',
    title: 'Warm Themes & Privacy Controls',
    body: 'Switch between Warm Dark and Warm Light paper modes anytime. Click the Privacy link below to review how your session stays isolated or wipe all data.',
    tryHint: 'Reopen this walkthrough anytime with the Guide button.',
  },
];

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function OnboardingTour({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<TargetRect | null>(null);

  const measureTarget = useCallback(() => {
    const current = TOUR_STEPS[step];
    const el = document.querySelector(`[data-tour="${current.target}"]`);
    if (!el) {
      setRect(null);
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const r = el.getBoundingClientRect();
    setRect({
      top: r.top,
      left: r.left,
      width: r.width,
      height: r.height,
    });
  }, [step]);

  useEffect(() => {
    if (!isOpen) return;
    setStep(0);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const t = setTimeout(measureTarget, 60);
    window.addEventListener('resize', measureTarget);
    window.addEventListener('scroll', measureTarget, true);
    return () => {
      clearTimeout(t);
      window.removeEventListener('resize', measureTarget);
      window.removeEventListener('scroll', measureTarget, true);
    };
  }, [isOpen, step, measureTarget]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') {
        if (step < TOUR_STEPS.length - 1) setStep((s) => s + 1);
        else onClose();
      } else if (e.key === 'ArrowLeft') {
        setStep((s) => Math.max(0, s - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, step, onClose]);

  if (!isOpen) return null;

  const current = TOUR_STEPS[step];
  const isLast = step === TOUR_STEPS.length - 1;
  const pad = 6;

  // Smart tooltip placement that always stays comfortably inside the viewport
  const cardWidth = 340;
  let cardStyle: React.CSSProperties = {
    top: '50%',
    left: '50%',
    transform: 'translate(-50%, -50%)',
  };

  if (rect && typeof window !== 'undefined') {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (rect.left + rect.width + cardWidth + 24 < vw) {
      cardStyle = {
        top: Math.min(vh - 260, Math.max(16, rect.top)),
        left: rect.left + rect.width + 16,
      };
    } else if (rect.left - cardWidth - 24 > 0) {
      cardStyle = {
        top: Math.min(vh - 260, Math.max(16, rect.top)),
        left: rect.left - cardWidth - 16,
      };
    } else {
      cardStyle = {
        top: Math.min(vh - 260, Math.max(16, rect.top + rect.height + 16)),
        left: Math.min(vw - cardWidth - 16, Math.max(16, rect.left)),
      };
    }
  }

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Interactive walkthrough">
      {/* Clicking backdrop dismisses */}
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />

      {/* Warm spotlight ring over the live UI section */}
      {rect && (
        <div
          className="fixed rounded-xl pointer-events-none transition-all duration-250 ease-out"
          style={{
            top: Math.max(4, rect.top - pad),
            left: Math.max(4, rect.left - pad),
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
            boxShadow: '0 0 0 3px var(--accent), 0 0 0 9999px rgba(0,0,0,0.48)',
          }}
        />
      )}

      {/* Floating walkthrough card */}
      <div
        style={{ ...cardStyle, width: cardWidth }}
        onClick={(e) => e.stopPropagation()}
        className="fixed z-10 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl overflow-hidden transition-all duration-200"
      >
        <div className="px-5 pt-4 pb-3 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--accent-text)]">
              Step {step + 1} of {TOUR_STEPS.length}
            </p>
            <h3 className="text-base font-bold leading-snug mt-0.5">{current.title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] px-2 py-1 rounded hover:bg-[var(--bg-surface-hover)] flex-shrink-0"
          >
            Skip
          </button>
        </div>

        <div className="px-5 py-4 space-y-3">
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{current.body}</p>
          <p className="text-[11px] text-[var(--accent-text)] bg-[var(--accent-soft)] border border-[var(--accent-border)] rounded-lg px-3 py-2 leading-snug">
            {current.tryHint}
          </p>
        </div>

        <div className="px-5 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            {TOUR_STEPS.map((_, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`Jump to step ${idx + 1}`}
                onClick={() => setStep(idx)}
                className={`h-1.5 rounded-full transition-all ${
                  idx === step
                    ? 'w-5 bg-[var(--accent)]'
                    : 'w-1.5 bg-[var(--border-strong)] hover:bg-[var(--text-muted)]'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                className="px-2.5 py-1 text-xs font-semibold rounded-md border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
              >
                Back
              </button>
            )}
            <button
              type="button"
              onClick={() => (isLast ? onClose() : setStep((s) => s + 1))}
              className="px-3.5 py-1 text-xs font-bold rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white"
            >
              {isLast ? 'Finish' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
