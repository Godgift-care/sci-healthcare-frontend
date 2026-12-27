/** Tests translate any locale synchronously, as a server render would. */
import { messages } from './catalogs';
import { locales } from './config';
import { registerCatalog } from './translate';

for (const locale of locales) registerCatalog(locale, messages[locale]);
