import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { NativeGoogleSignInButton } from '../src/components/NativeGoogleSignInButton';
import { LanguageProvider } from '../src/i18n/LanguageProvider';

it('shows a retry message when Android cannot finish choosing an account and accepts a new attempt', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const onCredential = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
    clientId: 'remory-client.apps.googleusercontent.com', nonce: 'n'.repeat(43),
  }))));
  const bridge = { onmessage: null as ((event: { data: string }) => void) | null, postMessage: vi.fn() };
  window.RemoryAndroid = bridge;
  const element = document.createElement('div');
  document.body.append(element);
  const root = createRoot(element);

  function reply(data: { error?: string; credential?: string }) {
    const lastRequest = bridge.postMessage.mock.lastCall;
    const { id } = JSON.parse(String(lastRequest?.[0])) as { id: string };
    bridge.onmessage?.({ data: JSON.stringify({ id, ...data }) });
  }

  try {
    await act(async () => root.render(
      <LanguageProvider><NativeGoogleSignInButton onCredential={onCredential} /></LanguageProvider>,
    ));
    const button = element.querySelector('button')!;
    await act(async () => button.click());
    expect(button.disabled).toBe(true);
    await act(async () => reply({ error: 'CANCELED' }));
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Google 계정 선택이 완료되지 않았어요');
    expect(onCredential).not.toHaveBeenCalled();
    expect(button.disabled).toBe(false);

    await act(async () => button.click());
    expect(element.querySelector('[role="alert"]')).toBeNull();
    await act(async () => reply({ credential: 'test-credential' }));
    expect(onCredential).toHaveBeenCalledWith({ credential: 'test-credential', nonce: 'n'.repeat(43) });
    expect(button.disabled).toBe(false);
  } finally {
    await act(async () => root.unmount());
    element.remove();
    delete window.RemoryAndroid;
    vi.unstubAllGlobals();
  }
});
