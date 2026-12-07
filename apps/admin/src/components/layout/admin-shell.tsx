'use client';

import Link from 'next/link';
import { adminPath } from '@/lib/public-path';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Activity,
  Boxes,
  ExternalLink,
  FileSpreadsheet,
  Gauge,
  Image as ImageIcon,
  LayoutTemplate,
  LogOut,
  Menu,
  Package,
  PackageSearch,
  Percent,
  RefreshCw,
  RotateCcw,
  ScrollText,
  ShoppingBag,
  Tags,
  Users,
  X,
} from 'lucide-react';
import { cn } from '@/lib/format';

/**
 * The minimalist application shell.
 *
 * Light warm alabaster sidebar (`#F9F7F2`) paired with a clean white main
 * canvas (`#FFFFFF`), framed gently inside the warm backdrop (`#F2EEE6`).
 * Active routes lift onto a crisp white pill with a warm gold stroke icon.
 */

export interface ShellAdmin {
  readonly email: string;
  readonly name: string;
  readonly role: string;
  readonly permissions: readonly string[];
}

interface NavItem {
  readonly href: string;
  readonly label: string;
  readonly icon: typeof Gauge;
  readonly exact?: boolean;
  readonly permission?: string;
}

interface NavGroup {
  readonly title: string;
  readonly items: readonly NavItem[];
}

const NAV: readonly NavGroup[] = [
  {
    title: 'Overview',
    items: [{ href: '/', label: 'Dashboard', icon: Gauge, exact: true }],
  },
  {
    title: 'Commerce',
    items: [
      { href: '/orders', label: 'Orders', icon: ShoppingBag, permission: 'orders:read' },
      { href: '/exchanges', label: 'Exchanges', icon: RefreshCw, permission: 'orders:read' },
      { href: '/returns', label: 'Returns', icon: RotateCcw, permission: 'returns:read' },
      { href: '/customers', label: 'Customers', icon: Users, permission: 'customers:read' },
      { href: '/promotions', label: 'Promotions', icon: Percent, permission: 'coupons:read' },
    ],
  },
  {
    title: 'Catalogue',
    items: [
      { href: '/catalog/products', label: 'Products', icon: Package, permission: 'catalog:read' },
      { href: '/catalog/categories', label: 'Categories', icon: Tags, permission: 'catalog:read' },
      {
        href: '/catalog/images',
        label: 'Image review',
        icon: ImageIcon,
        permission: 'catalog:read',
      },
      {
        href: '/catalog/imports',
        label: 'Imports',
        icon: FileSpreadsheet,
        permission: 'catalog:write',
      },
      { href: '/inventory', label: 'Stock', icon: Boxes, permission: 'catalog:read' },
    ],
  },
  {
    title: 'Insights',
    items: [
      { href: '/insights', label: 'Interactions', icon: Activity, permission: 'analytics:read' },
      {
        href: '/insights/customers',
        label: 'Customer spectrum',
        icon: Users,
        permission: 'analytics:read',
      },
      {
        href: '/insights/products',
        label: 'Product spectrum',
        icon: PackageSearch,
        permission: 'analytics:read',
      },
    ],
  },
  {
    title: 'Storefront',
    items: [
      { href: '/homepage', label: 'Homepage', icon: LayoutTemplate, permission: 'content:write' },
      { href: '/audit', label: 'Audit trail', icon: ScrollText, permission: 'audit:read' },
    ],
  },
];

