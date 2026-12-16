# Publish Pulse on GitHub so your friends can use it

When you're done, the app lives at `https://<your-github-username>.github.io/<repo-name>/`. Anyone you send that link to signs in with their Google account. They can then add you by username, join your servers, chat, DM and call.

There's no server to run. **Firebase** (free, from Google) stores everything and handles sign-in. **GitHub Pages** hosts the website.

The whole setup takes about 15 minutes, once.

---

## 1. Create a Firebase project

1. Go to **https://console.firebase.google.com** and sign in with your Google account.
2. Click **Create a project**. Name it (e.g. `pulse`), turn Google Analytics **off**, and click **Create project**.
3. You're now on the free **Spark** plan. No credit card needed.

## 2. Register the web app and copy its config

1. On the project's home page, click the **Web** icon (`</>`) under "Get started by adding Firebase to your app".
2. Give it a nickname (e.g. `Pulse web`). Leave "Firebase Hosting" **unticked**, then click **Register app**.
3. You'll see a block of code with `const firebaseConfig = { apiKey: "...", ... }`. Keep this page open; you'll need these values in step 6.

## 3. Turn on Google and email sign-in

1. In the left menu: **Build → Authentication → Get started**.
2. In the **Sign-in method** tab, click **Google**, flip **Enable** on, pick your email as the support email, and click **Save**.
3. Click **Add new provider → Email/Password**, flip the first switch (**Email/Password**) on, and click **Save**. This lets people sign up with an email and password instead of Google.
3. Open the **Settings** tab, then **Authorized domains**, then **Add domain**, and add `<your-github-username>.github.io` (no `https://`, no repo name).
   - `localhost` is already there, so you can test on your own computer.

## 4. Create the Firestore database (messages, servers, profiles)

1. **Build → Firestore Database → Create database**.
2. Pick a location near you and choose **Start in production mode**. Click **Create**.
3. Open the **Rules** tab, delete what's there, paste the whole contents of [`firebase/firestore.rules`](firebase/firestore.rules), and click **Publish**.

## 5. Create the Realtime Database (online status, calls, typing)

1. **Build → Realtime Database → Create Database**.
2. Pick a location and choose **Start in locked mode**. Click **Enable**.
3. Copy the database URL shown at the top. It looks like `https://pulse-xxxx-default-rtdb.firebaseio.com` or `https://pulse-xxxx-default-rtdb.europe-west1.firebasedatabase.app`.
4. Open the **Rules** tab, replace everything with the contents of [`firebase/database.rules.json`](firebase/database.rules.json), and click **Publish**.

> ⚠️ Don't skip publishing the rules in steps 4 and 5. If you published them before, publish them again whenever `firebase/firestore.rules` or `firebase/database.rules.json` changes (the code and private-chat rules were added later). They're what stop people from reading other people's DMs or giving themselves premium. With the rules in place, the app has been checked against 26 cheating attempts (impersonating someone, joining servers without an invite, reading private DMs, etc.), and all of them are blocked.

## 6. Put the config in the project

1. In the project folder, copy `.env.production.example` to a new file named **`.env.production`**.
2. Fill it in from the `firebaseConfig` in step 2, plus the database URL from step 5:

   ```
   VITE_FIREBASE_API_KEY=AIza...
   VITE_FIREBASE_AUTH_DOMAIN=pulse-xxxx.firebaseapp.com
   VITE_FIREBASE_PROJECT_ID=pulse-xxxx
   VITE_FIREBASE_STORAGE_BUCKET=pulse-xxxx.firebasestorage.app
   VITE_FIREBASE_MESSAGING_SENDER_ID=1234567890
   VITE_FIREBASE_APP_ID=1:1234567890:web:abc123
   VITE_FIREBASE_DATABASE_URL=https://pulse-xxxx-default-rtdb.firebaseio.com
   ```

   These values are **safe to commit**. Firebase web config is public by design, and your data is protected by the rules from steps 4 and 5.

3. Try it on your computer first:

   ```bash
   npm run build
   ```

   ```bash
   npm run preview
   ```

   Open the address it prints and click **Continue with Google**.

## 7. Put it on GitHub Pages

1. Create a new repository on GitHub (e.g. `pulse`). It can be public or private, but Pages on a private repo needs a paid GitHub plan.
2. Push the project. In the project folder:

   ```bash
   git init
   ```

   ```bash
   git add -A && git commit -m "Pulse"
   ```

   ```bash
   git branch -M main && git remote add origin https://github.com/<your-github-username>/pulse.git && git push -u origin main
   ```

3. On GitHub, open the repo's **Settings → Pages**. Under "Build and deployment", set **Source** to **GitHub Actions**.
4. Open the **Actions** tab. The "Deploy to GitHub Pages" workflow runs on every push and takes about a minute. When it's green, your site is live at `https://<your-github-username>.github.io/pulse/`.

## 8. Invite your friends

- Send them the link. They click **Continue with Google** and pick a username.
- Add each other by username under **Friends → Add Friend**.
- Create a server (the **+** on the left), then use **Invite People**. The invite link looks like `https://you.github.io/pulse/?invite=k7q2mx9a`.

