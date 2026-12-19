import { ArrowRight, Check, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { backend, demoAuth } from "../../api/backend";
import { config } from "../../config";
import { googleEnabled, renderGoogleButton } from "../../lib/google";
import { validateUsername } from "../../lib/premium";
import { normalizePasskey, PASSKEY_LENGTH } from "../../lib/passkey";
import { handleError, run, signOut, startGateway } from "../../state/actions";
import { useStore } from "../../state/store";
import type { User } from "../../types";
import { SignInDownload } from "../GetApp";
import { PulseLogo } from "../ServerRail";
import { Avatar, Field, Spinner } from "../ui";

function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth">
      <div className="auth-bg" aria-hidden>
        <svg viewBox="0 0 1200 200" preserveAspectRatio="none">
          <path
            className="auth-line"
            d="M0 110 H380 L420 60 L470 170 L520 30 L560 140 L590 110 H1200"
          />
        </svg>
      </div>
      <div className="auth-card">{children}</div>
    </div>
  );
}

export function Login() {
  const googleRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const demo = demoAuth();
  const [accounts, setAccounts] = useState<User[]>(
    () => demo?.listDemoAccounts() ?? [],
  );
  const [name, setName] = useState("");
  const [emuName, setEmuName] = useState("");
  const [emailMode, setEmailMode] = useState<"signin" | "signup" | "passkey">(
    "signin",
  );
  const [passkey, setPasskey] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const emailAuth = !!backend.signInWithEmail;
  const popup = backend.signInWithGooglePopup?.bind(backend);
  const emulatorsDown = useEmulatorsDown();
  const setupProblem =
    backend.setupProblem ??
    (emulatorsDown
      ? "The local test Firebase isn't running, so sign-in can't work yet. Start it with \"npm run emulators\" (needs Java 21+), then reload this page."
      : null);

  const signIn = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      startGateway();
    } catch (err) {
      handleError(err);
      setBusy(false);
    }
  };

  useEffect(() => {
    if (popup || !googleEnabled() || !googleRef.current) return;
    renderGoogleButton(googleRef.current, async (idToken) => {
      setBusy(true);
      try {
        await backend.signInWithGoogle(idToken);
        startGateway();
      } catch (err) {
        handleError(err);
        setBusy(false);
      }
    }).catch((e: Error) => setGoogleError(e.message));
  }, []);

  // Keep the account list fresh if another tab creates one.
  useEffect(() => {
    if (!demo) return;
    const onStorage = () => setAccounts(demo.listDemoAccounts());
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [demo]);

  const createDemo = async (e: FormEvent) => {
    e.preventDefault();
    if (!demo || !name.trim()) return;
    setBusy(true);
    try {
      await demo.createDemoAccount({ displayName: name });
      startGateway();
    } catch (err) {
      handleError(err);
      setBusy(false);
    }
  };

  return (
    <AuthShell>
      <div className="auth-logo">
        <PulseLogo size={34} />
      </div>
      <h1>Welcome to Pulse</h1>
      <p className="muted">Chat, call and hang out with your people.</p>

      <div className="google-slot">
        {setupProblem ? (
          <div className="setup-note">
            <b>Almost there</b>
            <span>{setupProblem}</span>
          </div>
        ) : popup ? (
          <button
            className="btn google-btn-custom"
            disabled={busy}
            onClick={() => void signIn(popup)}
          >
            <GoogleMark /> Continue with Google
          </button>
        ) : googleEnabled() ? (
          <>
            <div ref={googleRef} className="google-btn" />
            {googleError && <p className="error-text small">{googleError}</p>}
          </>
        ) : (
          <div className="setup-note">
            <b>Google sign-in isn't configured yet</b>
            <span>
              Add <code>VITE_GOOGLE_CLIENT_ID</code> to <code>.env</code> and
              restart <code>npm run dev</code>.
            </span>
          </div>
        )}
      </div>

      {emailAuth && !setupProblem && !busy && (
        <>
          <div className="or">
            <span>or use email</span>
          </div>
          {emailMode === "passkey" ? (
            <form
              className="email-form"
              onSubmit={(e) => {
                e.preventDefault();
                void signIn(() => backend.signInWithPasskey!(passkey));
              }}
            >
              <input
                id="auth-passkey"
                className="input code-input"
                autoComplete="off"
                spellCheck={false}
                placeholder="Your passkey (20 letters and numbers)"
                maxLength={30}
                value={passkey}
                onChange={(e) => setPasskey(e.target.value.toUpperCase())}
              />
              <button
                className="btn primary full"
                disabled={normalizePasskey(passkey).length !== PASSKEY_LENGTH}
              >
                Sign in with passkey
              </button>
            </form>
          ) : (
            <form
              className="email-form"
              onSubmit={(e) => {
                e.preventDefault();
                void signIn(() =>
                  emailMode === "signin"
                    ? backend.signInWithEmail!(email, password)
                    : backend.signUpWithEmail!(email, password),
                );
              }}
            >
              <input
                id="auth-email"
                className="input"
                type="email"
                autoComplete="email"
                placeholder="Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <input
                id="auth-password"
                className="input"
                type="password"
                autoComplete={
                  emailMode === "signin" ? "current-password" : "new-password"
                }
                placeholder={
                  emailMode === "signin"
                    ? "Password"
                    : "Password (8+ characters)"
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                className="btn primary full"
                disabled={!email.trim() || !password}
              >
                {emailMode === "signin" ? "Sign in" : "Create account"}
              </button>
            </form>
          )}
          <p className="muted small">
            {emailMode === "signin" ? (
              <>
                New here?{" "}
                <button className="link" onClick={() => setEmailMode("signup")}>
                  Create an account
                </button>
                {" · "}
                <button
                  className="link"
                  onClick={() =>
                    void run(
                      () => backend.sendPasswordReset!(email),
                      "Check your email for a reset link",
                    )
                  }
                >
                  Forgot password?
                </button>
                {backend.signInWithPasskey && (
                  <>
                    {" · "}
                    <button
                      className="link"
                      onClick={() => setEmailMode("passkey")}
                    >
                      Use your passkey
                    </button>
                  </>
                )}
              </>
            ) : emailMode === "passkey" ? (
              <>
                Find your passkey in Settings → My Account.{" "}
                <button className="link" onClick={() => setEmailMode("signin")}>
                  Use your password
                </button>
              </>
            ) : (
              <>
                Have an account?{" "}
                <button className="link" onClick={() => setEmailMode("signin")}>
                  Sign in
                </button>
              </>
            )}
          </p>
        </>
      )}

      {busy && (
        <div className="auth-busy">
          <Spinner /> Signing you in…
        </div>
      )}

      {demo && !busy && (
        <>
          <div className="or">
            <span>or use a demo account</span>
          </div>
          {accounts.length > 0 && (
            <div className="account-list">
              {accounts.slice(0, 5).map((u) => (
                <button
                  key={u.id}
                  className="account-pick"
                  onClick={async () => {
                    setBusy(true);
                    await demo.continueAs(u.id);
                    startGateway();
                  }}
                >
                  <Avatar user={u} size={36} />
                  <span className="grow">
                    <b>{u.displayName}</b>
                    <small>{u.username}</small>
                  </span>
                  <ArrowRight size={18} />
                </button>
              ))}
            </div>
          )}
          <form className="demo-form" onSubmit={createDemo}>
            <input
              className="input"
              placeholder="Your name"
              value={name}
              maxLength={32}
              onChange={(e) => setName(e.target.value)}
            />
            <button className="btn primary" disabled={!name.trim()}>
              Create account
            </button>
          </form>
          <p className="muted small">
            Tip: open another tab and sign in as someone else to chat or call
            between them.
          </p>
        </>
      )}
      {config.firebaseEmulators &&
        !emulatorsDown &&
        backend.signInWithEmulator &&
        !busy && (
          <>
            <div className="or">
              <span>local emulator test accounts</span>
            </div>
            <form
              className="demo-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (emuName.trim())
                  void signIn(() =>
                    backend.signInWithEmulator!(emuName.trim()),
                  );
              }}
            >
              <input
                className="input"
                placeholder="Test user name"
                value={emuName}
                maxLength={32}
                onChange={(e) => setEmuName(e.target.value)}
              />
              <button className="btn secondary" disabled={!emuName.trim()}>
                Sign in
              </button>
            </form>
          </>
        )}
      {config.backend === "remote" && !googleEnabled() && (
        <p className="error-text small">
          Remote mode needs a Google client ID to sign in.
        </p>
      )}
      <p className="auth-foot muted small">
        {config.backend === "mock"
          ? "Demo backend · data stays in this browser"
          : config.backend === "firebase"
            ? config.firebaseEmulators
              ? "Firebase emulators (local test data)"
              : "Sign in with your Google account"
            : `Connected to ${config.apiUrl}`}
      </p>
      <SignInDownload />
      <a
        className="auth-made-by"
        href="https://asteroid.works"
        target="_blank"
        rel="noopener"
      >
        Made by Asteroid Works
      </a>
    </AuthShell>
  );
}

