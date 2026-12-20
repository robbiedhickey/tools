# Making a Desktop Web App Feel Native on Mobile (PWA)

Lessons learned converting a single-file Preact PWA from a desktop-first web app to something that genuinely feels like a native iOS/Android app. Ordered roughly by impact.

---

## 1. Bottom Tab Bar Navigation

**The single biggest change.** Move primary navigation from a top tab strip to a fixed bottom bar with icons + labels. This is where thumbs live on a phone.

```css
.bottom-nav {
  display: none; /* hidden on desktop */
  position: fixed; bottom: 0; left: 0; right: 0; z-index: 20;
  background: rgba(246, 245, 243, 0.88);
  -webkit-backdrop-filter: saturate(180%) blur(20px);
  backdrop-filter: saturate(180%) blur(20px);
  border-top: 1px solid var(--border);
  padding-bottom: env(safe-area-inset-bottom); /* iPhone home indicator */
}
@media (max-width: 620px) {
  .bottom-nav { display: flex; }
  .tabs { display: none; } /* hide top tab strip */
  .page { padding-bottom: calc(60px + env(safe-area-inset-bottom)); } /* clear the nav */
}
```

Use **Material Symbols** (or any icon font already loaded) — `home`, `queue_music`, `group`, `person`. Keep 4–5 items max. Labels in `10px uppercase` beneath each icon.

**Frosted glass** (`backdrop-filter: blur + saturate`) is essential — without it the nav looks like a hard block, not an OS element. Both light and dark backgrounds need their own `rgba()` values.

---

## 2. Viewport Height in iOS Standalone PWA Mode

This is the most surprising platform bug. When your app is installed to the home screen, `100dvh` / `100vh` are computed incorrectly under `viewport-fit=cover` — iOS WebKit mis-handles the status bar region, so your root element ends up shorter than the actual window. Fixed bottom elements (like a bottom nav) stay pinned to the real bottom, leaving a gap.

**The fix:** chain `-webkit-fill-available` from `html → body → #app`. Declare `100dvh` first as the cross-browser fallback, then `-webkit-fill-available` — browsers that don't support it discard the line, iOS WebKit applies it.

```css
html { height: -webkit-fill-available; }

body {
  min-height: 100dvh;                 /* fallback */
  min-height: -webkit-fill-available; /* iOS standalone */
}

#app {
  display: flex; flex-direction: column;
  min-height: 100dvh;
  min-height: -webkit-fill-available;
}
```

Also ensure the flex chain all the way down to your page element works — every wrapper div between `#app` and your scrollable content needs `display: flex; flex-direction: column; flex: 1` so short-content pages fill the viewport rather than leaving dead space above the bottom nav.

```css
#app > div { display: flex; flex-direction: column; flex: 1; }
@media (max-width: 620px) { .page { flex: 1; } }
```

**Note:** `svh`, `lvh`, and `dvh` are all equally wrong in this case — they only differ by toolbar state, and standalone has no toolbars. The fix is `-webkit-fill-available`, not switching viewport units.

---

## 3. Page Transitions (View Transitions API)

Top-level navigation feels native when it animates. The View Transitions API makes this possible with minimal code, but there are important gotchas.

### The key gotcha: CSS scoping doesn't work

The intuitive approach — setting a `data-vt` attribute on `:root` and scoping CSS rules with `:root[data-vt] ::view-transition-old(root)` — **does not work**. The `::view-transition-*` pseudo-elements live in a special rendering layer and are not true CSS descendants of `:root`, so ancestor/descendant combinators never match them.

**Don't do this:**
```css
/* This selector never matches — ::view-transition-old is not a real descendant */
:root[data-vt="forward"] ::view-transition-old(root) { animation: ...; }
```

CSS custom properties **do** inherit into `::view-transition-*` via `var()`, so you can use them to swap animation names without scoping selectors.

### The correct approach: opt in via JS, not CSS

Control which navigations animate by conditionally calling `startViewTransition`. Navigations that call it get animated; others get an instant update. Use `var()` with defaults to support per-navigation animation variants.

