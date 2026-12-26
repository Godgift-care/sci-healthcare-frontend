import { readFileSync } from 'node:fs';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { STORAGE_KEYS } from './storage';
import { getStoredTheme, setTheme, subscribeTheme, THEME_INIT_SCRIPT } from './theme';

/**
 * The pre-paint theme script moved from an inline `dangerouslySetInnerHTML`
 * to the static file `public/theme-init.js` (#147): React renders inline
 * script content through `innerHTML`, a Trusted Types sink. Two copies now
 * exist, so this pins them together — a change to one without the other
 * would silently break the "no flash of the wrong theme" guarantee.
 */
describe('theme init script', () => {
  const served = readFileSync(
    new URL('../../public/theme-init.js', import.meta.url),
    'utf8',
  ).trimEnd();

  it('is served verbatim as public/theme-init.js', () => {
    expect(served).toBe(THEME_INIT_SCRIPT);
  });

  it('reads the stored override and applies it before paint', () => {
    expect(served).toContain("localStorage.getItem('sci-theme')");
    expect(served).toContain('document.documentElement.dataset.theme');
    expect(served).toContain('prefers-color-scheme: dark');
  });

  it('marks a dismissed testnet notice before paint', () => {
    expect(served).toContain(
      `localStorage.getItem('${STORAGE_KEYS.TESTNET_ACK}')==='1'`,
    );
    expect(served).toContain("dataset.testnetNotice='dismissed'");
  });

  it('cannot throw when storage is unavailable', () => {
    expect(served.startsWith('try{')).toBe(true);
    expect(served.endsWith('}catch{}')).toBe(true);
  });
});

describe('following the system theme', () => {
  afterEach(() => vi.unstubAllGlobals());

  function fakeBrowser() {
    const store = new Map<string, string>();
    const media = Object.assign(new EventTarget(), { matches: false });
    const win = Object.assign(new EventTarget(), {
      matchMedia: () => media,
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key),
      },
    });
    const dataset: { theme?: string } = {};
    vi.stubGlobal('window', win);
    vi.stubGlobal('localStorage', win.localStorage);
    vi.stubGlobal('document', { documentElement: { dataset } });
    const setSystemDark = (dark: boolean) => {
      media.matches = dark;
      media.dispatchEvent(new Event('change'));
    };
    return { dataset, setSystemDark };
  }

  it('repaints when the OS theme changes, unless the user chose otherwise', () => {
    const { dataset, setSystemDark } = fakeBrowser();
    const stop = subscribeTheme(() => {});

    setSystemDark(true);
    expect(dataset.theme).toBe('dark');

    setTheme('light');
    setSystemDark(true);
    expect(dataset.theme).toBe('light');
    stop();
  });

  it('drops the override when the chosen theme matches the system', () => {
    fakeBrowser();

    setTheme('dark');
    expect(getStoredTheme()).toBe('dark');
    setTheme('light');
    expect(getStoredTheme()).toBeNull();
  });
});
