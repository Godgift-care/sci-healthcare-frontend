import { getStorageItem, STORAGE_KEYS } from './storage';

/**
 * The passkey wallet's id and its remembered address.
 *
 * Kept apart from ./passkey, which pulls in the Stellar SDK: the app shell
 * (the wallet provider and the header's connect button) only needs to name
 * the wallet and restore its address, so importing these from here keeps the
 * SDK out of every page's first load (#342). ./passkey re-exports both.
 */
export const PASSKEY_WALLET_ID = 'passkey-smart-wallet';

export function getStoredPasskeyAddress(): string | null {
  if (typeof window === 'undefined') return null;
  return getStorageItem(STORAGE_KEYS.PASSKEY_ADDR);
}