```css
@media (prefers-reduced-motion: no-preference) {
  /* Tab switch — vertical rise */
  @keyframes vt-out { to   { opacity: 0; transform: translateY(-16px); } }
  @keyframes vt-in  { from { opacity: 0; transform: translateY(24px);  } }
  /* Forward drill — slide right */
  @keyframes vt-slide-out      { to   { opacity: 0; transform: translateX(-28px); } }
  @keyframes vt-slide-in       { from { opacity: 0; transform: translateX(28px);  } }
  /* Back — slide left */
  @keyframes vt-slide-back-out { to   { opacity: 0; transform: translateX(28px);  } }
  @keyframes vt-slide-back-in  { from { opacity: 0; transform: translateX(-28px); } }
  /* Sub-tab / filter — subtle fade, barely any movement */
  @keyframes vt-fade-out { to   { opacity: 0; transform: scale(0.99); } }
  @keyframes vt-fade-in  { from { opacity: 0; transform: scale(0.99); } }

  ::view-transition-old(root) { animation: var(--vt-out, vt-out) 220ms ease-out both; }
  ::view-transition-new(root) { animation: var(--vt-in,  vt-in)  220ms ease-out both; }
}
@media (prefers-reduced-motion: reduce) {
  ::view-transition-old(root), ::view-transition-new(root) { animation: none !important; }
}
```

```js
// Module-level state — avoids race conditions with t.finished cleanup
let _pendingVt = false;
let _pendingVtOut = null;
let _pendingVtIn = null;

function navigateTo(path) { location.assign(path); }

// Core: set animation variant and trigger
function navigatePage(path, { out: outAnim, in: inAnim } = {}) {
  _pendingVt = true;
  _pendingVtOut = outAnim || null;
  _pendingVtIn  = inAnim  || null;
  navigateTo(path);
}

// Navigation vocabulary — use the right one at every call site:
function navigateTab(path)    { navigatePage(path); }                                                        // top nav bar tabs — vertical rise
function navigateForward(path){ navigatePage(path, { out: 'vt-slide-out',      in: 'vt-slide-in'      }); } // drill into a screen — slides right
function navigateBack(path)   { navigatePage(path, { out: 'vt-slide-back-out', in: 'vt-slide-back-in' }); } // back buttons — slides left
function navigateSubTab(path) { navigatePage(path, { out: 'vt-fade-out',       in: 'vt-fade-in'       }); } // sub-tabs and filters — subtle fade

// Hashchange handler reads and clears flags atomically
const onNav = () => {
  const newRoute = getRouteFromLocation();
  const isNavTransition = _pendingVt;
  const outAnim = _pendingVtOut;
  const inAnim  = _pendingVtIn;
  _pendingVt = false; _pendingVtOut = null; _pendingVtIn = null;
  if (outAnim) document.documentElement.style.setProperty('--vt-out', outAnim);
  else         document.documentElement.style.removeProperty('--vt-out');
  if (inAnim)  document.documentElement.style.setProperty('--vt-in',  inAnim);
  else         document.documentElement.style.removeProperty('--vt-in');
  if (isNavTransition && document.startViewTransition) {
    const t = document.startViewTransition(() => setRoute(newRoute));
    t.finished.then(() => {
      document.documentElement.style.removeProperty('--vt-out');
      document.documentElement.style.removeProperty('--vt-in');
    });
  } else {
    setRoute(newRoute);
  }
};
```

### Navigation vocabulary guidelines

Every navigation in the app should use the right helper. The goal is to match the animation to the user's mental model of where they are in the hierarchy.

| Helper | Animation | When to use |
|---|---|---|
| `navigateTo` | None (instant) | Truly stateless updates — URL-encoded state changes like search queries where a flash would be jarring |
| `navigateTab` | Vertical rise | Tapping a top-level nav bar item |
| `navigateForward` | Slide right | Clicking any card, row, or link that drills into a new screen |
| `navigateSubTab` | Subtle fade (scale 0.99) | Switching tabs within a screen, toggling modes, swapping filter views |
| `navigateBack` | Slide left | Any "← Back to X" button in a banner or header |

**Opinion**: when in doubt, `navigateForward` is almost always correct for a tap on something that reveals new content. Reserve `navigateTo` for filter/state changes where the screen title doesn't change and content updates in place.

**Back button copy convention**: back buttons should read `← Back to [place]` with the arrow at the start. Forward shortcuts to a top-level tab (e.g. "View backlog →") should use `navigateTab`, not `navigateForward` or `navigateBack` — the arrow at the end signals it's a tab jump, not a drill-in.

### Why the module-level flag instead of setting an attribute?

