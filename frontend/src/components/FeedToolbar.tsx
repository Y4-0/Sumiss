'use client';

import React from 'react';
import {
  DATE_FILTERS,
  PRIORITY_FILTERS,
  type DateFilter,
  type PriorityFilter,
  type SmartFilter,
  type SortOrder,
} from '../lib/types';

export function FeedToolbar({
  activeFilter,
  filteredCount,
  dismissedCount,
  onRestoreDismissed,
  hasActiveFilters,
  onResetFilters,
  sortOrder,
  onChangeSort,
  searchInputRef,
  searchQuery,
  onChangeSearch,
  onClearSearch,
  priorityFilter,
  priorityCounts,
  onChangePriority,
  dateFilter,
  onChangeDatePreset,
  selectedDate,
  onChangeSelectedDate,
  onClearSelectedDate,
}: {
  activeFilter: SmartFilter;
  filteredCount: number;
  dismissedCount: number;
  onRestoreDismissed: () => void;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  sortOrder: SortOrder;
  onChangeSort: (v: SortOrder) => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  searchQuery: string;
  onChangeSearch: (v: string) => void;
  onClearSearch: () => void;
  priorityFilter: PriorityFilter;
  priorityCounts: Record<PriorityFilter, number>;
  onChangePriority: (v: PriorityFilter) => void;
  dateFilter: DateFilter;
  onChangeDatePreset: (v: DateFilter) => void;
  selectedDate: string;
  onChangeSelectedDate: (v: string) => void;
  onClearSelectedDate: () => void;
}) {
  return (
    <header className="border-b border-[var(--border-subtle)] px-4 sm:px-6 py-3 flex-shrink-0 space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-lg font-bold tracking-tight truncate">{activeFilter}</h1>
          <span className="text-xs text-[var(--text-muted)] whitespace-nowrap">
            {filteredCount} item{filteredCount === 1 ? '' : 's'}
          </span>
          {dismissedCount > 0 && (
            <button
              type="button"
              onClick={onRestoreDismissed}
              className="text-[10px] font-semibold text-[var(--text-muted)] hover:text-[var(--accent-text)] underline whitespace-nowrap"
            >
              Restore {dismissedCount} dismissed
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="text-[11px] font-semibold text-[var(--accent-text)] px-2.5 py-1 rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)]"
            >
              Reset
            </button>
          )}
          <select
            value={sortOrder}
            onChange={(e) => onChangeSort(e.target.value as SortOrder)}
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
            onChange={(e) => onChangeSearch(e.target.value)}
            placeholder="Search messages, senders, tags, dates…  (/)"
            className="w-full bg-[var(--bg-input)] border border-[var(--border-subtle)] rounded-lg pl-3 pr-7 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={onClearSearch}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] text-xs font-bold"
            >
              ×
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 bg-[var(--bg-surface-muted)] p-0.5 rounded-lg border border-[var(--border-subtle)] overflow-x-auto">
          {PRIORITY_FILTERS.map((level) => {
            const isActive = priorityFilter === level;
            return (
              <button
                key={level}
                type="button"
                onClick={() => onChangePriority(level)}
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

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 bg-[var(--bg-surface-muted)] p-0.5 rounded-lg border border-[var(--border-subtle)] overflow-x-auto">
          {DATE_FILTERS.map((preset) => {
            const isActive = !selectedDate && dateFilter === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => onChangeDatePreset(preset)}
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
            onChange={(e) => onChangeSelectedDate(e.target.value)}
            aria-label="Filter by date"
            className="bg-[var(--bg-input)] border border-[var(--border-subtle)] rounded-md px-2.5 py-1 text-[11px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
          />
          {selectedDate && (
            <button
              type="button"
              onClick={onClearSelectedDate}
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
  );
}
