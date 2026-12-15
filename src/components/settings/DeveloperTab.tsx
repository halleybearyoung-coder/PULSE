import { Copy, KeyRound, Lock, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { backend, type DevTools } from '../../api/backend';
import { DEV_UNLOCK_KEY } from '../../lib/devPassword';
import { formatShortDate } from '../../lib/format';
import { PLANS, PREMIUM_NAME } from '../../lib/premium';
import { confirmAction, run, selectServer, closeModal } from '../../state/actions';
import { toast, useStore } from '../../state/store';
import type { AccessCode, ChatInvite, ID } from '../../types';
import { Field, Spinner } from '../ui';

const UNLOCK_KEY = DEV_UNLOCK_KEY;

/** yyyy-mm-dd for <input type="date">, in local time. */
function dateInput(daysAhead: number) {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** End of the chosen local day. */
function endOfDay(value: string): number | null {
  if (!value) return null;
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d, 23, 59, 59).getTime();
}
const names = (raw: string) => raw.split(/[\s,]+/).map((s) => s.replace(/^@/, '').trim()).filter(Boolean);

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied', 'success');
  } catch {
    toast("Couldn't copy. Select the codes and copy them by hand.", 'error');
  }
}

export function DeveloperTab() {
  const dev = backend.dev;
  const me = useStore((s) => s.me)!;
  const [mode, setMode] = useState<'loading' | 'set' | 'unlock' | 'open'>('loading');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!dev || !me.admin) return;
    if (sessionStorage.getItem(UNLOCK_KEY) === me.id) return setMode('open');
    void dev.hasDevPassword().then((has) => setMode(has ? 'unlock' : 'set'));
  }, [dev, me.admin, me.id]);

  if (!dev || !me.admin) {
    return (
      <>
        <h2>Developer</h2>
        <p className="muted">Only the app's developer account can use this.</p>
      </>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'set') {
        if (pw.length < 8) throw new Error('Use at least 8 characters.');
        if (pw !== pw2) throw new Error("The two passwords don't match.");
        await dev.setDevPassword(pw);
      } else if (!(await dev.checkDevPassword(pw))) {
        throw new Error("That's not the developer password.");
      }
      sessionStorage.setItem(UNLOCK_KEY, me.id);
      setPw('');
      setPw2('');
      setMode('open');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'loading') return <Spinner />;
  if (mode !== 'open') {
    return (
      <>
        <h2>Developer</h2>
        <form className="dev-lock" onSubmit={submit}>
          <Lock size={28} />
          <h3>{mode === 'set' ? 'Choose your developer password' : 'Enter your developer password'}</h3>
          <p className="muted small">
            {mode === 'set'
              ? 'You only do this once. It is saved in Firebase as a scrambled hash, never as the password itself, so nobody (not even you) can read it back. Pick one you have never shared anywhere.'
              : 'This unlocks the code generator for this browser tab.'}
          </p>
          <Field label="Password" error={error}>
            <input id="dev-pw" className="input" type="password" autoFocus autoComplete={mode === 'set' ? 'new-password' : 'current-password'} value={pw} onChange={(e) => setPw(e.target.value)} />
          </Field>
          {mode === 'set' && (
            <Field label="Type it again">
              <input id="dev-pw2" className="input" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
            </Field>
          )}
          <button className="btn primary" disabled={busy || !pw}>
            {busy ? <Spinner size={16} /> : mode === 'set' ? 'Save password' : 'Unlock'}
          </button>
        </form>
      </>
    );
  }

  return (
    <>
      <div className="row gap dev-head">
        <h2>Developer</h2>
        <button
          className="btn ghost small"
          onClick={() => {
            sessionStorage.removeItem(UNLOCK_KEY);
            setMode('unlock');
          }}
        >
          <Lock size={14} /> Lock
        </button>
      </div>
      <SurgeCodes dev={dev} />
      <div className="divider" />
      <PrivateChats dev={dev} />
    </>
  );
}

