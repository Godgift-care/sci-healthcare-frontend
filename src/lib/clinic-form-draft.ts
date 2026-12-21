export type ClinicFormDraft = {
  name: string;
  country: string;
  code: string;
  label: string;
  price: string;
};

const PREFIX = 'sci:clinic-form-draft:';

function getStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function draftKey(walletAddress: string): string {
  return `${PREFIX}${walletAddress.trim().toLowerCase()}`;
}

export function loadClinicFormDraft(
  walletAddress: string,
): ClinicFormDraft | null {
  const storage = getStorage();
  if (!storage || !walletAddress.trim()) return null;
  try {
    const raw = storage.getItem(draftKey(walletAddress));
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return null;
    const draft = value as Record<string, unknown>;
    if (
      typeof draft.name !== 'string' ||
      typeof draft.country !== 'string' ||
      typeof draft.code !== 'string' ||
      typeof draft.label !== 'string' ||
      typeof draft.price !== 'string'
    ) {
      storage.removeItem(draftKey(walletAddress));
      return null;
    }
    return {
      name: draft.name.slice(0, 120),
      country: draft.country.slice(0, 2).toUpperCase(),
      code: draft.code.slice(0, 10).replace(/\D/g, ''),
      label: draft.label.slice(0, 120),
      price: draft.price.slice(0, 32),
    };
  } catch {
    return null;
  }
}

export function saveClinicFormDraft(
  walletAddress: string,
  draft: ClinicFormDraft,
): boolean {
  const storage = getStorage();
  if (!storage || !walletAddress.trim()) return false;
  try {
    const normalized: ClinicFormDraft = {
      name: draft.name.slice(0, 120),
      country: draft.country.slice(0, 2).toUpperCase(),
      code: draft.code.slice(0, 10).replace(/\D/g, ''),
      label: draft.label.slice(0, 120),
      price: draft.price.slice(0, 32),
    };
    const key = draftKey(walletAddress);
    if (Object.values(normalized).every((value) => value === '')) {
      storage.removeItem(key);
    } else {
      storage.setItem(key, JSON.stringify(normalized));
    }
    return true;
  } catch {
    return false;
  }
}

export function clearClinicFormDraft(walletAddress: string): boolean {
  const storage = getStorage();
  if (!storage || !walletAddress.trim()) return false;
  try {
    storage.removeItem(draftKey(walletAddress));
    return true;
  } catch {
    return false;
  }
}
