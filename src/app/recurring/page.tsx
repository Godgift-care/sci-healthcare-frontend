import dynamic from 'next/dynamic';

// The recurring-funding console is the whole of this route and is used
// nowhere else, so it is fetched as its own chunk rather than riding along
// in the shared one.
const RecurringFunding = dynamic(() =>
  import('@/components/RecurringFunding').then((module) => module.RecurringFunding),
);

export default function RecurringPage() {
  return (
    <div className="mx-auto max-w-4xl">
      <RecurringFunding />
    </div>
  );
}
