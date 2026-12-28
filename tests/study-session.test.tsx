import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { LanguageProvider } from '../src/i18n/LanguageProvider';
import { useStudyData } from '../src/hooks/useStudyData';
import { rememberSession, readSession, refreshSession } from '../src/api/session';
import { readGuestStudy, writeGuestStudy } from '../src/study/guestData';
import type { Session } from '../src/api/account';
import type { Deck } from '../src/types';

const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
const session=(token='a',id='account-a'):Session=>({account:{id,email:`${id}@example.com`,hasPassword:true,googleLinked:false},accessToken:token.repeat(43),expiresAt:new Date(Date.now()+900_000).toISOString()});
const deck=(id='deck-a'):Deck=>({id,title:id,subtitle:'',theme:'blue',icon:'book'});
let root:Root;
let node:HTMLDivElement;
let state:ReturnType<typeof useStudyData>;
let token='a';
function Probe() { state=useStudyData(); return null; }
async function render(children:ReactNode=<Probe />) {
  await act(async()=>{ root.render(<LanguageProvider>{children}</LanguageProvider>); });
}
beforeEach(()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('BroadcastChannel',undefined);
  vi.stubGlobal('navigator',{locks:undefined});
  rememberSession(null);
  localStorage.clear();sessionStorage.clear();token='a';
  vi.stubGlobal('fetch',vi.fn(async path=>{
    if(String(path).endsWith('/auth/refresh')) return json(session(token));
    if(String(path).endsWith('/auth/me')) return json(session(token).account);
    if(String(path).endsWith('/study')) return json({decks:[deck()],cards:[]});
    if(String(path).endsWith('/auth/logout')) return new Response(null,{status:204});
    throw new Error('Unexpected test API');
  }));
  node=document.createElement('div');document.body.append(node);root=createRoot(node);
});
afterEach(async()=>{await act(async()=>root.unmount());rememberSession(null);node.remove();});

