import { h } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import htm from 'htm';
import { APP_BASE, DIDDY_GIF_URL } from '../lib/constants.js';
import { navigateToProject } from '../lib/routing.js';
import { loadPushPrefs, subscribePush, unsubscribePush, localHourToUtcHour } from '../lib/push.js';
import { showToast } from '../lib/toast.js';
import { LankyMascot } from './common.js';
import { MusicServicePreferencePicker } from './player.js';
import { css } from '../lib/style.js';

const html = htm.bind(h);

css`@layer components {
  .name-entry { max-width: 420px; margin: 80px auto; text-align: center; padding: 0 20px; box-sizing: border-box; width: 100%; }
  .name-entry input {
    width: 100%; padding: 10px 12px; border-radius: 8px; border: 1px solid var(--border); font-size: 16px; margin: 12px 0;
  }
  .name-entry form button {
    width: 100%; padding: 10px 12px; border-radius: 8px; border: none; background: var(--accent); color: #fff; font-size: 15px; cursor: pointer;
  }
  .name-entry-toggle { display: flex; justify-content: flex-end; }
  .theme-toggle {
    border: 0; background: none; cursor: pointer; line-height: 1;
    padding: 4px; border-radius: 2px; display: inline-flex; align-items: center;
  }
  .theme-toggle:hover { background: var(--neutral-soft); }
  .theme-toggle:active { opacity: 0.6; }
  .settings-view { max-width: 480px; margin: 0 auto; }
  .settings-section { margin-bottom: 20px; }
  .settings-section-title {
    font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em;
    color: var(--text-dim); padding: 0 4px; margin-bottom: 4px;
  }
  .settings-section .card { padding: 0; overflow: hidden; }
  .settings-row {
    display: flex; align-items: center; justify-content: space-between;
    gap: 16px; padding: 12px 16px;
    border-bottom: 1px solid var(--border);
  }
  .settings-row:last-child { border-bottom: none; }
  .settings-row-left { flex: 1; min-width: 0; }
  .settings-row-label { font-size: .9rem; color: var(--text); font-weight: 500; display: flex; align-items: center; gap: 6px; }
  .settings-row-desc { font-size: .78rem; color: var(--text-dim); margin-top: 2px; }
  .settings-row label { font-size: .9rem; color: var(--text); }
  .settings-row select {
    border: 1px solid var(--border); border-radius: 6px; padding: 4px 8px;
    background: var(--card); color: var(--text); font-size: 16px;
  }
  @media (hover: hover) and (min-width: 761px) {
    .settings-row select { font-size: .875rem; }
  }
  .toggle-btn {
    padding: 4px 16px; border-radius: 20px; border: 1px solid var(--border);
    background: var(--neutral-soft); color: var(--text-dim);
    font-size: .875rem; font-weight: 600; cursor: pointer; min-width: 48px;
  }
  .toggle-btn.on { background: var(--accent); border-color: var(--accent); color: #fff; }
  .toggle-btn:disabled { opacity: .6; cursor: default; }
  .error-text { font-size: .8rem; color: var(--bad); margin: 0; }
}`;

export function NameEntry({ theme }) {
  const [name, setName] = useState('');
  const go = (e) => { e.preventDefault(); if (name.trim()) navigateToProject(name.trim()); };
  return html`
    <main class="name-entry">
      <div class="name-entry-toggle"><${ThemeToggle} theme=${theme.theme} toggle=${theme.toggle} /></div>
      <h1><${LankyMascot} />1001 Albums Kongsole</h1>
      <p class="muted">Enter your 1001albumsgenerator.com username to get started.</p>
      <form onSubmit=${go}>
        <input value=${name} onInput=${e => setName(e.target.value)} placeholder="Username" autofocus
          autocapitalize="none" autocorrect="off" spellcheck="false"
          autocomplete="username" enterkeyhint="go" />
        <button type="submit">Go</button>
      </form>
    </main>
  `;
}

