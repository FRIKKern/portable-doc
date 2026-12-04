// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone: an image wider than the text column (its width known) is marked for one fixed
// script that makes it a button named "Enlarge: <alt>"; activating it opens a native modal <dialog> with the image at
// its natural size (its own src, so the browser's cached copy), its caption and a Close button. showModal makes the
// page behind inert and Escape closes it; focus goes to Close and back to the image on close. --image-zoom marks every
// image, meta.imageZoom false none. The script holds no doc text, so with scripts off the images are plain.

// The text column: the page theme's --pd-measure, 48rem at 16 px.
export const COLUMN_PX = 768;

// The renderer's own image tag: doc text in src and alt is escaped, so this literal and the width attribute are its own.
const IMAGE = /<img src="[^"]*" alt="[^"]*" data-bp-lightboxable="true"[^>]*>/g;

/** meta.imageZoom: false (or "false") turns the zoom off, true (or "true") puts it on every image, else wide ones. */
export function metaImageZoom(doc) {
  const meta = doc !== null && typeof doc === 'object' && !Array.isArray(doc) ? doc.meta : undefined;
  const raw = meta !== null && typeof meta === 'object' ? meta.imageZoom : undefined;
  if (raw === false || raw === 'false') return 'off';
  return raw === true || raw === 'true' ? 'all' : 'wide';
}

/** The rendered body with each image to zoom marked: all of them, or ('wide') those wider than the column. */
export function markImages(html, mode = 'wide') {
  let count = 0;
  if (mode === 'off') return { html, count };
  const marked = html.replace(IMAGE, (tag) => {
    const width = / width="(\d+(?:\.\d+)?)(?:px)?"/.exec(tag);
    if (mode !== 'all' && !(width && Number(width[1]) > COLUMN_PX)) return tag;
    count += 1;
    return `<img data-pd-zoom${tag.slice(4)}`;
  });
  return { html: marked, count };
}

/** Opens the dialog for one enlarge button and returns it; on close it is removed and focus goes back. Runs in the page. */
export function openZoom(button) {
  const doc = button.ownerDocument;
  const img = button.querySelector('img');
  const alt = img.getAttribute('alt') || '';
  const dialog = doc.createElement('dialog');
  dialog.className = 'pd-zoom';
  dialog.setAttribute('aria-label', alt || 'Image');
  const close = doc.createElement('button');
  close.type = 'button';
  close.className = 'pd-zoom-close';
  close.textContent = 'Close';
  close.addEventListener('click', () => dialog.close());
  const frame = doc.createElement('div');
  frame.className = 'pd-zoom-frame';
  const big = doc.createElement('img');
  big.src = img.getAttribute('src');
  big.alt = alt;
  frame.append(big);
  dialog.append(close, frame);
  const figure = button.closest('figure');
  const caption = figure && figure.querySelector('figcaption');
  if (caption) {
    const p = doc.createElement('p');
    p.className = 'pd-zoom-caption';
    p.textContent = caption.textContent;
    dialog.append(p);
  }
  dialog.addEventListener('close', () => {
    dialog.remove();
    button.focus();
  });
  doc.body.append(dialog);
  dialog.showModal();
  close.focus();
  return dialog;
}

// Runs in the page, after openZoom: each marked image goes inside a button that opens its dialog.
function wire() {
  for (const img of document.querySelectorAll('img[data-pd-zoom]')) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pd-zoom-open';
    button.setAttribute('aria-label', `Enlarge: ${img.getAttribute('alt') || 'image'}`);
    img.replaceWith(button);
    button.append(img);
    button.addEventListener('click', () => openZoom(button));
  }
}

export const ZOOM_SCRIPT = `(() => {
const openZoom = ${openZoom};
(${wire})();
})();
`;
if (/<\/script|<!--/i.test(ZOOM_SCRIPT)) throw new Error('the zoom script would close its <script> element');

export const ZOOM_STYLE = `<style>
button.pd-zoom-open { display: inline-block; max-width: 100%; padding: 0; border: 0; background: none; font: inherit; color: inherit; cursor: zoom-in; }
button.pd-zoom-open:focus-visible { outline: 2px solid var(--pd-accent, currentColor); outline-offset: 2px; }
dialog.pd-zoom { max-width: calc(100vw - 2rem); max-height: calc(100vh - 2rem); padding: .75rem; overflow: auto; }
dialog.pd-zoom::backdrop { background: rgb(0 0 0 / .7); }
.pd-zoom-frame { overflow: auto; }
.pd-zoom-frame img { display: block; max-width: none; height: auto; }
.pd-zoom-close { position: sticky; top: 0; float: right; font: inherit; }
.pd-zoom-caption { margin: .5rem 0 0; }
@media print { button.pd-zoom-open { cursor: auto; } dialog.pd-zoom { display: none !important; } }
</style>`;