---

## 9. Become the developer (codes and private chats)

The developer panel makes Surge codes and private-chat join codes. Only accounts you mark here can open it.

1. Sign in to your published site, then open **Settings → My Account**. Under **Your user ID**, click **Copy**.
2. In the Firebase console, go to **Firestore Database → Data → Start collection**. Name it `admins`.
3. For **Document ID**, paste your user ID. Add one field: name `role`, type string, value `developer`. Click **Save**.
4. Back on the site, a **Developer → Codes & private chats** section appears in Settings. There's no extra password: Firebase's `admins` list decides who the developer is.

**The secret code.** On the developer account, sending the secret code to CARL BOT opens the developer panel. The code is kept in Firebase, not in the website's code (which anyone can read):

- Firestore → `config` collection → document `dev` → field `secretCode` (string, digits only, no spaces).
- To change it, edit that field. Nobody can read it from the app; Firebase's rules compare what's typed against it.
- On any other account, the code does nothing: it's just sent to Carl like any message.

**Verified check.** To give someone the blue check, open their document in Firestore → `users`, and add `verified` to their `badges` list. People can't give it to themselves.

**Surge codes:** pick the plan, an expiry date, how many, and 9 or 10 characters. You can also limit a code to certain usernames. Send someone a code; they enter it in **Settings → Surge → Have a code?**. Each code works once. The security rules reject codes that are expired, cancelled, already used, or meant for someone else.

**Private chats:** create one, then generate join codes for specific usernames with an expiry date. Those people enter the code under **+ → Join a Server**. A code only works for the usernames it lists, and only until it expires.

## 10. Turn on CARL BOT and PULSE (Gemini)

Both bots use Google's Gemini through **Firebase AI Logic**. PULSE also *does* things: Gemini proposes each step, the app shows an Approve / Deny card, and the step runs in your browser as you, so the security rules still limit it to what you could do yourself.

Carl answers with Google's Gemini through **Firebase AI Logic**. Google keeps the Gemini API key on its servers inside your Firebase project; it's never in the website's code.

1. Firebase console → **AI Logic → Get started**.
2. Under **Gemini Developer API** (no cost), click **Get started with this API**, then **Enable API**. This also agrees to the Gemini API terms.
3. Finish the setup. Setup turns on **App Check** for AI Logic, which blocks Carl until the site supports App Check. For now, App Check → APIs → Firebase AI Logic is set to "Unenforced". **Google enforces it for everyone on January 21, 2027**, so App Check (with reCAPTCHA) needs setting up before then.

Carl uses `gemini-flash-lite-latest` (Google's current fast model) and falls back to `gemini-flash-latest` when it's slow or busy. If Carl says his brain isn't switched on, this step isn't done yet. If he says a model isn't available, set `VITE_CARL_MODEL` in `.env.production` to a current Gemini model name and push.

## Good to know

**Free plan limits.** These are plenty for a group of friends:
- About 50,000 message/profile reads and 20,000 writes per day.
- Up to 100 people online at the same time.
- Usage is shown under **Usage and billing** in the Firebase console.

**Uploads.** Images are shrunk automatically and stored in the database. Other files (PDFs, zips) are limited to 500 KB. For bigger files, upgrade the project to the pay-as-you-go **Blaze** plan, then:
1. Enable **Build → Storage**.
2. Publish [`firebase/storage.rules`](firebase/storage.rules).
3. Add `VITE_FIREBASE_STORAGE=true` to `.env.production`.

**Calls on strict networks.** Calls connect directly between browsers. That works on most home Wi-Fi, but some school, work and mobile networks block it. To fix that, sign up with a TURN provider and put its details in `VITE_ICE_SERVERS` in `.env.production` (there's an example line in the file).

**Surge (premium).** The main way is the codes from step 9. A static site can't safely take card payments by itself, so for real payments there are two options:
- **Give it out by hand.** Firebase console → Firestore → `users` → pick the person → set `premium` to `"full"` (or `"basic"`) and `premiumSince` to a number like `1765700000000`. Their perks appear instantly. Only you can do this, because the app's own rules block it.
- **Take payments with Stripe Payment Links.**
  1. Create a recurring product in Stripe and make a Payment Link for it.
  2. Put the link in `VITE_STRIPE_LINK_FULL` (and/or `VITE_STRIPE_LINK_BASIC`).
  3. Each payment shows the buyer's user id as the "client reference ID" in Stripe. Grant their tier as above.
  4. To make this automatic, install Firebase's "Run Payments with Stripe" extension (needs Blaze).

**Updating the rules later.** Paste the files into the console again. Or use the CLI:

```bash
npx -y firebase-tools@latest login
```

```bash
npx -y firebase-tools@latest use --add
```

```bash
npm run deploy:rules
```

## Testing locally without touching your real project

The Firebase emulators give you a throwaway copy of Firebase on your own computer, with fake test accounts. They need Java 21 or newer installed.

```bash
npm run emulators
```

Then, in a second terminal:

```bash
npm run dev:emulators
```

Open http://localhost:5174. Every tab can sign in as a different test person.
