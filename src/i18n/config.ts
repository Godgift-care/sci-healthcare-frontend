import en from '@/messages/en.json';
import fr from '@/messages/fr.json';
import ha from '@/messages/ha.json';
import sw from '@/messages/sw.json';
import yo from '@/messages/yo.json';

export const locales = ['en', 'fr', 'sw', 'yo', 'ha'] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = 'en';

/** Whether a value (a stored locale, a cookie) is one we support. */
export function isLocale(value: unknown): value is Locale {
  return (
    typeof value === 'string' && (locales as readonly string[]).includes(value)
  );
}

/** Message catalog, English as base with allowlisted keys. Extra keys permitted. */
export type Messages = Record<Locale, Record<string, unknown>>;

/**
 * Catalogues still being translated (#5). Their missing strings show in
 * English, which `translate` already does key by key; merging here says so in
 * one place and ships no duplicated English text in the bundle. Take a locale
 * off this list once its catalogue is complete, and the catalogue test holds
 * it to every English key again.
 */
export const PARTIAL_LOCALES: readonly Locale[] = ['yo', 'ha'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `catalogue` over `base`, key by key, so every base key is present. */
function withFallback(
  catalogue: Record<string, unknown>,
  base: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(catalogue)) {
    const fallback = base[key];
    merged[key] =
      isRecord(value) && isRecord(fallback) ? withFallback(value, fallback) : value;
  }
  return merged;
}

/** Message catalog, English as the base with optional extra keys. */
export const messages: Messages = {
  en,
  fr,
  sw,
  yo: withFallback(yo, en),
  ha: withFallback(ha, en),
};

export const localeLabels: Record<Locale, string> = {
  en: 'English',
  fr: 'Français',
  sw: 'Kiswahili',
  yo: 'Yorùbá',
  ha: 'Hausa',
} as const;

export const localeNumberFormats: Record<Locale, string> = {
  en: 'en-US',
  fr: 'fr-FR',
  sw: 'sw-KE',
  yo: 'yo-NG',
  ha: 'ha-NG',
};

export const localeDateFormats: Record<Locale, string> = {
  en: 'en-GB',
  fr: 'fr-FR',
  sw: 'sw-KE',
  yo: 'yo-NG',
  ha: 'ha-NG',
};
