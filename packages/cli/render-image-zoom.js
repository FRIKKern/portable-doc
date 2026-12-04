// SPDX-License-Identifier: Apache-2.0
// render --standalone: images wider than the text column (or every image, with --image-zoom) open full size in a
// native <dialog> with their alt text and caption. The page marks them with data-pd-zoom; one fixed inline script,
// holding no doc text, turns each into a button named "Enlarge: <alt>". With scripts off the images stay plain.

// The page's text column: standalonePage's main is 48rem wide, 768 px at the browser's 16 px.
export const TEXT_COLUMN = 768;

// An <img> tag, its quoted attribute values read whole so a > inside one does not end it.
const IMG = /<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/g;
const HOOK = ' data-bp-lightboxable="true"';

// The width the renderer wrote (from the block's width), in px, or null when it is unknown or not a plain number.
const widthOf = (tag) => {
  const m = /\swidth="\s*(\d+(?:\.\d+)?)(?:px)?\s*"/.exec(tag);
  return m ? Number(m[1]) : null;
};

/**
 * Should the page zoom its images? `flag` is --image-zoom; `meta` the doc's meta.
 * 'all' with the flag, 'off' when meta.imageZoom is false, else 'wide': only images known to be wider than the column.
 */
export const zoomMode = (flag, meta) => (flag ? 'all' : meta && meta.imageZoom === false ? 'off' : 'wide');

/** `html` with data-pd-zoom on each article image the mode zooms, and how many it marked. */
export function markZoom(html, mode) {
  let count = 0;
  if (mode === 'off') return { html, count };
  const out = html.replace(IMG, (tag) => {
    if (!tag.includes(HOOK)) return tag;
    const width = widthOf(tag);
    if (mode !== 'all' && !(width !== null && width > TEXT_COLUMN)) return tag;
    count += 1;
    return tag.replace(HOOK, `${HOOK} data-pd-zoom`);
  });
  return { html: out, count };
}

/**
 * Wraps each marked image in a button and opens it in one shared modal dialog: the image at its natural size from
 * its own src (the browser's cached copy), its figure's caption, and a Close button. showModal makes the page behind
 * inert and closes on Escape; on close, focus goes back to the button that opened it. Runs in the page as is.
 */
export function zoomImages(doc) {
  const images = doc.querySelectorAll('main img[data-pd-zoom]');
  if (!images.length) return null;
  const dialog = doc.createElement('dialog');
  dialog.className = 'pd-zoom';
  const figure = doc.createElement('figure');
  const big = doc.createElement('img');
  const caption = doc.createElement('figcaption');
  caption.id = 'pd-zoom-caption';
  const close = doc.createElement('button');
  close.type = 'button';
  close.className = 'pd-zoom-close';
  close.textContent = 'Close';
  figure.append(big, caption);
  dialog.append(close, figure);
  doc.body.append(dialog);
  let opener = null;
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    big.removeAttribute('src');
    if (opener) opener.focus();
    opener = null;
  });
  const open = (img, button) => {
    const alt = img.getAttribute('alt') || '';
    const owner = img.closest('figure');
    const text = owner && owner.querySelector('figcaption') ? owner.querySelector('figcaption').textContent.trim() : '';
    big.src = img.currentSrc || img.src;
    big.alt = alt;
    caption.textContent = text;
    caption.hidden = text === '';
    if (text) {
      dialog.setAttribute('aria-labelledby', caption.id);
      dialog.removeAttribute('aria-label');
    } else {
      dialog.setAttribute('aria-label', alt || 'Image');
      dialog.removeAttribute('aria-labelledby');
    }
    opener = button;
    dialog.showModal();
    close.focus();
  };
  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'pd-zoom-open';
    button.setAttribute('aria-label', 'Enlarge: ' + (img.getAttribute('alt') || 'image'));
    img.replaceWith(button);
    button.append(img);
    button.addEventListener('click', () => open(img, button));
  }
  return dialog;
}

// The page's script: the function above, called on the page. Fixed text: the same for every doc.
export const ZOOM_SCRIPT = `(${zoomImages.toString()})(document);`;

// The button looks like the image; the dialog scrolls an image larger than the screen. Print shows images plainly.
export const ZOOM_STYLE = `.pd-zoom-open { display: inline-block; max-width: 100%; padding: 0; margin: 0; border: 0; background: none; font: inherit; color: inherit; cursor: zoom-in; }
.pd-zoom-open:focus-visible { outline: 3px solid Highlight; outline-offset: 2px; }
dialog.pd-zoom { max-width: 100vw; max-height: 100vh; box-sizing: border-box; padding: 1rem; overflow: auto; background: Canvas; color: CanvasText; }
dialog.pd-zoom::backdrop { background: rgb(0 0 0 / 0.8); }
dialog.pd-zoom figure { margin: 0; }
dialog.pd-zoom img { display: block; max-width: none; width: auto; height: auto; }
dialog.pd-zoom figcaption { margin-top: 0.5rem; }
.pd-zoom-close { position: sticky; top: 0; float: right; font: inherit; padding: 0.25rem 0.75rem; }
@media print {
  .pd-zoom-open { display: inline; cursor: auto; }
  dialog.pd-zoom { display: none; }
}`;

/** What a standalone page adds for zoom: { html, style, script }, or { html } alone when no image is zoomed. */
export function zoomParts(html, mode) {
  const marked = markZoom(html, mode);
  return marked.count ? { html: marked.html, style: `<style>\n${ZOOM_STYLE}\n</style>`, script: ZOOM_SCRIPT } : { html };
}
