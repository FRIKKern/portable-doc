// SPDX-License-Identifier: Apache-2.0
// Every code an importer of this package may put on a notice, with what it means and the importers
// that may emit it, so a script reading `import --json` can rely on a code. One situation has one
// code: the notices of markup_kept_as_text, include_not_followed and nesting_flattened, and
// nesting_kept_as_text's from confluence and latex, name their importer in `importer`.
// The README's "Import notices" table is written from this one (noticeCodesMarkdown);
// notice-codes.test.mjs fails on a code not here and on a stale README.
// The Markdown readers (mdx, quarto, opml, outliner) may also emit any `markdown` code.

const ALL = ['markdown', 'mdx', 'quarto', 'html', 'org', 'latex', 'confluence', 'asciidoc', 'rst', 'wikitext', 'outliner', 'opml', 'docbook', 'text', 'rtf', 'bbcode', 'jira'];
const row = (code, importers, meaning) => Object.freeze({ code, importers: Object.freeze(importers), meaning });

/** The table: { code, importers, meaning } per code, by kind, in the order the README lists them. */
export const NOTICE_CODES = Object.freeze([
  row('import_work_spent', ALL, "the import's work meter ran out (`rule`: budget, line or net): the rest is kept as plain text"),
  row('import_line_notices_capped', ['markdown'], 'past the cap on line notices, one notice covers the rest of the long lines'),
  row('import_fell_back', ['markdown'], 'the whole text is kept as one code block'),
  row('nesting_kept_as_text', ['markdown', 'html', 'confluence', 'latex'], 'blocks nested past the limits keep their words in the block above'),
  row('nesting_flattened', ['docbook', 'opml'], 'elements or outlines nested past the limit are read one level up; every word is kept'),
  row('markup_kept_as_text', ['latex', 'confluence', 'docbook', 'bbcode', 'jira'], 'a command, environment, macro or element with no doc form keeps its words'),
  row('include_not_followed', ['markdown', 'latex', 'org'], 'an include is kept as written; the file it names is never read'),
  row('list_item_split', ['markdown'], "a list item's text is split into a new item"),
  row('old_name_dropped', ['markdown'], 'a field under an old name is dropped for its current name'),
  row('block_id_used', ['markdown'], 'a `{#id}` an earlier block has stays as text'),
  row('comments_dropped', ['markdown'], 'HTML comments are left out; `count` says how many'),
  row('fence_not_json', ['markdown'], 'a portabledoc fence that is not JSON is kept as code'),
  row('fence_block_count', ['markdown'], 'a portabledoc fence with no blocks or too many is kept as code'),
  row('fence_too_deep', ['markdown'], "a portabledoc fence nested past validate's limits is kept as code"),
  row('fence_block_type', ['markdown'], 'a portabledoc fence with a block type a fence may not hold is kept as code'),
  row('fence_unsafe_address', ['markdown'], 'a portabledoc fence with an unsafe address is kept as code'),
  row('fence_invalid', ['markdown'], 'a portabledoc fence validate refuses is kept as code'),
  row('fence_id_used', ['markdown'], 'a portabledoc fence with an id an earlier fence uses is kept as code'),
  row('fence_place', ['markdown'], 'a portabledoc fence where no blocks may sit is kept as code or text'),
  row('html_table_kept_as_text', ['markdown', 'html'], 'an HTML table that cannot be read keeps its words (`why`)'),
  row('html_table_spans_spread', ['markdown', 'html'], 'colspan or rowspan cells that could not be kept as body spans are spread over empty cells'),
  row('iframe_not_embedded', ['markdown'], 'an `<iframe>` is kept as before, not embedded (`host`)'),
  row('shortcode_kept_as_text', ['markdown'], 'a Hugo shortcode with no doc form is kept as written'),
  row('shortcode_options_dropped', ['markdown'], 'a Hugo shortcode is read without some of its arguments (`options`)'),
  row('liquid_tag_kept_as_text', ['markdown'], 'a Liquid tag with no doc form is kept as written'),
  row('myst_directive_kept_as_code', ['markdown'], 'a MyST directive with no doc form is kept as code'),
  row('myst_toctree_placeholder', ['markdown'], "a MyST `{toctree}` is a toc of the doc's own headings; its entries are not read"),
  row('pandoc_div_unwrapped', ['markdown'], 'a Pandoc `:::` div with no callout class is unwrapped (`classes`)'),
  row('pandoc_citations_kept', ['markdown'], 'Pandoc `[@key]` citations are kept as inline code (`keys`)'),
  row('mdx_esm_dropped', ['mdx'], 'import and export lines are left out (`count`)'),
  row('mdx_component_kept_as_text', ['mdx'], 'a JSX component with no doc form keeps its words'),
  row('mdx_expression_kept_as_code', ['mdx'], 'a `{expression}` is kept as inline code (`count`)'),
  row('quarto_options_dropped', ['quarto'], 'render settings in the front matter are left out (`keys`)'),
  row('quarto_echo_false', ['quarto'], 'a cell Quarto hides with echo: false is kept as code'),
  row('empty_paragraphs_dropped', ['html'], 'empty paragraphs are left out (`count`)'),
  row('heading_levels_moved', ['html'], 'heading levels are moved so they start at the top and do not skip'),
  row('heading_anchors_numbered', ['html'], 'headings with the same anchor get a number after it'),
  row('page_parts_left_out', ['html'], 'the parts around the article are left out (`left`); --whole-page keeps them'),
  row('office_html_read', ['html'], 'the page is read as office HTML (`generator`)'),
  row('org_block_kept_as_code', ['org'], 'a `#+BEGIN_` block with no doc form is kept as code'),
  row('org_keyword_dropped', ['org'], 'a `#+KEYWORD` line with no place in a doc is left out'),
  row('org_drawer_dropped', ['org'], 'a `:DRAWER:` is left out'),
  row('org_checkbox_partial', ['org'], 'a `[-]` checkbox is read as not checked'),
  row('confluence_attachment_relative', ['confluence'], 'an attachment is kept as a relative address; copy it beside the doc'),
  row('docbook_image_dropped', ['docbook'], 'an image whose fileref is not inside the folder is left out; its words are kept'),
  row('docbook_doctype_ignored', ['docbook'], 'the DOCTYPE is never read: no entity it declares is expanded'),
  row('docbook_entity_kept', ['docbook'], 'an entity other than the five XML ones is kept as written'),
  row('asciidoc_kept_as_text', ['asciidoc'], 'AsciiDoc with no doc form keeps its words (`kind`)'),
  row('rst_kept_as_text', ['rst'], 'reStructuredText with no doc form keeps its words (`kind`)'),
  row('wikitext_template_kept', ['wikitext'], 'a template keeps its name and plain arguments as text (`name`)'),
  row('outliner_ref_kept_as_text', ['outliner'], 'a block reference with no block to link is kept as text (`id`)'),
  row('rtf_object_skipped', ['rtf'], 'a picture or embedded object is left out, never run (`kind`, `count`)'),
  row('outliner_properties_dropped', ['outliner'], 'block properties other than id, heading and collapsed are left out (`keys`)'),
]);

const BY_CODE = new Map(NOTICE_CODES.map((r) => [r.code, r]));

/** The row of a code, else undefined. */
export const noticeCode = (code) => BY_CODE.get(code);

/** The markers around the README's generated table. */
export const NOTICE_CODES_START = '<!-- notice-codes:start (written from notice-codes.js) -->';
export const NOTICE_CODES_END = '<!-- notice-codes:end -->';

/** The table as the README holds it between the markers, markers included. */
export function noticeCodesMarkdown() {
  const lines = [NOTICE_CODES_START, '| Code | Meaning | Importers |', '| --- | --- | --- |'];
  for (const r of NOTICE_CODES) lines.push(`| \`${r.code}\` | ${r.meaning.replaceAll('|', '\\|')} | ${r.importers === ALL ? 'every importer' : r.importers.join(', ')} |`);
  lines.push(NOTICE_CODES_END);
  return lines.join('\n');
}
