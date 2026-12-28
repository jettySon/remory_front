import type { FirstRecall, ReviewMode, StudyCard } from '../types';
import { isDue } from './review';

export const progressPrefix = 'remory-review-v1:';
export const progressKeyFor = (accountId?: string) => progressPrefix + (accountId ? 'account:' + accountId : 'guest');

export type ReviewProgress = {
  queue: string[];
  progress: number;
  mode: ReviewMode;
  deckId: string | null;
  hasNewCards: boolean;
  missed: string[];
  flipped: boolean;
  choiceIndex?: number;
  firstChoice?: FirstRecall;
};

export const emptyProgress: ReviewProgress = {
  queue: [], progress: 0, mode: 'scheduled', deckId: null,
  hasNewCards: false, missed: [], flipped: false,
};

// Keep the original order. Never substitute cards from another deck when the library changes.
export function reconcileProgress(state: ReviewProgress, available: ReadonlyMap<string, StudyCard>): ReviewProgress {
  if (!state.queue.length || state.progress === state.queue.length) return state;
  let progress = 0;
  const queue = state.queue.filter((id, index) => {
    const card = available.get(id);
    if (!card || (state.deckId !== null && state.deckId !== card.deckId)) return false;
    if (index < state.progress) progress++;
    else if (state.mode === 'scheduled' && !isDue(card)) return false;
    return true;
  });
  if (progress >= queue.length) return emptyProgress;
  if (queue.length === state.queue.length) return state;
  const sameCard = queue[progress] === state.queue[state.progress];
  return {
    ...state, queue, progress, missed: state.missed.filter(id => available.get(id)?.deckId === state.deckId),
    flipped: sameCard && state.flipped,
    choiceIndex: sameCard ? state.choiceIndex : undefined,
    firstChoice: sameCard ? state.firstChoice : undefined,
  };
}

function validate(state: ReviewProgress, available: ReadonlyMap<string, StudyCard>) {
  if (!state || !Array.isArray(state.queue) || !Array.isArray(state.missed)
    || !Number.isInteger(state.progress) || state.progress < 0 || state.progress >= state.queue.length
    || !['scheduled', 'focus', 'free'].includes(state.mode)
    || (typeof state.deckId !== 'string' && !(state.mode === 'focus' && state.deckId === null))
    || typeof state.flipped !== 'boolean' || typeof state.hasNewCards !== 'boolean'
    || new Set(state.queue).size !== state.queue.length) return emptyProgress;
  const done = new Set(state.queue.slice(0, state.progress));
  state.missed = state.missed.filter(id => done.has(id));
  if (!['choice_correct', 'choice_incorrect', 'choice_revealed'].includes(state.firstChoice ?? '')) {
    delete state.firstChoice;
  }
  return reconcileProgress(state, available);
}

export const unfinished = (s: ReviewProgress) => s.progress < s.queue.length;
export const sameSession = (a: ReviewProgress, b: ReviewProgress) =>
  a.mode === b.mode && (a.mode === 'focus' || a.deckId === b.deckId);

export function loadProgress(key: string | undefined, available: ReadonlyMap<string, StudyCard>): ReviewProgress[] {
  if (!key) return [];
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    // Earlier releases saved just one session per account.
    const entries = Array.isArray(saved) ? saved : [saved];
    return entries.map(entry => validate(entry, available)).filter(unfinished);
  } catch {
    return [];
  }
}

export function storeProgress(key: string, sessions: ReviewProgress[]) {
  try {
    const pending = sessions.filter(unfinished);
    if (!pending.length) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(pending));
  } catch {
    // Keep the in-memory sessions when the browser denies access or runs out of space.
  }
}