function SurgeCodes({ dev }: { dev: DevTools }) {
  const users = useStore((s) => s.users);
  const [tier, setTier] = useState<'basic' | 'full'>('full');
  const [count, setCount] = useState(1);
  const [length, setLength] = useState(10);
  const [expires, setExpires] = useState(dateInput(30));
  const [who, setWho] = useState('');
  const [fresh, setFresh] = useState<string[]>([]);
  const [codes, setCodes] = useState<AccessCode[] | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => run(() => dev.listSurgeCodes()).then((c) => c && setCodes(c));
  useEffect(() => {
    void load();
  }, []);

  const generate = async (e: FormEvent) => {
    e.preventDefault();
    const expiresAt = endOfDay(expires);
    if (!expiresAt) return toast('Pick an expiry date', 'error');
    setBusy(true);
    const made = await run(() => dev.generateSurgeCodes({ tier, expiresAt, count, length, usernames: names(who) }));
    setBusy(false);
    if (made) {
      setFresh(made);
      void load();
    }
  };

  const status = (c: AccessCode) =>
    c.revoked
      ? 'Cancelled'
      : c.usedBy
        ? `Used by ${users[c.usedBy]?.username ?? 'someone'}`
        : c.expiresAt <= Date.now()
          ? 'Expired'
          : 'Unused';

  return (
    <section>
      <h3>
        <Sparkles size={16} /> {PREMIUM_NAME} codes
      </h3>
      <p className="muted small">Each code gives one person {PREMIUM_NAME}. They enter it in Settings → {PREMIUM_NAME}.</p>
      <form className="dev-grid" onSubmit={generate}>
        <Field label="Plan">
          <select id="code-tier" className="input" value={tier} onChange={(e) => setTier(e.target.value as 'basic' | 'full')}>
            {PLANS.map((p) => (
              <option key={p.tier} value={p.tier}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Expires">
          <input id="code-expires" className="input" type="date" min={dateInput(0)} value={expires} onChange={(e) => setExpires(e.target.value)} />
        </Field>
        <Field label="How many">
          <input id="code-count" className="input" type="number" min={1} max={50} value={count} onChange={(e) => setCount(Number(e.target.value))} />
        </Field>
        <Field label="Code length">
          <select id="code-length" className="input" value={length} onChange={(e) => setLength(Number(e.target.value))}>
            <option value={9}>9 characters</option>
            <option value={10}>10 characters</option>
          </select>
        </Field>
        <Field label="Only for these usernames" hint="Optional. Leave empty and anyone with the code can use it.">
          <input id="code-who" className="input" placeholder="e.g. sam, mika" value={who} onChange={(e) => setWho(e.target.value)} />
        </Field>
        <button className="btn primary" disabled={busy}>
          {busy ? <Spinner size={16} /> : (
            <>
              <KeyRound size={16} /> Generate
            </>
          )}
        </button>
      </form>
      {fresh.length > 0 && <FreshCodes codes={fresh} />}
      <h4>All codes</h4>
      {codes === null ? (
        <Spinner />
      ) : codes.length === 0 ? (
        <p className="muted small">No codes yet.</p>
      ) : (
        <div className="code-table">
          {codes.map((c) => (
            <div key={c.code} className="code-row">
              <code>{c.code}</code>
              <span>{c.tier === 'full' ? PREMIUM_NAME : `${PREMIUM_NAME} Basic`}</span>
              <span className="muted">until {formatShortDate(c.expiresAt)}</span>
              <span className="muted">{c.allowedUids.length ? `for ${c.allowedUids.map((u) => users[u]?.username ?? '?').join(', ')}` : 'anyone'}</span>
              <span className={status(c) === 'Unused' ? 'ok' : 'muted'}>{status(c)}</span>
              {status(c) === 'Unused' ? (
                <button
                  className="icon-btn"
                  aria-label={`Cancel code ${c.code}`}
                  data-tip="Cancel code"
                  onClick={() =>
                    confirmAction({
                      title: 'Cancel this code?',
                      body: `${c.code} will stop working. This can't be undone.`,
                      confirmLabel: 'Cancel code',
                      danger: true,
                      onConfirm: async () => {
                        await run(() => dev.revokeSurgeCode(c.code), 'Code cancelled');
                        void load();
                      },
                    })
                  }
                >
                  <Trash2 size={16} />
                </button>
              ) : (
                <span />
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function FreshCodes({ codes }: { codes: string[] }) {
  return (
    <div className="fresh-codes">
      <div className="row gap">
        <b>New codes</b>
        <button className="btn secondary small" onClick={() => void copy(codes.join('\n'))}>
          <Copy size={14} /> Copy {codes.length > 1 ? 'all' : ''}
        </button>
      </div>
      <pre>{codes.join('\n')}</pre>
    </div>
  );
}

function PrivateChats({ dev }: { dev: DevTools }) {
  const me = useStore((s) => s.me)!;
  const servers = useStore((s) => s.servers);
  const users = useStore((s) => s.users);
  const mine = useMemo(() => Object.values(servers).filter((s) => s.private && s.ownerId === me.id), [servers, me.id]);
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<ID | ''>('');
  const [who, setWho] = useState('');
  const [expires, setExpires] = useState(dateInput(7));
  const [count, setCount] = useState(1);
  const [length, setLength] = useState(10);
  const [fresh, setFresh] = useState<string[]>([]);
  const [codes, setCodes] = useState<ChatInvite[] | null>(null);
  const [busy, setBusy] = useState(false);
  const chat = selected || mine[0]?.id || '';

  const load = (id: ID) => run(() => dev.listChatCodes(id)).then((c) => c && setCodes(c));
  useEffect(() => {
    setFresh([]);
    setCodes(null);
    if (chat) void load(chat);
  }, [chat]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const s = await run(() => dev.createPrivateChat(name), 'Private chat created');
    setBusy(false);
    if (s) {
      setName('');
      setSelected(s.id);
    }
  };

  const generate = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const made = await run(() => dev.generateChatCodes(chat, { expiresAt: endOfDay(expires), count, length, usernames: names(who) }));
    setBusy(false);
    if (made) {
      setFresh(made);
      void load(chat);
    }
  };

  return (
    <section>
      <h3>
        <Lock size={16} /> Private chats
      </h3>
      <p className="muted small">
        A private chat only lets in people who have a code you made for them. A code only works for the usernames you list, and stops working on its expiry date.
        They join with <b>+ → Join a Server</b>.
      </p>
      <form className="row gap wrap" onSubmit={create}>
        <input id="chat-name" className="input grow" placeholder="New private chat name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        <button className="btn primary" disabled={busy || name.trim().length < 2}>
          <Plus size={16} /> Create
        </button>
      </form>
      {mine.length > 0 && (
        <>
          <form className="dev-grid" onSubmit={generate}>
            <Field label="Chat">
              <select id="chat-pick" className="input" value={chat} onChange={(e) => setSelected(e.target.value)}>
                {mine.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Only for these usernames" hint="Required. Separate names with commas.">
              <input id="chat-who" className="input" placeholder="e.g. sam" value={who} onChange={(e) => setWho(e.target.value)} />
            </Field>
            <Field label="Expires">
              <input id="chat-expires" className="input" type="date" min={dateInput(0)} value={expires} onChange={(e) => setExpires(e.target.value)} />
            </Field>
            <Field label="How many">
              <input id="chat-count" className="input" type="number" min={1} max={50} value={count} onChange={(e) => setCount(Number(e.target.value))} />
            </Field>
            <Field label="Code length">
              <select id="chat-length" className="input" value={length} onChange={(e) => setLength(Number(e.target.value))}>
                <option value={9}>9 characters</option>
                <option value={10}>10 characters</option>
              </select>
            </Field>
            <button className="btn primary" disabled={busy || names(who).length === 0}>
              <KeyRound size={16} /> Generate join codes
            </button>
          </form>
          {fresh.length > 0 && <FreshCodes codes={fresh} />}
          <div className="row gap">
            <h4 className="grow">Codes for this chat</h4>
            <button
              className="btn ghost small"
              onClick={() => {
                closeModal();
                selectServer(chat);
              }}
            >
              Open chat
            </button>
          </div>
          {codes === null ? (
            <Spinner />
          ) : codes.length === 0 ? (
            <p className="muted small">No codes yet.</p>
          ) : (
            <div className="code-table">
              {codes.map((c) => (
                <div key={c.code} className="code-row">
                  <code>{c.code}</code>
                  <span className="muted">for {c.allowedUids.map((u) => users[u]?.username ?? '?').join(', ')}</span>
                  <span className={c.expiresAt && c.expiresAt <= Date.now() ? 'muted' : 'ok'}>
                    {c.expiresAt ? (c.expiresAt <= Date.now() ? 'Expired' : `until ${formatShortDate(c.expiresAt)}`) : 'No expiry'}
                  </span>
                  <button
                    className="icon-btn"
                    aria-label={`Delete code ${c.code}`}
                    data-tip="Delete code"
                    onClick={async () => {
                      await run(() => dev.revokeChatCode(c.code), 'Code deleted');
                      void load(chat);
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
