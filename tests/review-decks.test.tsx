import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { LanguageProvider } from '../src/i18n/LanguageProvider';
import { useReviewSession } from '../src/hooks/useReviewSession';
import { makeDraft, readCardEditFields, makeCardEdit, validateDraft } from '../src/study/cards';
import type { Deck, StudyCard } from '../src/types';

const mocked = vi.hoisted(() => ({ study: vi.fn() }));
vi.mock('../src/hooks/useStudyData', () => ({ useStudyData: mocked.study }));

const decks: Deck[] = [
  { id: 'a', title: 'Language', subtitle: '', theme: 'peach', icon: 'language' },
  { id: 'b', title: 'Development', subtitle: '', theme: 'lavender', icon: 'code' },
  { id: 'c', title: 'History', subtitle: '', theme: 'butter', icon: 'history' },
];
const card = (id: string, deckId: string, due = true): StudyCard => ({ id, deckId,
  front: id, back: `Answer for ${id}`, kind: 'basic', repetitions: 2,
  dueAt: due ? '2000-01-01T00:00:00Z' : '2035-01-01T00:00:00Z' });
const allCards = [card('language-due', 'a'), card('language-later', 'a', false),
  card('code-one', 'b'), card('code-two', 'b'), card('history-later', 'c', false)];

let root: Root;
let node: HTMLDivElement;
let data: { decks: Deck[]; cards: StudyCard[] };
const record = vi.fn();
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  vi.spyOn(Math, 'random').mockReturnValue(0.99);
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  localStorage.clear(); sessionStorage.clear();
  data = { decks: [...decks], cards: [...allCards] };
  record.mockReset().mockResolvedValue(true);
  mocked.study.mockImplementation(() => ({ ...data, studyLogs: [], lastReviewByCard: new Map([['code-one', { id: 'previous', cardId: 'code-one',
      date: '2020-11-20T10:30:00Z', rating: 'hard', mode: 'free' }]]), recordReview: record,
    account: undefined, token: undefined, saving: false, activityVersion: 0,
    restoring: false, restoreError: false, syncError: '', guestPending: false }));
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.mocked(Math.random).mockRestore();
  node.remove();
});

async function render() { await act(async () => root.render(<LanguageProvider><App /></LanguageProvider>)); }
function byText(text: string) {
  return [...node.querySelectorAll('button')].find((button) => button.textContent?.trim() === text);
}
async function click(element: Element | undefined | null) {
  expect(element).toBeTruthy();
  await act(async () => (element as HTMLElement).click());
  // jsdom does not run CSS animations; finish the existing sheet exit transition.
  const closing = node.querySelector('.modal-layer[data-closing]');
  if (closing) await act(async () => {
    for (const type of ['animationend', 'webkitAnimationEnd']) {
      const event = new Event(type, { bubbles: true });
      Object.defineProperty(event, 'animationName', { value: 'modal-dimmer-out' });
      closing.dispatchEvent(event);
    }
  });
}
const chooseDeck = (title: string) => click([...node.querySelectorAll('.review-deck-option')]
  .find((button) => button.textContent?.includes(title)));
async function rememberCurrent() {
  await click(byText('정답 확인하기'));
  await click([...node.querySelectorAll('.rating')].find((button) => button.textContent?.includes('보통')));
}

describe('optional typed answers', () => {
  async function enterAnswer(value: string) {
    await click(byText('답 직접 입력'));
    const input = node.querySelector<HTMLInputElement>('.review-answer-form input')!;
    expect(document.activeElement).toBe(input);
    expect(byText('정답과 비교')?.disabled).toBe(true);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  it('compares the stored word meaning and cloze answer before collecting a rating', async () => {
    const word = makeDraft('word', ['미루다', 'put off', 'They put off the call.']);
    const cloze = makeDraft('cloze', ['We ___ the meeting.', 'put off']);
    const explanation = 'put off는 일정을 뒤로 미룰 때 써요.';
    data = { decks: [decks[0]], cards: [
      { ...card('word', 'a'), ...word, explanation }, { ...card('cloze', 'a'), ...cloze },
    ] };
    await render(); await click(node.querySelector('.hero-action'));
    expect(node.querySelector('.review-answer-form')).toBeNull();
    expect(node.textContent).not.toContain(explanation);
    await enterAnswer('  PUT   OFF  ');
    expect(node.textContent).not.toContain(explanation);
    await click(byText('정답과 비교'));
    const note = node.querySelector('.flashcard .flashcard-explanation');
    expect(note?.textContent).toBe('해설' + explanation);
    expect(node.querySelector('.flashcard')?.getAttribute('aria-describedby')?.split(' ')).toContain(note?.id);
    expect(node.querySelector('.flashcard-content h2')?.textContent).toBe('put off');
    expect(node.querySelector('.review-answer-context')?.textContent).toBe('They put off the call.');
    expect(node.querySelector('.review-entered-answer')?.textContent).toBe('내 답 · PUT   OFF');
    expect(node.querySelector('.review-answer-result')?.textContent).toBe('정답과 일치해요');
    expect(node.querySelector('.flashcard')?.nextElementSibling).toBe(node.querySelector('.rating-section'));
    expect(record).not.toHaveBeenCalled();
    await click(node.querySelector('.rating-good'));
    expect(record).toHaveBeenLastCalledWith('word', 'good', 'scheduled', expect.any(String), 'self_recalled');
    expect(node.querySelector('.review-answer-feedback')).toBeNull();
    expect(node.querySelector('.review-answer-form')).toBeNull();

    await enterAnswer('postponed');
    await click(byText('정답과 비교'));
    expect(node.querySelector('.flashcard-content h2')?.textContent).toBe('put off');
    expect(node.querySelector('.review-answer-context')?.textContent).toBe('We put off the meeting.');
    expect(node.querySelector('.review-answer-result')?.textContent).toContain('표기가 달라요');
    expect(node.querySelector('.flashcard-explanation')).toBeNull();
    await click(node.querySelector('.rating-hard'));
    expect(record).toHaveBeenLastCalledWith('cloze', 'hard', 'scheduled', expect.any(String), 'self_recalled');
  });

  it('allows bypassing input and skips input on a cloze whose answer cannot be recovered', async () => {
    data = { decks: [decks[0]], cards: [
      { ...card('old-word', 'a'), kind: 'word', back: 'go on' },
      { ...card('edited-cloze', 'a'), kind: 'cloze', front: 'She ___ the door.', back: 'An older answer' },
    ] };
    await render(); await click(node.querySelector('.hero-action'));
    await click(byText('답 직접 입력'));
    await click(byText('입력 없이 정답 보기'));
    expect(node.querySelector('.flashcard-content h2')?.textContent).toBe('go on');
    expect(node.querySelector('.review-answer-feedback')).toBeNull();
    await click(node.querySelector('.rating-good'));
    expect(byText('답 직접 입력')).toBeUndefined();
    await click(byText('정답 확인하기'));
    expect(node.querySelector('.flashcard-content h2')?.textContent).toBe('An older answer');
  });

  it('waits for Korean or Japanese text composition to finish before accepting a submission', async () => {
    data = { decks: [decks[0]], cards: [{ ...card('word', 'a'), ...makeDraft('word', ['apple', '사과', 'I ate an apple.']) }] };
    await render(); await click(node.querySelector('.hero-action'));
    await enterAnswer('사과');
    const input = node.querySelector<HTMLInputElement>('.review-answer-form input')!;
    await act(async () => input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })));
    await click(byText('정답과 비교'));
    expect(node.querySelector('.review-answer-form')).not.toBeNull();
    await act(async () => input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })));
    await click(byText('정답과 비교'));
    expect(node.querySelector('.review-answer-result')?.textContent).toBe('정답과 일치해요');
  });
});