// ---------- settings view ----------
export function SettingsView({ me, projectName, theme, diddy, musicService, players }) {
  const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const iosNotInstalled = isIos && !isStandalone;

  const [prefs, setPrefs] = useState(null);
  const [localHour, setLocalHour] = useState(9);
  const [toggling, setToggling] = useState(false);
  const [pushError, setPushError] = useState('');

  useEffect(() => {
    if (!projectName || !pushSupported) return;
    loadPushPrefs(projectName).then((p) => {
      setPrefs(p);
      if (p.notifyAtUtc != null) {
        // Convert stored UTC hour back to a rough local hour for display
        const d = new Date();
        d.setUTCHours(p.notifyAtUtc, 0, 0, 0);
        setLocalHour(d.getHours());
      }
    });
  }, [projectName]);

  const handleToggle = async () => {
    if (toggling) return;
    setToggling(true);
    setPushError('');
    try {
      if (prefs?.subscribed) {
        await unsubscribePush(projectName);
        setPrefs((p) => ({ ...p, subscribed: false }));
      } else {
        const utcHour = localHourToUtcHour(localHour);
        await subscribePush(projectName, utcHour, me?.currentAlbum?.uuid ?? null);
        setPrefs((p) => ({ ...p, subscribed: true, notifyAtUtc: utcHour }));
      }
    } catch (e) {
      setPushError(e.message || 'Something went wrong');
    } finally {
      setToggling(false);
    }
  };

  const handleHourChange = async (e) => {
    const h = Number(e.target.value);
    setLocalHour(h);
    if (prefs?.subscribed) {
      const utcHour = localHourToUtcHour(h);
      try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          const j = sub.toJSON();
          const res = await fetch(`${APP_BASE}api/push/${encodeURIComponent(projectName)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint: j.endpoint, keys: j.keys, notifyAtUtc: utcHour, prefs: prefs.prefs ?? { new_album: true }, currentAlbumUuid: null }),
          });
          if (!res.ok) throw new Error(`Couldn't save the notification time (${res.status})`);
        }
      } catch (err) {
        // Non-blocking (the picker keeps the chosen hour so retrying is just re-selecting), but
        // not silent — otherwise notifications keep firing at the old time with no explanation.
        showToast({ title: 'Notification time not saved', message: err.message });
      }
      setPrefs((p) => ({ ...p, notifyAtUtc: utcHour }));
    }
  };

  const hours = Array.from({ length: 24 }, (_, i) => {
    const label = new Date(0, 0, 0, i).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return { value: i, label };
  });

  return html`
    <div class="settings-view">

      <div class="settings-section">
        <div class="settings-section-title">Appearance</div>
        <div class="card">
          <div class="settings-row">
            <div class="settings-row-left">
              <div class="settings-row-label">Theme</div>
              <div class="settings-row-desc">Choose light or dark mode</div>
            </div>
            <div class="theme-picker" role="group" aria-label="Theme">
              <button
                type="button"
                class=${`theme-option ${theme.theme === 'light' ? 'active' : ''}`}
                onClick=${() => theme.theme !== 'light' && theme.toggle()}
                aria-pressed=${theme.theme === 'light'}
              ><span class="icon-symbol">light_mode</span> Light</button>
              <button
                type="button"
                class=${`theme-option ${theme.theme === 'dark' ? 'active' : ''}`}
                onClick=${() => theme.theme !== 'dark' && theme.toggle()}
                aria-pressed=${theme.theme === 'dark'}
              ><span class="icon-symbol">dark_mode</span> Dark</button>
            </div>
          </div>
        </div>
      </div>

      <div class="settings-section">
        <div class="settings-section-title">Music</div>
        <div class="card">
          <div class="settings-row">
            <div class="settings-row-left">
              <div class="settings-row-label">Preferred service</div>
              <div class="settings-row-desc">Choose the player used when both services are available</div>
            </div>
            <${MusicServicePreferencePicker} musicService=${musicService} />
          </div>
          <div class="settings-row">
            <div class="settings-row-left">
              <div class="settings-row-label">Embeddable players</div>
              <div class="settings-row-desc">Show Apple and Spotify players inside the app</div>
            </div>
            <button
              type="button"
              class=${`toggle-btn ${players.enabled ? 'on' : ''}`}
              onClick=${players.toggle}
              aria-pressed=${players.enabled}
            >${players.enabled ? 'On' : 'Off'}</button>
          </div>
          <div class="settings-row">
            <div class="settings-row-left">
              <div class="settings-row-label">
                Recommendations
                <img src=${DIDDY_GIF_URL} alt="" style=${{ height: '22px', width: 'auto', verticalAlign: 'middle' }} />
              </div>
              <div class="settings-row-desc">Similar album suggestions from Diddy Kong</div>
            </div>
            <button
              type="button"
              class=${`toggle-btn ${diddy.enabled ? 'on' : ''}`}
              onClick=${diddy.toggle}
              aria-pressed=${diddy.enabled}
            >${diddy.enabled ? 'On' : 'Off'}</button>
          </div>
        </div>
      </div>

      <div class="settings-section">
        <div class="settings-section-title">Notifications</div>
        <div class="card">
          ${!pushSupported && html`
            <div class="settings-row">
              <div class="settings-row-left">
                <div class="settings-row-label">Push notifications</div>
                <div class="settings-row-desc">Not supported in this browser</div>
              </div>
            </div>
          `}
          ${pushSupported && iosNotInstalled && html`
            <div class="settings-row">
              <div class="settings-row-left">
                <div class="settings-row-label">Push notifications</div>
                <div class="settings-row-desc">Add this app to your Home Screen to enable</div>
              </div>
            </div>
          `}
          ${pushSupported && !iosNotInstalled && html`
            ${prefs === null && html`
              <div class="settings-row"><div class="settings-row-desc">Loading…</div></div>
            `}
            ${prefs !== null && html`
              <div class="settings-row">
                <div class="settings-row-left">
                  <div class="settings-row-label">New album of the day</div>
                  <div class="settings-row-desc">Get notified when your next album drops</div>
                </div>
                <button
                  id="push-toggle"
                  type="button"
                  class=${`toggle-btn ${prefs.subscribed ? 'on' : ''}`}
                  onClick=${handleToggle}
                  disabled=${toggling}
                  aria-pressed=${prefs.subscribed}
                >${prefs.subscribed ? 'On' : 'Off'}</button>
              </div>
              ${prefs.subscribed && html`
                <div class="settings-row">
                  <div class="settings-row-left">
                    <div class="settings-row-label">Deliver at</div>
                    <div class="settings-row-desc">Approximate local delivery time</div>
                  </div>
                  <select id="notify-hour" value=${localHour} onChange=${handleHourChange}>
                    ${hours.map(h => html`<option value=${h.value} selected=${h.value === localHour}>${h.label}</option>`)}
                  </select>
                </div>
              `}
              ${pushError && html`
                <div class="settings-row">
                  <p class="error-text" style=${{ margin: 0 }}>${pushError}</p>
                </div>
              `}
            `}
          `}
        </div>
      </div>

    </div>
  `;
}

export function ThemeToggle({ theme, toggle }) {
  return html`
    <button
      type="button"
      class="theme-toggle"
      onClick=${toggle}
      aria-label=${theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
      title=${theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
    ><span class="icon-symbol">${theme === 'dark' ? 'light_mode' : 'dark_mode'}</span></button>
  `;
}
