import dynamic from 'next/dynamic';

const VouchersPage = dynamic(() => import('@/components/VouchersPage').then((mod) => mod.VouchersPage), {
  ssr: true,
});

export default function Page() {
  return <VouchersPage />;
}
