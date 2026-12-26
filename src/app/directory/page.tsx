import dynamic from 'next/dynamic';

const DirectoryPage = dynamic(() => import('@/components/DirectoryPage').then((mod) => mod.DirectoryPage), {
  ssr: true,
});

export default function Page() {
  return <DirectoryPage />;
}
