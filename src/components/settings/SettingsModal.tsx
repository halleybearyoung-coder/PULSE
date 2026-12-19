import { Check, Copy, Gem, KeyRound, Lock, LogOut, Mic, Sparkles, Video, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { backend, demoAuth, type PasskeyTools } from '../../api/backend';
import { callManager, camConstraints, getAvPrefs, micConstraints, setAvPrefs, type AvPrefs } from '../../calls/CallManager';
import { cls, formatShortDate } from '../../lib/format';
import { limitsFor, PLANS, PREMIUM_NAME, validateUsername } from '../../lib/premium';
import { closeModal, confirmAction, run, signOut } from '../../state/actions';
import { toast, useStore, type SettingsTab } from '../../state/store';
import type { Me, PremiumPlan, ProfilePatch, User } from '../../types';
import { ImagePicker } from '../modals/Modals';
import { ProfileBody } from '../ProfileCard';
import { Avatar, Field, LilaMark, Spinner } from '../ui';
import { isLila, LILA_NAME, LILA_PERKS, setLilaTheme, useLilaThemePref } from '../../lib/lila';
import { formatPasskey } from '../../lib/passkey';
import { DeveloperTab } from './DeveloperTab';
import { NotificationsTab } from './NotificationsTab';
import { ASTEROID_URL } from '../DiscoverView';
import { SaveBar, SettingsLayout } from './SettingsLayout';

type Tab = SettingsTab | 'logout';

export function SettingsModal({ initialTab }: { initialTab?: SettingsTab }) {
  const [tab, setTab] = useState<SettingsTab>(initialTab ?? 'account');
  const me = useStore((s) => s.me)!;
  const demo = demoAuth();
  return (
    <SettingsLayout<Tab>
      active={tab}
      onClose={closeModal}
      footer={
        <>
          <div>Pulse {__APP_VERSION__}</div>
          <a href={ASTEROID_URL} target="_blank" rel="noopener">
            Made by Asteroid Works ↗
          </a>
        </>
      }
      onSelect={(t) => {
        if (t === 'logout') {
          confirmAction({ title: 'Log Out', body: 'Are you sure you want to log out?', confirmLabel: 'Log Out', danger: true, onConfirm: () => signOut() });
          return;
        }
        setTab(t);
      }}
      sections={[
        {
          title: 'User Settings',
          items: [
            { id: 'account', label: 'My Account' },
            { id: 'profile', label: 'Profiles' },
          ],
        },
        {
          title: 'Perks',
          items: [
            { id: 'premium', label: PREMIUM_NAME, icon: <Gem size={16} className="premium-icon" /> },
            ...(backend.redeemCode ? [{ id: 'lila' as const, label: LILA_NAME, icon: <LilaMark user={{ lilaSince: 1 }} size={15} /> }] : []),
          ],
        },
        {
          title: 'App Settings',
          items: [{ id: 'voice', label: 'Voice & Video' }, { id: 'notifications', label: 'Notifications' }, ...(demo ? [{ id: 'demo' as const, label: 'Demo Data' }] : [])],
        },
        ...(me.admin && backend.dev ? [{ title: 'Developer', items: [{ id: 'developer' as const, label: 'Codes & private chats', icon: <KeyRound size={16} /> }] }] : []),
        { items: [{ id: 'logout', label: 'Log Out', danger: true, icon: <LogOut size={16} /> }] },
      ]}
    >
      {tab === 'account' && <AccountTab me={me} onEditProfile={() => setTab('profile')} />}
      {tab === 'profile' && <ProfileTab me={me} onUpgrade={() => setTab('premium')} />}
      {tab === 'premium' && <PremiumTab me={me} />}
      {tab === 'lila' && <LilaTab me={me} />}
      {tab === 'voice' && <VoiceTab />}
      {tab === 'notifications' && <NotificationsTab />}
      {tab === 'demo' && <DemoTab />}
      {tab === 'developer' && <DeveloperTab />}
    </SettingsLayout>
  );
}

// ── My Account ────────────────────────────────────────

function AccountTab({ me, onEditProfile }: { me: Me; onEditProfile: () => void }) {
  const [editing, setEditing] = useState<'displayName' | 'username' | null>(null);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [reveal, setReveal] = useState(false);
  const [, domain] = me.email.split('@');
  const masked = reveal ? me.email : `${'*'.repeat(Math.max(3, me.email.indexOf('@')))}@${domain}`;

  const save = async () => {
    if (!editing) return;
    if (editing === 'username') {
      const err = validateUsername(value.trim().toLowerCase());
      if (err) return setError(err);
    }
    try {
      await backend.updateMe({ [editing]: value } as ProfilePatch);
      toast('Saved', 'success');
      setEditing(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <>
      <h2>My Account</h2>
      <div className="account-card">
        <div className="account-banner" style={{ background: me.accentColor }} />
        <div className="account-head">
          <Avatar user={me} size={80} />
          <div className="grow">
            <h3>{me.displayName}</h3>
            <span className="muted">{me.username}</span>
          </div>
          <button className="btn primary" onClick={onEditProfile}>
            Edit User Profile
          </button>
        </div>
        <div className="account-fields">
          {(
            [
              ['displayName', 'Display Name', me.displayName],
              ['username', 'Username', me.username],
            ] as const
          ).map(([key, label, current]) => (
            <div key={key} className="account-field">
              {editing === key ? (
                <div className="grow">
                  <Field label={label} error={error}>
                    <input
                      className="input"
                      autoFocus
                      value={value}
                      onChange={(e) => {
                        setValue(key === 'username' ? e.target.value.toLowerCase() : e.target.value);
                        setError(null);
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && void save()}
                    />
                  </Field>
                  <div className="row gap">
                    <button className="btn ghost small" onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                    <button className="btn primary small" onClick={() => void save()}>
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="grow">
                    <h5>{label}</h5>
                    <span>{current}</span>
                  </div>
                  <button
                    className="btn secondary small"
                    onClick={() => {
                      setEditing(key);
                      setValue(current);
                      setError(null);
                    }}
                  >
                    Edit
                  </button>
                </>
              )}
            </div>
          ))}
          <div className="account-field">
            <div className="grow">
              <h5>Email</h5>
              <span>
                {masked}{' '}
                <button className="link small" onClick={() => setReveal(!reveal)}>
                  {reveal ? 'Hide' : 'Reveal'}
                </button>
              </span>
            </div>
            <small className="muted">Managed by your Google account</small>
          </div>
        </div>
      </div>
      <p className="muted small">Member since {formatShortDate(me.createdAt)}</p>
      {backend.passkey && <PasskeyBox tools={backend.passkey} me={me} />}
      {backend.kind === 'firebase' && (
        <div className="hint-box">
          <b>Your user ID</b>
          <div className="row gap">
            <code className="grow">{me.id}</code>
            <button className="btn secondary small" onClick={() => navigator.clipboard.writeText(me.id).then(() => toast('Copied', 'success'), () => {})}>
              <Copy size={14} /> Copy
            </button>
          </div>
          <span className="muted small">
            {me.admin ? "This account is the app's developer." : 'To make this account the developer, see "Become the developer" in SETUP.md.'}
          </span>
        </div>
      )}
    </>
  );
}

// ── Passkey ───────────────────────────────────────────

/** Your passkey: hidden until you ask, copy it, let it sign you in, or make a new one. */
function PasskeyBox({ tools, me }: { tools: PasskeyTools; me: Me }) {
  const [info, setInfo] = useState<{ passkey: string; canSignIn: boolean } | null>(null);
  const [show, setShow] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => run(() => tools.get()).then((r) => r && setInfo(r));
  useEffect(() => {
    void load();
  }, []);

  const turnOn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await run(async () => {
      await tools.turnOn(password);
      return true;
    }, 'Your passkey can sign you in now');
    setBusy(false);
    if (ok) {
      setPassword('');
      void load();
    }
  };

  const regenerate = () =>
    confirmAction({
      title: 'Make a new passkey?',
      body: 'Your current passkey will stop working right away.',
      confirmLabel: 'Make a new one',
      onConfirm: async () => {
        const fresh = await run(() => tools.regenerate(), 'New passkey made');
        if (fresh) {
          setShow(true);
          void load();
        }
      },
    });

  return (
    <div className="hint-box passkey-box">
      <b>
        <KeyRound size={15} /> Your passkey
      </b>
      <span className="muted small">
        Works instead of your password on the sign-in screen ("Use your passkey"). Only you can see it. Keep it secret: anyone who has it can get into your account.
      </span>
      {!info ? (
        <Spinner size={16} />
      ) : (
        <>
          <div className="row gap">
            <code className="grow passkey-code">{show ? formatPasskey(info.passkey) : '•••••-•••••-•••••-•••••'}</code>
            <button className="btn secondary small" onClick={() => setShow(!show)}>
              {show ? 'Hide' : 'Show'}
            </button>
            <button className="btn secondary small" onClick={() => navigator.clipboard.writeText(formatPasskey(info.passkey)).then(() => toast('Passkey copied', 'success'), () => {})}>
              <Copy size={14} /> Copy
            </button>
          </div>
          {info.canSignIn ? (
            <span className="ok small">
              <Check size={14} /> Ready to sign you in.
            </span>
          ) : me.needsPassword ? (
            <span className="muted small">Add a password to your account first, then your passkey can sign you in.</span>
          ) : (
            <form className="row gap" onSubmit={turnOn}>
              <input
                className="input grow"
                type="password"
                autoComplete="current-password"
                placeholder="Type your password once to turn it on"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button className="btn primary small" disabled={busy || !password}>
                {busy ? <Spinner size={14} /> : 'Turn on'}
              </button>
            </form>
          )}
          <button className="link small passkey-new" onClick={regenerate}>
            Make a new passkey
          </button>
        </>
      )}
    </div>
  );
}

// ── Profile ───────────────────────────────────────────

function ProfileTab({ me, onUpgrade }: { me: Me; onUpgrade: () => void }) {
  const lim = limitsFor(me.premium, isLila(me));
  const initial = useMemo(
    () => ({
      displayName: me.displayName,
      pronouns: me.pronouns,
      bio: me.bio,
      avatarUrl: me.avatarUrl,
      bannerUrl: me.bannerUrl,
      accentColor: me.accentColor,
      themeColors: me.themeColors,
      customStatus: me.customStatus,
    }),
    [me],
  );
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  useEffect(() => setDraft(initial), [initial]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const patch = <K extends keyof typeof draft>(k: K, v: (typeof draft)[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const preview: User = { ...me, ...draft };

  const save = async () => {
    setBusy(true);
    await run(() => backend.updateMe(draft), 'Profile saved');
    setBusy(false);
  };

  const pickAvatar = async (file: File) => {
    if (file.type === 'image/gif' && !lim.animatedAvatar) {
      toast(`Animated avatars are a ${PREMIUM_NAME} perk — uploading a still frame instead.`);
    }
    const att = await run(() => backend.uploadFile(file.type === 'image/gif' && !lim.animatedAvatar ? new File([file], 'avatar.png', { type: 'image/png' }) : file, 'avatar'));
    if (att) patch('avatarUrl', att.url);
  };

  return (
    <>
      <h2>Profiles</h2>
      <div className="profile-editor">
        <div className="profile-form">
          <Field label="Display Name">
            <input className="input" value={draft.displayName} maxLength={32} onChange={(e) => patch('displayName', e.target.value)} />
          </Field>
          <Field label="Pronouns">
            <input className="input" value={draft.pronouns} maxLength={40} placeholder="Add your pronouns" onChange={(e) => patch('pronouns', e.target.value)} />
          </Field>
          <div className="divider" />
          <span className="field-label">Avatar</span>
          <div className="row gap">
            <label className="btn primary small">
              Change Avatar
              <input type="file" accept="image/*" hidden onChange={(e) => (e.target.files?.[0] && void pickAvatar(e.target.files[0]), (e.target.value = ''))} />
            </label>
            {draft.avatarUrl && (
              <button className="btn ghost small" onClick={() => patch('avatarUrl', null)}>
                Remove Avatar
              </button>
            )}
          </div>
          <p className="field-hint">
            {lim.animatedAvatar ? 'GIF avatars animate everywhere ✨' : <>Animated GIF avatars come with <PremiumLink onClick={onUpgrade} />.</>}
          </p>
          <div className="divider" />
          <span className="field-label">
            Profile Banner {!lim.banner && <Lock size={12} />}
          </span>
          {lim.banner ? (
            <div className="row gap">
              <ImagePicker value={draft.bannerUrl} onChange={(url) => patch('bannerUrl', url)} purpose="banner" size={120} round={false} label="Banner" />
              {draft.bannerUrl && (
                <button className="btn ghost small" onClick={() => patch('bannerUrl', null)}>
                  Remove Banner
                </button>
              )}
            </div>
          ) : (
            <div className="locked-perk" onClick={onUpgrade} role="button">
              <Gem size={16} /> Unlock custom banners with {PREMIUM_NAME}
            </div>
          )}
          <Field label="Banner Color" hint="Used when you don't have a banner image.">
            <input type="color" className="color-input" value={draft.accentColor} onChange={(e) => patch('accentColor', e.target.value)} />
          </Field>
          <div className="divider" />
          <span className="field-label">
            Profile Theme {!lim.profileTheme && <Lock size={12} />}
          </span>
          {lim.profileTheme ? (
            <div className="row gap">
              <label className="theme-swatch">
                <input
                  type="color"
                  value={draft.themeColors?.[0] ?? '#ff4d6d'}
                  onChange={(e) => patch('themeColors', [e.target.value, draft.themeColors?.[1] ?? '#5b2bd6'])}
                />
                <small>Primary</small>
              </label>
              <label className="theme-swatch">
                <input
                  type="color"
                  value={draft.themeColors?.[1] ?? '#5b2bd6'}
                  onChange={(e) => patch('themeColors', [draft.themeColors?.[0] ?? '#ff4d6d', e.target.value])}
                />
                <small>Accent</small>
              </label>
              {draft.themeColors && (
                <button className="btn ghost small" onClick={() => patch('themeColors', null)}>
                  Reset
                </button>
              )}
            </div>
          ) : (
            <div className="locked-perk" onClick={onUpgrade} role="button">
              <Gem size={16} /> Two-colour profile themes come with {PREMIUM_NAME}
            </div>
          )}
          <div className="divider" />
          <Field label="About Me" hint={`${190 - draft.bio.length} characters left. You can use markdown and links.`}>
            <textarea className="input" rows={4} maxLength={190} value={draft.bio} onChange={(e) => patch('bio', e.target.value)} placeholder="Tell people a little about yourself" />
          </Field>
          <Field label="Custom Status">
            <input className="input" maxLength={128} value={draft.customStatus} onChange={(e) => patch('customStatus', e.target.value)} placeholder="What's happening?" />
          </Field>
        </div>
        <div className="profile-preview">
          <span className="field-label">Preview</span>
          <ProfileBody user={preview} variant="preview" />
        </div>
      </div>
      <SaveBar visible={dirty} busy={busy} onReset={() => setDraft(initial)} onSave={() => void save()} />
    </>
  );
}

function PremiumLink({ onClick }: { onClick: () => void }) {
  return (
    <button className="link premium-text" onClick={onClick}>
      {PREMIUM_NAME}
    </button>
  );
}

// ── Premium ───────────────────────────────────────────

function RedeemCode({ lila }: { lila?: boolean }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await run(() => backend.redeemCode!(code));
    setBusy(false);
    if (r) {
      setCode('');
      if (r.tier === 'lila') toast(`You're a ${LILA_NAME} now. Enjoy your red checkmark!`, 'success');
      else toast(`${r.tier === 'full' ? PREMIUM_NAME : `${PREMIUM_NAME} Basic`} is now on. Enjoy! ✨`, 'success');
    }
  };
  return (
    <form className="redeem" onSubmit={submit}>
      <label htmlFor="redeem-code">
        <b>Have a code?</b> <span className="muted">Enter the code you got from the app's developer ({PREMIUM_NAME} or {LILA_NAME}).</span>
      </label>
      <div className="row gap">
        <input
          id="redeem-code"
          className="input grow code-input"
          placeholder="e.g. K7Q2MX9AB4"
          maxLength={12}
          autoComplete="off"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
        />
        <button className={cls('btn', lila ? 'lila' : 'premium')} disabled={busy || code.length < 9}>
          {busy ? <Spinner size={16} /> : 'Redeem'}
        </button>
      </div>
    </form>
  );
}

// ── Lila Bringhurst ───────────────────────────────────

function LilaTab({ me }: { me: Me }) {
  const themeOn = useLilaThemePref();
  const lila = isLila(me);
  return (
    <>
      <div className="lila-hero">
        <LilaMark user={{ lilaSince: 1 }} size={34} />
        <h2>{LILA_NAME}</h2>
        <p>A red checkmark, a red profile and a few small perks. Only the app's developer can give it out, with a one-time code.</p>
        {lila && (
          <div className="premium-current">
            You're a <b>{LILA_NAME}</b> since {formatShortDate(me.lilaSince!)}
          </div>
        )}
      </div>
      {!lila && backend.redeemCode && <RedeemCode lila />}
      <h3>Perks</h3>
      <ul className="lila-perks">
        {LILA_PERKS.map((p) => (
          <li key={p.perk}>
            <Check size={16} /> <span>{p.perk}</span>
            {p.unique && <span className="lila-only">Not in {PREMIUM_NAME}</span>}
          </li>
        ))}
      </ul>
      {lila && (
        <label className="toggle-row">
          <span>
            <b>Red app theme</b>
            <small>Turns Pulse red on this device.</small>
          </span>
          <input type="checkbox" className="switch" checked={themeOn} onChange={(e) => setLilaTheme(e.target.checked)} />
        </label>
      )}
    </>
  );
}

function PremiumTab({ me }: { me: Me }) {
  const [plans, setPlans] = useState<PremiumPlan[]>(PLANS);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    backend.getPlans().then(setPlans, () => {});
  }, []);

  const subscribe = async (plan: PremiumPlan) => {
    setBusy(plan.tier);
    const res = await run(() => backend.subscribe(plan.tier));
    setBusy(null);
    if (res?.checkoutUrl) window.location.href = res.checkoutUrl;
    else if (res) toast(`Welcome to ${plan.name}! ✨`, 'success');
  };

  return (
    <>
      <div className="premium-hero">
        <Sparkles size={28} />
        <h2>{PREMIUM_NAME}</h2>
        <p>Bigger messages, bigger uploads, a profile that's unmistakably yours, and crisp 1080p screen share.</p>
        {me.premium !== 'none' && (
          <div className="premium-current">
            <Gem size={16} /> You're on <b>{plans.find((p) => p.tier === me.premium)?.name}</b>
            {me.premiumSince && <> since {formatShortDate(me.premiumSince)}</>}
          </div>
        )}
      </div>
      {backend.redeemCode && <RedeemCode />}
      <div className="plans">
        {plans.map((p) => {
          const current = me.premium === p.tier;
          return (
            <div key={p.tier} className={cls('plan', p.tier === 'full' && 'featured', current && 'current')}>
              {p.tier === 'full' && <span className="plan-flag">Most popular</span>}
              <h3>{p.name}</h3>
              <div className="plan-price">{p.priceLabel}</div>
              <ul>
                {p.perks.map((perk) => (
                  <li key={perk}>
                    <Check size={16} /> {perk}
                  </li>
                ))}
              </ul>
              {current ? (
                <button
                  className="btn ghost full"
                  onClick={() =>
                    confirmAction({
                      title: `Cancel ${p.name}?`,
                      body: "You'll lose your perks, including your banner and profile theme.",
                      confirmLabel: 'Cancel Subscription',
                      danger: true,
                      onConfirm: () => run(() => backend.cancelSubscription(), 'Subscription cancelled'),
                    })
                  }
                >
                  Cancel subscription
                </button>
              ) : (
                <button className={cls('btn full', p.tier === 'full' ? 'premium' : 'primary')} disabled={!!busy} onClick={() => void subscribe(p)}>
                  {busy === p.tier ? <Spinner size={16} /> : me.premium === 'none' ? 'Subscribe' : 'Switch plan'}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {backend.kind === 'firebase' && (
        <p className="muted small center-text">
          Checkout uses Stripe Payment Links. Until those are added, the app owner can grant {PREMIUM_NAME} in the Firebase console (see SETUP.md).
        </p>
      )}
      {backend.kind === 'mock' && (
        <p className="muted small center-text">
          Demo mode: subscribing is instant and free. With your real server, this calls <code>POST /billing/checkout</code> and redirects to the returned checkout
          page (e.g. Stripe).
        </p>
      )}
    </>
  );
}

// ── Voice & Video ─────────────────────────────────────

function VoiceTab() {
  const [prefs, setPrefs] = useState<AvPrefs>(getAvPrefs);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [level, setLevel] = useState(0);
  const [testing, setTesting] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streams = useRef<MediaStream[]>([]);

  const refresh = () => navigator.mediaDevices.enumerateDevices().then(setDevices, () => {});
  useEffect(() => {
    void refresh();
    navigator.mediaDevices.addEventListener('devicechange', refresh);
    return () => {
      navigator.mediaDevices.removeEventListener('devicechange', refresh);
      streams.current.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    };
  }, []);

  const update = (p: Partial<AvPrefs>) => {
    setAvPrefs(p);
    setPrefs(getAvPrefs());
    void callManager.applyDevicePrefs();
  };

  const stopAll = () => {
    streams.current.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    streams.current = [];
  };

  const testMic = async () => {
    if (testing) {
      stopAll();
      setTesting(false);
      setLevel(0);
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: micConstraints() });
      streams.current.push(s);
      void refresh();
      setTesting(true);
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      ctx.createMediaStreamSource(s).connect(an);
      const data = new Uint8Array(an.fftSize);
      const loop = () => {
        if (!s.active) return void ctx.close();
        an.getByteTimeDomainData(data);
        let sum = 0;
        for (const v of data) sum += ((v - 128) / 128) ** 2;
        setLevel(Math.min(1, Math.sqrt(sum / data.length) * 4));
        requestAnimationFrame(loop);
      };
      loop();
    } catch {
      toast('Microphone permission was denied.', 'error');
    }
  };

  const testCam = async () => {
    if (camOn) {
      stopAll();
      setCamOn(false);
      setTesting(false);
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: camConstraints() });
      streams.current.push(s);
      void refresh();
      setCamOn(true);
      requestAnimationFrame(() => {
        if (videoRef.current) videoRef.current.srcObject = s;
      });
    } catch {
      toast('Camera permission was denied.', 'error');
    }
  };

  const select = (kind: MediaDeviceKind, key: 'micId' | 'camId' | 'speakerId', label: string) => {
    const list = devices.filter((d) => d.kind === kind);
    return (
      <Field label={label}>
        <select className="input" value={prefs[key]} onChange={(e) => update({ [key]: e.target.value })}>
          <option value="">Default</option>
          {list.map((d, i) =>
            d.deviceId && d.deviceId !== 'default' ? (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label || `${label} ${i + 1}`}
              </option>
            ) : null,
          )}
        </select>
      </Field>
    );
  };

  return (
    <>
      <h2>Voice & Video</h2>
      <div className="grid-2">
        {select('audioinput', 'micId', 'Input Device')}
        {select('audiooutput', 'speakerId', 'Output Device')}
      </div>
      <span className="field-label">Mic Test</span>
      <div className="row gap">
        <button className="btn primary small" onClick={() => void testMic()}>
          <Mic size={14} /> {testing ? 'Stop Testing' : "Let's Check"}
        </button>
        <div className="meter">
          <div className="meter-fill" style={{ width: `${level * 100}%` }} />
        </div>
      </div>
      <div className="divider" />
      <label className="toggle-row">
        <span>
          <b>Noise Suppression</b>
          <small>Filters out background noise like fans and keyboards.</small>
        </span>
        <input type="checkbox" className="switch" checked={prefs.noiseSuppression} onChange={(e) => update({ noiseSuppression: e.target.checked })} />
      </label>
      <label className="toggle-row">
        <span>
          <b>Echo Cancellation</b>
          <small>Stops others from hearing themselves through your speakers.</small>
        </span>
        <input type="checkbox" className="switch" checked={prefs.echoCancellation} onChange={(e) => update({ echoCancellation: e.target.checked })} />
      </label>
      <div className="divider" />
      <h3>Video Settings</h3>
      {select('videoinput', 'camId', 'Camera')}
      <div className="cam-preview">
        {camOn ? <video ref={videoRef} autoPlay playsInline muted className="mirror" /> : <Video size={40} />}
        <button className="btn primary small" onClick={() => void testCam()}>
          {camOn ? 'Stop Preview' : 'Test Video'}
        </button>
      </div>
    </>
  );
}

// ── Demo data (mock backend only) ─────────────────────

function DemoTab() {
  const demo = demoAuth();
  if (!demo) return null;
  return (
    <>
      <h2>Demo Data</h2>
      <p className="muted">
        You're using the in-browser mock backend. Everything is stored in this browser's localStorage and shared between tabs. Each tab can be signed in as a different
        account — open a new tab to chat or call yourself.
      </p>
      <div className="hint-box">
        <b>Switch to your real server</b>
        <code>VITE_BACKEND=remote</code>
        <code>VITE_API_URL=https://your-server</code>
        <span className="muted small">See docs/API.md for the endpoints and events your server needs.</span>
      </div>
      <button
        className="btn danger"
        onClick={() =>
          confirmAction({
            title: 'Reset demo data?',
            body: 'This wipes every demo account, server and message stored in this browser.',
            confirmLabel: 'Reset everything',
            danger: true,
            onConfirm: async () => {
              await signOut();
              demo.resetDemoData();
              location.reload();
            },
          })
        }
      >
        <X size={16} /> Reset demo data
      </button>
    </>
  );
}
