import Link from 'next/link';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import type { DashboardMetrics } from '@ajooba/contracts';
import {
  EmptyState,
  PageHeader,
  Panel,
  WindowTabs,
} from '@/components/layout/page-header';
import { BarSeries, ProportionBar, Sparkline } from '@/components/ui/charts';
import { Figure } from '@/components/ui/metric';
import { Status, orderStatusTone } from '@/components/ui/status';
import {
  OpsApiError,
  fetchCustomers,
  fetchDashboard,
  type CustomerRow,
  type Page,
} from '@/lib/ops';
import { compact, dateOnly, dateTime, relativeTime, rupees } from '@/lib/format';
import { adminEnv } from '@/lib/env';

export const dynamic = 'force-dynamic';

const WINDOWS = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
] as const;

function readDays(raw: string | string[] | undefined): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const parsed = Number(value);
  return WINDOWS.some((window) => window.days === parsed) ? parsed : 30;
}

function seriesOf(metrics: DashboardMetrics, key: 'orders' | 'revenue'): number[] {
  return metrics.daily.map((day) => day[key]);
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const days = readDays(params.days);

  let metrics: DashboardMetrics | null = null;
  let recentCustomers: Page<CustomerRow> | null = null;
  let failure: string | null = null;

  try {
    metrics = await fetchDashboard(days);
  } catch (error) {
    failure =
      error instanceof OpsApiError
        ? error.message
        : 'The dashboard could not be loaded. This is unexpected.';
  }

  if (metrics) {
    try {
      recentCustomers = await fetchCustomers({ pageSize: 5 });
    } catch {
      recentCustomers = null;
    }
  }

  if (failure || !metrics) {
    return (
      <>
        <PageHeader
          eyebrow="Overview"
          title="Trading summary"
          description="Live trading figures, read from the orders and returns in this environment."
        />
        <div className="page-body">
          <div className="joy-card p-6" role="alert">
            <p className="font-serif text-[1.375rem] text-ink-900">
              The dashboard could not be read
            </p>
            <p className="step-sm mt-2 max-w-2xl text-ink-600">{failure}</p>
            <p className="step-sm mt-2 max-w-2xl text-ink-400">
              Nothing has been changed. Reload once the API is answering.
            </p>
            <Link href="/" className="btn btn-primary btn-sm mt-5">
              Retry
            </Link>
          </div>
        </div>
      </>
    );
  }

  const hasOrders = metrics.totalOrders > 0;
  const revenueSeries = seriesOf(metrics, 'revenue');
  const orderSeries = seriesOf(metrics, 'orders');
  const totalStatusOrders =
    metrics.pendingOrders +
    metrics.processingOrders +
    metrics.shippedOrders +
    metrics.completedOrders +
    metrics.cancelledOrders;

  const attentionCount = metrics.pendingOrders + metrics.openReturns;
  const inProgressCount = metrics.processingOrders + metrics.shippedOrders;

  return (
    <>
      <header className="bg-white">
        <div className="container-page pb-2 pt-5 md:pb-3 md:pt-10">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between md:gap-10">
            <div className="min-w-0">
              <p className="label-cap mb-1.5">
                {days}-day overview · Read {relativeTime(metrics.generatedAt)}
              </p>
              <h1 className="step-lg max-w-[22ch] text-ink-900">
                {attentionCount > 0 ? (
                  <>
                    {attentionCount} {attentionCount === 1 ? 'order or return' : 'items'} awaiting{' '}
                    <em className="italic text-rose-700">action</em>
                  </>
                ) : hasOrders ? (
                  <>
                    Live trading across{' '}
                    <em className="italic text-rose-700">{compact(metrics.totalOrders)}</em> orders
                  </>
                ) : (
                  <>
                    Storefront is <em className="italic text-rose-700">live</em> and ready
                  </>
                )}
              </h1>
            </div>

            <div className="flex w-full shrink-0 items-center md:w-auto">
              <WindowTabs
                windows={WINDOWS}
                active={days}
                hrefFor={(nextDays) => (nextDays === 30 ? '/' : `/?days=${nextDays}`)}
              />
            </div>
          </div>
        </div>
      </header>

      <div className="page-body animate-rise space-y-5 md:space-y-8">
        {/* ---- Quiet attention strip when items await action ------------ */}
        {attentionCount > 0 ? (
          <div className="flex flex-col gap-3 rounded-[16px] bg-rose-50 px-5 py-4 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-3">
              <span className="h-2 w-2 shrink-0 rounded-full bg-rose-600" aria-hidden="true" />
              <p className="text-[0.9375rem] text-ink-800">
                {metrics.pendingOrders > 0 ? (
                  <span>
                    <strong className="font-medium">{metrics.pendingOrders}</strong>{' '}
                    {metrics.pendingOrders === 1 ? 'order awaiting' : 'orders awaiting'} confirmation
                  </span>
                ) : null}
                {metrics.pendingOrders > 0 && metrics.openReturns > 0 ? (
                  <span className="mx-2 text-ink-300">·</span>
                ) : null}
                {metrics.openReturns > 0 ? (
                  <span>
                    <strong className="font-medium">{metrics.openReturns}</strong> open{' '}
                    {metrics.openReturns === 1 ? 'return' : 'returns'}
                  </span>
                ) : null}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {metrics.pendingOrders > 0 ? (
                <Link href="/orders?status=placed" className="btn btn-primary btn-sm">
                  Review orders
                  <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                </Link>
              ) : null}
              {metrics.openReturns > 0 ? (
                <Link href="/returns" className="btn btn-secondary btn-sm">
                  Review returns
                  <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                </Link>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* ---- Asymmetric Hero: 1 flat Espresso Statement + 2 Light Cards --- */}
        <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12 lg:gap-6">
          {/* Dominant Revenue Statement Card — deep & completely flat */}
          <section className="joy-hero-dark flex flex-col justify-between p-5 sm:p-6 md:p-8 lg:col-span-6">
            <div>
              <div className="flex items-baseline justify-between gap-4">
                <p className="text-[0.8125rem] font-normal text-white/60">
                  Revenue · Paid orders ({days} days)
                </p>
                <span className="text-[0.75rem] text-white/45">
                  {dateTime(metrics.generatedAt)}
                </span>
              </div>
              <p className="metric-lead mt-4 text-white">{rupees(metrics.totalRevenue)}</p>
              <p className="mt-2 text-[0.875rem] text-white/60">
                {hasOrders
                  ? `Peak day ${rupees(Math.max(...revenueSeries, 0))} · Quietest ${rupees(Math.min(...revenueSeries, 0))}`
                  : 'No paid orders recorded in this window yet.'}
              </p>
            </div>

            <div className="mt-7 border-t border-white/10 pt-5">
              <Sparkline
                data={revenueSeries}
                height={56}
                stroke="rgba(255, 255, 255, 0.78)"
                fill="rgba(255, 255, 255, 0.08)"
                ringColor="#181512"
              />
            </div>
          </section>

          {/* Secondary Card 1: Order Volume & Mix */}
          <section className="joy-card flex flex-col justify-between p-5 sm:p-6 md:p-7 lg:col-span-3">
            <div>
              <p className="text-[0.8125rem] text-ink-400">Orders</p>
              <p className="metric-value mt-2.5 text-ink-900">{compact(metrics.totalOrders)}</p>
            </div>

            <div className="mt-6">
              <Figure label="Completed" value={String(metrics.completedOrders)} />
              <Figure label="In progress" value={String(inProgressCount)} />
              <Figure
                label="Cancelled"
                value={String(metrics.cancelledOrders)}
                tone={metrics.cancelledOrders > 0 ? 'fault' : 'default'}
              />
            </div>
          </section>

          {/* Secondary Card 2: Average Order Value & Output */}
          <section className="joy-card flex flex-col justify-between p-5 sm:p-6 md:p-7 lg:col-span-3">
            <div>
              <p className="text-[0.8125rem] text-ink-400">Average order</p>
              <p className="metric-value mt-2.5 text-ink-900">
                {rupees(metrics.averageOrderValue)}
              </p>
            </div>

            <div className="mt-6">
              <Figure label="Units sold" value={compact(metrics.totalUnitsSold)} />
              <Figure
                label="Open returns"
                value={String(metrics.openReturns)}
                tone={metrics.openReturns > 0 ? 'waiting' : 'default'}
              />
              <Figure
                label="Refunded"
                value={rupees(metrics.refundedAmount)}
                tone={metrics.refundedAmount > 0 ? 'fault' : 'default'}
              />
            </div>
          </section>
        </div>

        {/* ---- Order Cadence & Fulfillment Status ----------------------- */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Panel
            title="Daily order cadence"
            description={`Daily volume across the last ${days} days.`}
            className="lg:col-span-7"
          >
            <BarSeries
              data={orderSeries}
              height={116}
              labels={metrics.daily.map((day) => `${dateOnly(day.date)} — ${day.orders} orders`)}
              emptyLabel="No orders were placed in this window."
              barClassName="bg-rose-500"
            />
          </Panel>

          <Panel
            title="Order status split"
            description={`${compact(totalStatusOrders)} orders tracked in this window.`}
            className="lg:col-span-5"
          >
            {totalStatusOrders === 0 ? (
              <EmptyState
                title="No orders yet"
                description="Statuses appear automatically as soon as the first order arrives."
                className="px-0 py-8"
              />
            ) : (
              <>
                <ProportionBar
                  segments={[
                    { label: 'Placed', value: metrics.pendingOrders, className: 'bg-rose-400' },
                    {
                      label: 'Processing',
                      value: metrics.processingOrders,
                      className: 'bg-ink-900',
                    },
                    { label: 'Shipped', value: metrics.shippedOrders, className: 'bg-rose-600' },
                    { label: 'Completed', value: metrics.completedOrders, className: 'bg-ink-300' },
                    {
                      label: 'Cancelled',
                      value: metrics.cancelledOrders,
                      className: 'bg-claret-600',
                    },
                  ]}
                />
                <div className="mt-4">
                  <Figure
                    label="Placed"
                    value={String(metrics.pendingOrders)}
                    tone={metrics.pendingOrders > 0 ? 'waiting' : 'default'}
                  />
                  <Figure label="Processing" value={String(metrics.processingOrders)} />
                  <Figure label="Shipped" value={String(metrics.shippedOrders)} />
                  <Figure label="Completed" value={String(metrics.completedOrders)} />
                  <Figure
                    label="Cancelled"
                    value={String(metrics.cancelledOrders)}
                    tone={metrics.cancelledOrders > 0 ? 'fault' : 'default'}
                  />
                </div>
              </>
            )}
          </Panel>
        </div>

        {/* ---- Top Designs & Recently Joined ---------------------------- */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Panel
            title="Best-selling designs"
            description="Ranked by units sold from paid orders."
            className="lg:col-span-8"
            flush
            actions={
              <Link
                href="/insights/products"
                className="inline-flex items-center gap-1 text-[0.8125rem] font-medium text-rose-600 hover:text-rose-700"
              >
                Product insights <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Link>
            }
          >
            {metrics.topProducts.length === 0 ? (
              <EmptyState
                title="Nothing sold in this window"
                description="Designs appear here once a paid order includes them."
              />
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col" className="w-12 text-right">
                        #
                      </th>
                      <th scope="col">Design</th>
                      <th scope="col" className="text-right">
                        Units
                      </th>
                      <th scope="col" className="text-right">
                        Revenue
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {metrics.topProducts.map((product, index) => (
                      <tr key={product.productId}>
                        <td className="text-right tabular-nums text-ink-400">{index + 1}</td>
                        <td>
                          <span className="flex min-w-0 items-baseline gap-2.5">
                            <span className="shrink-0 font-mono text-[0.75rem] text-ink-400">
                              {product.code}
                            </span>
                            <span className="max-w-[11rem] truncate font-medium text-ink-900 sm:max-w-none">
                              {product.title}
                            </span>
                          </span>
                        </td>
                        <td className="text-right tabular-nums">{product.unitsSold}</td>
                        <td className="whitespace-nowrap text-right tabular-nums font-medium text-ink-900">
                          {rupees(product.revenue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <Panel
            title="Recently joined"
            description={`${metrics.totalCustomers} customer accounts in total.`}
            className="lg:col-span-4"
          >
            {!recentCustomers || recentCustomers.items.length === 0 ? (
              <p className="step-sm text-ink-400">
                No customer accounts yet. They appear as shoppers register.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {recentCustomers.items.map((customer) => {
                  const initials = `${customer.firstName?.[0] ?? ''}${customer.lastName?.[0] ?? ''}`
                    .trim()
                    .toUpperCase() || 'C';
                  return (
                    <li
                      key={customer.id}
                      className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cream-50 text-[0.75rem] font-medium text-ink-700">
                          {initials}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-[0.9375rem] font-medium text-ink-900">
                            {customer.firstName} {customer.lastName}
                          </span>
                          <span className="block truncate text-[0.75rem] text-ink-400">
                            {customer.email}
                          </span>
                        </span>
                      </span>
                      <span className="shrink-0 whitespace-nowrap text-[0.75rem] text-ink-400">
                        {relativeTime(customer.createdAt)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="mt-5 border-t border-border pt-4">
              <Link
                href="/customers"
                className="inline-flex items-center gap-1.5 text-[0.875rem] font-medium text-rose-600 hover:text-rose-700"
              >
                View all customers <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Link>
            </div>
          </Panel>
        </div>

        {/* ---- Honest empty-store notice ------------------------------- */}
        {!hasOrders ? (
          <div className="joy-card border border-dashed border-border-strong p-6 md:p-7">
            <p className="font-serif text-[1.375rem] text-ink-900">
              No orders have been placed yet
            </p>
            <p className="step-sm mt-2 max-w-2xl text-ink-500">
              Every figure on this page is computed from live records — nothing here is seeded or
              sampled. To view the live store,{' '}
              <a
                href={adminEnv.NEXT_PUBLIC_SITE_URL}
                className="link-underline font-medium text-ink-900"
                target="_blank"
                rel="noreferrer"
              >
                open the storefront
              </a>
              .
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link href="/catalog/imports" className="btn btn-primary btn-sm">
                Catalogue import
              </Link>
              <Link href="/catalog/products" className="btn btn-secondary btn-sm">
                Browse products
              </Link>
            </div>
          </div>
        ) : null}

        {/* ---- Freshness status bar ------------------------------------ */}
        <p className="step-xs flex flex-wrap items-center gap-x-3 gap-y-1 text-ink-400">
          <Status tone={attentionCount > 0 ? 'waiting' : 'active'}>
            {attentionCount > 0 ? 'Action needed' : 'All clear'}
          </Status>
          <span>Read {relativeTime(metrics.generatedAt)}</span>
          <span aria-hidden="true">·</span>
          <span>Window {days} days</span>
          <span aria-hidden="true">·</span>
          <Status tone={orderStatusTone('processing')}>{hasOrders ? 'Orders live' : 'Ready'}</Status>
        </p>
      </div>
    </>
  );
}
