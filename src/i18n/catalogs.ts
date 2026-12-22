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

import type { Messages } from './config';

export const messages: Messages = { en, fr, sw, yo, ha };