Setting `document.documentElement.dataset.vt` before `location.assign()` looks correct but has a race: if a previous transition's `t.finished` promise resolves after you set the attribute (but before the new transition starts), it deletes the value you just set. The module-level flag is read and cleared atomically at the start of the hashchange handler, eliminating the race.

---

## 4. Modal Sheet Presentation

Modals that appear and disappear instantly are one of the strongest "this is a website" tells. Native apps present sheets that slide up from the bottom, and let you drag them back down to dismiss.

### Open/close animations

Define keyframes once; pick the variant per breakpoint. Mobile gets a bottom sheet, desktop gets a quick fade + scale:

```css
@keyframes modal-backdrop-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes modal-backdrop-out { from { opacity: 1; } to { opacity: 0; } }
@keyframes modal-scale-in { from { opacity: 0; transform: scale(0.97); } to { opacity: 1; transform: scale(1); } }
@keyframes modal-scale-out { from { opacity: 1; transform: scale(1); } to { opacity: 0; transform: scale(0.97); } }
@keyframes modal-sheet-in { from { transform: translateY(100%); } to { transform: translateY(0); } }
@keyframes modal-sheet-out { from { transform: translateY(0); } to { transform: translateY(100%); } }

@media (prefers-reduced-motion: no-preference) {
  .modal-backdrop { animation: modal-backdrop-in 200ms ease-out both; }
  .modal-backdrop.closing { animation: modal-backdrop-out 200ms ease-in both; }
  /* Desktop default: fade + scale */
  .modal { animation: modal-scale-in 180ms cubic-bezier(0.2, 0.8, 0.2, 1) both; }
  .modal.closing { animation: modal-scale-out 160ms ease-in both; }
}
@media (max-width: 760px) {
  @media (prefers-reduced-motion: no-preference) {
    /* Mobile: bottom sheet. This curve is close to iOS's sheet spring. */
    .modal { animation: modal-sheet-in 280ms cubic-bezier(0.32, 0.72, 0, 1) both; }
    .modal.closing { animation: modal-sheet-out 220ms cubic-bezier(0.32, 0.72, 0, 1) both; }
  }
  .modal-header { padding-top: max(18px, calc(env(safe-area-inset-top) + 8px)); touch-action: none; }
  .modal-drag-handle {
    display: block; position: absolute; top: 6px; left: 50%; transform: translateX(-50%);
    width: 36px; height: 4px; border-radius: 999px; background: var(--border);
  }
}
@media (prefers-reduced-motion: reduce) {
  /* Simple fades instead of movement */
  .modal-backdrop, .modal { animation: modal-fade-only-in 120ms ease-out both; }
  .modal-backdrop.closing, .modal.closing { animation: modal-fade-only-out 120ms ease-in both; }
}
```

### Close-then-unmount

The exit animation only plays if you delay the actual unmount. Pattern: a `closing` state toggles the class, and the real `onClose` fires on `animationend` — with a timeout fallback and a guard ref so it can never fire twice:

```js
const [closing, setClosing] = useState(false);
const closedRef = useRef(false);

const finishClose = () => {
  if (closedRef.current) return;
  closedRef.current = true;
  onClose(); // caller unmounts the modal
};

const requestClose = () => {
  if (closing) return;
  setClosing(true);
  const timer = setTimeout(finishClose, CLOSE_FALLBACK_MS); // 340ms — in case the event never fires
  modalRef.current?.addEventListener('animationend', () => { clearTimeout(timer); finishClose(); }, { once: true });
};
```

### Drag-to-dismiss

On mobile, touch-dragging down from the modal **header** (not the body — that must keep scrolling) translates the sheet with the finger. On release, dismiss if dragged past **25% of the sheet height** or flicked downward faster than **0.6 px/ms**; otherwise animate back to rest. Fire a haptic on dismiss.

Key details:
- Track velocity yourself: record `clientY`/`performance.now()` on each move, compute `(lastY - startY) / dt` at touch end. A short fast flick should dismiss even if the distance threshold wasn't reached.
- Ignore upward drags (`dy <= 0`) and multi-touch.
- `touch-action: none` on the header so the browser doesn't try to scroll while you drag.
- While dragging, drive `transform: translateY()` via inline style with `transition: none`; on release, switch to `transition: transform 240ms cubic-bezier(0.32, 0.72, 0, 1)` and set the target (0 to snap back, sheet height to dismiss), then finish on `transitionend`.
- Show a drag-handle pill at the top of the sheet on mobile only — it's the affordance that tells users the gesture exists.

