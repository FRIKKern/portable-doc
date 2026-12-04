// SPDX-License-Identifier: Apache-2.0
// An image block's darkSrc, the picture a dark page shows: settled for a page whose theme is fixed
// (render --theme), and listed beside its src by portable-doc images.

import { eachBlock } from './block-walk.js';

const darkOf = (b) => (b.type === 'image' && typeof b.darkSrc === 'string' && b.darkSrc.trim() !== '' ? b.darkSrc : null);

/**
 * Each image under `blocks` settled, in place, for a page of `theme`: dark makes its darkSrc its src,
 * light and print drop the darkSrc; auto leaves it, for the <picture> that switches by the reader's
 * colour scheme. The renderer refuses an unsafe address in src as it does in darkSrc. Gives the undo,
 * which puts each image back as it was (the page's social image stays the src).
 */
export function settleDarkImages(blocks, theme) {
  const was = [];
  if (theme === 'dark' || theme === 'light' || theme === 'print') {
    eachBlock(blocks, (b) => {
      if (b.type !== 'image' || !Object.hasOwn(b, 'darkSrc')) return;
      was.push([b, Object.hasOwn(b, 'src'), b.src, b.darkSrc]);
      const dark = darkOf(b);
      if (theme === 'dark' && dark !== null) b.src = dark;
      delete b.darkSrc;
    });
  }
  return () => {
    for (const [b, had, src, dark] of was) {
      if (had) b.src = src;
      else delete b.src;
      b.darkSrc = dark;
    }
  };
}

/** `images(blocks)` rows with a row after each image that has a darkSrc: its address as src, its path <block>/darkSrc. */
export const withDarkRows = (rows) => rows.flatMap((r) => {
  const dark = r.type === 'image' ? darkOf(r.block) : null;
  return dark === null ? [r] : [r, { ...r, path: `${r.path}/darkSrc`, src: dark }];
});
