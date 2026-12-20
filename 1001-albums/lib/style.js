// Injects component-scoped CSS once per unique block. Styles should wrap
// themselves in @layer components so injection order never affects cascade.
const injected = new Set();
export function css(strings, ...vals) {
  const text = String.raw(strings, ...vals);
  if (injected.has(text)) return;
  injected.add(text);
  const el = document.createElement('style');
  el.textContent = text;
  document.head.appendChild(el);
}