describe('study data with persistent sessions',()=>{
  it('shows server estimates for an existing account card, then resumes after a reload', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const defaultFetch = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation((path, options) => {
      if (String(path).endsWith('/study')) return Promise.resolve(json({
        decks: [deck()], latestReviews: [],
        cards: [{ id: 'saved-card', deckId: 'deck-a', repetitions: 2, front: 'apple', back: '사과',
          dueAt: '2000-01-01T00:00:00Z' }],
      }));
      if (String(path).includes('/study/activity')) return Promise.resolve(json({}));
      if (String(path).endsWith('/study/cards/saved-card/intervals')) {
        return Promise.resolve(json({ again: 120, hard: 21600, good: 432000, easy: 1209600 }));
      }
      return defaultFetch(path, options);
    });
    await render(<App />);
    const click = async (selector: string) => act(async () => node.querySelector<HTMLElement>(selector)!.click());
    await click('.hero-action');
    await click('.reveal-btn');
    expect([...node.querySelectorAll('.rating strong')].map(el => el.textContent))
      .toEqual(['2분 후', '6시간 후', '5일 후', '14일 후']);
    expect(localStorage.getItem('remory-review-v1:guest')).toBeNull();
    await act(async () => root.unmount());
    root = createRoot(node);
    await render(<App />);
    await click('.resume-inline');
    expect(node.querySelector('.flashcard h2')?.textContent).toBe('사과');
  });

  it('shows the themed splash until the saved library is ready, then opens the home screen',async()=>{
    localStorage.setItem('remory-theme', JSON.stringify('dark'));
    const defaultFetch = vi.mocked(fetch).getMockImplementation()!;
    let finishStudy!: (response: Response) => void;
    vi.mocked(fetch).mockImplementation((path, options) => {
      if (String(path).endsWith('/study')) return new Promise(resolve => { finishStudy = resolve; });
      if (String(path).includes('/study/activity')) return Promise.resolve(json({}));
      return defaultFetch(path, options);
    });
    await render(<App />);
    expect(node.querySelector('.launch-splash')?.getAttribute('data-splash-theme')).toBe('dark');
    expect(node.textContent).not.toContain('학습 기록을 불러오는 중');
    expect(node.querySelector('.app-header')).toBeNull();

    await act(async () => finishStudy(json({ decks: [deck()], cards: [] })));
    expect(node.querySelector('.launch-splash')).toBeNull();
    expect(node.querySelector('.app-header')).not.toBeNull();
  });

  it('shows recovery actions when startup cannot finish within the loading timeout',async()=>{
    vi.useFakeTimers();
    try {
      const defaultFetch = vi.mocked(fetch).getMockImplementation()!;
      let studySignal: AbortSignal | null | undefined;
      vi.mocked(fetch).mockImplementation((path, options) => {
        if (!String(path).endsWith('/study')) return defaultFetch(path, options);
        studySignal = options?.signal;
        return new Promise((_, reject) => studySignal?.addEventListener('abort', () => reject(studySignal?.reason), { once: true }));
      });
      await render(<App />);
      expect(node.querySelector('.launch-splash')).not.toBeNull();

      await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
      expect(studySignal?.aborted).toBe(true);
      expect(node.querySelector('.launch-splash')).toBeNull();
      expect(node.querySelector('.account-restore [role="alert"]')).not.toBeNull();
      expect(node.querySelectorAll('.account-restore button')).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('restores account and library after startup without importing guest data',async()=>{
    await render();
    expect(state.restoring).toBe(false);
    expect(state.account?.id).toBe('account-a');
    expect(state.decks.map(value=>value.id)).toEqual(['deck-a']);
    expect(vi.mocked(fetch).mock.calls.filter(call=>String(call[0]).endsWith('/study/import'))).toHaveLength(0);
  });

  it('updates the access session after refresh while preserving the loaded library',async()=>{
    await render();
    const previous=state.decks;
    token='b';
    await act(async()=>{await refreshSession();});
    expect(state.token).toBe('b'.repeat(43));
    expect(state.decks).toBe(previous);
    expect(state.account?.id).toBe('account-a');
  });

  it('logout stays in guest mode instead of silently restoring the account',async()=>{
    await render();
    const refreshCount=vi.mocked(fetch).mock.calls.filter(call=>String(call[0]).endsWith('/auth/refresh')).length;
    await act(async()=>{await state.disconnect();});
    expect(state.account).toBeUndefined();
    expect(readSession()).toBeNull();
    expect(state.restoring).toBe(false);
    expect(vi.mocked(fetch).mock.calls.filter(call=>String(call[0]).endsWith('/auth/refresh'))).toHaveLength(refreshCount);
  });

  it('imports guest records only when selected and clears them after server confirmation',async()=>{
    const guestDeck=deck('guest-deck');
    writeGuestStudy({changed:true,data:{decks:[guestDeck],cards:[],logs:[]}});
    vi.mocked(fetch).mockImplementation(async path=>{
      if(String(path).endsWith('/auth/refresh')) return json({code:'SESSION_EXPIRED'},401);
      if(String(path).endsWith('/auth/login')) return json(session());
      if(String(path).endsWith('/study/import')) return new Response(null,{status:204});
      if(String(path).endsWith('/study')) return json({decks:[guestDeck],cards:[]});
      throw new Error('Unexpected test API');
    });
    await render();
    expect(state.account).toBeUndefined();
    let imported=false;
    await act(async()=>{imported=await state.connect('login','account-a@example.com','dummy-password','import');});
    expect(imported).toBe(true);
    expect(state.account?.id).toBe('account-a');
    expect(state.decks[0].id).toBe('guest-deck');
    expect(readGuestStudy().changed).toBe(false);
    expect(readGuestStudy().data.decks).toHaveLength(0);
  });

  it('preserves guest records and revokes the new session if import fails',async()=>{
    writeGuestStudy({changed:true,data:{decks:[deck('guest-deck')],cards:[],logs:[]}});
    vi.mocked(fetch).mockImplementation(async path=>{
      if(String(path).endsWith('/auth/refresh')) return json({code:'SESSION_EXPIRED'},401);
      if(String(path).endsWith('/auth/login')) return json(session());
      if(String(path).endsWith('/study/import')) return json({},500);
      if(String(path).endsWith('/auth/logout')) return new Response(null,{status:204});
      throw new Error('Unexpected test API');
    });
    await render();
    await act(async()=>{await expect(state.connect('login','account-a@example.com','dummy-password','import')).rejects.toThrow();});
    expect(readGuestStudy().changed).toBe(true);
    expect(readGuestStudy().data.decks[0].id).toBe('guest-deck');
    expect(state.account).toBeUndefined();
    expect(readSession()).toBeNull();
  });

  it('replaces the account library after a login event from another tab',async()=>{
    await render();
    vi.mocked(fetch).mockImplementation(async path=>{
      if(String(path).endsWith('/auth/refresh')) return json(session('b','account-b'));
      if(String(path).endsWith('/auth/me')) return json(session('b','account-b').account);
      if(String(path).endsWith('/study')) return json({decks:[deck('deck-b')],cards:[]});
      throw new Error('Unexpected test API');
    });
    await act(async()=>{
      localStorage.setItem('remory-account-hint',JSON.stringify(session('b','account-b').account));
      const event=JSON.stringify({id:'external-login-b',kind:'login'});
      localStorage.setItem('remory-auth-event',event);
      window.dispatchEvent(new StorageEvent('storage',{key:'remory-auth-event',newValue:event}));
    });
    expect(state.account?.id).toBe('account-b');
    expect(state.decks.map(value=>value.id)).toEqual(['deck-b']);
  });

  it('does not apply an old-account write after a cookie-only account switch during refresh',async()=>{
    await render();
    let resolveOld!:(value:Response)=>void;
    let oldDeck:unknown;
    vi.mocked(fetch).mockImplementation(async (path,options)=>{
      if(String(path).endsWith('/study/decks')) {
        oldDeck=JSON.parse(String(options?.body));
        return new Promise<Response>(resolve=>{resolveOld=resolve;});
      }
      if(String(path).endsWith('/auth/refresh')) return json(session('b','account-b'));
      if(String(path).endsWith('/auth/me')) return json(session('b','account-b').account);
      if(String(path).endsWith('/study')) return json({decks:[deck('deck-b')],cards:[]});
      throw new Error('Unexpected test API');
    });
    let pending!:ReturnType<typeof state.createDeck>;
    await act(async()=>{pending=state.createDeck({title:'old private deck',subtitle:'',theme:'blue',icon:'book'});});
    await act(async()=>{await refreshSession();});
    expect(state.account?.id).toBe('account-b');
    expect(state.decks.map(value=>value.id)).toEqual(['deck-b']);
    await act(async()=>{resolveOld(json(oldDeck));await pending;});
    expect(state.account?.id).toBe('account-b');
    expect(state.decks.map(value=>value.id)).toEqual(['deck-b']);
    expect(state.syncError).toBe('');
  });

  it('retains recovery information offline and lets the user explicitly continue as a guest',async()=>{
    localStorage.setItem('remory-account-hint',JSON.stringify(session().account));
    vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
    await render();
    expect(state.restoreError).toBe(true);
    expect(state.restoring).toBe(false);
    await act(async()=>{state.continueAsGuest();});
    expect(state.restoreError).toBe(false);
    expect(state.account).toBeUndefined();
    expect(localStorage.getItem('remory-logout-pending')).toBe('1');
  });
});