function isActive(pathname: string, item: NavItem): boolean {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

function visibleGroups(admin: ShellAdmin | null): readonly NavGroup[] {
  if (!admin) return NAV;
  const granted = new Set(admin.permissions);
  return NAV.map((group) => ({
    title: group.title,
    items: group.items.filter((item) => !item.permission || granted.has(item.permission)),
  })).filter((group) => group.items.length > 0);
}

function NavList({
  groups,
  pathname,
  onNavigate,
}: {
  groups: readonly NavGroup[];
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label="Admin navigation" className="scrollbar-soft flex-1 overflow-y-auto px-4 pb-6">
      {groups.map((group) => (
        <div key={group.title} className="mt-6 first:mt-2">
          <p className="px-3 pb-1.5 text-[0.6875rem] font-medium uppercase tracking-[0.1em] text-ink-400">
            {group.title}
          </p>
          <ul className="space-y-1">
            {group.items.map((item) => {
              const active = isActive(pathname, item);
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'btn-press flex min-h-11 items-center gap-3 rounded-[12px] px-3 py-2 text-[0.9375rem] transition-all duration-150',
                      active
                        ? 'bg-white font-medium text-ink-900 shadow-[var(--shadow-card)]'
                        : 'font-normal text-ink-500 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-black/[0.03] [@media(hover:hover)_and_(pointer:fine)]:hover:text-ink-900 active:bg-black/[0.05]',
                    )}
                  >
                    <Icon
                      className={cn(
                        'h-[1.125rem] w-[1.125rem] shrink-0 transition-colors',
                        active ? 'text-rose-600' : 'text-ink-400',
                      )}
                      strokeWidth={1.5}
                    />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Wordmark() {
  return (
    <span className="flex items-baseline gap-2">
      <span className="font-serif text-[1.4rem] tracking-[0.02em] text-ink-900">Ajooba</span>
      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[0.6875rem] font-medium text-rose-700">
        Admin
      </span>
    </span>
  );
}

export function AdminShell({
  children,
  storefrontUrl,
  admin,
  apiReachable = true,
}: {
  children: React.ReactNode;
  storefrontUrl: string;
  admin: ShellAdmin | null;
  apiReachable?: boolean;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const groups = visibleGroups(admin);
  const current =
    groups
      .flatMap((group) => group.items)
      .filter((item) => isActive(pathname, item))
      .sort((a, b) => b.href.length - a.href.length)[0]?.label ?? 'Dashboard';

  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [mobileOpen]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen]);

  const initials = admin
    ? admin.name
        .split(' ')
        .map((part) => part[0])
        .filter(Boolean)
        .slice(0, 2)
        .join('')
        .toUpperCase()
    : 'AD';

  return (
    <div className="min-h-dvh bg-background lg:p-4 xl:p-5">
      <div className="mx-auto min-h-dvh max-w-[104rem] overflow-hidden bg-white lg:grid lg:min-h-[calc(100dvh-2.5rem)] lg:grid-cols-[15.75rem_1fr] lg:rounded-[24px] lg:border lg:border-black/[0.05] lg:shadow-[var(--shadow-window)]">
        {/* ---- Minimalist warm alabaster sidebar (desktop) ----------------- */}
        <aside className="hidden border-r border-border bg-cream-50 lg:sticky lg:top-0 lg:flex lg:h-[calc(100dvh-2.5rem)] lg:flex-col">
          <div className="flex h-20 shrink-0 items-center px-7">
            <Link href="/" className="btn-press">
              <Wordmark />
            </Link>
          </div>

          <NavList groups={groups} pathname={pathname} />

          <div className="shrink-0 border-t border-border px-4 py-4">
            {admin ? (
              <div className="mb-2 flex items-center gap-3 rounded-[12px] px-2.5 py-2">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-100 text-[0.75rem] font-medium text-rose-800">
                  {initials}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[0.875rem] font-medium text-ink-900">
                    {admin.name}
                  </span>
                  <span className="block truncate text-[0.75rem] text-ink-400">{admin.role}</span>
                </span>
              </div>
            ) : null}

            <div className="space-y-0.5">
              <a
                href={storefrontUrl}
                target="_blank"
                rel="noreferrer"
                className="flex h-9.5 items-center gap-3 rounded-[12px] px-2.5 text-[0.875rem] text-ink-500 transition-colors hover:bg-black/[0.03] hover:text-ink-900"
              >
                <ExternalLink className="h-[1rem] w-[1rem] shrink-0 text-ink-400" strokeWidth={1.5} />
                <span>View storefront</span>
              </a>

              <form action={adminPath('/api/admin/logout')} method="post">
                <button
                  type="submit"
                  className="flex h-9.5 w-full items-center gap-3 rounded-[12px] px-2.5 text-left text-[0.875rem] text-ink-500 transition-colors hover:bg-black/[0.03] hover:text-ink-900"
                >
                  <LogOut className="h-[1rem] w-[1rem] shrink-0 text-ink-400" strokeWidth={1.5} />
                  <span>Sign out</span>
                </button>
              </form>
            </div>
          </div>
        </aside>

        {/* ---- Main white canvas ------------------------------------------- */}
        <div className="min-w-0 bg-white">
          {/* Mobile top bar (44px+ targets, notch safe area) */}
          <div className="sticky top-0 z-30 flex min-h-14 items-center gap-1.5 border-b border-border bg-white/95 px-2.5 pt-[env(safe-area-inset-top,0px)] backdrop-blur-sm lg:hidden">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              aria-expanded={mobileOpen}
              className="btn-press flex h-11 w-11 items-center justify-center rounded-[12px] text-ink-700 active:bg-cream-100 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-cream-50"
            >
              <Menu className="h-5 w-5" strokeWidth={1.5} />
            </button>
            <p className="min-w-0 flex-1 truncate font-serif text-[1.25rem] text-ink-900">
              {current}
            </p>
            <a
              href={storefrontUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="Open the storefront in a new tab"
              className="btn-press flex h-11 w-11 items-center justify-center rounded-[12px] text-ink-500 active:bg-cream-100 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-cream-50 [@media(hover:hover)_and_(pointer:fine)]:hover:text-ink-900"
            >
              <ExternalLink className="h-[1.125rem] w-[1.125rem]" strokeWidth={1.5} />
            </a>
            <form action={adminPath('/api/admin/logout')} method="post">
              <button
                type="submit"
                aria-label="Sign out"
                title="Sign out"
                className="btn-press flex h-11 w-11 items-center justify-center rounded-[12px] text-ink-500 active:bg-cream-100 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-cream-50 [@media(hover:hover)_and_(pointer:fine)]:hover:text-ink-900"
              >
                <LogOut className="h-[1.125rem] w-[1.125rem]" strokeWidth={1.5} />
              </button>
            </form>
          </div>

          {apiReachable ? null : (
            <div className="border-b border-rose-200 bg-rose-50 px-5 py-3 md:px-8">
              <p className="text-sm font-medium text-rose-800">The API is temporarily unreachable</p>
              <p className="mt-0.5 text-[0.8125rem] text-rose-700">
                Your session is still active. Reload once the API responds.
              </p>
            </div>
          )}

          {children}
        </div>
      </div>

      {/* ---- Mobile drawer ----------------------------------------------- */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
            className="absolute inset-0 bg-ink-950/35 backdrop-blur-[2px]"
          />
          <div className="absolute inset-y-0 left-0 flex h-dvh w-[18.5rem] max-w-[85vw] flex-col bg-cream-50 pt-[env(safe-area-inset-top,0px)] shadow-[var(--shadow-elevated)]">
            <div className="flex h-16 shrink-0 items-center justify-between pl-6 pr-3">
              <Wordmark />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation"
                className="btn-press flex h-11 w-11 items-center justify-center rounded-[12px] text-ink-500 active:bg-black/[0.06]"
              >
                <X className="h-5 w-5" strokeWidth={1.5} />
              </button>
            </div>

            <NavList groups={groups} pathname={pathname} onNavigate={() => setMobileOpen(false)} />

            <div className="shrink-0 border-t border-border px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
              {admin ? (
                <p className="truncate px-2.5 pb-2 text-[0.75rem] text-ink-400">{admin.email}</p>
              ) : null}
              <form action={adminPath('/api/admin/logout')} method="post">
                <button
                  type="submit"
                  className="btn-press flex min-h-11 w-full items-center gap-3 rounded-[12px] px-2.5 text-left text-[0.9375rem] text-ink-600 transition-colors active:bg-black/[0.05]"
                >
                  <LogOut className="h-[1rem] w-[1rem] shrink-0 text-ink-400" strokeWidth={1.5} />
                  Sign out
                </button>
              </form>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function PageBody({ children }: { children: React.ReactNode }) {
  return <div className="page-body">{children}</div>;
}
