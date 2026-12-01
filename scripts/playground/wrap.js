// The Text tab's "For email" form: prose wrapped for a mail client, links as numbered notes.
import { toPlainText } from '@portable-doc/text';

/** The line length email text is wrapped at, in terminal cells. */
export const EMAIL_WIDTH = 72;

/** `doc` as plain text for an email: prose at EMAIL_WIDTH, each link 'words [n]' with '[n] address' lines under the text. */
export const emailTextOf = (doc) => toPlainText(doc, { width: EMAIL_WIDTH, links: 'notes' });