/** Test mode only: is the local Firebase emulator reachable? null while checking. */
function useEmulatorsDown(): boolean | null {
  const [down, setDown] = useState<boolean | null>(
    config.firebaseEmulators ? null : false,
  );
  useEffect(() => {
    if (!config.firebaseEmulators) return;
    let alive = true;
    const check = () =>
      fetch("http://127.0.0.1:9099/", { mode: "no-cors" }).then(
        () => alive && setDown(false),
        () => alive && setDown(true),
      );
    void check();
    const t = setInterval(check, 4000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  return down;
}

/** After Google sign-in, everyone also picks a password (linked to the same account). */
export function ChoosePassword() {
  const me = useStore((s) => s.me)!;
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (pw.length < 8) return setError("Use at least 8 characters.");
    if (pw !== pw2) return setError("The two passwords don't match.");
    setBusy(true);
    try {
      await backend.setPassword!(pw);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <AuthShell>
      <Avatar user={me} size={72} />
      <h1>Choose a password</h1>
      <p className="muted">
        You signed in with Google. Pick a password too, so you can also sign in
        with <b>{me.email || "your email"}</b> and this password.
      </p>
      <form className="onboarding-form" onSubmit={submit}>
        <Field
          label="Password"
          error={error ?? undefined}
          hint="At least 8 characters."
        >
          <input
            id="choose-pw"
            className="input"
            type="password"
            autoFocus
            autoComplete="new-password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
          />
        </Field>
        <Field label="Type it again">
          <input
            id="choose-pw2"
            className="input"
            type="password"
            autoComplete="new-password"
            value={pw2}
            onChange={(e) => setPw2(e.target.value)}
          />
        </Field>
        <button className="btn primary full" disabled={busy || !pw || !pw2}>
          {busy ? <Spinner size={16} /> : "Continue"}
        </button>
      </form>
      <button className="link small" onClick={() => void signOut()}>
        Sign out
      </button>
    </AuthShell>
  );
}

export function Onboarding() {
  const me = useStore((s) => s.me)!;
  const [displayName, setDisplayName] = useState(me.displayName);
  const [username, setUsername] = useState(me.username);
  const [bio, setBio] = useState("");
  const [check, setCheck] = useState<{
    state: "idle" | "checking" | "ok" | "bad";
    reason?: string;
  }>({ state: "ok" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const name = username.trim().toLowerCase();
    const local = validateUsername(name);
    if (local) {
      setCheck({ state: "bad", reason: local });
      return;
    }
    if (name === me.username) {
      setCheck({ state: "ok" });
      return;
    }
    setCheck({ state: "checking" });
    const t = setTimeout(() => {
      backend.checkUsername(name).then(
        (r) =>
          setCheck(
            r.available ? { state: "ok" } : { state: "bad", reason: r.reason },
          ),
        () => setCheck({ state: "idle" }),
      );
    }, 350);
    return () => clearTimeout(t);
  }, [username, me.username]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    await run(() =>
      backend.updateMe({
        displayName,
        username: username.trim().toLowerCase(),
        bio,
        onboarded: true,
      }),
    );
    setBusy(false);
  };

  return (
    <AuthShell>
      <Avatar user={{ ...me, displayName }} size={72} />
      <h1>Make it yours</h1>
      <p className="muted">
        Pick a username — it's how friends find and add you.
      </p>
      <form className="onboarding-form" onSubmit={submit}>
        <Field
          label="Display name"
          hint="This is how others see you. Emoji and spaces are fine."
        >
          <input
            className="input"
            value={displayName}
            maxLength={32}
            onChange={(e) => setDisplayName(e.target.value)}
          />
        </Field>
        <Field
          label="Username"
          error={check.state === "bad" ? check.reason : undefined}
          hint={
            check.state === "ok" ? (
              <span className="success-text">Username is available!</span>
            ) : (
              "Lowercase letters, numbers, _ and . only."
            )
          }
        >
          <div className="input-with-icon right">
            <input
              className="input"
              value={username}
              maxLength={32}
              onChange={(e) =>
                setUsername(e.target.value.toLowerCase().replace(/\s/g, ""))
              }
            />
            <span className="input-status">
              {check.state === "checking" ? (
                <Loader2 size={16} className="spin" />
              ) : check.state === "ok" ? (
                <Check size={16} className="ok" />
              ) : check.state === "bad" ? (
                <X size={16} className="bad" />
              ) : null}
            </span>
          </div>
        </Field>
        <Field label="About me (optional)">
          <textarea
            className="input"
            rows={3}
            maxLength={190}
            value={bio}
            placeholder="A little about you"
            onChange={(e) => setBio(e.target.value)}
          />
        </Field>
        <button
          className="btn primary full"
          disabled={busy || check.state !== "ok" || !displayName.trim()}
        >
          {busy ? <Spinner size={16} /> : "Continue"}
        </button>
      </form>
    </AuthShell>
  );
}

export function Splash({ label = "Connecting…" }: { label?: string }) {
  const error = useStore((s) => s.connectError);
  return (
    <div className="splash">
      <div className={error ? "splash-logo still" : "splash-logo"}>
        <PulseLogo size={48} />
      </div>
      {error ? (
        <div className="splash-error">
          <b>Couldn't connect</b>
          <p>{error}</p>
          <div className="row gap">
            <button className="btn primary" onClick={() => startGateway()}>
              Try again
            </button>
            <button className="btn ghost" onClick={() => void signOut()}>
              Sign out
            </button>
          </div>
        </div>
      ) : (
        <p>{label}</p>
      )}
    </div>
  );
}

/** Google's multicolour "G", per their sign-in button guidelines. */
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </svg>
  );
}
