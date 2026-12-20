import { h, Fragment } from 'preact';
import { useState, useEffect, useRef } from 'preact/hooks';
import htm from 'htm';
import { STREAMING_ICONS, PRIMARY_STREAMING_SERVICES, LANKY_GIF_URL, LANKY_LOADING_GIF_URL } from '../lib/constants.js';
import { streamingLinks, modalFrameUrl } from '../lib/format.js';
import { subscribeToasts, dismissToast } from '../lib/toast.js';
import { haptic } from '../lib/routing.js';
import { css } from '../lib/style.js';

const html = htm.bind(h);

css`@layer components {
  .center { text-align: center; }
  .streaming-icons-col { display: flex; flex-direction: row; gap: 8px; flex-shrink: 0; align-items: center; }
  .streaming-icon-btn { display: inline-flex; border-radius: 6px; line-height: 0; opacity: 0.55; transition: opacity 0.15s, transform 0.15s; }
  .streaming-icon-btn svg { fill: var(--text); }
  .streaming-icon-btn:hover { opacity: 1; transform: scale(1.08); }
  .lanky-loader {
    width: 96px; height: 96px; object-fit: contain; display: block;
    margin: 0 auto 10px;
  }
  .splash {
    position: fixed; inset: 0; z-index: 9999;
    background: var(--bg);
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 14px;
  }
  .splash-gif { width: 120px; height: 120px; object-fit: contain; }
  .splash-label { font-size: 13px; color: var(--text-dim); }
  @keyframes modal-backdrop-in { from { opacity: 0; } to { opacity: 1; } }
  @keyframes modal-backdrop-out { from { opacity: 1; } to { opacity: 0; } }
  @keyframes modal-scale-in { from { opacity: 0; transform: scale(0.97); } to { opacity: 1; transform: scale(1); } }
  @keyframes modal-scale-out { from { opacity: 1; transform: scale(1); } to { opacity: 0; transform: scale(0.97); } }
  @keyframes modal-sheet-in { from { transform: translateY(100%); } to { transform: translateY(0); } }
  @keyframes modal-sheet-out { from { transform: translateY(0); } to { transform: translateY(100%); } }
  @keyframes modal-fade-only-in { from { opacity: 0; } to { opacity: 1; } }
  @keyframes modal-fade-only-out { from { opacity: 1; } to { opacity: 0; } }
  .modal-backdrop {
    position: fixed; inset: 0; z-index: 50; background: rgba(31, 29, 26, 0.58);
    padding: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
    display: flex; align-items: center; justify-content: center;
    overflow: hidden; overscroll-behavior: contain;
  }
  .modal {
    width: min(1120px, 100%); height: min(860px, calc(100dvh - 24px));
    max-height: calc(100dvh - 24px);
    background: var(--card); border-radius: 4px; border: 1px solid var(--border);
    box-shadow: 0 20px 60px rgba(31, 29, 26, 0.28);
    display: flex; flex-direction: column; overflow: hidden;
    min-height: 0;
  }
  @media (prefers-reduced-motion: no-preference) {
    .modal-backdrop { animation: modal-backdrop-in 200ms ease-out both; }
    .modal-backdrop.closing { animation: modal-backdrop-out 200ms ease-in both; }
    .modal { animation: modal-scale-in 180ms cubic-bezier(0.2, 0.8, 0.2, 1) both; }
    .modal.closing { animation: modal-scale-out 160ms ease-in both; }
  }
  @media (prefers-reduced-motion: reduce) {
    .modal-backdrop { animation: modal-fade-only-in 120ms ease-out both; }
    .modal-backdrop.closing { animation: modal-fade-only-out 120ms ease-in both; }
    .modal { animation: modal-fade-only-in 120ms ease-out both; }
    .modal.closing { animation: modal-fade-only-out 120ms ease-in both; }
  }
  /* Dragging/snapping-back the sheet drives transform via inline style — the open/close
     keyframe animation (which has its own opinion about transform, and would otherwise keep
     re-asserting it via fill-forwards) is switched off while that's happening. */
  .modal.interactive { animation: none !important; }
  .modal-actions { margin-left: auto; display: flex; gap: 8px; align-items: center; }
  .modal-close {
    border: 1px solid var(--border); background: var(--bg); border-radius: 2px;
    cursor: pointer; color: var(--text); font-size: 16px; line-height: 1; padding: 4px 8px;
  }
  .modal-close:hover { background: var(--neutral-soft); }
  .modal-drag-handle { display: none; }
  .modal-frame-wrap { flex: 1; min-height: 0; overflow: hidden; background: #fff; }
  .modal iframe { border: 0; width: 100%; height: 100%; display: block; background: #fff; }
  @media (max-width: 760px) {
    .modal-backdrop { padding: 0; align-items: stretch; }
    .modal {
      width: 100%; height: 100dvh; max-height: 100dvh;
      border-radius: 0; border-left: 0; border-right: 0;
    }
    @media (prefers-reduced-motion: no-preference) {
      .modal { animation: modal-sheet-in 280ms cubic-bezier(0.32, 0.72, 0, 1) both; }
      .modal.closing { animation: modal-sheet-out 220ms cubic-bezier(0.32, 0.72, 0, 1) both; }
    }
    .modal-drag-handle {
      display: block; position: absolute; top: 6px; left: 50%; transform: translateX(-50%);
      width: 36px; height: 4px; border-radius: 999px; background: var(--border);
    }
    .modal-actions .link-chip { display: none; }
  }
  .toast {
    position: fixed; right: 16px; bottom: 16px; z-index: 40;
    width: min(420px, calc(100vw - 32px));
    background: var(--card); border: 1px solid #fecaca; border-left: 4px solid var(--bad);
    border-radius: 8px; box-shadow: 0 12px 30px rgba(31, 29, 26, 0.16);
    padding: 12px 14px; display: flex; gap: 12px; align-items: flex-start;
  }
  .toast-title { font-weight: 700; font-size: 13px; color: var(--bad); margin-bottom: 2px; }
  .toast-body { font-size: 13px; color: var(--text-dim); }
  .toast-close {
    margin-left: auto; border: 0; background: transparent; color: var(--text-dim);
    cursor: pointer; font-size: 18px; line-height: 1; padding: 0 2px;
  }
  /* .toast is fixed-position for the single RefreshErrorToast; the stack container takes over
     that positioning so multiple toasts flow upward instead of piling on one spot. */
  .toast-stack {
    position: fixed; right: 16px; bottom: 16px; z-index: 41;
    display: flex; flex-direction: column-reverse; gap: 8px;
    width: min(420px, calc(100vw - 32px));
  }
  .toast-stack .toast { position: static; width: auto; }
  @media (max-width: 620px) {
    .toast { bottom: 86px; }
    .toast-stack { bottom: 86px; }
  }
}`;

