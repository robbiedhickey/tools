import { h, Fragment } from 'preact';
import { useState, useEffect, useRef } from 'preact/hooks';
import htm from 'htm';
import { routePath, navigateTab, setVtDirection, navTab, haptic } from '../lib/routing.js';
import { LankyMascot } from './common.js';
import { css } from '../lib/style.js';

const html = htm.bind(h);

css`@layer components {
  .topbar {
    position: sticky; top: 0; z-index: 20;
    background: var(--card);
    border-bottom: 1px solid var(--border);
    padding-top: env(safe-area-inset-top);
  }
  .topbar-inner {
    max-width: 980px; margin: 0 auto;
    padding: 10px max(16px, env(safe-area-inset-right)) 10px max(16px, env(safe-area-inset-left));
    display: flex; align-items: center; gap: 16px;
    flex-wrap: nowrap;
  }
  .brand {
    font-weight: 700; text-transform: uppercase; letter-spacing: 0.02em;
    white-space: nowrap; flex: 0 0 auto;
    text-decoration: none; color: inherit;
  }
  .brand:hover { opacity: 0.75; }
  .brand-text { display: inline; }
  .brand-text-mobile { display: none; }
  .tabs {
    display: flex; align-items: center; gap: 9px; flex-wrap: nowrap;
    overflow-x: auto; overflow-y: hidden;
    max-width: 100%; scrollbar-width: none; -webkit-overflow-scrolling: touch;
  }
  .tabs::-webkit-scrollbar { display: none; }
  .tab-sep { color: var(--border); flex: 0 0 auto; user-select: none; }
  .tab {
    border: 0; border-bottom: 2px solid transparent; background: none; cursor: pointer;
    padding: 4px 0; border-radius: 0; font-size: 13px; color: var(--text-dim);
    text-transform: uppercase; letter-spacing: 0.03em;
    display: inline-block; text-decoration: none; flex: 0 0 auto;
    user-select: none; touch-action: manipulation;
  }
  .tab:hover { color: var(--text); text-decoration: none; }
  .tab:active { opacity: 0.6; }
  .tab.active { color: var(--accent); border-bottom-color: var(--accent); font-weight: 700; }
  .nav-actions { margin-left: auto; display: flex; align-items: center; gap: 8px; flex: 0 0 auto; }
  .bell-link {
    position: relative; cursor: pointer; text-decoration: none;
    padding: 4px; border-radius: 2px;
    display: inline-flex; align-items: center; justify-content: center;
  }
  button.bell-link { border: 0; background: none; color: inherit; }
  .bell-link:hover { text-decoration: none; background: var(--neutral-soft); }
  .bell-link:active { opacity: 0.6; }
  .bell-link.active .icon-symbol { color: var(--accent); }
  .bell-badge {
    position: absolute; top: -3px; right: -5px;
    background: var(--accent); color: #fff; border-radius: 999px;
    padding: 1px 5px; font-size: 10px; font-weight: 700; line-height: 1.3;
    min-width: 15px; text-align: center;
  }
  /* bottom tab bar — hidden on desktop, shown on mobile */
  .bottom-nav {
    display: none; position: fixed; bottom: 0; left: 0; right: 0; z-index: 20;
    width: 100%; max-width: 100vw;
    overflow: hidden; align-items: stretch; contain: layout paint;
    background: var(--card);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
    border-top: 1px solid var(--border);
    padding: 0 0 env(safe-area-inset-bottom) !important;
  }
  :root[data-theme="dark"] .bottom-nav { background: var(--card); }
  .bottom-nav-item {
    flex: 1 1 0; height: 74px !important; min-height: 74px !important; max-height: 74px !important;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 2px; padding: 4px 4px 16px; border: 0; background: none; cursor: pointer;
    color: var(--text-dim); text-decoration: none; font-family: inherit;
    min-width: 0; user-select: none; touch-action: manipulation; -webkit-touch-callout: none; position: relative;
  }
  .bottom-nav-item:hover { text-decoration: none; color: var(--text); }
  .bottom-nav-item { transition: transform 0.08s, opacity 0.08s; }
  .bottom-nav-item:active { transform: scale(0.88); opacity: 0.7; }
  .bottom-nav-item.active { color: var(--accent); }
  .bottom-nav-icon { font-family: 'Material Symbols Outlined'; font-size: 22px; line-height: 1; }
  .bottom-nav-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; font-weight: 600; }
  @media (prefers-reduced-motion: no-preference) {
    @keyframes tab-pop {
      0%   { transform: scale(0.72); }
      60%  { transform: scale(1.18); }
      100% { transform: scale(1); }
    }
    .bottom-nav-item.active .bottom-nav-icon { animation: tab-pop 0.32s cubic-bezier(0.34, 1.56, 0.64, 1) both; }
  }
  @media (max-width: 620px) {
    .topbar { flex: 0 0 auto; }
    .topbar-inner { gap: 7px; padding: 9px 11px; }
    .brand { font-size: 13px; }
    .brand-text { display: none; }
    .brand-text-mobile { display: inline; }
    .tabs { display: none; }
    .bottom-nav { display: flex; position: fixed; bottom: 0; left: 0; right: 0; }
  }
}`;