### Gotcha: the open animation fights the drag

The open keyframe animates `transform` with `both` fill — so while you're dragging, the finished animation keeps re-asserting `translateY(0)` over your inline style. Switch the animation off while the sheet is being dragged or snapping back:

```css
.modal.interactive { animation: none !important; }
```

### Gotcha: `will-change: transform` breaks `position: fixed` descendants

If the modal backdrop (`position: fixed`) is rendered inside an element with `will-change: transform` (or any `transform`/`filter`), that ancestor becomes the containing block — the "fixed" modal then tracks the ancestor's scroll offset instead of the viewport. Either render modals in a portal at `body` level or keep `will-change: transform` off modal ancestors.

---

## 5. Pull-to-Refresh

`overscroll-behavior-y: contain` disables the browser's native pull-to-refresh, which you want to prevent accidental refreshes — but you need to replace it with a deliberate gesture.

```js
function usePullToRefresh(onRefresh, enabled) {
  const [pullY, setPullY] = useState(0);
  const refs = useRef({ startY: null, pullY: 0, onRefresh });
  refs.current.onRefresh = onRefresh;
  const THRESHOLD = 64;

  useEffect(() => {
    if (!enabled) { setPullY(0); return; }
    const r = refs.current;
    const onTouchStart = (e) => {
      if (window.scrollY === 0) { r.startY = e.touches[0].clientY; r.pullY = 0; }
    };
    const onTouchMove = (e) => {
      if (r.startY === null) return;
      const dy = e.touches[0].clientY - r.startY;
      if (dy > 0 && window.scrollY === 0) {
        // sqrt curve gives rubber-band resistance feel
        const rubber = Math.min(Math.sqrt(dy) * 4, THRESHOLD * 1.5);
        r.pullY = rubber; setPullY(rubber);
      }
    };
    const onTouchEnd = () => {
      if (r.startY === null) return;
      if (r.pullY >= THRESHOLD) { haptic([10, 40, 20]); r.onRefresh(); }
      r.startY = null; r.pullY = 0; setPullY(0);
    };
    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchmove', onTouchMove, { passive: true });
    document.addEventListener('touchend', onTouchEnd);
    return () => {
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', onTouchEnd);
    };
  }, [enabled]);

  return pullY;
}
```

Key details:
- Only activate when `scrollY === 0` — otherwise it interferes with normal scrolling
- Use a **square-root resistance curve** (`Math.sqrt(dy) * 4`) — feels springy, not linear
- Store the callback in a ref so the effect doesn't re-register every render
- Show a circular indicator that rotates as the user pulls; turn it accent-colored at threshold
- Disable while already refreshing to prevent double-fires

---

## 6. Haptic Feedback

Android supports `navigator.vibrate()`; iOS does not (silently ignored). Wire it to every meaningful touch action — tabs, star ratings, submit success/error.

```js
function haptic(ms) {
  if (navigator.vibrate) navigator.vibrate(ms);
}

// Usage patterns:
haptic(6);              // tab tap — barely perceptible
haptic(8);              // star selection — light pulse
haptic([10, 40, 20]);   // success — short-gap-short
haptic([30, 50, 30]);   // error — heavier pattern
```

Even though it only works on Android, it costs nothing on iOS and the patterns add real polish on devices that support it.

---

## 7. Press State Animations

Native apps give instant visual feedback on every tap. CSS `:active` with `transform: scale()` achieves this cheaply — it's GPU-composited and doesn't cause reflow.

```css
/* Navigation items */
.bottom-nav-item { transition: transform 0.08s, opacity 0.08s; }
.bottom-nav-item:active { transform: scale(0.88); opacity: 0.7; }

/* Buttons */
.pill-btn { transition: transform 0.08s, opacity 0.08s; }
.pill-btn:active:not(:disabled) { transform: scale(0.96); opacity: 0.85; }

/* Star rating — larger feedback for a more deliberate action */
.star-pick { transition: transform 0.1s; }
.star-pick:active { transform: scale(0.78); }
```

Keep the transition duration **under 100ms** — faster than this feels instant (good), slower starts feeling laggy.

---

## 8. Tab Icon Spring Bounce

When the active tab changes, animate the newly-active icon with a spring overshoot. Pure CSS, triggers automatically when the `.active` class is applied.

