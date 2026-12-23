export interface SmartSnippet {
  before: string;
  match: string;
  after: string;
  reason: string | null;
}

const TRIGGER_GROUPS: { tag: string; label: string; words: string[] }[] = [
  {
    tag: 'Urgent',
    label: 'Urgent',
    words: [
      'urgent',
      'asap',
      'critical',
      'outage',
      'down',
      'blocker',
      'emergency',
      'p0',
      'immediately',
      'hotfix',
    ],
  },
  {
    tag: 'Decision',
    label: 'Decision',
    words: [
      "let's go with",
      'lets go with',
      'decision',
      'decided',
      'agreed',
      'approved',
      'confirmed',
      'finalized',
      'consensus',
      'ship it',
    ],
  },
  {
    tag: 'Task',
    label: 'Task',
    words: ['action item', 'please send', 'can you handle', 'deadline', 'review', 'todo', 'fix', 'update'],
  },
  {
    tag: 'Scheduling',
    label: 'Meeting',
    words: ['standup', 'huddle', 'zoom', 'sync', 'meet', 'call'],
  },
];

function findTermIndex(text: string, term: string): { index: number; length: number } | null {
  const clean = term.trim();
  if (!clean) return null;
  const idx = text.toLowerCase().indexOf(clean.toLowerCase());
  if (idx === -1) return null;
  return { index: idx, length: clean.length };
}

function sliceCenteredWindow(
  flat: string,
  index: number,
  length: number,
  reason: string | null,
  maxChars = 96,
): SmartSnippet {
  const half = Math.max(12, Math.floor((maxChars - length) / 2));
  let start = Math.max(0, index - half);
  let end = Math.min(flat.length, index + length + half);

  if (start > 0) {
    const space = flat.indexOf(' ', start);
    if (space !== -1 && space < index) start = space + 1;
  }
  if (end < flat.length) {
    const space = flat.lastIndexOf(' ', end);
    if (space !== -1 && space > index + length) end = space;
  }

  return {
    before: (start > 0 ? '…' : '') + flat.slice(start, index),
    match: flat.slice(index, index + length),
    after: flat.slice(index + length, end) + (end < flat.length ? '…' : ''),
    reason,
  };
}

/**
 * Returns a calm, centered single-line preview anchored on the single
 * highest-signal trigger term (search query > mention > urgent > decision >
 * task > custom keyword > meeting), or the message start if none matches.
 */
export function buildSmartSnippet(
  rawText: string,
  options: {
    tags: string[];
    searchQuery: string;
    username: string;
    customKeywords: string[];
  },
): SmartSnippet {
  const flat = rawText.replace(/\s+/g, ' ').trim();
  if (!flat) return { before: '', match: '', after: '', reason: null };

  // 1. Active search query always wins
  const q = options.searchQuery.trim();
  if (q) {
    const hit = findTermIndex(flat, q);
    if (hit) return sliceCenteredWindow(flat, hit.index, hit.length, 'Match');
  }

  // 2. Direct @mention / username
  if (options.tags.includes('Mention')) {
    const candidates = options.username.trim()
      ? [`@${options.username.trim()}`, options.username.trim(), '@you']
      : ['@you'];
    for (const term of candidates) {
      const hit = findTermIndex(flat, term);
      if (hit) return sliceCenteredWindow(flat, hit.index, hit.length, 'Mention');
    }
  }

  // 3. Semantic trigger word matching the message's assigned tags
  for (const group of TRIGGER_GROUPS) {
    if (!options.tags.includes(group.tag)) continue;
    for (const word of group.words) {
      const hit = findTermIndex(flat, word);
      if (hit) return sliceCenteredWindow(flat, hit.index, hit.length, group.label);
    }
  }

  // 4. Custom keywords
  if (options.tags.includes('CustomKeyword')) {
    for (const kw of options.customKeywords) {
      const hit = findTermIndex(flat, kw);
      if (hit) return sliceCenteredWindow(flat, hit.index, hit.length, 'Keyword');
    }
  }

  // 5. Fallback: clean leading preview
  return {
    before: '',
    match: '',
    after: flat.length > 96 ? flat.slice(0, 96).trimEnd() + '…' : flat,
    reason: null,
  };
}
