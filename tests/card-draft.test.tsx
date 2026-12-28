import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../src/i18n/LanguageProvider';
import { CreateCardModal } from '../src/components/dialogs/CreateCardModal';
import { cardDraftKey, createDraftWriter, listCardDrafts, removeAccountDrafts, removeDeckDrafts } from '../src/study/cardDraft';
import type { Deck } from '../src/types';

const decks: Deck[] = ['a', 'b'].map(id => ({ id, title: id, icon: 'language', theme: 'peach', subtitle: '' }));
const create = vi.fn();
const readCardDraft = (key: string) => listCardDrafts(key)[0]?.draft;
let root: Root;
let node: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  localStorage.clear();
  create.mockReset().mockResolvedValue(true);
  node = document.createElement('div');
  document.body.append(node);
  root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
});

async function open(deckId = 'a', accountId?: string) {
  await act(async () => root.render(null));
  await act(async () => root.render(<LanguageProvider>
    <CreateCardModal decks={decks} defaultDeckId={deckId} accountId={accountId}
      saving={false} onClose={() => {}} onCreate={create} />
  </LanguageProvider>));
}
function inputs() { return [...node.querySelectorAll('textarea')]; }
async function type(index: number, value: string) {
  await act(async () => {
    const input = inputs()[index];
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function click(label: string) {
  const button = [...node.querySelectorAll('button')].find(el => el.textContent?.trim() === label);
  expect(button, label).toBeTruthy();
  await act(async () => button!.click());
}

it('restores partial fields, examples and notes, keeping the draft until a successful save', async () => {
  await open();
  await type(1, '탑승권'); await type(2, 'Your boarding pass.'); await type(3, '두 단어');
  await open(); await open(); await click('이어서 작성하기');
  expect(inputs().map(field => field.value)).toEqual(['', '탑승권', 'Your boarding pass.', '두 단어']);
  await type(0, 'boarding pass');
  create.mockResolvedValueOnce(false);
  await click('카드 저장'); await open(); await click('이어서 작성하기');
  expect(inputs()[0].value).toBe('boarding pass');
  await click('저장 후 계속 추가');
  expect(readCardDraft(cardDraftKey('a'))).toBeUndefined();
  await type(0, 'gate'); await type(1, '탑승구'); await click('카드 저장');
  await open(); expect(inputs()[0].value).toBe('');
});

it('keeps paste and manual content separate through import and discard', async () => {
  await open(); await type(0, 'fare'); await click('일괄 등록'); await type(0, 'gate\t탑승구');
  await open(); await click('이어서 작성하기');
  expect(inputs()[0].value).toBe('gate\t탑승구');
  await click('1장 등록하기'); await open(); await click('이어서 작성하기');
  expect(inputs()[0].value).toBe('fare');
  await open(); await click('초안 삭제'); await click('삭제');
  expect(inputs()[0].value).toBe('');
  expect(readCardDraft(cardDraftKey('a'))).toBeUndefined();
});

it('separates decks, guests and accounts and only removes the requested owner', async () => {
  await open(); await type(0, 'guest');
  await open('a', '1'); await type(0, 'private');
  await open('b', '1'); await type(0, 'other deck');
  await open('a', '11'); await type(0, 'other account');
  await open('a', '1'); await click('이어서 작성하기');
  expect(inputs()[0].value).toBe('private');
  removeAccountDrafts('1');
  expect(readCardDraft(cardDraftKey('a', '1'))).toBeUndefined();
  expect(readCardDraft(cardDraftKey('b', '1'))).toBeUndefined();
  expect(readCardDraft(cardDraftKey('a', '11'))?.values[0]).toBe('other account');
  expect(readCardDraft(cardDraftKey('a'))?.values[0]).toBe('guest');
});

it('keeps editing usable with corrupt or unwritable storage', async () => {
  localStorage.setItem(cardDraftKey('a'), '{"kind":"word","values":[null]}');
  await open();
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  await type(0, 'ticket'); await type(1, '표');
  expect(node.querySelector('[role=alert]')?.textContent).toContain('임시 저장');
  await click('카드 저장'); expect(create).toHaveBeenCalledOnce();
});

async function changeKind(label: string) {
  const select = [...node.querySelectorAll<HTMLButtonElement>('[role=combobox]')].at(-1)!;
  await act(async () => select.click());
  const option = [...node.querySelectorAll<HTMLElement>('[role=option]')].find(el => el.textContent === label)!;
  await act(async () => option.click());
}

it('copies only a compatible pair, restores each type and saves only the visible card', async () => {
  await open(); await changeKind('객관식');
  for (const [index, value] of ['receipt', '영수증', '청구서', '환불', '오답 해설'].entries()) await type(index, value);
  await changeKind('단어와 예문');
  expect(inputs().map(el => el.value)).toEqual(['receipt', '영수증', '', '']);
  await type(2, 'Keep the receipt.'); await type(3, '예문 해설');
  await changeKind('빈칸 채우기');
  expect(inputs().every(el => !el.value)).toBe(true);
  await type(0, 'I ___ coffee.'); await type(1, 'like');
  await open(); await click('이어서 작성하기'); await changeKind('객관식');
  expect(inputs().map(el => el.value)).toEqual(['receipt', '영수증', '청구서', '환불', '오답 해설']);
  await changeKind('단어와 예문'); await click('카드 저장');
  expect(create).toHaveBeenCalledWith('a', [{
    kind: 'word', front: 'receipt', back: '영수증\n\nKeep the receipt.', explanation: '예문 해설',
  }], false);
  await open(); expect(inputs()[0].value).toBe('');
});

it('does not reinterpret an example as a distractor or reuse pasted columns between types', async () => {
  await open(); await type(0, 'fare'); await type(1, '요금'); await type(2, 'Full fare.');
  await click('일괄 등록'); await type(0, 'gate\t탑승구\tGo to the gate.');
  await changeKind('객관식'); expect(inputs()[0].value).toBe('');
  await click('직접 입력'); expect(inputs()[2].value).toBe('');
  await type(2, '가격'); await type(3, '표');
  await click('저장 후 계속 추가');
  expect(inputs().every(el => !el.value)).toBe(true);
  await changeKind('단어와 예문');
  expect(inputs().every(el => !el.value)).toBe(true);
  await click('일괄 등록'); expect(inputs()[0].value).toBe('gate\t탑승구\tGo to the gate.');
});

const note = (front: string) => ({ kind: 'word' as const, values: [front, '뜻'], input: '', explanation: '', bulk: false });

it('saves only the submitted tab, then lets the user keep or delete an individual draft', async () => {
  const deck = cardDraftKey('a');
  await open(); await type(0, 'agreement'); await type(1, '합의');
  const other = createDraftWriter(deck);
  other.write(note('contract'));
  expect(listCardDrafts(deck)).toHaveLength(2);
  await click('카드 저장');
  expect(listCardDrafts(deck).map(item => item.draft.values[0])).toEqual(['contract']);
  await open(); await click('초안 남기고 새로 작성하기'); await type(0, 'new');
  await open();
  expect(node.querySelectorAll('.draft-item')).toHaveLength(2);
  const entry = [...node.querySelectorAll('.draft-item')].find(item => item.textContent?.includes('new'))!;
  await act(async () => entry.querySelector<HTMLButtonElement>('.draft-discard')!.click());
  await click('취소'); expect(listCardDrafts(deck)).toHaveLength(2);
  await act(async () => entry.querySelector<HTMLButtonElement>('.draft-discard')!.click());
  await click('삭제'); await click('이어서 작성하기');
  expect(inputs()[0].value).toBe('contract');
});

it('forks simultaneous edits of a legacy draft and cleans only the deleted deck', () => {
  const key = cardDraftKey('a');
  localStorage.setItem(key, JSON.stringify(note('old')));
  const original = listCardDrafts(key)[0];
  const first = createDraftWriter(key), second = createDraftWriter(key);
  first.resume(original); second.resume(original);
  first.write(note('first')); second.write(note('second'));
  expect(localStorage.getItem(key)).toBeNull();
  expect(listCardDrafts(key).map(item => item.draft.values[0]).sort()).toEqual(['first', 'second']);
  first.write({ ...note(''), values: [] });
  expect(listCardDrafts(key).map(item => item.draft.values[0])).toEqual(['second']);
  createDraftWriter(cardDraftKey('ab')).write(note('unrelated'));
  removeDeckDrafts(key);
  expect(listCardDrafts(key)).toHaveLength(0);
  expect(listCardDrafts(cardDraftKey('ab'))).toHaveLength(1);
});

it('does not let a stale save remove a newer edit from the original tab', () => {
  const key = cardDraftKey('a');
  const first = createDraftWriter(key), second = createDraftWriter(key);
  first.write(note('contract')); second.resume(listCardDrafts(key)[0]);
  first.write(note('newer edit'));
  second.write({ ...note(''), values: [] });
  expect(readCardDraft(key)?.values[0]).toBe('newer edit');
});
