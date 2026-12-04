// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone: an image wider than the text column (its width given, over 768 px) becomes, in
// the page, a button named "Enlarge: <alt>" that opens it at its natural size in a native modal <dialog>, with its
// figure's caption and a Close button: focus moves into the dialog and back to the image on close, Escape closes it,
// and the page behind is inert. On by default; meta.imageZoom false turns it off; --image-zoom also takes images with
// no width given. The renderer only marks the images; one fixed script, which holds no doc text and reuses each
// image's own src, adds the buttons, so with scripts off (or no <dialog>) the images are plain, as they are in print.

// The page's text column, 48rem.
export const TEXT_WIDTH = 768;

// The renderer's own image tag: doc text in it is escaped, so this literal and the width attribute are its own.
const IMG = /<img src="[^"]*" alt="[^"]*" data-bp-lightboxable="true"[^>]*>/g;
const WIDTH = /\swidth="\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*"/;

/** Whether the doc lets images zoom: yes unless meta.imageZoom is false or "false". */
export function metaImageZoom(doc) {
  const meta = doc !== null && typeof doc === 'object' && !Array.isArray(doc) ? doc.meta : undefined;
  const raw = meta !== null && typeof meta === 'object' ? meta.imageZoom : undefined;
  return raw !== false && raw !== 'false';
}

/** The rendered body with each image wider than the column marked for the script; `all` marks those with no width too. */
export function markImages(html, { all = false } = {}) {
  return html.replace(IMG, (tag) => {
    const width = WIDTH.exec(tag);
    return (width ? Number(width[1]) > TEXT_WIDTH : all) ? tag.replace('data-bp-lightboxable="true"', '$& data-pd-zoom') : tag;
  });
}

/** Puts focus back on what opened the dialog, when it is still on the page. Runs in the page too. */
export function returnFocus(opener) {
  if (opener && opener.isConnected) opener.focus();
}

// Runs in the page, after returnFocus: one modal dialog for the page, and a button around each marked image.
export function wireImageZoom() {
  const images = document.querySelectorAll('img[data-pd-zoom]');
  if (!images.length || typeof HTMLDialogElement !== 'function' || typeof HTMLDialogElement.prototype.showModal !== 'function') return;
  const dialog = document.createElement('dialog');
  dialog.className = 'pd-zoom-dialog';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'pd-zoom-close';
  close.textContent = 'Close';
  const figure = document.createElement('figure');
  const big = document.createElement('img');
  const caption = document.createElement('figcaption');
  figure.append(big, caption);
  dialog.append(close, figure);
  document.body.append(dialog);
  let opener = null;
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    dialog.close();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    returnFocus(opener);
    opener = null;
  });
  for (const img of images) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pd-zoom';
    button.setAttribute('aria-label', img.alt ? `Enlarge: ${img.alt}` : 'Enlarge image');
    img.replaceWith(button);
    button.append(img);
    button.addEventListener('click', () => {
      opener = button;
      big.src = img.currentSrc || img.src;
      big.alt = img.alt;
      const own = button.closest('figure') && button.closest('figure').querySelector('figcaption');
      caption.replaceChildren();
      for (const node of own ? own.childNodes : []) caption.append(node.cloneNode(true));
      caption.hidden = !own;
      dialog.setAttribute('aria-label', img.alt || 'Image');
      dialog.showModal();
      close.focus();
    });
  }
}

export const ZOOM_SCRIPT = `(() => {
const returnFocus = ${returnFocus};
(${wireImageZoom})();
})();
`;
if (/<\/script|<!--/i.test(ZOOM_SCRIPT)) throw new Error('the image zoom script would close its <script> element');

export const ZOOM_STYLE = `<style>
button.pd-zoom { display: inline-block; max-width: 100%; margin: 0; padding: 0; border: 0; background: none; font: inherit; color: inherit; cursor: zoom-in; }
button.pd-zoom:focus-visible, .pd-zoom-close:focus-visible { outline: 2px solid var(--pd-accent, currentColor); outline-offset: 2px; }
.pd-zoom-dialog { max-width: calc(100vw - 2rem); max-height: calc(100vh - 2rem); overflow: auto; padding: 1rem; background: Canvas; color: CanvasText; }
.pd-zoom-dialog::backdrop { background: rgb(0 0 0 / 0.7); }
.pd-zoom-dialog figure { margin: 0; }
.pd-zoom-dialog img { display: block; max-width: none; height: auto; }
.pd-zoom-close { position: sticky; top: 0; float: right; font: inherit; }
@media print { button.pd-zoom { cursor: auto; } .pd-zoom-dialog { display: none !important; } }
</style>`;
