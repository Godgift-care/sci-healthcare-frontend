'use client';

import { useRouter } from 'next/navigation';
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import useSWR from 'swr';

import { formatUsdc, toAmountInput, toBaseUnits } from '@/lib/amounts';
import { trackEvent } from '@/lib/analytics';
import { settleableVouchers } from '@/lib/batch-settle';
import type { VoucherStatus } from '@/lib/api';
import {
  monthlyEarnings,
  summariseDailyEarnings,
  summariseEarnings,
} from '@/lib/clinic-earnings';
import { explorerTx } from '@/lib/config';
import { humaniseError, REGISTRY_ERRORS } from '@/lib/errors';
import {
  useLiveUpdates,
  useProvider,
  useProviderReceipts,
  useProviderStats,
  useProviderVouchers,
  useVouchers,
} from '@/lib/hooks';
import { registry, voucher as protocol, type ProviderStanding } from '@/lib/protocol';
import {
  VOUCHER_STATUSES,
  filterVouchers,
  statusCounts,
} from '@/lib/voucher-filters';
import { useWallet } from '@/lib/wallet';
import { useVirtualList } from '@/lib/useVirtualList';
import { ClinicChecklist } from '@/components/ClinicChecklist';
import { OfflineClaimQueue } from '@/components/OfflineClaimQueue';
import { RecentVouchers } from '@/components/RecentVouchers';
import { Sep24Cashout } from '@/components/Sep24Cashout';
import { WidgetBoundary } from '@/components/WidgetBoundary';
import {
  ClinicAnalyticsSection,
  ClinicCapacitySection,
  ClinicDailySummarySection,
  ClinicDocumentsSection,
  ClinicEarningsSection,
  ClinicPriceScheduleSection,
  ClinicRegistrationSection,
  ClinicServiceManagerSection,
  ClinicVoucherQueueSection,
  STANDING_TEXT,
  useClinicDesk,
} from '@/components/clinic-desk';

import { useLocaleContext } from '@/i18n/LocaleContext';
import { useNow } from '@/lib/hooks/useNow';
import {
  clearClinicFormDraft,
  loadClinicFormDraft,
  saveClinicFormDraft,
} from '@/lib/clinic-form-draft';

type ClinicTab = 'desk' | 'analytics' | 'documents';

const CLINIC_TABS: Array<{ id: ClinicTab; labelKey: string }> = [
  { id: 'desk', labelKey: 'clinic.tabs.desk' },
  { id: 'analytics', labelKey: 'clinic.tabs.analytics' },
  { id: 'documents', labelKey: 'clinic.tabs.documents' },
];