describe('deck-scoped review', () => {
  it('opens deck creation from the plus button and keeps card creation in deck detail', async () => {
    await render();
    const addButton = node.querySelector('.floating-add')!;
    expect(addButton.getAttribute('aria-label')).toBe('새 덱 만들기');
    await click(addButton);
    expect(node.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('새 덱 만들기');
    await click(node.querySelector('.modal-head button'));

    await click([...node.querySelectorAll('.deck-tile')].find((button) => button.textContent?.includes('Development')));
    expect(node.querySelector('.floating-add')).toBeNull();
    expect(node.querySelectorAll('.deck-detail-toolbar .add-to-deck')).toHaveLength(1);
    expect(node.querySelector('.soft-create')).toBeNull();
    await click(node.querySelector('.add-to-deck'));
    expect(node.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('카드 추가');
    expect(node.querySelector('[role="dialog"] .select-trigger')?.textContent).toContain('Development');
  });

  it('labels due cards with no study history as study from home through completion', async () => {
    data.cards = [
      card('language-due', 'a'),
      { ...card('new-card', 'b'), repetitions: 0 },
      { ...card('code-one', 'b'), repetitions: 0 },
      card('future-card', 'b', false),
    ];
    await render();
    await click([...node.querySelectorAll('.deck-tile')].find((button) => button.textContent?.includes('Development')));
    expect(node.querySelector('.detail-foot button')?.textContent?.trim()).toBe('학습하기');
    await click(byText('홈'));

    const action = node.querySelector('.hero-action')!;
    expect(node.querySelector('#home-hero-title')?.textContent).toBe('오늘의 학습');
    expect(action.textContent).toBe('학습하기');
    await click(action);
    expect(node.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('학습할 덱');
    expect([...node.querySelectorAll('.review-deck-option')].slice(0, 2).map((option) => option.getAttribute('aria-label')))
      .toEqual(['Language 복습하기, 복습할 카드 1장', 'Development 학습하기, 학습할 카드 2장']);
    await chooseDeck('Development');
    expect(node.querySelector('.review-top h1')?.textContent).toBe('카드 학습');
    expect(node.querySelector('.card-review-history')?.textContent).toBe('첫 학습');
    record.mockImplementationOnce(async () => {
      data.cards = data.cards.map((item) => item.id === 'new-card' ? { ...item, repetitions: 1 } : item);
      return true;
    });
    await rememberCurrent();
    expect(node.querySelector('.card-review-history')?.textContent).toContain(' · 어려움');
    await rememberCurrent();
    expect(record.mock.calls.map(([id, , mode]) => [id, mode])).toEqual([
      ['new-card', 'scheduled'], ['code-one', 'scheduled'],
    ]);
    expect(node.querySelector('.completion h1')?.textContent).toBe('학습을 마쳤어요!');
    expect(node.querySelector('.completion-reward')?.textContent).toBe('카드 2장 학습 완료');
  });

  it('recognizes prior practice even when a card has no scheduled reviews', async () => {
    data.cards = [{ ...card('code-one', 'b'), repetitions: 0 }];
    await render();
    expect(node.querySelector('.hero-action')?.textContent).toBe('복습하기');
  });

  it('opens the deck picker from a reminder even when only one deck exists', async () => {
    data = { decks: [decks[0]], cards: allCards.filter((item) => item.deckId === 'a') };
    window.history.replaceState(null, '', '/?review=scheduled');
    await render();
    expect(window.location.search).toBe('');
    expect(node.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('복습할 덱');
    expect(node.querySelector('.flashcard')).toBeNull();
    await chooseDeck('Language');
    expect(node.querySelector('.flashcard-content h2')?.textContent).toBe('language-due');
  });

  it('shows a text-only Review button and asks which deck before starting', async () => {
    await render();
    const action = node.querySelector('.hero-action')!;
    expect(action.textContent).toBe('복습하기'); expect(action.querySelector('svg')).toBeNull();
    await click(action);
    expect(node.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('복습할 덱');
    const choices = [...node.querySelectorAll('.review-deck-option')] as HTMLButtonElement[];
    expect(choices.map((button) => button.textContent)).toEqual([
      'Language복습할 카드 1장', 'Development복습할 카드 2장', 'History반복 학습 · 카드 1장',
    ]);
    expect(choices.map((button) => button.disabled)).toEqual([false, false, false]);
    expect(choices[2].getAttribute('aria-label')).toBe('History 반복 학습하기, 카드 1장');
    expect(record).not.toHaveBeenCalled();
  });

  it('reviews only the chosen deck and returns to selection after completion', async () => {
    await render(); await click(node.querySelector('.hero-action')); await chooseDeck('Development');
    expect(node.querySelector('[role="dialog"]')).toBeNull();
    expect(node.querySelector('.review-deck-name')?.textContent).toBe('Development');
    expect(node.querySelector('.flashcard-content h2')?.textContent).toBe('code-one');
    expect(node.querySelector('.flashcard .card-review-history')?.textContent).toContain(' · 어려움');
    expect(node.querySelector('.flashcard time')?.getAttribute('datetime')).toBe('2020-11-20T10:30:00Z');
    expect(node.querySelector('.floating-add')).toBeNull();
    expect(node.querySelector('.review-index')?.textContent).toContain('/ 2');
    await click(byText('정답 확인하기'));
    expect(node.querySelector('.flashcard')?.nextElementSibling).toBe(node.querySelector('.rating-section'));
    await click([...node.querySelectorAll('.rating')].find((button) => button.textContent?.includes('보통')));
    expect(node.querySelector('.flashcard-content h2')?.textContent).toBe('code-two');
    expect(node.querySelector('.flashcard .card-review-history')).toBeNull();
    await rememberCurrent();
    expect(record.mock.calls.map(([id, rating, mode, , firstRecall]) => ({ id, rating, mode, firstRecall }))).toEqual([
      { id: 'code-one', rating: 'good', mode: 'scheduled', firstRecall: 'self_recalled' },
      { id: 'code-two', rating: 'good', mode: 'scheduled', firstRecall: 'self_recalled' },
    ]);
    expect(node.querySelector('.completion')).not.toBeNull();
    expect(node.querySelector('.completion .big-primary')?.textContent).toContain('학습 캘린더 보기');
    expect(node.querySelector('.completion')?.textContent).not.toContain('놓친 카드');
    await click(byText('남은 복습'));
    expect(node.querySelector('.review-deck-picker')).not.toBeNull();
  });

  it('offers one focused pass over only the cards missed in the completed review', async () => {
    const missedChoice: StudyCard = {
      ...card('missed-choice', 'b'), kind: 'choice', back: 'Right', choices: ['Right', 'Wrong', 'Other'],
    };
    data.cards = [card('missed-basic', 'b'), card('known', 'b'), missedChoice, card('unseen', 'a')];
    await render(); await click(node.querySelector('.hero-action')); await chooseDeck('Development');
    await click(byText('정답 확인하기'));
    await click(node.querySelector('.rating-again'));
    await rememberCurrent();
    await click(byText('Wrong'));
    await click(node.querySelector('.rating-good'));

    const completionScroll = node.querySelector<HTMLElement>('.app-scroll')!;
    completionScroll.scrollTop = 400;
    await click(byText('놓친 카드 2장 다시 풀기'));
    expect(node.querySelector('.app-scroll')?.scrollTop).toBe(0);
    expect(node.querySelector('.review-top h1')?.textContent).toBe('집중 복습');
    expect(node.querySelector('.review-deck-name')?.textContent).toBe('Development');
    expect(node.querySelector('.review-index')?.textContent).toContain('/ 2');
    expect(node.querySelector('.flashcard-content h2')?.textContent).toBe('missed-basic');
    await click(byText('정답 확인하기'));
    await click(node.querySelector('.rating-again'));
    expect(node.querySelector('.flashcard-content h2')?.textContent).toBe('missed-choice');
    await click(byText('Right'));
    await click(node.querySelector('.rating-good'));

    expect(record.mock.calls.slice(3)).toEqual([
      ['missed-basic', 'again', 'focus', expect.any(String), undefined],
      ['missed-choice', 'good', 'focus', expect.any(String), undefined],
    ]);
    expect(node.querySelector('.completion')?.textContent).toContain('집중 복습을 마쳤어요!');
    expect(node.querySelector('.completion')?.textContent).not.toContain('놓친 카드');
  });

  it('uses the same deck selection from the bottom navigation', async () => {
    await render(); await click(byText('복습')); await chooseDeck('Language');
    expect(node.querySelector('.review-deck-name')?.textContent).toBe('Language');
    expect(node.querySelector('.flashcard-content h2')?.textContent).toBe('language-due');
    expect(node.querySelector('.review-index')?.textContent).toContain('/ 1');
  });

  it('opens the editor directly for an empty deck', async () => {
    data.cards = [];
    await render();
    await click([...node.querySelectorAll('.deck-tile')].find(button => button.textContent?.includes('History')));
    expect(node.querySelector('.free-deck-action')).toBeNull();
    expect(node.querySelectorAll('.add-to-deck')).toHaveLength(1);
    await click(byText('첫 카드 추가'));
    expect(node.querySelector('[role=dialog] .select-trigger')?.textContent).toContain('History');
  });

  it('shows only the schedule and practice when nothing is due, and changes when the card becomes due', async () => {
    vi.useFakeTimers();
    try {
      data.cards = [{ ...card('waiting', 'a'), dueAt: new Date(Date.now() + 60000).toISOString() }];
      await render();
      await click([...node.querySelectorAll('.deck-tile')].find(button => button.textContent?.includes('Language')));
      expect(node.querySelector('.detail-foot button')).toBeNull();
      expect(node.querySelector('.deck-detail-banner .next-review')).toBeTruthy();
      expect(node.querySelector('.free-deck-action')).toBeTruthy();
      await act(async () => { await vi.advanceTimersByTimeAsync(60100); });
      await click(byText('지금 복습하기 · 1장'));
      expect(node.querySelector('.flashcard h2')?.textContent).toBe('waiting');
    } finally { vi.useRealTimers(); }
  });

  it('starts directly from a deck detail using only that deck', async () => {
    await render();
    await click([...node.querySelectorAll('.deck-tile')].find((button) => button.textContent?.includes('Development')));
    await click(byText('지금 복습하기 · 2장'));
    expect(node.querySelector('.review-deck-picker')).toBeNull();
    expect(node.querySelector('.review-deck-name')?.textContent).toBe('Development');
    expect(node.querySelector('.review-index')?.textContent).toContain('/ 2');
  });

  it('starts the sole deck directly while excluding cards not yet due', async () => {
    data = { decks: [decks[0]], cards: allCards.filter((card) => card.deckId === 'a') };
    await render(); await click(node.querySelector('.hero-action'));
    expect(node.querySelector('.review-deck-picker')).toBeNull();
    expect(node.querySelector('.review-deck-name')?.textContent).toBe('Language');
    expect(node.querySelector('.review-index')?.textContent).toContain('/ 1');
  });

  it('shows an empty review with a deck-creation action when there are no decks', async () => {
    data = { decks: [], cards: [] };
    await render(); await click(byText('복습'));
    expect(node.querySelector('.empty-review')).not.toBeNull();
    expect(byText('첫 덱 만들기')).toBeTruthy();
    expect(record).not.toHaveBeenCalled();
  });

  it('starts free review of a future-only deck even while other decks have due cards', async () => {
    await render(); await click(node.querySelector('.hero-action')); await chooseDeck('History');
    expect(node.querySelector('[role="dialog"]')).toBeNull();
    expect(node.querySelector('.review-deck-name')?.textContent).toBe('History');
    expect(node.querySelector('.review-top h1')?.textContent).toBe('반복 학습');
    expect(node.querySelector('.flashcard-content h2')?.textContent).toBe('history-later');
    expect(node.querySelector('.review-index')?.textContent).toContain('/ 1');
    await rememberCurrent();
    expect(record).toHaveBeenCalledWith('history-later', 'good', 'free', expect.any(String), undefined);
  });

  it('starts the selected deck directly in free mode when every deck has no due cards', async () => {
    data.cards = allCards.map((card) => ({ ...card, dueAt: '2035-01-01T00:00:00Z' }));
    await render(); await click(byText('복습'));
    expect([...node.querySelectorAll('.review-deck-option')].every((button) => !(button as HTMLButtonElement).disabled)).toBe(true);
    await chooseDeck('Development');
    expect(node.querySelector('[role="dialog"]')).toBeNull();
    expect(node.querySelector('.review-deck-name')?.textContent).toBe('Development');
    expect(node.querySelector('.review-top h1')?.textContent).toBe('반복 학습');
    expect(node.querySelector('.review-index')?.textContent).toContain('/ 2');
    await rememberCurrent(); await rememberCurrent();
    expect(record.mock.calls.map(([id, , mode]) => ({ id, mode }))).toEqual([
      { id: 'code-one', mode: 'free' }, { id: 'code-two', mode: 'free' },
    ]);
  });

  it('also starts free review directly when the only deck has no due cards', async () => {
    data = { decks: [decks[0]], cards: allCards.filter((card) => card.deckId === 'a')
      .map((card) => ({ ...card, dueAt: '2035-01-01T00:00:00Z' })) };
    await render(); await click(byText('복습'));
    expect(node.querySelector('.review-deck-picker')).toBeNull();
    expect(node.querySelector('.review-deck-name')?.textContent).toBe('Language');
    expect(node.querySelector('.review-top h1')?.textContent).toBe('반복 학습');
    expect(node.querySelector('.review-index')?.textContent).toContain('/ 2');
  });

  it('keeps decks with no cards disabled while allowing other decks', async () => {
    data.cards = allCards.filter((card) => card.deckId !== 'c');
    await render(); await click(node.querySelector('.hero-action'));
    const choices = [...node.querySelectorAll('.review-deck-option')] as HTMLButtonElement[];
    expect(choices.map((button) => button.disabled)).toEqual([false, false, true]);
    expect(choices[2].textContent).toBe('History아직 카드가 없어요.');
    expect(choices[2].getAttribute('aria-label')).toBe('History, 아직 카드가 없어요.');
    await chooseDeck('History');
    expect(node.querySelector('.review-deck-picker')).not.toBeNull();
    expect(record).not.toHaveBeenCalled();
  });

  it.each([
    ['Wrong', 'choice_incorrect'],
    ['Right', 'choice_correct'],
    ['정답 확인하기', 'choice_revealed'],
  ])('keeps the first choice result after turning the card back and choosing again (%s)', async (initial, outcome) => {
    data = { decks: [decks[0]], cards: [{ ...card('choice', 'a'), kind: 'choice', back: 'Right', choices: ['Right', 'Wrong', 'Other'] }] };
    await render(); await click(node.querySelector('.hero-action'));
    await click(byText(initial));
    await click(node.querySelector('.flashcard'));
    await click(byText('Right'));
    await click(node.querySelector('.rating-good'));
    expect(record).toHaveBeenCalledWith('choice', 'good', 'scheduled', expect.any(String), outcome);
    expect(Boolean(byText('놓친 카드 1장 다시 풀기'))).toBe(outcome === 'choice_incorrect');
  });

  it('retries the same first recall result when saving fails', async () => {
    data = { decks: [decks[0]], cards: [allCards[0]] };
    record.mockResolvedValueOnce(false);
    await render(); await click(node.querySelector('.hero-action'));
    await click(byText('정답 확인하기'));
    expect(node.querySelector('.rating-section p')?.textContent).toContain('정답을 보기 전');
    await click(node.querySelector('.rating-again'));
    await click(node.querySelector('.rating-again'));
    expect(record.mock.calls[0]).toEqual(['language-due', 'again', 'scheduled', expect.any(String), 'self_missed']);
    expect(record.mock.calls[1]).toEqual(record.mock.calls[0]);
    expect(byText('놓친 카드 1장 다시 풀기')).toBeTruthy();
  });

  it('never broadens an empty or unknown deck ID into all decks', async () => {
    let state!: ReturnType<typeof useReviewSession>;
    function Probe() { state = useReviewSession(allCards, record, new Set()); return null; }
    await act(async () => root.render(<Probe />));
    await act(async () => state.start('a'));
    expect(state.total).toBe(1);
    await act(async () => state.start('unknown'));
    expect(state.total).toBe(0); expect(state.current).toBeUndefined();
    await act(async () => state.start(''));
    expect(state.total).toBe(0);
  });

  it.each([
    { mode: 'scheduled', expected: ['first-due', 'second-due'] },
    { mode: 'free', expected: ['first-due', 'second-due', 'later'] },
    { mode: 'focus', expected: ['first-due', 'second-due'] },
  ] as const)('shuffles the $mode queue once and preserves its card scope', async ({ mode, expected }) => {
    vi.mocked(Math.random).mockReturnValue(0);
    const library = [card('first-due', 'a'), card('second-due', 'a'), card('later', 'a', false), card('other-deck', 'b')];
    const focusIds = ['first-due', 'second-due', 'missing'];
    let state!: ReturnType<typeof useReviewSession>;
    function Probe() { state = useReviewSession(library, record, new Set()); return null; }
    await act(async () => root.render(<Probe />));
    await act(async () => {
      if (mode === 'scheduled') state.start('a');
      else if (mode === 'free') state.startFree('a');
      else state.startPractice(focusIds);
    });
    const shuffled = [...expected.slice(1), expected[0]];
    expect(state.total).toBe(shuffled.length);
    vi.mocked(Math.random).mockReturnValue(0.99);
    for (const id of shuffled) {
      expect(state.current?.id).toBe(id);
      await act(async () => state.flip());
      await act(async () => { await state.rate('good'); });
    }

    expect(state.finished).toBe(true);
    expect(library.map(({ id }) => id)).toEqual(['first-due', 'second-due', 'later', 'other-deck']);
    expect(focusIds).toEqual(['first-due', 'second-due', 'missing']);
  });
});

describe('continuous entry, review guidance and resuming', () => {
  it('opens the selected deck from the toolbar and clears only after a successful save', async () => {
    const createCards = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    const original = mocked.study.getMockImplementation()!;
    mocked.study.mockImplementation(() => ({ ...original(), createCards }));
    await render();
    await click([...node.querySelectorAll('.deck-tile')].find(button => button.textContent?.includes('Development')));
    await click(node.querySelector('.add-to-deck'));
    expect(node.querySelector('[role=dialog] .select-trigger')?.textContent).toContain('Development');
    const fields = [...node.querySelectorAll<HTMLTextAreaElement>('textarea')];
    await act(async () => {
      fields.forEach((field, i) => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'Text ' + i);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
    });
    await click(byText('저장 후 계속 추가'));
    expect(fields[0].value).toBe('Text 0');
    await click(byText('저장 후 계속 추가'));
    expect(createCards).toHaveBeenCalledTimes(2);
    expect(createCards.mock.calls[1][0]).toBe('b');
    expect(fields.every(field => !field.value)).toBe(true);
    expect(document.activeElement).toBe(fields[0]);
    expect(node.querySelector('[role=dialog] [role=status]')?.textContent).toContain('1장 저장 완료');
    await click(byText('일괄 등록'));
    expect(byText('저장 후 계속 추가')).toBeUndefined();
  });

  it('restores the same order, first attempt, side and missed cards across navigation and reload', async () => {
    data = { decks: [decks[0]], cards: [
      card('missed', 'a'), { ...card('choice', 'a'), kind: 'choice', back: 'B', choices: ['A','B','C'] },
      card('last', 'a'),
    ] };
    await render();
    await click(node.querySelector('.hero-action'));
    await click(byText('정답 확인하기'));
    await click(node.querySelector('.rating-again'));
    await click(byText('A'));
    await click(byText('학습 기록'));
    await click(byText('복습'));
    expect(node.querySelector('.review-index')?.textContent).toContain('2 / 3');
    expect(node.textContent).toContain('선택한 답 · A');
    await act(async () => root.unmount());
    root = createRoot(node);
    vi.mocked(Math.random).mockReturnValue(0);
    await render();
    expect(node.textContent).toContain('1장 완료 · 2장 남음');
    await click(byText('이어서 학습하기'));
    expect(node.querySelector('.flashcard h2')?.textContent).toBe('B');
    await click(node.querySelector('.rating-good'));
    expect(record.mock.calls[1][4]).toBe('choice_incorrect');
    expect(node.querySelector('.flashcard h2')?.textContent).toBe('last');
    await rememberCurrent();
    expect(byText('놓친 카드 2장 다시 풀기')).toBeTruthy();
    await click(byText('홈'));
    expect(byText('이어서 학습하기')).toBeUndefined();
    expect(localStorage.getItem('remory-review-v1:guest')).toBeNull();
  });

  it('removes a deleted current card without leaking the revealed side into the next card', async () => {
    data = { decks: [decks[0]], cards: [card('one', 'a'), card('two', 'a'), card('three', 'a')] };
    await render(); await click(byText('복습')); await rememberCurrent();
    await click(byText('정답 확인하기'));
    await click(byText('홈'));
    data.cards = data.cards.filter(item => item.id !== 'two');
    await render(); await click(byText('이어서 학습하기'));
    expect(node.querySelector('.flashcard h2')?.textContent).toBe('three');
    expect(node.querySelector('.review-index')?.textContent).toContain('2 / 2');
    await click(byText('홈'));
    data = { decks: [], cards: [] };
    await render();
    expect(byText('이어서 학습하기')).toBeUndefined();
  });

  it('distinguishes first intervals from practice and hides remaining work after the final rating', async () => {
    data = { decks: [decks[0]], cards: [{ ...card('first', 'a'), repetitions: 0 }] };
    record.mockImplementationOnce(async () => {
      data.cards = [card('first', 'a', false)];
      return true;
    });
    await render(); await click(byText('학습하기')); await click(byText('정답 확인하기'));
    expect([...node.querySelectorAll('.rating strong')].map(el => el.textContent))
      .toEqual(['10분 후','1일 후','3일 후','7일 후']);
    await click(node.querySelector('.rating-good'));
    expect(byText('남은 학습')).toBeUndefined();
    expect(node.querySelector('.completion .next-review time')?.getAttribute('datetime')).toBe('2035-01-01T00:00:00.000Z');
    await click(byText('홈'));
    expect(node.querySelector('.hero .next-review time')).toBeTruthy();
    await click(byText('복습')); await click(byText('정답 확인하기'));
    expect(node.textContent).toContain('기존 복습 일정은 그대로예요.');
    expect(node.querySelector('.rating strong')).toBeNull();
  });

  it('updates a resting home screen at the next due time and groups the nearest minute', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-28T00:00:00Z'));
      data = { decks: [decks[0]], cards: [10, 20, 80].map(n => ({
        ...card('card-' + n, 'a'), dueAt: new Date(Date.now() + n * 1000).toISOString(),
      })) };
      await render();
      expect(node.querySelector('.next-review')?.textContent).toContain('카드 2장');
      expect(node.querySelector('.hero-action')?.textContent).toBe('반복 학습');
      await act(async () => { await vi.advanceTimersByTimeAsync(10100); });
      expect(node.querySelector('.hero-action')?.textContent).toBe('복습하기');
      expect(node.querySelector('.next-review')?.textContent).toContain('카드 1장');
    } finally {
      vi.useRealTimers();
    }
  });

  it('restores only the matching owner and ignores malformed local data', async () => {
    let session!: ReturnType<typeof useReviewSession>;
    function Probe({ owner }: { owner: string }) {
      session = useReviewSession(allCards, record, new Set(), owner);
      return null;
    }
    const switchOwner = async (owner: string) => act(async () => root.render(<Probe owner={owner} />));
    await switchOwner('one');
    await act(async () => session.start('b'));
    await act(async () => session.flip());
    await act(async () => { await session.rate('good'); });
    localStorage.setItem('two', '{invalid');
    await switchOwner('two');
    expect(session.resumable).toBe(false);
    await act(async () => session.startFree('a'));
    await switchOwner('one');
    expect(session.current?.id).toBe('code-two');
    expect(session.progress).toBe(1);
    await switchOwner('two');
    expect(session.mode).toBe('free');
    expect(session.current?.id).toBe('language-due');
  });
});

describe('deck-specific schedules', () => {
  it('keeps same-minute counts separate and puts the completed deck before an earlier deck', async () => {
    const early = '2034-01-01T00:00:00.000Z';
    const other = { ...card('other', 'b'), dueAt: early };
    data.cards = [card('a1', 'a'), other, { ...card('another', 'c'), dueAt: early }];
    record.mockImplementationOnce(async () => {
      data.cards = [card('a1', 'a', false), other];
      return true;
    });
    await render();
    expect(node.querySelector('.hero .next-review')?.textContent).toContain('카드 1장');
    expect(node.querySelector('.next-deck')?.textContent).toBe('Development');
    await click(node.querySelector('.hero-action')); await chooseDeck('Language');
    await rememberCurrent();
    expect([...node.querySelectorAll('.completion .next-deck')].map(b => b.textContent)).toEqual(['Language', 'Development']);
    expect(node.querySelector<HTMLTimeElement>('.completion time')?.dateTime).toBe('2035-01-01T00:00:00.000Z');
    await click(node.querySelectorAll('.completion .next-deck')[1]);
    expect(node.querySelector('.deck-detail-banner h1')?.textContent).toBe('Development');
    expect(node.querySelector<HTMLTimeElement>('.deck-detail-banner time')?.dateTime).toBe(early);
  });
});

describe('independent deck progress', () => {
  const openTile = (title: string) => click([...node.querySelectorAll('.deck-tile')].find(el => el.textContent?.includes(title)));
  it('keeps order and misses across a preview, a reload and finishing a second deck', async () => {
    data.cards = [card('a1','a'), card('a2','a'), card('a3','a'), card('b1','b'), card('b2','b')];
    await render();
    await click(node.querySelector('.hero-action')); await chooseDeck('Language');
    await click(byText('정답 확인하기')); await click(node.querySelector('.rating-again'));
    await click(byText('홈')); await openTile('Development'); await click(node.querySelector('.detail-foot button'));
    await click(byText('홈'));
    expect(node.querySelector('.resume-copy')?.textContent).toContain('Language');
    await openTile('Development'); await click(node.querySelector('.detail-foot button')); await rememberCurrent();
    await act(async () => root.unmount());
    root = createRoot(node); vi.mocked(Math.random).mockReturnValue(0);
    await render();
    expect(node.querySelectorAll('.tile-progress')).toHaveLength(2);
    await click(node.querySelector('.resume-review'));
    expect(node.querySelector('.flashcard h2')?.textContent).toBe('b2');
    await rememberCurrent(); await click(byText('홈'));
    expect(node.querySelectorAll('.tile-progress')).toHaveLength(1);
    await openTile('Language');
    expect(node.querySelector('.detail-foot button')?.textContent).toContain('2/3');
    await click(node.querySelector('.detail-foot button'));
    expect(node.querySelector('.flashcard h2')?.textContent).toBe('a2');
    await rememberCurrent(); await rememberCurrent();
    expect(byText('놓친 카드 1장 다시 풀기')).toBeTruthy();
    expect(localStorage.getItem('remory-review-v1:guest')).toBeNull();
  });

  it('upgrades the old single session, keeps practice separate and discards deleted decks', async () => {
    localStorage.setItem('remory-review-v1:guest', JSON.stringify({
      queue: ['code-one','code-two'], deckId: 'b', mode: 'scheduled', progress: 1,
      missed: ['code-one'], flipped: true, hasNewCards: false,
    }));
    await render();
    await openTile('Development'); await click(node.querySelector('.free-deck-action'));
    await rememberCurrent(); await click(byText('홈'));
    await openTile('Development'); await click(node.querySelector('.detail-foot button'));
    expect(node.querySelector('.flashcard h2')?.textContent).toBe('Answer for code-two');
    await click(byText('홈')); data.cards = data.cards.filter(c => c.deckId !== 'b');
    await render();
    expect(node.querySelector('.resume-review')).toBeNull();
    expect(localStorage.getItem('remory-review-v1:guest')).toBeNull();
  });
});

it('retains sessions written by another tab for a different deck', async () => {
  await render();
  await click(node.querySelector('.hero-action')); await chooseDeck('Development');
  const key = 'remory-review-v1:guest';
  const existing = JSON.parse(localStorage.getItem(key)!);
  localStorage.setItem(key, JSON.stringify([...existing, {
    queue: ['language-due'], deckId: 'a', mode: 'scheduled', progress: 0,
    missed: [], flipped: true, hasNewCards: false,
  }]));
  await rememberCurrent();
  expect(JSON.parse(localStorage.getItem(key)!).map((s: {deckId: string}) => s.deckId)).toEqual(['b', 'a']);
});

describe('optional word examples', () => {
  it('accepts mixed rows and allows adding or clearing examples without changing type', () => {
    expect(validateDraft('word', ['invoice','청구서'])).toBeUndefined();
    expect(validateDraft('word', ['invoice','청구서','  '])).toBeUndefined();
    expect(validateDraft('word', ['invoice','', 'example'])).toBeTruthy();
    expect(validateDraft('word', ['a','b','c','d'])).toBeTruthy();
    const word = { ...card('inv','a'), ...makeDraft('word', ['invoice','청구서']) };
    expect(word.back).toBe('청구서');
    expect(readCardEditFields(word)).toEqual({kind:'word', values:['invoice','청구서','']});
    const edit = makeCardEdit(word, 'word', ['invoice','청구서','An invoice.']);
    expect(readCardEditFields({...word, ...edit}).values[2]).toBe('An invoice.');
    expect(makeCardEdit(word,'word',['invoice','청구서','']).back).toBe('청구서');
  });
});

it('resumes the original practice or restarts with all cards including additions', async () => {
  data = { decks: [decks[0]], cards: [card('one','a',false), card('two','a',false)] };
  await render(); await click(byText('복습')); await rememberCurrent(); await click(byText('홈'));
  data.cards = [...data.cards, card('three','a')]; await render();
  await click(node.querySelector('.deck-tile'));
  await click(byText('반복 이어하기 · 1장 남음'));
  expect(node.querySelector('.review-index')?.textContent).toContain('2 / 2');
  expect(node.querySelector('.flashcard h2')?.textContent).toBe('two');
  await click(byText('홈')); await click(node.querySelector('.deck-tile'));
  await click(byText('전체 3장 처음부터'));
  expect(node.querySelector('.review-index')?.textContent).toContain('1 / 3');
  await rememberCurrent(); await rememberCurrent();
  expect(node.querySelector('.flashcard h2')?.textContent).toBe('three');
  expect(record.mock.calls.every(call => call[2] === 'free')).toBe(true);
});

it('offers both practice choices from the home picker after a reload', async () => {
  data = { decks: [decks[0]], cards: [card('one','a',false), card('two','a',false)] };
  await render(); await click(byText('복습')); await rememberCurrent();
  await act(async () => root.unmount()); root = createRoot(node);
  await render(); await click(node.querySelector('.hero-action'));
  expect(byText('반복 이어하기 · 1장 남음')).toBeTruthy();
  await click(byText('전체 2장 처음부터'));
  expect(node.querySelector('.review-index')?.textContent).toContain('1 / 2');
});

describe('undo the most recent rating', () => {
  it('restores the original choice on the final card and lets the learner re-rate', async () => {
    const original = mocked.study.getMockImplementation()!;
    const undoReview = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    mocked.study.mockImplementation(() => ({ ...original(), undoReview }));
    data = { decks: [decks[0]], cards: [{ ...card('choice', 'a'), kind: 'choice', back: 'B', choices: ['A','B','C'] }] };
    await render(); await click(node.querySelector('.hero-action')); await click(byText('A'));
    expect(node.querySelector('.rating-again')?.getAttribute('data-recommended')).toBe('true');
    await click(node.querySelector('.rating-easy')); await click(byText('실행 취소'));
    expect(node.querySelector('.completion')).toBeTruthy();
    await click(byText('실행 취소'));
    expect(undoReview).toHaveBeenCalledWith(record.mock.calls[0][3], data.cards[0]);
    expect(node.textContent).toContain('선택한 답 · A');
    await click(node.querySelector('.rating-again'));
    expect(record.mock.calls[1][3]).not.toBe(record.mock.calls[0][3]);
    expect(record.mock.calls[1][4]).toBe('choice_incorrect');
    expect(byText('놓친 카드 1장 다시 풀기')).toBeTruthy();
  });

  it('rewinds mid-session, removes the missed flag and expires after five seconds', async () => {
    vi.useFakeTimers();
    try {
      const original = mocked.study.getMockImplementation()!;
      mocked.study.mockImplementation(() => ({ ...original(), undoReview: vi.fn().mockResolvedValue(true) }));
      data = { decks: [decks[0]], cards: [card('first','a'), card('second','a')] };
      await render(); await click(node.querySelector('.hero-action'));
      await click(byText('정답 확인하기')); await click(node.querySelector('.rating-again'));
      expect(node.querySelector('.flashcard h2')?.textContent).toBe('second');
      await click(byText('실행 취소'));
      expect(node.querySelector('.flashcard h2')?.textContent).toBe('Answer for first');
      await click(node.querySelector('.rating-good')); await rememberCurrent();
      expect(byText('놓친 카드 1장 다시 풀기')).toBeUndefined();
      const footer = node.querySelector('.app-scroll + .review-footer');
      expect(footer?.contains(byText('실행 취소')!)).toBe(true);
      await act(async () => { await vi.advanceTimersByTimeAsync(5010); });
      expect(byText('실행 취소')).toBeUndefined();
      expect(node.querySelector('.review-footer')).toBe(footer);
    } finally { vi.useRealTimers(); }
  });
});

describe('multiple choice edits during review', () => {
  const question = { ...card('borrow', 'a'), kind: 'choice' as const, choices: ['lend','take','buy'], back: 'take' };
  it('keeps a selection on a note edit but resets only the edited item on a choice change', async () => {
    data = { decks: [decks[0]], cards: [card('first','a'), question, card('last','a')] };
    await render(); await click(node.querySelector('.hero-action'));
    await click(byText('정답 확인하기')); await click(node.querySelector('.rating-again'));
    await click(byText('lend')); await click(byText('홈'));
    data.cards = [data.cards[0], { ...question, explanation: 'Remember' }, data.cards[2]];
    await render(); await click(byText('이어서 학습하기'));
    expect(node.textContent).toContain('선택한 답 · lend');
    await click(byText('홈'));
    data.cards = [data.cards[0], { ...question, choices: ['sell','take','buy'] }, data.cards[2]];
    await render(); await click(byText('이어서 학습하기'));
    expect(node.querySelector('.review-index')?.textContent).toContain('2 / 3');
    expect(node.textContent).toContain('카드가 바뀌었어요');
    expect(node.textContent).not.toContain('선택한 답');
    expect(node.querySelector('[aria-pressed=true]')).toBeNull();
    await click(byText('take'));
    expect(node.textContent).not.toContain('카드가 바뀌었어요');
    expect(node.querySelector('[data-recommended=true]')).toBeNull();
    await click(node.querySelector('.rating-good'));
    expect(record.mock.calls[1][4]).toBe('choice_correct');
    expect(node.querySelector('.flashcard h2')?.textContent).toBe('last');
    await rememberCurrent();
    expect(byText('놓친 카드 1장 다시 풀기')).toBeTruthy();
  });

  it.each([{ front: 'new question' }, { back: 'buy' }, { choices: ['buy','take','lend'] }])(
    'checks the current question on reload after %j', async change => {
      data = { decks: [decks[0]], cards: [question] };
      await render(); await click(node.querySelector('.hero-action')); await click(byText('lend'));
      await act(async () => root.unmount()); root = createRoot(node);
      data.cards = [{ ...question, ...change }];
      await render(); await click(byText('이어서 학습하기'));
      expect(node.querySelector('.review-options')).toBeTruthy();
      expect(node.textContent).toContain('다시 풀어 주세요');
      expect(node.querySelector('.rating-grid')).toBeNull();
      expect(record).not.toHaveBeenCalled();
    });
});
