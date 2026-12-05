// Every playground keyboard shortcut in one table: the key handlers ask actionOf for their action,
// and the Shortcuts panel (? or the Shortcuts button) lists the same rows, grouped by pane.
// keys: `+`-joined, Mod being Cmd on a Mac and Ctrl elsewhere; one row per keys in each pane.

export const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

// Each pane a shortcut works in, in the panel's order.
export const PANES = [
  ['everywhere', 'Anywhere, text fields too'],
  ['page', 'Anywhere outside a text field'],
  ['editor', 'JSON editor'],
  ['outline', 'Outline'],
  ['tabs', 'Output tabs'],
  ['fields', 'Fields'],
  ['table', 'Table grid'],
  ['move', 'Move handle on a list item or table row in the Render preview'],
  ['goto', 'Go to'],
  ['commands', 'Commands'],
  ['link', 'Link picker'],
  ['present', 'Present slides'],
  ['shortcuts', 'This panel'],
];

export const SHORTCUTS = [
  { pane: 'everywhere', keys: 'Mod+P', action: 'goto', does: 'Goes to a heading, block id or problem' },
  { pane: 'everywhere', keys: 'Mod+Shift+P', action: 'commands', does: 'Lists every action by name, to run one' },
  { pane: 'page', keys: '?', action: 'shortcuts', does: 'Shows these shortcuts' },
  { pane: 'page', keys: 'Mod+K', action: 'link', does: 'Links the words selected in the preview to a heading, a folder doc or an address' },
  { pane: 'page', keys: 'Mod+B', action: 'bold', does: 'Makes the words selected in the preview bold; again, plain' },
  { pane: 'page', keys: 'Mod+I', action: 'italic', does: 'Makes the words selected in the preview italic; again, plain' },
  { pane: 'page', keys: 'Mod+E', action: 'code', does: 'Makes the words selected in the preview code; again, plain' },
  { pane: 'page', keys: 'Mod+Shift+X', action: 'strike', does: 'Strikes through the words selected in the preview; again, plain' },
  { pane: 'editor', keys: 'Mod+Shift+F', action: 'format', does: 'Formats the JSON' },
  { pane: 'editor', keys: 'Mod+S', action: 'download', does: 'Downloads the open output tab' },
  { pane: 'editor', keys: 'Mod+Shift+L', action: 'share', does: 'Makes a share link' },
  { pane: 'editor', keys: 'Mod+Shift+V', action: 'plain-paste', does: 'Pastes plain text, not a web page’s blocks' },
  { pane: 'editor', keys: 'Tab', action: 'indent', does: 'Indents the selected lines' },
  { pane: 'editor', keys: 'Shift+Tab', action: 'outdent', does: 'Outdents the selected lines' },
  { pane: 'editor', keys: 'Escape', action: 'leave', does: 'Then Tab leaves the editor' },
  { pane: 'outline', keys: 'Alt+ArrowUp', action: 'up', does: 'Moves the heading’s section up' },
  { pane: 'outline', keys: 'Alt+ArrowDown', action: 'down', does: 'Moves the heading’s section down' },
  { pane: 'outline', keys: 'Alt+Shift+ArrowLeft', action: 'promote', does: 'Promotes the heading and its section’s headings one level' },
  { pane: 'outline', keys: 'Alt+Shift+ArrowRight', action: 'demote', does: 'Demotes the heading and its section’s headings one level' },
  { pane: 'tabs', keys: 'ArrowLeft', action: 'previous', does: 'Opens the tab before' },
  { pane: 'tabs', keys: 'ArrowRight', action: 'next', does: 'Opens the tab after' },
  { pane: 'tabs', keys: 'Home', action: 'first', does: 'Opens the first tab' },
  { pane: 'tabs', keys: 'End', action: 'last', does: 'Opens the last tab' },
  { pane: 'fields', keys: 'Enter', action: 'commit', does: 'Sets the field' },
  { pane: 'table', keys: 'Tab', action: 'next-cell', does: 'Sets the cell and goes to the next one' },
  { pane: 'table', keys: 'Shift+Tab', action: 'previous-cell', does: 'Sets the cell and goes to the one before' },
  { pane: 'table', keys: 'Enter', action: 'commit', does: 'Sets the cell; in the last cell adds a row' },
  { pane: 'move', keys: 'Space', action: 'grab', does: 'Picks the item up; again, drops it' },
  { pane: 'move', keys: 'ArrowUp', action: 'up', does: 'Moves the picked-up item up one' },
  { pane: 'move', keys: 'ArrowDown', action: 'down', does: 'Moves the picked-up item down one' },
  { pane: 'move', keys: 'Escape', action: 'cancel', does: 'Puts the picked-up item back' },
  { pane: 'goto', keys: 'ArrowUp', action: 'up', does: 'Picks the entry above' },
  { pane: 'goto', keys: 'ArrowDown', action: 'down', does: 'Picks the entry below' },
  { pane: 'goto', keys: 'Enter', action: 'pick', does: 'Selects its block in the JSON' },
  { pane: 'goto', keys: 'Escape', action: 'close', does: 'Closes Go to' },
  { pane: 'commands', keys: 'ArrowUp', action: 'up', does: 'Picks the action above' },
  { pane: 'commands', keys: 'ArrowDown', action: 'down', does: 'Picks the action below' },
  { pane: 'commands', keys: 'Enter', action: 'pick', does: 'Runs it' },
  { pane: 'commands', keys: 'Escape', action: 'close', does: 'Closes the commands' },
  { pane: 'link', keys: 'ArrowUp', action: 'up', does: 'Picks the entry above' },
  { pane: 'link', keys: 'ArrowDown', action: 'down', does: 'Picks the entry below' },
  { pane: 'link', keys: 'Enter', action: 'pick', does: 'Makes the selected words a link to it' },
  { pane: 'link', keys: 'Escape', action: 'close', does: 'Closes the picker, changing nothing' },
  { pane: 'present', keys: 'ArrowRight', action: 'next', does: 'Shows the next slide' },
  { pane: 'present', keys: 'ArrowDown', action: 'next', does: 'Shows the next slide' },
  { pane: 'present', keys: 'PageDown', action: 'next', does: 'Shows the next slide' },
  { pane: 'present', keys: 'Space', action: 'next', does: 'Shows the next slide' },
  { pane: 'present', keys: 'ArrowLeft', action: 'previous', does: 'Shows the slide before' },
  { pane: 'present', keys: 'ArrowUp', action: 'previous', does: 'Shows the slide before' },
  { pane: 'present', keys: 'PageUp', action: 'previous', does: 'Shows the slide before' },
  { pane: 'present', keys: 'Home', action: 'first', does: 'Shows the first slide' },
  { pane: 'present', keys: 'End', action: 'last', does: 'Shows the last slide' },
  { pane: 'present', keys: 'P', action: 'presenter', does: 'Opens the presenter view: this slide, the next, a timer and the notes' },
  { pane: 'present', keys: 'Escape', action: 'leave', does: 'Leaves Present' },
  { pane: 'shortcuts', keys: 'Escape', action: 'close', does: 'Closes this panel' },
];

