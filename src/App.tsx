import { WifiOff } from 'lucide-react';
import { useEffect } from 'react';
import { backend } from './api/backend';
import { config } from './config';
import { ChoosePassword, Login, Onboarding, Splash } from './components/auth/Auth';
import { VoiceRoom } from './components/CallStage';
import { ChatView, EmptyMain } from './components/ChatView';
import { DiscoverSidebar, DiscoverView } from './components/DiscoverView';
import { DownloadPage, isDownloadPage } from './components/GetApp';
import { useLilaTheme } from './lib/lila';
import { FriendsView } from './components/FriendsView';
import { IncomingCall } from './components/IncomingCall';
import { ModalHost } from './components/modals/Modals';
import { ProfileCardHost } from './components/ProfileCard';
import { ServerRail } from './components/ServerRail';
import { ChannelSidebar, DMSidebar, UserPanel, VoiceBar } from './components/Sidebar';
import { NotificationPrompt } from './components/NotificationPrompt';
import { Toasts, TooltipLayer } from './components/ui';
import { boot, openChannelWhenReady, openModal, run, selectServer } from './state/actions';
import { toast, useStore } from './state/store';

let booted = false;
/** …/download/ shows the public download page, signed in or not. */
const downloadPage = isDownloadPage();

export default function App() {
  const auth = useStore((s) => s.auth);
  const me = useStore((s) => s.me);
  useLilaTheme(auth === 'ready' ? me : null);

  useEffect(() => {
    if (booted) return; // StrictMode runs effects twice in dev
    booted = true;
    void boot();
  }, []);

  let screen;
  if (downloadPage) screen = <DownloadPage />;
  else if (auth === 'loading' || auth === 'connecting' || (auth === 'ready' && !me)) screen = <Splash />;
  else if (auth === 'signedOut') screen = <Login />;
  else if (me && me.needsPassword && backend.setPassword) screen = <ChoosePassword />;
  else if (me && !me.onboarded) screen = <Onboarding />;
  else screen = <Shell />;

  return (
    <>
      {screen}
      <Toasts />
      <TooltipLayer />
    </>
  );
}

function Shell() {
  const route = useStore((s) => s.route);
  const view = useStore((s) => s.view);
  const pane = useStore((s) => s.pane);
  const channel = useStore((s) => (route.channelId ? s.channels[route.channelId] : undefined));
  const servers = useStore((s) => s.servers);
  const gateway = useStore((s) => s.gateway);
  const hasText = useStore((s) => route.serverId !== '@me' && Object.values(s.channels).some((c) => c.serverId === route.serverId && c.type === 'text'));

  useInviteLink();
  usePremiumReturn();
  useOpenLink();

  // A server's channels can arrive a moment after the server itself (e.g. right after creating it).
  useEffect(() => {
    if (route.serverId !== '@me' && !route.channelId && hasText) selectServer(route.serverId);
  }, [route.serverId, route.channelId, hasText]);

  let main;
  if (view === 'discover') {
    main = <DiscoverView />;
  } else if (route.serverId === '@me') {
    main = channel ? <ChatView channelId={channel.id} /> : <FriendsView />;
  } else if (!servers[route.serverId]) {
    main = <EmptyMain title="Loading server…" />;
  } else if (!channel) {
    main = <EmptyMain title="No text channels" body="This server doesn't have any channels you can see yet." />;
  } else if (channel.type === 'voice') {
    main = <VoiceRoom channelId={channel.id} />;
  } else {
    main = <ChatView channelId={channel.id} />;
  }

  return (
    <div className="app" data-pane={pane}>
      {gateway === 'reconnecting' && (
        <div className="conn-banner">
          <WifiOff size={14} /> Connection lost — reconnecting…
        </div>
      )}
      <ServerRail />
      <aside className="sidebar">
        {view === 'discover' ? <DiscoverSidebar /> : route.serverId === '@me' ? <DMSidebar /> : <ChannelSidebar serverId={route.serverId} />}
        <NotificationPrompt />
        <VoiceBar />
        <UserPanel />
      </aside>
      <main className="main">{main}</main>
      <ModalHost />
      <ProfileCardHost />
      <IncomingCall />
    </div>
  );
}

/** Opening ?invite=<code> (or /invite/<code>) joins that server. */
function useInviteLink() {
  useEffect(() => {
    const code = new URLSearchParams(location.search).get('invite') ?? /\/invite\/([\w.-]+)/.exec(location.pathname)?.[1];
    if (!code) return;
    history.replaceState(null, '', config.basePath);
    void run(() => backend.joinServer(code)).then((server) => {
      if (server) {
        setTimeout(() => selectServer(server.id), 50);
        toast(`Joined ${server.name}!`, 'success');
      }
    });
  }, []);
}

/** ?open=pulse, ?open=carl, ?open=discover or ?open=<chat id>: the installed app's shortcuts and notifications. */
function useOpenLink() {
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('open');
    if (!id) return;
    history.replaceState(null, '', config.basePath);
    openChannelWhenReady(id);
  }, []);
}

/** Stripe (or similar) redirects back with ?premium=success|cancelled. */
function usePremiumReturn() {
  useEffect(() => {
    const p = new URLSearchParams(location.search).get('premium');
    if (!p) return;
    history.replaceState(null, '', location.pathname);
    if (p === 'success') {
      toast('Thanks for subscribing! Your perks are live. ✨', 'success');
      openModal({ kind: 'settings', tab: 'premium' });
    } else toast('Checkout cancelled');
  }, []);
}
