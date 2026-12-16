/**
 * Getting the Pulse app: the Download button (or this device's steps), used on Discover, the
 * sign-in screen and the public download page (…/PULSE/download/), which works signed out.
 */
import { ArrowRight, Check, Copy, Download, Laptop, MonitorSmartphone, Share, Smartphone, SquarePlus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { appUrl, config } from '../config';
import { cls } from '../lib/format';
import { installApp, platform, useInstallState, type InstallState } from '../lib/install';
import { toast } from '../state/store';
import { PulseLogo } from './ServerRail';

export const ASTEROID_URL = 'https://asteroid.works';

/** The public download page, to share with friends. */
export const downloadUrl = () => `${appUrl()}download/`;

/** Is this the download page? (…/download/ or ?download) */
export function isDownloadPage(): boolean {
  return /\/download\/?$/.test(location.pathname) || new URLSearchParams(location.search).has('download');
}

const icon = `${import.meta.env.BASE_URL}icons/icon-192.png`;

/** Discover's "Get the Pulse app" card. */
export function AppCard() {
  const state = useInstallState();
  return (
    <section id="discover-app" className="app-card">
      <img className="app-card-icon" src={icon} alt="" width={96} height={96} />
      <div className="app-card-body">
        <h2>Get the Pulse app</h2>
        <p>Pulse in its own window with its own icon, on your computer or phone. It opens straight to your chats and keeps your notifications coming.</p>
        <InstallAction state={state} />
        <div className="app-platforms">
          <span>
            <Laptop size={14} /> Windows, Mac, Linux, Chromebook
          </span>
          <span>
            <Smartphone size={14} /> Android, iPhone, iPad
          </span>
        </div>
        <CopyLink url={downloadUrl()} label="Copy the download link for friends" />
      </div>
    </section>
  );
}

/** What this device needs: a Download button, or the menu steps for browsers without one. */
export function InstallAction({ state, big }: { state: InstallState; big?: boolean }) {
  const [busy, setBusy] = useState(false);
  switch (state) {
    case 'app':
      return (
        <div className="install-done">
          <Check size={18} /> You're using the Pulse app.
        </div>
      );
    case 'installed':
      return (
        <div className="install-done">
          <Check size={18} /> Installed! Open Pulse from your apps{platform.isAndroid ? ' or Home Screen' : ''}.
        </div>
      );
    case 'prompt':
      return (
        <button
          className={cls('btn primary install-btn', big && 'big', busy && 'busy')}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              if (await installApp()) toast('Pulse is installed! 🎉', 'success');
            } finally {
              setBusy(false);
            }
          }}
        >
          <Download size={big ? 22 : 18} /> Download Pulse
        </button>
      );
    case 'ios':
      return (
        <ol className="install-steps">
          <li>
            Tap the <b>Share</b> button <Share size={15} className="inline-icon" /> in {/CriOS/.test(navigator.userAgent) ? "Chrome's address bar" : "Safari's toolbar"}.
          </li>
          <li>
            Scroll down and tap <b>Add to Home Screen</b> <SquarePlus size={15} className="inline-icon" />.
          </li>
          <li>
            Tap <b>Add</b>. Pulse shows up on your Home Screen like any other app.
          </li>
        </ol>
      );
    case 'mac-safari':
      return (
        <ol className="install-steps">
          <li>
            In the menu bar, choose <b>File → Add to Dock</b> (macOS Sonoma or newer).
          </li>
          <li>Pulse opens in its own window from the Dock and Launchpad.</li>
        </ol>
      );
    case 'firefox':
      return (
        <div className="install-note">
          <p>Firefox can't install apps on computers. Open this page in Chrome or Edge and press Download there.</p>
          <CopyLink url={downloadUrl()} />
        </div>
      );
    default:
      return (
        <div className="install-note">
          <p>
            <MonitorSmartphone size={15} className="inline-icon" /> Open your browser's menu (<b>⋮</b> or <b>…</b>) and choose <b>Install Pulse</b>,{' '}
            <b>Install app</b> or <b>Add to Home screen</b>. If Pulse is already installed, open it from your apps.
          </p>
        </div>
      );
  }
}