```css
@media (prefers-reduced-motion: no-preference) {
  @keyframes tab-pop {
    0%   { transform: scale(0.72); }
    60%  { transform: scale(1.18); }
    100% { transform: scale(1); }
  }
  .bottom-nav-item.active .bottom-nav-icon {
    animation: tab-pop 0.32s cubic-bezier(0.34, 1.56, 0.64, 1) both;
  }
}
```

The `cubic-bezier(0.34, 1.56, 0.64, 1)` is a spring curve — control points above 1.0 create the overshoot.

---

## 9. iOS Input Focus Zoom (and the Stuck-Zoom Bug)

iOS Safari **auto-zooms the viewport when focusing any input with a computed font-size under 16px**. In a standalone (home screen) PWA this is worse than in the browser: there's no toolbar affordance to zoom back out, so after dismissing the keyboard the page can stay stuck zoomed in and the user has to pinch back manually.

Two-part fix:

**1. Every focusable text field gets ≥16px on mobile.** If 16px looks oversized on desktop, restore the smaller size only where a mouse is present:

```css
.filter-input {
  font: inherit; font-size: 16px; /* mobile default — prevents iOS focus zoom */
}
@media (hover: hover) and (min-width: 761px) {
  .filter-input { font-size: 13px; } /* desktop can go smaller */
}
```

`(hover: hover)` is the right gate — it targets pointer-based devices rather than guessing from width alone. Audit **all** of `input`, `textarea`, and `select`, including inline-styled one-offs; a single 14px search field is enough to trigger the zoom.

**2. Add `maximum-scale=1` to the viewport meta:**

```html
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1, viewport-fit=cover">
```

Since iOS 10, Safari **ignores `maximum-scale` for user pinch-zoom** (accessibility preserved) but still honors it for the *automatic* focus zoom — so this suppresses the zoom without trapping users. Do **not** add `user-scalable=no`; it signals intent to break accessibility and some Android browsers respect it.

---

## 10. Input Attributes for Mobile Keyboards

These attributes make a meaningful difference on mobile and have zero cost on desktop.

```html
<!-- Username / identifier fields -->
<input
  autocapitalize="none"
  autocorrect="off"
  spellcheck="false"
  autocomplete="username"
  enterkeyhint="go"
/>

<!-- Multi-line text entry -->
<textarea
  enterkeyhint="enter"
  autocomplete="off"
></textarea>
```

- `enterkeyhint` changes the return key label on the software keyboard (`"go"`, `"search"`, `"send"`, `"enter"`, `"next"`, `"done"`)
- `autocapitalize="none"` prevents auto-capitalizing the first letter — critical for usernames
- `autocorrect="off"` prevents mangling technical input

---

## 11. Touch Interaction Polish

```css
/* Prevent long-press context menu on images and interactive elements */
.album-art { -webkit-touch-callout: none; }
.star-pick  { -webkit-touch-callout: none; user-select: none; }
.bottom-nav-item { -webkit-touch-callout: none; }

/* Tell the browser these elements handle their own touch — skip 300ms delay */
.bottom-nav-item { touch-action: manipulation; }
.pill-btn        { touch-action: manipulation; }

/* Contain scroll rubber-banding within the list, not the whole page */
.review-list { overscroll-behavior: contain; }
```

---

## 12. Performance Optimizations

```css
/* Skip rendering off-screen list items entirely */
.review-item {
  content-visibility: auto;
  contain-intrinsic-size: 0 88px; /* estimated height for layout */
}
```

```html
<!-- Defer off-screen image decoding -->
<img loading="lazy" decoding="async" />
```

`content-visibility: auto` is the highest-ROI CSS performance property for long lists — the browser skips layout, paint, and compositing for off-screen items until they're about to scroll into view.

---

## 13. Image Fade-In on Load

Lazy-loaded images popping in abruptly reads as web; native apps fade artwork in. CSS transition driven by a class added on load:

```css
img.album-art, img.explore-album-thumb {
  opacity: 0; transition: opacity 200ms ease-out;
}
img.album-art.img-loaded, img.explore-album-thumb.img-loaded { opacity: 1; }
@media (prefers-reduced-motion: reduce) {
  img.album-art, img.explore-album-thumb { transition: none; }
}
```

```js
// Fresh loads fade in via onLoad; cached images that are already .complete by the
// time the ref fires get marked loaded immediately so there's no flash.
export function onImgLoad(e) { e.target.classList.add('img-loaded'); }
export function imgLoadRef(el) { if (el && el.complete) el.classList.add('img-loaded'); }
```

