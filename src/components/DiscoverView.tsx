import { Bot, Check, Compass, Copy, Download, ExternalLink, Laptop, MonitorSmartphone, Plus, Share, Smartphone, Sparkles, SquarePlus, Ticket } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { appUrl } from '../config';
import { CARL_CHANNEL_ID, carlUser } from '../lib/carl';
import { installApp, platform, useInstallState } from '../lib/install';
import { cls } from '../lib/format';
import { PULSE_CHANNEL_ID, pulseUser } from '../lib/pulseBot';
import { goHome, openModal, sendMessage } from '../state/actions';
import { toast, useStore } from '../state/store';
import type { User } from '../types';
import { Avatar, MobileBack } from './ui';

export const ASTEROID_URL = 'https://asteroid.works';

const SECTIONS = [
  { id: 'app', label: 'Get the app', icon: <Download size={18} /> },
  { id: 'bots', label: 'Bots', icon: <Bot size={18} /> },
  { id: 'servers', label: 'Servers', icon: <Compass size={18} /> },
  { id: 'fun', label: 'Fun in chats', icon: <Sparkles size={18} /> },
];

const jump = (id: string) => document.getElementById(`discover-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

export function DiscoverSidebar() {
  return (
    <>
      <div className="sidebar-header discover-side-head">
        <h2>Discover</h2>
      </div>
      <div className="sidebar-scroll discover-nav">
        {SECTIONS.map((s) => (
          <button key={s.id} className="nav-row" onClick={() => jump(s.id)}>
            {s.icon}
            <span>{s.label}</span>
          </button>
        ))}
        <a className="nav-row" href={ASTEROID_URL} target="_blank" rel="noopener">
          <ExternalLink size={18} />
          <span>asteroid.works</span>
        </a>
      </div>
    </>
  );
}

export function DiscoverView() {
  return (
    <div className="discover">
      <header className="main-header">
        <MobileBack />
        <Compass size={22} className="muted" />
        <h1>Discover</h1>
      </header>
      <div className="discover-body">
        <AppCard />

        <section id="discover-bots" className="discover-section">
          <h2>Bots</h2>
          <p className="muted">They live in your direct messages. Click an idea to try it.</p>
          <div className="discover-grid">
            <BotCard
              user={pulseUser}
              channelId={PULSE_CHANNEL_ID}
              blurb="Does things for you, and asks before every step: sets up servers, invites friends, starts polls and events, catches you up on chats and sets reminders."
              ideas={[
                'Set up a gaming server for my friends and me',
                'Start a poll in #general: pizza or tacos?',
                'Plan a movie night on Friday at 8pm',
                'Catch me up on #general',
                'Remind me in 30 minutes to stretch',
              ]}
            />
            <BotCard
              user={carlUser}
              channelId={CARL_CHANNEL_ID}
              blurb="Answers your questions about Pulse: calls, servers, Surge, settings, anything you're stuck on."
              ideas={['How do I start a video call?', 'What can PULSE do?', 'How do I install the Pulse app?', 'What is Surge?']}
            />
          </div>
        </section>

        <section id="discover-servers" className="discover-section">
          <h2>Servers</h2>
          <p className="muted">Servers are where your groups hang out, with text and voice channels.</p>
          <div className="discover-grid">
            <button className="discover-tile" onClick={() => openModal({ kind: 'addServer' })}>
              <Plus size={22} />
              <b>Create a server</b>
              <span>For your friends, a club, a game, a class.</span>
            </button>
            <button className="discover-tile" onClick={() => openModal({ kind: 'addServer' })}>
              <Ticket size={22} />
              <b>Join with an invite</b>
              <span>Got an invite link from a friend? Paste it here.</span>
            </button>
            <button className="discover-tile" onClick={() => ask(PULSE_CHANNEL_ID, 'Set up a server for my friends and me, then help me invite them')}>
              <Sparkles size={22} />
              <b>Let PULSE set one up</b>
              <span>Channels, a welcome message and invites, ready in a minute.</span>
            </button>
          </div>
        </section>

        <section id="discover-fun" className="discover-section">
          <h2>Fun in chats</h2>
          <p className="muted">Type these in any server or direct message.</p>
          <div className="discover-commands">
            <Cmd name="/poll" example="/poll Best pizza? | Pepperoni | Cheese | Pineapple">
              A poll everyone votes in by clicking.
            </Cmd>
            <Cmd name="/event" example="/event Movie night | Friday 8pm | General voice">
              People answer Going, Maybe or Can't go.
            </Cmd>
            <Cmd name="/roll" example="/roll 2d6">
              Roll dice for everyone to see.
            </Cmd>
            <Cmd name="/flip" example="/flip">
              Heads or tails.
            </Cmd>
          </div>
        </section>

        <a className="asteroid-card" href={ASTEROID_URL} target="_blank" rel="noopener">
          <div className="asteroid-orb" aria-hidden />
          <div>
            <small>Pulse is made by</small>
            <b>Asteroid Works</b>
            <span>asteroid.works</span>
          </div>
          <ExternalLink size={18} className="asteroid-go" />
        </a>
      </div>
    </div>
  );
}

function ask(channelId: string, text: string) {
  goHome(channelId);
  void sendMessage(channelId, text);
}

function BotCard({ user, channelId, blurb, ideas }: { user: User; channelId: string; blurb: string; ideas: string[] }) {
  const busy = useStore((s) => s.pulseBusy && channelId === PULSE_CHANNEL_ID);
  return (
    <div className="bot-card">
      <div className="bot-card-head">
        <Avatar user={user} size={44} />
        <div className="bot-card-who">
          <b>{user.displayName}</b> <span className="tag">BOT</span>
          <div className="muted small">@{user.username}</div>
        </div>
        <button className="btn secondary small" onClick={() => goHome(channelId)}>
          Message
        </button>
      </div>
      <p>{blurb}</p>
      <div className="idea-chips">
        {ideas.map((i) => (
          <button key={i} className="idea-chip" disabled={busy} onClick={() => ask(channelId, i)}>
            {i}
          </button>
        ))}
      </div>
    </div>
  );
}

function Cmd({ name, example, children }: { name: string; example: string; children: ReactNode }) {
  return (
    <div className="discover-cmd">
      <code>{name}</code>
      <div>
        <div>{children}</div>
        <div className="muted small">
          e.g. <code>{example}</code>
        </div>
      </div>
    </div>
  );
}

// ── the app ───────────────────────────────────────────

function AppCard() {
  const state = useInstallState();
  return (
    <section id="discover-app" className="app-card">
      <img className="app-card-icon" src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" width={96} height={96} />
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
      </div>
    </section>
  );
}

function InstallAction({ state }: { state: ReturnType<typeof useInstallState> }) {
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
          className={cls('btn primary install-btn', busy && 'busy')}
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
          <Download size={18} /> Download Pulse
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
          <CopyLink />
        </div>
      );
    default:
      return (
        <div className="install-note">
          <p>
            <MonitorSmartphone size={15} className="inline-icon" /> Open your browser's menu (<b>⋮</b> or <b>…</b>) and choose <b>Install Pulse</b>,{' '}
            <b>Install app</b> or <b>Add to Home screen</b>. If Pulse is already installed, open it from your apps.
          </p>
          <CopyLink />
        </div>
      );
  }
}

function CopyLink() {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="btn secondary small"
      onClick={() => {
        void navigator.clipboard?.writeText(appUrl()).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy the link to Pulse'}
    </button>
  );
}
