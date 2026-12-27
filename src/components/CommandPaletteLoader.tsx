'use client';

import dynamic from 'next/dynamic';

/**
 * The command palette is a keyboard-triggered overlay: nothing of it is
 * visible until someone presses the shortcut, yet it sits in the root
 * layout, so without this boundary its code is part of the first load of
 * every page. Loading it lazily on the client keeps it out of that bundle
 * and costs nothing visually, because there is nothing to render until it
 * opens.
 */
const CommandPalette = dynamic(
  () => import('@/components/CommandPalette').then((module) => module.CommandPalette),
  { ssr: false },
);

export function CommandPaletteLoader() {
  return <CommandPalette />;
}
