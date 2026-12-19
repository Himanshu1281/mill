# Mill Sales: backend

**Two Netlify sites:** the app (frontend) is **https://millsales.netlify.app** (Himanshu1281's Netlify, built from this repo on every push). The API is **https://mill-sales-erp.netlify.app** (twistmytale-max team), deployed from this computer with
`netlify deploy --prod --no-build --dir app/netlify/api-site --functions app/netlify/functions`.

**What goes live how:**
- A change in `app/src` (the screens) goes live by itself: push to GitHub and millsales builds it.
- A change in `app/netlify/functions` or `app/shared` (the API) is **not** built on push: deploy it to mill-sales-erp with the command above, signed in to Netlify as the twistmytale-max team. (A change in `app/shared` needs both.)
- **millsales.netlify.app is the only link of the software.** The old prototype site (mill-software-sagar) was deleted on 19 Dec 2026; don't deploy the app anywhere else.

| Site | Settings (environment variables) |
|---|---|
| millsales (app) | `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`, `VITE_API_URL=https://mill-sales-erp.netlify.app` |
| mill-sales-erp (API) | `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (set with `scripts/set-firebase-key.mjs`), `ALLOWED_ORIGINS=https://millsales.netlify.app,…`, `AWS_LAMBDA_JS_RUNTIME=nodejs22.x` |

```
Browser (React app, app/src)
  │  1. signs in with Firebase Authentication (email + password)
  │  2. calls /api/* with the user's ID token
  ▼
Netlify Function  app/netlify/functions/api.mts   (Netlify team: twistmytale-max)
  │  verifies the token, reads and writes with the Firebase Admin SDK
  ▼
Cloud Firestore                                    (Firebase account: twistmytale)
```

- **Users and roles.** Only people in the Firestore collection `members` get in (document id = their email in small letters). On the free Spark plan Firebase cannot turn off self sign-up, so this list is what keeps strangers out. An **admin makes users in the app** (menu **Admin → Users**): name, login ID, role and a starting password; later they can change the role, set a new password, turn a login off or delete it. A login ID like `rahul` is kept in Firebase as `rahul@login.millsales` (people type just `rahul`); an email works as a login too. Short IDs get no reset email: the admin sets a new password.
- **Roles** (`app/shared/roles.ts`): Admin (everything + Users), Manager (everything but Users), Sales (saudas, schedules, sales masters), Dispatch (schedules, dispatch, service bills), Accounts (dispatch summary, service bills, parties). The role decides which pages open; only an admin can call the user API. A `members` document holds `{ name, role, login, disabled }`; **one with no role (made before roles) counts as admin**, so the first admin is simply a member document with no fields.
- Firebase project: **mill-sales** (id `mill-sales-c2241`, twistmytale account), free Spark plan, Firestore in `asia-south1` (Mumbai). No backups (they need the paid plan).
- Each list in the app (`products`, `variants`, `parties`, `brokers`, `saudas`, `schedules`, `dispatches`, `approvals`, `svcBills`) is a Firestore collection, one document per record, keyed by its id (`S-1047`, `L-0416`, `D-101` …). Categories and the number series are in `meta/app`. Every document also gets `_by` (email) and `_at` (time) of the last save.
- Browsers cannot reach Firestore directly: `firestore.rules` denies everything, and only the API (Admin SDK) gets in.

## API

| | |
|---|---|
| `GET /api/state` | everything, to load the app (`empty: true` on a new database) |
| `POST /api/sync` | the records added, changed and removed since the last save (see `app/shared/sync.ts`) |
| `GET /api/me` | who is signed in: email, login, name, role |
| `GET /api/users` | the users (admin) |
| `POST /api/users` | make a user: `{ login, name, role, password }` (admin) |
| `POST /api/users/update` | `{ email, name?, role?, password?, disabled? }` (admin; an admin can't demote or turn off themself, and one admin must stay) |
| `POST /api/users/remove` | `{ email }` (admin) |

The app saves on its own after each change (top bar: *All changes saved / Saving… / Not saved · retrying*).
If two people save the same new number (say both book `S-1048`) at the same moment, the second gets a 409: the app reloads and asks them to do that step again. Edits to the same record are last-save-wins. The app also picks up others' changes on page change, on coming back to the tab, and every minute.

## One-time setup

### Firebase (twistmytale account)

1. Done: project **mill-sales** (`mill-sales-c2241`), Analytics and Gemini off, web app **Mill Sales** registered.
2. **Build → Authentication → Get started → Email/Password → Enable.**
   (Done.) Only the **first admin** is made here: **Users → Add user** (email + password), then **Firestore → Data → members → Add document**, document ID = that email in small letters, no fields (no role = admin). Everyone else is made in the app (Admin → Users).
3. Done: Firestore database, Standard edition, production mode, `asia-south1 (Mumbai)`.
4. Rules: in **Firestore → Rules**, paste the contents of `firestore.rules` and **Publish**
   (or with the CLI signed in to this account: `firebase login`, then `firebase deploy --only firestore:rules --project <project-id>`).
5. **Project settings → General → Your apps → Web (`</>`)** → register an app → copy `apiKey`, `authDomain`, `projectId`, `appId`.
6. **Project settings → Service accounts → Generate new private key** → a JSON file downloads. Keep it secret; never commit it.
7. After the Netlify site exists: **Authentication → Settings → Authorized domains → Add** the site's domain (e.g. `mill-sales.netlify.app`).

### Netlify (twistmytale-max team)

1. **Add new site → Import an existing project → GitHub → `Himanshu1281/mill`**, branch `main`. `netlify.toml` sets the build (base `app`, publish `dist`, functions `netlify/functions`); don't change them in the UI.
2. **Site configuration → Environment variables**, add:

| Name | Value | Scope |
|---|---|---|
| `VITE_FIREBASE_API_KEY` | `apiKey` from step 5 | Builds |
| `VITE_FIREBASE_AUTH_DOMAIN` | `authDomain` | Builds |
| `VITE_FIREBASE_PROJECT_ID` | `projectId` | Builds |
| `VITE_FIREBASE_APP_ID` | `appId` | Builds |
| `FIREBASE_PROJECT_ID` | `project_id` from the JSON | Functions |
| `FIREBASE_CLIENT_EMAIL` | `client_email` from the JSON | Functions |
| `FIREBASE_PRIVATE_KEY` | `private_key` from the JSON, pasted as is (with its `\n`) | Functions |

   Mark the three `FIREBASE_*` as secret. Never give them a `VITE_` prefix (that would put them in the browser).
3. **Deploys → Trigger deploy.** Open the site, sign in, and choose *Start with sample data* (demo) or *Start empty* (real use). That choice shows only on the very first sign-in.

## Local development

`app/.env.example` lists the variables; copy it to `app/.env.local` (git-ignored).

- Against the real project: fill in the values, then from the repo root run `npx netlify-cli dev` → http://localhost:8888 (app and `/api` together).
- Against the Firebase emulators (no real data touched): uncomment the three emulator lines, run `firebase emulators:start --only auth,firestore --project demo-mill`, then `npx netlify-cli dev`. Add a user in the emulator UI at http://localhost:4000. The emulators need **Java 21+**.

`npm run typecheck` (in `app/`) checks both the app and the API.
