import { JSDOM } from "jsdom";
const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", {
  pretendToBeVisual: true,
  url: "http://localhost/",
});
const { window } = dom;
for (const name of [
  "customElements", "CustomEvent", "document", "DOMParser", "Element", "Event",
  "EventTarget", "HTMLElement", "KeyboardEvent", "MutationObserver", "Node",
  "NodeFilter", "Selection", "Text",
]) {
  globalThis[name] = window[name];
}
globalThis.window = window;
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: window.navigator,
});
globalThis.getComputedStyle = window.getComputedStyle.bind(window);
globalThis.requestAnimationFrame = window.requestAnimationFrame.bind(window);
globalThis.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
globalThis.CSS ||= { escape: (value) => String(value) };
window.BP_PAPER_EDITOR_NO_INJECT = true;
await import("../../packages/editor/src/canvas/index.js");

export async function mount(t, blocks) {
  const canvas = document.createElement("bp-paper-canvas");
  canvas.blocks = blocks;
  document.body.appendChild(canvas);
  t.after(() => {
    canvas.remove();
    window.close();
  });
  await new Promise((resolve) => setTimeout(resolve, 350));
  return canvas;
}

// For a host that must finish before mount, such as the async HTTP recipe in
// EMBED-CONTRACT.md: build the canvas unmounted, await connect(canvas), then
// mount it. Returns the canvas and what connect resolved to.
export async function mountAfter(t, connect) {
  const canvas = document.createElement("bp-paper-canvas");
  t.after(() => {
    canvas.remove();
    window.close();
  });
  const connected = await connect(canvas);
  document.body.appendChild(canvas);
  await new Promise((resolve) => setTimeout(resolve, 350));
  return { canvas, connected };
}
