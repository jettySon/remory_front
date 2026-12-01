import { useLanguage } from '../../i18n/LanguageProvider';
import { DeckIcon } from '../DeckVisuals';
import { Modal } from '../Modal';
import { isDue } from '../../study/review';
import type { Deck, StudyCard } from '../../types';

export function ScheduledReviewModal({ decks, cards, newCardIds, saving, onStart, onClose }: {
  decks: Deck[];
  cards: StudyCard[];
  newCardIds: ReadonlySet<string>;
  saving: boolean;
  onStart: (deckId: string) => void;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const counts = new Map<string, number>();
  const dueCounts = new Map<string, number>();
  const decksWithNewCards = new Set<string>();
  for (const card of cards) {
    counts.set(card.deckId, (counts.get(card.deckId) ?? 0) + 1);
    if (isDue(card)) {
      dueCounts.set(card.deckId, (dueCounts.get(card.deckId) ?? 0) + 1);
      if (newCardIds.has(card.id)) decksWithNewCards.add(card.deckId);
    }
  }
  const firstAvailable = decks.find((deck) => counts.has(deck.id))?.id;

  return (
    <Modal title={t(decksWithNewCards.size ? 'review.studyDeck' : 'review.deck')} onClose={onClose}>
      <p className="review-deck-guide">{t(counts.size ? 'review.chooseGuide' : 'review.empty')}</p>
      <div className="review-deck-picker">
        {decks.map((deck) => {
          const count = counts.get(deck.id) ?? 0;
          const dueCount = dueCounts.get(deck.id) ?? 0;
          const hasNewCards = decksWithNewCards.has(deck.id);
          const description = dueCount
            ? t(hasNewCards ? 'review.studyInDeck' : 'review.dueInDeck', { count: dueCount })
            : count ? t('review.freeInDeck', { count }) : t('cards.empty');
          const actionLabel = dueCount
            ? t(hasNewCards ? 'review.chooseStudyDeckAction' : 'review.chooseDeckAction', { deck: deck.title, count: dueCount })
            : count ? t('review.chooseFreeDeckAction', { deck: deck.title, count })
              : `${deck.title}, ${t('cards.empty')}`;
          return (
            <button key={deck.id} className={`review-deck-option ${deck.theme}`} type="button"
              autoFocus={deck.id === firstAvailable} disabled={saving || count === 0}
              aria-label={actionLabel}
              onClick={() => onStart(deck.id)}>
              <span className="review-deck-icon" aria-hidden="true"><DeckIcon icon={deck.icon} size={23} /></span>
              <span className="review-deck-copy"><strong>{deck.title}</strong>
                <small>{description}</small>
              </span>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}