// ---------- nav ----------
export function Nav({ projectName, tab, backlogCount, unreadCount, theme, scrollToTop }) {
  const topTabs = [
    { id: 'today', label: 'Today' },
    { id: 'backlog', label: `Backlog${backlogCount ? ` (${backlogCount})` : ''}` },
    { id: 'group', label: 'Group' },
    { id: 'me', label: 'Me' },
  ];
  const bottomTabs = [
    { id: 'today', label: 'Today', icon: 'home' },
    { id: 'backlog', label: 'Backlog', icon: 'queue_music', badge: backlogCount },
    { id: 'group', label: 'Group', icon: 'group' },
    { id: 'me', label: 'Me', icon: 'person' },
  ];
  // The tab strip scrolls horizontally on narrow screens (it no longer wraps), so without this
  // the active tab can land scrolled out of view on load — e.g. opening straight to Me shows
  // just a sliver of its solid accent fill at the right edge instead of the "Me" label.
  const tabsRef = useRef(null);
  useEffect(() => {
    const active = tabsRef.current && tabsRef.current.querySelector('.tab.active');
    if (active) active.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [tab]);
  return html`
    <${Fragment}>
      <header class="topbar">
        <div class="topbar-inner">
          <a class="brand" href=${routePath(projectName, 'today')} onClick=${(e) => { e.preventDefault(); if (navTab(tab) === 'today') { scrollToTop(); return; } navigateTab(routePath(projectName, 'today')); }}><${LankyMascot} /><span class="brand-text">1001 Albums Kongsole</span><span class="brand-text-mobile">Kongsole</span></a>
          <nav class="tabs" ref=${tabsRef}>
            ${topTabs.map((t, i) => html`
              ${i > 0 && html`<span class="tab-sep">|</span>`}
              <a class=${`tab ${navTab(tab) === t.id ? 'active' : ''}`} href=${routePath(projectName, t.id)} onClick=${(e) => { e.preventDefault(); if (navTab(tab) === t.id) { scrollToTop(); return; } setVtDirection(tab, t.id); navigateTab(routePath(projectName, t.id)); }}>${t.label}</a>
            `)}
          </nav>
          <div class="nav-actions">
            <button
              class=${`bell-link ${tab === 'discover' ? 'active' : ''}`}
              type="button"
              aria-label="Explore albums"
              title="Explore albums"
              onClick=${() => { if (navTab(tab) === 'discover') { scrollToTop(); return; } setVtDirection(tab, 'discover'); navigateTab(routePath(projectName, 'discover')); }}
            >
              <span class="icon-symbol">search</span>
            </button>
            <a
              class=${`bell-link ${tab === 'activity' ? 'active' : ''}`}
              href=${routePath(projectName, 'activity')}
              onClick=${(e) => { e.preventDefault(); if (tab === 'activity') { scrollToTop(); return; } setVtDirection(tab, 'activity'); navigateTab(routePath(projectName, 'activity')); }}
              aria-label=${`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
              title="Recent activity"
            >
              <span class="icon-symbol">notifications</span>${unreadCount > 0 && html`<span class="bell-badge">${unreadCount > 99 ? '99+' : unreadCount}</span>`}
            </a>
            <a
              class=${`bell-link ${tab === 'settings' ? 'active' : ''}`}
              href=${routePath(projectName, 'settings')}
              onClick=${(e) => { e.preventDefault(); if (tab === 'settings') { scrollToTop(); return; } setVtDirection(tab, 'settings'); navigateTab(routePath(projectName, 'settings')); }}
              aria-label="Settings"
              title="Settings"
            >
              <span class="icon-symbol">settings</span>
            </a>
          </div>
        </div>
      </header>
      <nav
        class="bottom-nav"
        aria-label="Main navigation"
        style=${{ height: '58px', minHeight: '58px', maxHeight: '58px', padding: 0 }}
      >
        ${bottomTabs.map(t => html`
          <a
            class=${`bottom-nav-item ${navTab(tab) === t.id ? 'active' : ''}`}
            style=${{ height: '58px', minHeight: '58px', maxHeight: '58px' }}
            href=${routePath(projectName, t.id)}
            onClick=${(e) => { e.preventDefault(); haptic(6); if (navTab(tab) === t.id) { scrollToTop(); return; } setVtDirection(tab, t.id); navigateTab(routePath(projectName, t.id)); }}
            aria-label=${t.badge ? `${t.label}, ${t.badge} items` : t.label}
            aria-current=${navTab(tab) === t.id ? 'page' : undefined}
          >
            <span class="bottom-nav-icon" aria-hidden="true">${t.icon}</span>
            <span class="bottom-nav-label">${t.label}</span>
            ${t.badge > 0 && html`<span class="bell-badge" style="top:4px;right:calc(50% - 18px)">${t.badge > 99 ? '99+' : t.badge}</span>`}
          </a>
        `)}
      </nav>
    </${Fragment}>
  `;
}

export function useSwipeNavigation() {
  useEffect(() => {
    const EDGE = 32;       // px from screen edge to start tracking
    const MIN_DIST = 55;   // minimum horizontal travel to commit
    const MAX_SLOPE = 0.6; // |dy/dx| must be below this (≈31° off horizontal)
    const r = { startX: null, startY: null, tracking: false, dir: 0 };

    const onTouchStart = (e) => {
      if (e.touches.length !== 1) return;
      const x = e.touches[0].clientX;
      const fromLeft = x < EDGE;
      const fromRight = x > window.innerWidth - EDGE;
      if (!fromLeft && !fromRight) return;
      r.startX = x;
      r.startY = e.touches[0].clientY;
      r.dir = fromLeft ? 1 : -1; // 1 = swiping right (back), -1 = swiping left (forward)
      r.tracking = true;
    };

    const onTouchMove = (e) => {
      if (!r.tracking) return;
      const dx = e.touches[0].clientX - r.startX;
      const dy = e.touches[0].clientY - r.startY;
      if (Math.sign(dx) !== r.dir || Math.abs(dy) > Math.abs(dx) * MAX_SLOPE) {
        r.tracking = false;
        return;
      }
      if (e.cancelable) e.preventDefault();
    };

    const onTouchEnd = (e) => {
      if (!r.tracking) { r.tracking = false; return; }
      r.tracking = false;
      const dx = e.changedTouches[0].clientX - r.startX;
      const dy = e.changedTouches[0].clientY - r.startY;
      if (Math.abs(dx) < MIN_DIST || Math.abs(dy) > Math.abs(dx) * MAX_SLOPE) return;
      if (r.dir === 1) history.back();
      else history.forward();
    };

    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    document.addEventListener('touchend', onTouchEnd, { passive: true });
    document.addEventListener('touchcancel', () => { r.tracking = false; });
    return () => {
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', onTouchEnd);
    };
  }, []);
}

export function usePullToRefresh(onRefresh, enabled, scrollRef) {
  const [pullY, setPullY] = useState(0);
  const refs = useRef({ startY: null, pullY: 0, pulling: false, onRefresh });
  refs.current.onRefresh = onRefresh;
  const THRESHOLD = 64;
  useEffect(() => {
    if (!enabled) { setPullY(0); return; }
    const r = refs.current;
    const scrollTop = () => {
      if (scrollRef && scrollRef.current && scrollRef.current.scrollHeight > scrollRef.current.clientHeight + 1) {
        return scrollRef.current.scrollTop || 0;
      }
      const scroller = document.scrollingElement || document.documentElement;
      return Math.max(window.scrollY || 0, scroller.scrollTop || 0, document.body.scrollTop || 0);
    };
    const atTop = () => scrollTop() <= 2;
    const reset = () => {
      r.startY = null;
      r.pullY = 0;
      r.pulling = false;
      setPullY(0);
    };
    const onTouchStart = (e) => {
      if (e.touches.length === 1 && atTop()) {
        r.startY = e.touches[0].clientY;
        r.pullY = 0;
        r.pulling = false;
      }
    };
    const onTouchMove = (e) => {
      if (r.startY === null) return;
      const dy = e.touches[0].clientY - r.startY;
      if (dy <= 0) {
        reset();
        return;
      }
      if (!r.pulling && !atTop()) {
        reset();
        return;
      }
      if (dy < 6) return;
      r.pulling = true;
      if (e.cancelable) e.preventDefault();
      const rubber = Math.min(Math.sqrt(dy) * 5.5, THRESHOLD * 1.8);
      r.pullY = rubber;
      setPullY(rubber);
    };
    const onTouchEnd = () => {
      if (r.startY === null) return;
      if (r.pullY >= THRESHOLD) { haptic([10, 40, 20]); r.onRefresh(); }
      reset();
    };
    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    document.addEventListener('touchend', onTouchEnd);
    document.addEventListener('touchcancel', reset);
    return () => {
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', onTouchEnd);
      document.removeEventListener('touchcancel', reset);
    };
  }, [enabled, scrollRef]);
  return pullY;
}
