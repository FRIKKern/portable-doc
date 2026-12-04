// SPDX-License-Identifier: Apache-2.0
// Each lint rule's meaning and fix, alone: nothing Node-only, so the playground's Settings can show them.
// check --sarif (check-sarif.js, which re-exports it), lint --rules and the docs site's Lint rules page read it too.

/** Each lint rule: what it flags, and the fix; the docs site's Lint rules page reads them too. */
export const LINT_RULES = {
  'heading-jump': ['A heading level skips one, as h2 then h4', 'Make the heading one level below the one before it; lint --fix does.'],
  'image-alt': ['An image has no alt text', 'Say in alt what the image shows.'],
  'link-words': ['A link has no words', 'Give the link text that says where it goes.'],
  'empty-paragraph': ['A paragraph has no words', 'Write some or remove it; lint --fix removes it.'],
  'duplicate-anchor': ['Two headings have the same anchor, so links reach the first only', 'Give one heading other words or its own id.'],
  'linked-heading-id': ['Links reach a heading by the anchor its words make, so editing the words breaks them', 'Give the heading the anchor the links use as its id; lint --fix does.'],
  'bare-url': ['A link shows its address as its words', 'Give the link words that say where it goes.'],
  'long-paragraph': ['A paragraph holds more words than --max-words', 'Split the paragraph.'],
  'alt-filename': ['Alt text is a file name', 'Say in alt what the image shows.'],
  'link-vague': ['A link says only "click here", "read more" or the like', 'Give the link words that say where it goes.'],
  'table-head': ['A table of more than one row has no head row, so screen readers name no columns', 'Give the table a head row.'],
  'long-sentence': ['A sentence of prose holds more words than --max-sentence-words (35 by default)', 'Split the sentence.'],
  'repeated-word': ['A word is twice in a row, as "the the"', 'Take one out; lint --fix does.'],
  'link-ambiguous': ['Two links read the same but go to different places', 'Give each link words that say where it goes.'],
  'heading-empty': ['A heading has no words', 'Write the heading or remove it.'],
  'heading-case': ['A heading is not in the case portable-doc.json lint.headingCase sets, sentence or title', 'Recase the heading; lint --fix does.'],
  'insecure-link': ['An address starts http://, so readers go over an unencrypted connection', 'Use the https:// address if the site serves it.'],
  spelling: ['A word in none of the team\'s dictionaries (portable-doc.json lint.dictionaries) or lint.words', 'Fix the spelling, or add the word to lint.words.'],
  'footnote-unused': ['A note of the footnote block has no [n] marker in the doc', 'Refer to the note or remove it; --fix-footnotes with --fix removes it and renumbers the rest.'],
  'footnote-missing': ['A marker [n] has no note n in the footnote block', 'Write the note or remove the marker.'],
  'tag-unknown': ['A tag is not in the team\'s allowed tags (portable-doc.json lint.tags)', 'Rename it to the allowed tag named, or add it to lint.tags; lint --fix renames it when exactly one allowed tag is within two edits.'],
  'link-domain': ['A web address goes to a site not in the team\'s allowed domains (portable-doc.json lint.domains)', 'Link to an allowed site instead, or add the host to lint.domains.'],
  'code-language': ['A code block or code tab names no language, so it is shown unhighlighted and copy buttons cannot tell shell from JSON', 'Name its language, such as bash or json, or text for plain text.'],
  'heading-punctuation': ['A heading ends in . : ; or ,, so it reads as a sentence in contents and anchors', 'Take the mark off; lint --fix does, marks on the words kept.'],
  'alt-repeated': ['Two or more images with different sources share one alt text, so a screen reader says the same of different pictures', 'Say what each image shows in its own alt.'],
  'link-self': ['A link points at the doc itself, its first heading or the heading of the section it sits in, so it takes the reader nowhere (a toc block\'s links are left alone)', 'Link where the words promise, or remove the link.'],
  'heading-long': ['A heading holds more words than portable-doc.json lint.headingMaxWords (12 by default), so its contents entry, outline line and anchor run long', 'Shorten the heading and move the rest into the text below it; give it its anchor as its id first (linked-heading-id) so links to it keep working.'],
  'link-local': ['An address goes to localhost, a private or link-local network address, a .local or .internal name or a file: path, so it works on the writer\'s machine and nowhere else', 'Link to a public address, or add a team host to portable-doc.json lint.allowHosts.'],
  'callout-empty': ['A callout or expandable has no words in its body, so readers see a box or a summary that opens on nothing', 'Write what it tells them, or remove it; a title or tone alone does not count.'],
  'list-single-item': ['A bullet or numbered list has one item with nothing nested under it, which reads better as a paragraph', 'Make it a paragraph or add items; lint --fix makes it a paragraph, marks and id kept. Checklists and lists in a table, a step or a list item are left alone.'],
  'alt-long': ['Alt text has more than 150 characters', 'Keep what the image shows in alt and put the rest in a caption.'],
  terms: ['A word the team\'s terms list (portable-doc.json lint.terms) replaces', 'Write the team\'s word; lint --fix does.'],
};
