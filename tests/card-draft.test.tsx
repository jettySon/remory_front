import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../src/i18n/LanguageProvider';
import { CreateCardModal } from '../src/components/dialogs/CreateCardModal';
import { cardDraftKey, readCardDraft, removeAccountDrafts } from '../src/study/cardDraft';
import type { Deck } from '../src/types';

const decks: Deck[] = ['a', 'b'].map(id => ({ id, title: id, icon: 'language', theme: 'peach', subtitle: '' }));
const create = vi.fn();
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
  await open(); await click('초안 버리고 새로 작성하기');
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
