import type { ReviewProgress } from '../study/reviewProgress';
import { useLanguage } from '../i18n/LanguageProvider';
import { Check, ArrowRight } from 'lucide-react';
import { formatWeekday } from '../i18n/messages';
import { DeckTile } from '../components/DeckVisuals';
import { Mascot, Star } from '../components/Illustrations';
import { SectionHeading } from '../components/SectionHeading';
import { StatsShortcut } from '../components/StatsShortcut';
import { type DailyCounts, weekDays } from '../study/insights';
import { isDue, today } from '../study/review';
import { NextReview, type Upcoming } from '../components/NextReview';
import type { Deck, Page, ReviewMode, StudyCard } from '../types';

function WeekRow({ activity }: { activity?: DailyCounts }) {
  const { locale } = useLanguage();
  const days = weekDays().map(({ key, date }) => ({
    date: key,
    label: formatWeekday(date, locale),
    n: activity?.[key]?.total ?? 0,
  }));
  return (
    <div className="week-calendar">
      {days.map((d, i) => (
        <div className="week-day" key={d.date}>
          <span>{d.label}</span>
          <div className={`week-dot tone-${i % 5} ${d.n ? 'active' : ''}`}>
            {d.n ? <Check size={14} strokeWidth={2.4} /> : <span className="week-blank" />}
          </div>
        </div>
      ))}
    </div>
  );
}

export function HomePage({
  decks,
  scheduled,
  next,
  resume,
  cards,
  newCardIds,
  activity,
  openDeck,
  go,
  startReview,
  onFreeReview,
  onCreate,
}: {
  decks: Deck[];
  scheduled: ReadonlyMap<string | null, ReviewProgress>;
  next?: Upcoming;
  resume?: { title: string; mode: ReviewMode; hasNewCards: boolean; done: number; left: number; run: () => void };
  cards: StudyCard[];
  newCardIds: ReadonlySet<string>;
  activity?: DailyCounts;
  openDeck: (id: string) => void;
  go: (p: Page) => void;
  startReview: () => void;
  onFreeReview: () => void;
  onCreate: () => void;
}) {
  const { t } = useLanguage();
  const dueCards = cards.filter(isDue);
  const hasDueCards = dueCards.length > 0;
  const hasNewCards = dueCards.some((card) => newCardIds.has(card.id));
  const completed = activity?.[today()]?.total ?? 0;
  const hasCards = cards.length > 0;
  const hint = hasDueCards
    ? t('home.dueCount', { count: dueCards.length })
    : t(hasCards ? 'home.noScheduled' : 'home.firstHint');
  const inlineResume = resume && decks.length === 1 && resume.mode === 'scheduled' ? resume : undefined;
  const actionLabel = hasCards ? t('review.free') : decks.length ? t('cards.addFirst') : t('decks.create');
  return (
    <div className="page home-page">
      <section className="hero" aria-labelledby="home-hero-title">
        <div className="hero-orb orb-a" />
        <div className="hero-orb orb-b" />
        <div className="hero-scene">
          <span className="hero-cloud" aria-hidden="true" />
          <Mascot className="hero-mascot" />
          <Star className="hero-star first" />
          <Star className="hero-star second" />
        </div>
        <div className="hero-content">
          <div>
            <h1 id="home-hero-title" lang={hasCards ? undefined : 'en'}>
              {hasCards ? t(hasNewCards ? 'home.todayStudy' : 'home.todayReview') : <>Little by <span>little.</span></>}
            </h1>
            {inlineResume ? (
              <p>
                <strong className="resume-deck">{inlineResume.title}</strong>
                {t('review.progress', { done: inlineResume.done, left: inlineResume.left })}
              </p>
            ) : <p>{hint}</p>}
            {next && <NextReview next={next} openDeck={openDeck} />}
          </div>
          <button
            className={inlineResume ? 'hero-action resume-inline' : 'hero-action'}
            type="button"
            onClick={inlineResume?.run ?? (hasDueCards ? () => startReview() : hasCards ? onFreeReview : onCreate)}
          >
            {inlineResume ? t('review.resume') : hasDueCards ? t(hasNewCards ? 'review.studyAction' : 'home.reviewAction') : actionLabel}
          </button>
        </div>
      </section>
      {resume && !inlineResume && (
        <button type="button" className="resume-review" onClick={resume.run}>
          <span className="resume-copy">
            <strong>{t('review.resume')}</strong>
            <span>{resume.title} · {t(resume.mode === 'scheduled' && resume.hasNewCards ? 'review.study' : `review.${resume.mode}`)}</span>
          </span>
          <span className="resume-count">{t('review.progress', { done: resume.done, left: resume.left })}</span>
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      )}
      <section className="week-section">
        <SectionHeading title={t('home.recentWeek')} />
        <WeekRow activity={activity} />
      </section>
      {decks.length > 0 && (
        <section>
          <SectionHeading title={t('decks.room')} action={t('home.seeAll')} onClick={() => go('decks')} />
          <div className="deck-grid">
            {decks.slice(0, 4).map((d) => (
              <DeckTile
                key={d.id}
                deck={d}
                resume={scheduled.get(d.id)}
                count={cards.filter((c) => c.deckId === d.id).length}
                onClick={() => openDeck(d.id)}
              />
            ))}
          </div>
        </section>
      )}
      <StatsShortcut
        onOpen={() => go('stats')}
        description={completed ? t('home.reviewedToday', { count: completed }) : t('home.noReviewToday')}
      />
    </div>
  );
}