const BARE = new Set(['Shift', 'Control', 'Alt', 'Meta']);

/**
 * A key event as the table writes keys ('Mod+Shift+F', 'Alt+ArrowUp', '?'), or null when the other
 * platform's modifier is down (Ctrl on a Mac, Cmd elsewhere). Letters are upper case; Shift is left
 * out of a typed sign such as ?, which Shift makes. A bare modifier press is its own name.
 */
export function comboOf(event, mac = false) {
  const key = event?.key;
  if (typeof key !== 'string' || key === '') return null;
  if (BARE.has(key)) return key;
  if (mac ? event.ctrlKey : event.metaKey) return null;
  const sign = /^.$/u.test(key);
  const letter = sign && key.toLowerCase() !== key.toUpperCase();
  const parts = [];
  if (mac ? event.metaKey : event.ctrlKey) parts.push('Mod');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey && (!sign || letter)) parts.push('Shift');
  parts.push(key === ' ' ? 'Space' : letter ? key.toUpperCase() : key);
  return parts.join('+');
}

/** The action of `pane`'s row for a key event, or null. */
export function actionOf(pane, event, mac = false, rows = SHORTCUTS) {
  const combo = comboOf(event, mac);
  return rows.find((row) => row.pane === pane && row.keys === combo)?.action ?? null;
}

/** Whether typing into `target` (an input, a textarea, a select, editable text) takes the key. */
export function typesText(target) {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = String(target.tagName ?? '').toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return tag === 'INPUT' && !/^(checkbox|radio|button|submit|reset|range|color|file|image)$/i.test(target.type ?? '');
}

/** The page-wide action for a key event: none while a text field has the focus, so ? types a ?. */
export const pageActionOf = (event, mac = false) => (typesText(event?.target) ? null : actionOf('page', event, mac));

const SHOWN = { Mod: ['Cmd', 'Ctrl'], Alt: ['Option', 'Alt'], ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };

/** A row's keys as the reader's platform names them: Cmd+Shift+F on a Mac, Ctrl+Shift+F elsewhere. */
export function keysFor(keys, mac = false) {
  return keys.split('+').map((part) => {
    const shown = SHOWN[part] ?? part;
    return Array.isArray(shown) ? shown[mac ? 0 : 1] : shown;
  }).join('+');
}

/** The panel's groups, in PANES order: [{ pane, label, rows: [{ keys, does }] }]; a pane with no rows is left out. */
export function shortcutGroups(mac = false, rows = SHORTCUTS) {
  return PANES.map(([pane, label]) => ({ pane, label, rows: rows.filter((row) => row.pane === pane).map((row) => ({ keys: keysFor(row.keys, mac), does: row.does })) }))
    .filter((group) => group.rows.some(Boolean));
}

/** Each 'pane: keys' the table lists twice, so two shortcuts never fight over the same keys. */
export function duplicatesIn(rows = SHORTCUTS) {
  const seen = new Set();
  const twice = new Set();
  for (const row of rows) {
    const at = `${row.pane}: ${row.keys}`;
    if (seen.has(at)) twice.add(at);
    seen.add(at);
  }
  return [...twice];
}