export function CopyLink({ url, label = 'Copy the link' }: { url: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="btn secondary small copy-link"
      onClick={() => {
        void navigator.clipboard?.writeText(url).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : label}
    </button>
  );
}

/** Under the sign-in card: install right there if the browser allows, otherwise go to the download page. */
export function SignInDownload() {
  const state = useInstallState();
  const [busy, setBusy] = useState(false);
  if (state === 'app' || state === 'installed') return null;
  if (state === 'prompt') {
    return (
      <button
        className="auth-download"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            if (await installApp()) toast('Pulse is installed! 🎉', 'success');
          } finally {
            setBusy(false);
          }
        }}
      >
        <Download size={16} /> Download the Pulse app
      </button>
    );
  }
  return (
    <a className="auth-download" href={downloadUrl()}>
      <Download size={16} /> Get the Pulse app
    </a>
  );
}

const PLATFORMS: { id: string; name: string; icon: ReactNode; how: string; match: () => boolean }[] = [
  {
    id: 'computer',
    name: 'Windows, Mac, Linux, Chromebook',
    icon: <Laptop size={22} />,
    how: 'Open this page in Chrome or Edge and press Download Pulse. It installs in a few seconds and opens in its own window. On a Mac in Safari: File → Add to Dock.',
    match: () => !platform.isIOS && !platform.isAndroid,
  },
  {
    id: 'android',
    name: 'Android',
    icon: <Smartphone size={22} />,
    how: 'Press Download Pulse, or open the browser menu (⋮) and choose Install app. Pulse goes on your Home Screen.',
    match: () => platform.isAndroid,
  },
  {
    id: 'ios',
    name: 'iPhone & iPad',
    icon: <Smartphone size={22} />,
    how: 'In Safari, tap Share, then Add to Home Screen, then Add.',
    match: () => platform.isIOS,
  },
];

/** …/PULSE/download/: the public page anyone can open, signed in or not. */
export function DownloadPage() {
  const state = useInstallState();
  const home = config.basePath;
  return (
    <div className="download-page">
      <div className="auth-bg" aria-hidden>
        <svg viewBox="0 0 1200 200" preserveAspectRatio="none">
          <path className="auth-line" d="M0 110 H380 L420 60 L470 170 L520 30 L560 140 L590 110 H1200" />
        </svg>
      </div>
      <header className="download-top">
        <a className="download-brand" href={home}>
          <span className="download-brand-logo">
            <PulseLogo size={20} />
          </span>
          Pulse
        </a>
        <a className="btn secondary small" href={home}>
          Open Pulse in your browser <ArrowRight size={14} />
        </a>
      </header>

      <main className="download-main">
        <img className="download-icon" src={`${import.meta.env.BASE_URL}icons/icon-512.png`} alt="Pulse app icon" width={128} height={128} />
        <h1>Download Pulse</h1>
        <p className="download-lead">Chat, call and hang out with your people. Free for your computer and your phone.</p>
        <div className="download-action">
          <InstallAction state={state} big />
          {state === 'app' && (
            <a className="btn primary" href={home}>
              Open Pulse
            </a>
          )}
        </div>

        <div className="download-platforms">
          {[...PLATFORMS].sort((a, b) => Number(b.match()) - Number(a.match())).map((p) => (
            <div key={p.id} className={cls('download-platform', p.match() && 'here')}>
              {p.icon}
              <b>{p.name}</b>
              {p.match() && <span className="download-here">This device</span>}
              <p>{p.how}</p>
            </div>
          ))}
        </div>

        <div className="download-share">
          <span className="muted">Getting friends on Pulse?</span>
          <CopyLink url={downloadUrl()} label="Copy this page's link" />
        </div>
      </main>

      <footer className="download-foot">
        <a href={ASTEROID_URL} target="_blank" rel="noopener">
          Made by Asteroid Works
        </a>
      </footer>
    </div>
  );
}
