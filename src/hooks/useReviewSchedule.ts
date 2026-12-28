import { useEffect, useState } from 'react';
import type { Deck, StudyCard } from '../types';

// Re-render as soon as a card becomes due, including after returning from the background.
export function useReviewSchedule(cards: StudyCard[], decks: Deck[]) {
  const [, tick] = useState(0);
  const now = Date.now();
  let dueCount = 0;
  let next = Infinity;
  const byDeck = new Map<string, { at: number; count: number }>();
  let nearestId: string | undefined;
  for (const card of cards) {
    const at = Date.parse(card.dueAt);
    if (!Number.isFinite(at)) continue;
    if (at <= now) {
      dueCount++;
      continue;
    }
    const prior = byDeck.get(card.deckId);
    if (prior && Math.floor(at / 60000) === Math.floor(prior.at / 60000)) {
      prior.at = Math.min(prior.at, at);
      prior.count++;
    } else if (!prior || at < prior.at) {
      byDeck.set(card.deckId, { at, count: 1 });
    }
    if (at < next) {
      next = at;
      nearestId = card.deckId;
    }
  }
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  const wake = Math.min(next, midnight.getTime());
  useEffect(() => {
    const refresh = () => tick(value => value + 1);
    const timeout = window.setTimeout(refresh, Math.max(0, wake - Date.now()) + 20);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, [wake]);
  function forDeck(id?: string | null) {
    if (!id) return;
    const time = byDeck.get(id);
    const deck = decks.find(item => item.id === id);
    return time && deck ? { ...time, deckId: id, title: deck.title } : undefined;
  }
  return { dueCount, next: forDeck(nearestId), forDeck };
}