export default function ClinicDeskPage() {
  const router = useRouter();
  const { address, signTransaction, connect } = useWallet();
  const { t, locale } = useLocaleContext();

  const [busy, setBusy] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const toast = useToast();

  const [name, setName] = useState('');
  const [country, setCountry] = useState('');
  const [code, setCode] = useState('');
  const [label, setLabel] = useState('');
  const [price, setPrice] = useState('');
  const [draftSaveAvailable, setDraftSaveAvailable] = useState(true);
  const [draftRestoredFor, setDraftRestoredFor] = useState<string | null>(null);
  // Delisting takes a second click, like disputing.
  const [confirmRemove, setConfirmRemove] = useState<number | null>(null);
  // Incoming-voucher filters. A clerk reads one number off a patient's pass,
  // so the list narrows by status and by that number, together.
  const [statusFilter, setStatusFilter] = useState<VoucherStatus | null>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!address) {
      setDraftRestoredFor(null);
      return;
    }
    const draft = loadClinicFormDraft(address);
    setName(draft?.name ?? '');
    setCountry(draft?.country ?? '');
    setCode(draft?.code ?? '');
    setLabel(draft?.label ?? '');
    setPrice(draft?.price ?? '');
    setDraftRestoredFor(address.toLowerCase());
  }, [address]);

  useEffect(() => {
    if (!address || draftRestoredFor !== address.toLowerCase()) return;
    setDraftSaveAvailable(
      saveClinicFormDraft(address, { name, country, code, label, price }),
    );
  }, [address, code, country, draftRestoredFor, label, name, price]);

  // Settling every due voucher in one go, with progress and a summary.
  const [settleAllBusy, setSettleAllBusy] = useState(false);
  const [settleProgress, setSettleProgress] = useState<{
    done: number;
    total: number;
    currentId: string;
  } | null>(null);
  const [settleSummary, setSettleSummary] = useState<{
    settled: string[];
    failed: { id: string; error: string }[];
  } | null>(null);

  // SWR cached reads (#63)
  const { provider, mutate: mutateProvider } = useProvider(address);
  const { vouchers, mutate: mutateVouchers } = useVouchers(
    address ? { provider: address } : null,
  );
  const { data: status, mutate: mutateStatus } = useSWR(
    address ? ['registry:status', address] : null,
    () => registry.providerStatus(address!),
  );

  const standing: Standing =
    status !== undefined
      ? (status ?? 'Unregistered')
      : provider
        ? provider.status
        : null;

  // Only a registered clinic has statistics to read; an unregistered wallet
  // would get a 404 from the endpoint on every page load.
  const earningsAddress = standing && standing !== 'Unregistered' ? address : null;
  const {
    stats: clinicStats,
    error: statsError,
    mutate: mutateStats,
  } = useProviderStats(earningsAddress);
  const {
    vouchers: earningsVouchers,
    error: earningsError,
    isLoading: earningsLoading,
    mutate: mutateEarningsVouchers,
  } = useProviderVouchers(earningsAddress);
  const {
    receipts: earningsReceipts,
    error: receiptsError,
    isLoading: receiptsLoading,
    mutate: mutateEarningsReceipts,
  } = useProviderReceipts(earningsAddress);

  const earnings = useMemo(() => summariseEarnings(earningsVouchers), [earningsVouchers]);
  const months = useMemo(() => monthlyEarnings(earningsVouchers), [earningsVouchers]);
  const now = useNow();
  const timeZone = useSyncExternalStore(
    subscribeToTimeZone,
    getBrowserTimeZone,
    getServerTimeZone,
  );
  const dailyEarnings = useMemo(
    () =>
      timeZone
        ? summariseDailyEarnings(earningsVouchers, earningsReceipts, new Date(now), timeZone)
        : null,
    [earningsVouchers, earningsReceipts, now, timeZone],
  );
  // Distinguish "nothing earned yet" from "the vouchers could not be read":
  // the first is worth showing as zero, the second is not.
  const earningsReady = !earningsLoading && !earningsError;

  // Live SSE stream with automatic fallback to polling (#64)
  useLiveUpdates({ providerAddress: address ?? undefined });

  const refreshAll = () => {
    void mutateProvider();
    void mutateVouchers();
    void mutateStatus();
    void mutateStats();
    void mutateEarningsVouchers();
    void mutateEarningsReceipts();
  };

  const services = (provider?.services ?? []).filter((s) => s.active !== false);

  // Vouchers past their dispute window, in list order. Everything else is
  // left alone: a voucher still inside its window cannot be settled, and a
  // batch must not try.
  const settleable = settleableVouchers(vouchers);

  // Counts cover the whole inbox, not the current search, so the tabs stay a
  // map of what is waiting rather than shrinking as a number is typed.
  const counts = statusCounts(vouchers);
  const statusTabs = VOUCHER_STATUSES.filter(
    (s) => counts[s] > 0 || s === statusFilter,
  );
  const deferredSearch = useDeferredValue(search);
  const visibleVouchers = useMemo(
    () =>
      filterVouchers(vouchers, {
        status: statusFilter,
        clinic: null,
        search: deferredSearch,
      }),
    [vouchers, statusFilter, deferredSearch],
  );
  const filtering = statusFilter !== null || search.trim() !== '';

  const {
    containerRef: clinicListRef,
    virtualItems: clinicVirtualItems,
    totalCount: clinicTotalCount,
    paddingTop: clinicPaddingTop,
    paddingBottom: clinicPaddingBottom,
    isVirtual: clinicIsVirtual,
  } = useVirtualList(visibleVouchers);

  async function settleAll() {
    if (!address) return void connect();
    const due = settleableVouchers(vouchers);
    if (due.length === 0) return;

    setSettleAllBusy(true);
    setSettleSummary(null);
    setSettleProgress({ done: 0, total: due.length, currentId: due[0].id });
    try {
      newPrice = toBaseUnits(scheduledPrice);
    } catch {
      toast.error(t('clinic.priceSchedulePrice'));
      return;
    }
    if (!scheduledCode || newPrice <= 0n) {
      toast.error(t('clinic.priceSchedulePrice'));
      return;
    }
    void submit(() =>
      registry.scheduleServicePrice(
        address!,
        Number(scheduledCode),
        newPrice,
        effectiveAt,
        signTransaction,
        (done, total, currentId) => setSettleProgress({ done, total, currentId }),
      );
      // One funnel event per voucher actually released, names only.
      settled.forEach(() => trackEvent('voucher_settled'));
      setSettleSummary({
        settled,
        failed: failed.map((f) => ({
          id: f.id,
          error: humaniseError(f.error, undefined, locale),
        })),
      });
    } catch (err) {
      toast.error(humaniseError(err, undefined, locale));
    } finally {
      setSettleProgress(null);
      setSettleAllBusy(false);
      refreshAll();
    }
  }

  async function submit(
    fn: () => Promise<{ hash: string }>,
    table = REGISTRY_ERRORS,
    onSuccess?: () => void,
  ) {
    if (!address) return void connect();
    setBusy(true);
    try {
      const res = await fn();
      onSuccess?.();
      setConfirmRemove(null);
      refreshAll();
      toast.success(
        <>
          {t('common.submitted')}{' '}
          <ExplorerLink href={explorerTx(res.hash)}>{t('common.viewTransaction')}</ExplorerLink>{' '}
          {t('common.indexerCatchUp')}
        </>,
      );
    } catch (err) {
      toast.error(humaniseError(err, table, locale));
    } finally {
      setBusy(false);
    }
  }

  function edit(s: { code: number; label: string; price: string }) {
    setCode(String(s.code));
    setLabel(s.label);
    setPrice(toAmountInput(s.price));
  }

  if (!address) {
    return <Empty>{t('clinic.connectWallet')}</Empty>;
  }

  const editing = services.some((s) => String(s.code) === code);

  // Counts cover the whole inbox, not the current search, so the tabs stay a
  // map of what is waiting rather than shrinking as a number is typed.
  const counts = statusCounts(vouchers);
  const statusTabs = VOUCHER_STATUSES.filter(
    (s) => counts[s] > 0 || s === statusFilter,
  );
  const visibleVouchers = filterVouchers(vouchers, {
    status: statusFilter,
    clinic: null,
    search,
  });
  const filtering = statusFilter !== null || search.trim() !== '';

  function clearFilters() {
    setStatusFilter(null);
    setSearch('');
  }

  return (
    <div className="clinic-desk-page space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{d.t('clinic.title')}</h1>
          <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
            {d.standing === null ? d.t('clinic.checking') : STANDING_TEXT[d.standing]}
          </p>
          {d.standing !== null &&
            d.standing !== 'Unregistered' &&
            d.capacity !== undefined && (
              <p
                className={`mt-1 text-sm font-medium ${
                  d.full
                    ? 'text-[var(--color-danger)]'
                    : 'text-[var(--color-brand)]'
                }`}
              >
                {d.full
                  ? d.t('clinic.capacityFull')
                  : d.capacity === 0
                    ? d.t('clinic.capacityUnlimitedShort', {
                        open: d.outstanding ?? 0,
                      })
                    : d.t('clinic.capacityOutstanding', {
                        open: d.outstanding ?? 0,
                        max: d.capacity,
                      })}
              </p>
            )}
        </div>
        <div>
          <Button
            variant="ghost"
            onClick={() => d.setScannerOpen(true)}
            className="flex items-center gap-1.5"
            aria-label="Scan voucher QR code"
          >
            <svg
              aria-hidden="true"
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="3" width="7" height="7" />
              <rect x="14" y="3" width="7" height="7" />
              <rect x="14" y="14" width="7" height="7" />
              <rect x="3" y="14" width="7" height="7" />
            </svg>
            <span>{d.t('clinic.scanVoucherQr')}</span>
          </Button>
        </div>
      </div>

      {d.scannerOpen && (
        <WidgetBoundary label="The scanner">
          <QrScannerModal
            open={d.scannerOpen}
            onClose={() => d.setScannerOpen(false)}
            onScan={(voucherId, presenceSecret) => {
              d.setScannerOpen(false);
              // The code stays in memory; it is never put in a URL or stored.
              if (presenceSecret) {
                saveScannedPresenceCode(voucherId, presenceSecret);
              }
              d.router.push(`/vouchers/${voucherId}`);
            }}
          />
        </WidgetBoundary>
      )}

      <div role="group" aria-label={d.t('clinic.tabs.label')} className="flex flex-wrap gap-2">
        {CLINIC_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`inline-flex max-sm:min-h-11 items-center rounded-full border px-4 py-1.5 text-sm font-medium transition ${
              tab === item.id
                ? 'border-transparent bg-[var(--color-brand)] text-[var(--color-brand-text)]'
                : 'border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-ink-soft)] hover:bg-[var(--color-canvas)] hover:text-[var(--color-ink)]'
            }`}
          >
            {d.t(item.labelKey)}
          </button>
        ))}
      </div>

      {tab === 'analytics' && (
        <ClinicAnalyticsSection
          vouchers={d.earningsVouchers}
          receipts={d.earningsReceipts}
          now={d.now}
          t={d.t}
        />
      )}

      {tab === 'documents' && (
        <ClinicDocumentsSection clinicAddress={d.address} t={d.t} />
      )}

      {tab === 'desk' && (
        <>
      {d.standing !== null && (d.standing === 'Unregistered' || d.provider !== null) && (
        <ClinicChecklist
          status={d.standing}
          services={d.provider?.services ?? []}
          vouchers={d.earningsVouchers}
        />
      )}
      <RecentVouchers />
      <OfflineClaimQueue />

      {d.standing !== null && d.standing !== 'Unregistered' && (
        <ClinicDailySummarySection
          dailyEarnings={d.dailyEarnings}
          earningsLoading={d.loadingEarnings}
          receiptsLoading={d.receiptsLoading}
          earningsError={d.earningsError}
          receiptsError={d.receiptsError}
          now={d.now}
          timeZone={d.timeZone}
          locale={d.locale}
          t={d.t}
        />
      )}

      {d.standing !== null && d.standing !== 'Unregistered' && (
        <div className="space-y-3">
          <ClinicEarningsSection
            clinicStats={d.stats}
            earnings={d.earnings}
            earningsReady={!d.loadingEarnings && d.earnings !== null}
            earningsLoading={d.loadingEarnings}
            statsError={d.statsError}
            earningsError={d.earningsError}
            months={d.months}
            locale={d.locale}
            t={d.t}
          />
          <Link href="/clinic/earnings" className="inline-block text-sm underline">
            {d.t('earningsPage.viewHistory')}
          </Link>
        </div>
      )}

      {d.standing === 'Unregistered' && (
        <ClinicRegistrationSection
          name={d.name}
          setName={d.setName}
          country={d.country}
          setCountry={d.setCountry}
          submitting={d.busy}
          registerClinic={() =>
            void d.submit(() =>
              registry.registerProvider(d.address!, d.name, d.country, d.signTransaction!),
            )
          }
          t={d.t}
        />
      )}

      {standing === 'Unregistered' && (
        <Card className="space-y-3 p-5">
          <h2 className="font-medium">{t('clinic.registerTitle')}</h2>
          <p className="text-xs text-[var(--color-ink-soft)]">
            {draftSaveAvailable
              ? 'Your clinic form is saved on this device as you type. No patient information is included.'
              : 'Your clinic form could not be saved in this browser.'}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('clinic.clinicName')}
              className="rounded-lg border border-[var(--color-line)] px-3 py-2 text-sm"
            />
            <input
              value={country}
              onChange={(e) => setCountry(e.target.value.toUpperCase().slice(0, 2))}
              placeholder={t('clinic.countryCode')}
              className="rounded-lg border border-[var(--color-line)] px-3 py-2 text-sm"
            />
          </div>
          <Button
            disabled={busy || !name || country.length !== 2}
            onClick={() =>
              void submit(
                () =>
                  registry.registerProvider(
                    address,
                    name,
                    country,
                    signTransaction,
                  ),
                REGISTRY_ERRORS,
                () => {
                  clearClinicFormDraft(address);
                  setName('');
                  setCountry('');
                },
              )
            }
          >
            {busy ? t('common.confirming') : t('clinic.register')}
          </Button>
        </Card>
      )}

      {d.standing === 'Active' && (
        <ClinicCapacitySection
          capacity={d.capacity}
          submitting={d.busy}
          onSave={(maxOutstanding) =>
            void d.submit(() =>
              registry.setCapacity(
                d.address!,
                maxOutstanding,
                d.signTransaction!,
              ),
            )
          }
          t={d.t}
        />
      )}

      {standing === 'Active' && (
        <Card className="space-y-3 p-5">
          <h2 className="font-medium">
            {editing ? t('clinic.updateService', { code }) : t('clinic.listService')}
          </h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              placeholder={t('clinic.codePlaceholder')}
              className="rounded-lg border border-[var(--color-line)] px-3 py-2 text-sm"
            />
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={t('clinic.labelPlaceholder')}
              className="rounded-lg border border-[var(--color-line)] px-3 py-2 text-sm sm:col-span-2"
            />
          </div>
          <input
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder={t('clinic.pricePlaceholder')}
            className="mono w-full rounded-lg border border-[var(--color-line)] px-3 py-2 text-sm"
          />
          <p className="text-xs text-[var(--color-ink-soft)]">
            {t('clinic.serviceNote')}
          </p>
          <p className="text-xs text-[var(--color-ink-soft)]">
            {draftSaveAvailable
              ? 'Your service form is saved on this device as you type.'
              : 'Your service form could not be saved in this browser.'}
          </p>
          <Button
            disabled={busy || !code || !label || !price}
            onClick={() =>
              void submit(
                () =>
                  registry.upsertService(
                    address,
                    Number(code),
                    label,
                    toBaseUnits(price),
                    signTransaction,
                  ),
                REGISTRY_ERRORS,
                () => clearClinicFormDraft(address),
              )
            }
          >
            {busy ? t('common.confirming') : editing ? t('clinic.updateService', { code }) : t('clinic.listService')}
          </Button>
        </Card>
      )}

      {d.standing === 'Active' && d.provider?.country && (
        <Sep24Cashout
          account={d.address}
          country={d.provider.country}
          signTransaction={d.signTransaction!}
        />
      )}

      <ClinicVoucherQueueSection
        vouchers={d.vouchers}
        visibleVouchers={d.visibleVouchers}
        settleable={d.settleable}
        settleAllBusy={d.settleAllBusy}
        settleProgress={d.settleProgress}
        settleSummary={d.settleSummary}
        statusFilter={d.statusFilter}
        setStatusFilter={d.setStatusFilter}
        statusTabs={d.statusTabs}
        counts={d.counts}
        search={d.search}
        setSearch={d.setSearch}
        filtering={d.filtering}
        clearFilters={d.clearFilters}
        onSettleAll={() => void d.settleAll()}
        onDone={d.refreshAll}
        t={d.t}
      />
        </>
      )}
    </div>
  );
}
