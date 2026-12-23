'use client';

import { useState } from 'react';
import { useDirectory } from '@/lib/hooks';
import { ClinicCard } from '@/components/ClinicCard';
import { Empty, Card } from '@/components/ui';
import { useLocaleContext } from '@/i18n/LocaleContext';

export function DirectoryPage() {
  const { t } = useLocaleContext();
  const [search, setSearch] = useState('');
  const { providers, isLoading } = useDirectory();

  const filtered = (providers ?? []).filter((p) =>
    p.name.toLowerCase().includes(search.toLowerCase()) ||
    p.country.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t('nav.directory')}</h1>
          <p className="text-sm text-[var(--color-ink-soft)]">
            Browse verified clinics and healthcare providers.
          </p>
        </div>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search clinics..."
          className="mono w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm sm:max-w-xs"
        />
      </div>

      {isLoading ? (
        <Card className="p-8 text-center text-sm text-[var(--color-ink-soft)]">Loading directory...</Card>
      ) : filtered.length === 0 ? (
        <Empty>No clinics found.</Empty>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((p) => (
            <ClinicCard key={p.address} provider={p} />
          ))}
        </div>
      )}
    </div>
  );
}
