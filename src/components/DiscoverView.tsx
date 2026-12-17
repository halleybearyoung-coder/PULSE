import { Bot, Compass, Download, ExternalLink, Plus, Sparkles, Ticket } from 'lucide-react';
import type { ReactNode } from 'react';
import { CARL_CHANNEL_ID, carlUser } from '../lib/carl';
import { OVERVIEW_CHANNEL_ID, overviewUser } from '../lib/overviewBot';
import { PULSE_CHANNEL_ID, pulseUser } from '../lib/pulseBot';
import { goHome, openModal, sendMessage } from '../state/actions';
import { useStore } from '../state/store';
import type { User } from '../types';
import { AppCard, ASTEROID_URL } from './GetApp';
import { Avatar, MobileBack } from './ui';

export { ASTEROID_URL };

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
              user={overviewUser}
              channelId={OVERVIEW_CHANNEL_ID}
              blurb="Ask it anything, or just talk. It searches the web for current information, and it can do things in Pulse for you when you ask."
              ideas={['What happened in the news today?', 'Help me plan a study schedule for finals', "I'm stressed about a test tomorrow", 'Explain black holes simply']}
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
          <p className="muted">Type these in any server or direct message. Type / to see them all.</p>
          <div className="discover-commands">
            <Cmd name="/gif" example="/gif happy dance">
              Search for a GIF to send. Or use the GIF button next to the emoji button.
            </Cmd>
            <Cmd name="/poll" example="/poll Best pizza? | Pepperoni | Cheese | Pineapple">
              A poll everyone votes in by clicking.
            </Cmd>
            <Cmd name="/event" example="/event Movie night | Friday 8pm | General voice">
              People answer Going, Maybe or Can't go.
            </Cmd>
            <Cmd name="/trivia" example="/trivia">
              A trivia question everyone can answer, with the answer hidden.
            </Cmd>
            <Cmd name="/roll" example="/roll 20  or  /roll 2d6">
              Animated dice with 2 to 50 sides.
            </Cmd>
            <Cmd name="/flip" example="/flip">
              An animated coin flip.
            </Cmd>
            <Cmd name="/8ball" example="/8ball will it snow tomorrow?">
              Ask the magic 8-ball.
            </Cmd>
            <Cmd name="/rps" example="/rps rock">
              Rock, paper, scissors against Pulse.
            </Cmd>
            <Cmd name="/choose" example="/choose pizza | tacos | sushi">
              Can't decide? Pulse picks.
            </Cmd>
            <Cmd name="/ship" example="/ship @sam @alex">
              How compatible are two people?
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
  const busy = useStore((s) => !!s.botBusy && s.botBusy === channelId);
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
