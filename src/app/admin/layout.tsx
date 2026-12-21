import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Admin console — SCI Healthcare',
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="space-y-5">
      <nav aria-label="Administrator pages" className="flex flex-wrap gap-4 text-sm">
        <Link
          href="/admin"
          className="font-medium text-[var(--color-brand)] underline underline-offset-2"
        >
          Admin console
        </Link>
        <Link
          href="/admin/disputes"
          className="font-medium text-[var(--color-brand)] underline underline-offset-2"
        >
          Dispute management
        </Link>
      </nav>
      {children}
    </div>
  );
}
