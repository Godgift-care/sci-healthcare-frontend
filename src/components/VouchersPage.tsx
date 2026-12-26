'use client';

import { useVouchers } from '@/lib/hooks';
import { useWallet } from '@/lib/wallet';
import { VoucherRow } from '@/components/VoucherRow';
import { Empty, Card } from '@/components/ui';
import { useLocaleContext } from '@/i18n/LocaleContext';

export function VouchersPage() {
  const { t } = useLocaleContext();
  const { address } = useWallet();
  const { vouchers, isLoading } = useVouchers(address ? { funder: address } : null);

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t('nav.myVouchers')}</h1>
        <p className="text-sm text-[var(--color-ink-soft)]">
          View and manage your healthcare vouchers.
        </p>
      </div>

      {!address ? (
        <Card className="p-8 text-center text-sm text-[var(--color-ink-soft)]">
          Please connect your wallet to view your vouchers.
        </Card>
      ) : isLoading ? (
        <Card className="p-8 text-center text-sm text-[var(--color-ink-soft)]">Loading vouchers...</Card>
      ) : vouchers.length === 0 ? (
        <Empty>No vouchers found.</Empty>
      ) : (
        <div className="space-y-3">
          {vouchers.map((v) => (
            <VoucherRow key={v.id} v={v} />
          ))}
        </div>
      )}
    </div>
  );
}