```html
<img class="album-art" src=${url} loading="lazy" decoding="async"
     ref=${imgLoadRef} onLoad=${onImgLoad} />
```

Key details:
- **The `.complete` check in the ref is not optional.** Without it, cached images render invisible until React/Preact fires `onLoad` — which may never happen for images that completed before hydration. Result: intermittent blank thumbnails.
- **Scope the CSS to `img.classname`**, not bare `.classname`, if placeholder `<div>`s reuse the same class for sizing — otherwise the placeholders start invisible too.
- **Lock dimensions so nothing reflows** during load: `aspect-ratio: 1 / 1; object-fit: cover;` on art that doesn't already have fixed pixel sizes.

---

## 14. PWA Meta Tags

```html
<!-- Prevents white flash on dark-mode launch -->
<meta name="color-scheme" content="light dark">

<!-- Required for edge-to-edge layout with safe area insets -->
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">

<!-- iOS home screen appearance -->
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
```

`viewport-fit=cover` is what enables your layout to extend under the iPhone notch and home indicator — essential for the bottom nav to reach the true screen edge. Pair with `env(safe-area-inset-bottom)` in CSS to pad content above the home indicator.

---

## 15. Safe Area Insets

The notch, Dynamic Island, and home indicator carve out regions the OS reserves. Use CSS env variables to respect them:

```css
/* Bottom nav sits behind home indicator; pad internally */
.bottom-nav { padding-bottom: env(safe-area-inset-bottom); }

/* Page content needs extra bottom padding to clear the nav + safe area */
.page { padding-bottom: calc(60px + env(safe-area-inset-bottom)); }

/* Toasts and FABs above the bottom nav */
.toast { bottom: calc(68px + env(safe-area-inset-bottom)); }
```

---

## 16. Manifest: Maskable Icon & display_override

Two cheap manifest wins:

```json
{
  "display": "standalone",
  "display_override": ["standalone"],
  "icons": [
    { "src": "icon-512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "icon-512-maskable.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
```

- **Maskable icon**: without a `"purpose": "maskable"` variant, Android letterboxes your icon inside a white circle/squircle. A maskable icon must keep its artwork inside the central **~80% safe zone**, with the background color filling the full canvas. You can generate one from an existing icon with `sips` (macOS, no dependencies): scale the source to ~80% and pad it back to full size on a solid background.
- **`display_override`**: forward-compat — lets you later prepend newer modes (e.g. `"window-controls-overlay"`) while `display` stays the fallback.

---

## 17. PWA Update Behavior

Without a service worker, iOS home screen PWAs cache aggressively at the OS level. Updates to your deployed files do **not** automatically propagate to an installed PWA. Users need to:

1. Delete the home screen icon
2. Open the URL in Safari (not via the icon) — this fetches the latest version
3. Re-add to home screen

If you want automatic updates, you need a service worker with a cache-busting strategy (e.g., network-first or stale-while-revalidate). Without one, treat the home screen PWA as a separate install that requires re-adding after significant updates.

---

## Summary Checklist

| Category | Change | Impact |
|---|---|---|
| Navigation | Bottom tab bar with icons | Very high |
| Layout | `-webkit-fill-available` height chain for iOS standalone | High |
| Transitions | Directional View Transitions on tab switch | High |
| Modals | Bottom-sheet slide-up + drag-to-dismiss on mobile | High |
| Input | ≥16px input font-size + `maximum-scale=1` (kills iOS focus zoom) | High |
| Gesture | Pull-to-refresh with rubber-band resistance | High |
| Feedback | `navigator.vibrate()` haptics on key actions | Medium (Android only) |
| Feedback | `:active` scale transforms on all interactive elements | Medium |
| Feedback | Spring bounce on active tab icon | Medium |
| Input | `enterkeyhint`, `autocapitalize`, `autocorrect` on inputs | Medium |
| Touch | `-webkit-touch-callout: none` on images and controls | Low |
| Touch | `touch-action: manipulation` to remove 300ms tap delay | Low |
| Performance | `content-visibility: auto` on list items | Medium |
| Performance | `loading="lazy" decoding="async"` on images | Low |
| Images | Fade-in on load with `img.complete` cached-image guard | Low |
| PWA | `color-scheme` meta to prevent white flash | Low |
| PWA | `viewport-fit=cover` + `env(safe-area-inset-*)` | High |
| PWA | Maskable icon variant + `display_override` in manifest | Low |
