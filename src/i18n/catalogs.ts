/**
 * Every catalogue at once, for the server (which passes the visitor's one to
 * the client) and for tests. Never import this from a client component: that
 * would put all languages back into the page bundle.
 */
import en from '@/messages/en.json';
import fr from '@/messages/fr.json';
import ha from '@/messages/ha.json';
import sw from '@/messages/sw.json';
import yo from '@/messages/yo.json';

import { locales, type Messages } from './config';
import { registerCatalog } from './translate';

export const messages: Messages = { en, fr, sw, yo, ha };

// Server components call translate() directly, so it needs every language too.
for (const locale of locales) registerCatalog(locale, messages[locale]);