// ---------- small components ----------
export function StreamingServiceIcon({ service, url }) {
  const iconFn = STREAMING_ICONS[service];
  if (!iconFn) return html`<a class="link-chip" href=${url} target="_blank" rel="noopener">${service}</a>`;
  return html`
    <a
      href=${url}
      target="_blank"
      rel="noopener"
      title=${service}
      class="streaming-icon-btn"
      dangerouslySetInnerHTML=${{ __html: iconFn(service === 'YouTube Music' ? 44 : 36) }}
    />
  `;
}

export function StreamingLinks({ album, extraLinks = [] }) {
  const base = streamingLinks(album).filter(l => PRIMARY_STREAMING_SERVICES.includes(l.service));
  const seen = new Set(base.map(l => l.service));
  const extra = extraLinks.filter(l => PRIMARY_STREAMING_SERVICES.includes(l.service) && !seen.has(l.service));
  const links = [...base, ...extra];
  if (!links.length) return null;
  return html`
    <div class="streaming-icons-col">
      ${links.map(l => html`<${StreamingServiceIcon} service=${l.service} url=${l.url} />`)}
    </div>
  `;
}

// A native-feeling sheet on mobile: slides up on open, can be dragged down from the header to
// dismiss, and slides/fades back out before the caller's onClose actually unmounts it. Desktop
// gets a quick fade+scale instead. All of this is driven by CSS animations/keyframes in
// index.html (.modal-backdrop/.modal + .closing/.interactive) — this component just toggles the
// classes and inline drag transform, and waits for the animation/transition to finish before
// calling the real onClose.
const DRAG_DISMISS_RATIO = 0.25; // fraction of sheet height that counts as "dragged far enough"
const FLICK_VELOCITY = 0.6; // px/ms — a fast downward flick dismisses even if short
const CLOSE_FALLBACK_MS = 340; // unmount even if animationend/transitionend never fires

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function SiteModal({ url, title, onClose }) {
  const [closing, setClosing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [snapping, setSnapping] = useState(false);
  const [dragY, setDragY] = useState(0);
  const modalRef = useRef(null);
  const closedRef = useRef(false);
  const dragRef = useRef({ startY: 0, startTime: 0, lastY: 0, lastTime: 0 });

  const finishClose = () => {
    if (closedRef.current) return;
    closedRef.current = true;
    onClose();
  };

  const requestClose = () => {
    if (closing) return;
    setClosing(true);
    const el = modalRef.current;
    const timer = setTimeout(finishClose, CLOSE_FALLBACK_MS);
    const done = () => { clearTimeout(timer); finishClose(); };
    if (el) el.addEventListener('animationend', done, { once: true });
    else finishClose();
  };

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') requestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closing]);

  const onHeaderTouchStart = (e) => {
    if (closing || dragging || prefersReducedMotion() || window.innerWidth > 760) return;
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    dragRef.current = { startY: t.clientY, startTime: performance.now(), lastY: t.clientY, lastTime: performance.now() };
    setSnapping(false);
    setDragging(true);
  };
  const onHeaderTouchMove = (e) => {
    if (!dragging || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dy = t.clientY - dragRef.current.startY;
    if (dy <= 0) { setDragY(0); return; }
    if (e.cancelable) e.preventDefault();
    dragRef.current.lastY = t.clientY;
    dragRef.current.lastTime = performance.now();
    setDragY(dy);
  };
  const onHeaderTouchEnd = () => {
    if (!dragging) return;
    const el = modalRef.current;
    const sheetHeight = el ? el.getBoundingClientRect().height : window.innerHeight;
    const dt = Math.max(1, dragRef.current.lastTime - dragRef.current.startTime);
    const velocity = (dragRef.current.lastY - dragRef.current.startY) / dt;
    const shouldDismiss = dragY > sheetHeight * DRAG_DISMISS_RATIO || velocity > FLICK_VELOCITY;
    setDragging(false);
    if (shouldDismiss) {
      haptic(10);
      setSnapping(true);
      setClosing(true);
      setDragY(sheetHeight);
      const timer = setTimeout(finishClose, CLOSE_FALLBACK_MS);
      const done = () => { clearTimeout(timer); finishClose(); };
      if (el) el.addEventListener('transitionend', done, { once: true });
      else finishClose();
    } else {
      setSnapping(true);
      setDragY(0);
      const done = () => setSnapping(false);
      if (el) el.addEventListener('transitionend', done, { once: true });
      setTimeout(done, CLOSE_FALLBACK_MS);
    }
  };

  const frameUrl = modalFrameUrl(url);
  const dragStyle = (dragging || snapping)
    ? { transform: `translateY(${dragY}px)`, transition: dragging ? 'none' : 'transform 240ms cubic-bezier(0.32, 0.72, 0, 1)' }
    : undefined;

  return html`
    <div class=${`modal-backdrop ${closing ? 'closing' : ''}`} role="presentation" onClick=${requestClose}>
      <div
        ref=${modalRef}
        class=${`modal ${closing ? 'closing' : ''} ${(dragging || snapping) ? 'interactive' : ''}`}
        style=${dragStyle}
        role="dialog" aria-modal="true" aria-label=${title}
        onClick=${(event) => event.stopPropagation()}
      >
        <div
          class="modal-header"
          onTouchStart=${onHeaderTouchStart}
          onTouchMove=${onHeaderTouchMove}
          onTouchEnd=${onHeaderTouchEnd}
          onTouchCancel=${onHeaderTouchEnd}
        >
          <div class="modal-drag-handle" aria-hidden="true"></div>
          <div class="modal-title">${title}</div>
          <div class="modal-actions">
            <a class="link-chip" href=${url} target="_blank" rel="noopener">Open in new tab</a>
            <button class="modal-close" type="button" aria-label="Close" onClick=${requestClose}>×</button>
          </div>
        </div>
        <div class="modal-frame-wrap">
          <iframe src=${frameUrl} title=${title}></iframe>
        </div>
      </div>
    </div>
  `;
}

export function SiteModalLink({ href, title, children, className = '' }) {
  const [open, setOpen] = useState(false);
  return html`
    <${Fragment}>
      <a class=${className} href=${href} onClick=${(event) => { event.preventDefault(); setOpen(true); }}>${children}</a>
      ${open && html`<${SiteModal} url=${href} title=${title} onClose=${() => setOpen(false)} />`}
    <//>
  `;
}

export function Loading() {
  return html`
    <div class="card center muted">
      <img class="lanky-loader" src=${LANKY_LOADING_GIF_URL} alt="" aria-hidden="true" />
      <div>Lanky's fetching your albums…</div>
    </div>
  `;
}

export function LoadingNote({ label, className = 'muted' }) {
  return html`<p class=${className}><${LankyPartyMascot} />${label}</p>`;
}

// Official Apple Music glyph (Simple Icons, single-color path), used as a compact icon-only
// link instead of a text pill to save horizontal space in dense rows.
export function AppleMusicIcon({ size = 16 }) {
  return html`
    <svg viewBox="0 0 24 24" width=${size} height=${size} fill="currentColor" aria-hidden="true">
      <path d="M23.994 6.124a9.23 9.23 0 00-.24-2.19c-.317-1.31-1.062-2.31-2.18-3.043a5.022 5.022 0 00-1.877-.726 10.496 10.496 0 00-1.564-.15c-.04-.003-.083-.01-.124-.013H5.986c-.152.01-.303.017-.455.026-.747.043-1.49.123-2.193.4-1.336.53-2.3 1.452-2.865 2.78-.192.448-.292.925-.363 1.408-.056.392-.088.785-.1 1.18 0 .032-.007.062-.01.093v12.223c.01.14.017.283.027.424.05.815.154 1.624.497 2.373.65 1.42 1.738 2.353 3.234 2.801.42.127.856.187 1.293.228.555.053 1.11.06 1.667.06h11.03a12.5 12.5 0 001.57-.1c.822-.106 1.596-.35 2.295-.81a5.046 5.046 0 001.88-2.207c.186-.42.293-.87.37-1.324.113-.675.138-1.358.137-2.04-.002-3.8 0-7.595-.003-11.393zm-6.423 3.99v5.712c0 .417-.058.827-.244 1.206-.29.59-.76.962-1.388 1.14-.35.1-.706.157-1.07.173-.95.045-1.773-.6-1.943-1.536a1.88 1.88 0 011.038-2.022c.323-.16.67-.25 1.018-.324.378-.082.758-.153 1.134-.24.274-.063.457-.23.51-.516a.904.904 0 00.02-.193c0-1.815 0-3.63-.002-5.443a.725.725 0 00-.026-.185c-.04-.15-.15-.243-.304-.234-.16.01-.318.035-.475.066-.76.15-1.52.303-2.28.456l-2.325.47-1.374.278c-.016.003-.032.01-.048.013-.277.077-.377.203-.39.49-.002.042 0 .086 0 .13-.002 2.602 0 5.204-.003 7.805 0 .42-.047.836-.215 1.227-.278.64-.77 1.04-1.434 1.233-.35.1-.71.16-1.075.172-.96.036-1.755-.6-1.92-1.544-.14-.812.23-1.685 1.154-2.075.357-.15.73-.232 1.108-.31.287-.06.575-.116.86-.177.383-.083.583-.323.6-.714v-.15c0-2.96 0-5.922.002-8.882 0-.123.013-.25.042-.37.07-.285.273-.448.546-.518.255-.066.515-.112.774-.165.733-.15 1.466-.296 2.2-.444l2.27-.46c.67-.134 1.34-.27 2.01-.403.22-.043.442-.088.663-.106.31-.025.523.17.554.482.008.073.012.148.012.223.002 1.91.002 3.822 0 5.732z"/>
    </svg>
  `;
}

export function LankyMascot({ className = '' }) {
  return html`<img class=${`mascot ${className}`} src=${LANKY_GIF_URL} alt="" aria-hidden="true" />`;
}

export function LankyPartyMascot({ className = '' }) {
  return html`<img class=${`mascot ${className}`} src=${LANKY_LOADING_GIF_URL} alt="" aria-hidden="true" />`;
}

export function Splash({ ready, refreshing }) {
  if (ready) return null;
  return html`
    <div class="splash" role="status" aria-live="polite">
      <img class="splash-gif" src=${LANKY_LOADING_GIF_URL} alt="" aria-hidden="true" />
      <div class="splash-label">${refreshing ? 'Getting your latest albums…' : 'Loading your albums…'}</div>
    </div>
  `;
}

export function ErrorCard({ error, projectName, onRetry }) {
  return html`
    <div class="card">
      <p>${error && error.status === 404 ? `Couldn't find a project named "${projectName}". Check the spelling?` : `Something went wrong: ${error && error.message}`}</p>
      <button class="pill-btn" onClick=${onRetry}>Try again</button>
    </div>
  `;
}

// Renders the showToast (lib/toast.js) stack. Auto-dismisses each toast after a few seconds —
// these are fire-and-forget failure notices for background writes, not blocking errors — but
// keeps the same manual × as RefreshErrorToast for anyone reading slower than the timer.
// Rendered once in app.js; the .toast-stack wrapper exists because .toast's own CSS is
// fixed-position for the single RefreshErrorToast, which can't stack.
const TOAST_DISMISS_MS = 6000;
function Toast({ toast }) {
  useEffect(() => {
    const timer = setTimeout(() => dismissToast(toast.id), TOAST_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [toast.id]);
  return html`
    <div class="toast" role="status" aria-live="polite">
      <div>
        <div class="toast-title">${toast.title}</div>
        <div class="toast-body">${toast.message}</div>
      </div>
      <button class="toast-close" type="button" aria-label="Dismiss notification" onClick=${() => dismissToast(toast.id)}>×</button>
    </div>
  `;
}

export function Toasts() {
  const [toasts, setToasts] = useState([]);
  useEffect(() => subscribeToasts(setToasts), []);
  if (!toasts.length) return null;
  return html`
    <div class="toast-stack">
      ${toasts.map((toast) => html`<${Toast} key=${toast.id} toast=${toast} />`)}
    </div>
  `;
}

export function RefreshErrorToast({ error, onDismiss }) {
  if (!error) return null;
  return html`
    <div class="toast" role="status" aria-live="polite">
      <div>
        <div class="toast-title">Refresh failed</div>
        <div class="toast-body">${error.message || 'Cached data is still being shown.'}</div>
      </div>
      <button class="toast-close" type="button" aria-label="Dismiss refresh error" onClick=${onDismiss}>×</button>
    </div>
  `;
}
