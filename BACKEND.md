# Mill Sales: backend

**One Netlify site:** **https://millsales.netlify.app** (Himanshu1281's Netlify) serves the app and its API (`/api/*`, the function in `app/netlify/functions`). Since 19 Dec 2026 both are built from this repo on every push.

**What goes live how:**
- Any change (`app/src`, `app/netlify/functions`, `app/shared`) goes live by itself: push to GitHub and millsales builds the app and the API together.
- A push that changes nothing under `app/` is skipped by Netlify ("Canceled"); after changing only environment variables, use Deploys → Trigger deploy.
- **millsales.netlify.app is the only link of the software.** The old prototype site (mill-software-sagar) was deleted on 19 Dec 2026; don't deploy the app anywhere else.
- mill-sales-erp.netlify.app (twistmytale-max team) was the API before; it is no longer used by the app (its team ran out of Netlify credits).

| Site | Settings (environment variables) |
|---|---|
| millsales | Browser: `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID` (no `VITE_API_URL`: the API is on the same site). Server: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (entered by the owner; the API accepts the key pasted on one line) |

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

## E-invoice and e-way bill (IRN, QR code)

Tax Invoices are registered on the government portal through a GST Suvidha Provider: `POST /api/einvoice`, using ClearTax's
government-format API (`/einv/v1/govt/api/Invoice/`). Two environment variables on the Netlify site turn it on:

- `EINVOICE_URL`: the provider's address (its sandbox first, then live)
- `EINVOICE_TOKEN`: the provider's auth token. A secret: never with a `VITE_` prefix

Until both are set, the IRN, QR text and e-way bill number are typed on the bill (IRN / e-way details).
The rules and the invoice format are in `app/shared/einvoice.ts`.

## Tally: bills for the connector

The download button on the Tally settings page gives `app/public/downloads/ZrythTallyConnector.exe`. After a new connector build, copy
`dist/ZrythTallyConnector-Local.exe` over it and push. Anyone with the link can download it; using it needs a Mill Sales login.

The Tally connector (a Windows app on the client's PC, repository `zryth-solutions/mill-software-connector`) starts every call:
it signs in like any user and sends the Firebase ID token as `Authorization: Bearer …`. The rules and the format are in `app/shared/tally.ts`.

| Call | What it does | Needs |
|---|---|---|
| `GET /api/tally/bills?from=2027-01-01&company=<name in Tally>` | The bills from that date that are not in Tally yet, oldest first, 100 at a time (`max=` up to 450) | Bills: view |
| `POST /api/tally/result` | What became of each: `{ "results": [{ "id": "…", "status": "entered" }] }` | Bills: create or edit |
| `GET /api/tally/syncs` | When each company was last synced, by whom and what it did, by company id | Admin |
| `GET /api/tally/names` | Each company's names in Tally, by company id (for the Tally settings page) | Admin |
| `POST /api/tally/names` | Save one company's: `{ company, names }`; `names: null` removes them | Admin |

- `from` is required, so old bills already typed into Tally by hand are not sent again. Choose the day the connector starts.
- `company` may be left out when only one company is set up.
- The answer is `{ company, sales, problems, more }`. `company` and `sales` are in the connector's own file format, so they can go straight
  to its `prepare()`. `problems` lists the bills that can't be sent, and why. `more` means: enter these, report them, ask again.
- Send back each `id` exactly as it came. `status` is `entered`; `failed` (add `error`; the bill is sent again next time); or `removed`
  (its entry was deleted in Tally).
- A sale the connector skips as already pushed is in Tally: report it as `entered` too.
- A deleted bill's number is used again. If the old one is in Tally, the new one is a problem until the old is deleted there and reported `removed`.
- Deleting a bill here does not delete it in Tally, and nothing warns about it unless its number is used again.
- What is in Tally is kept in Firestore, `tallyBills`, one document per bill. The last sync of each company is in `tallySyncs`, one document
  per company; only the last one is kept.

The names used in Tally are filled in by the admin on the **Tally settings** page (menu: Admin). They are kept in the Firestore document
`meta/tally`, one field per company (its id in `companies`). Every name must be exactly as in Tally; the page can't check that, the
connector does. Until they are filled in, the bills API answers that they are not set.

```json
{ "<company id>": {
  "company": "Company name in Tally", "tax": "GST Sales", "supply": "Sales",
  "ledgers": { "sales": "Flour Sales", "salesSupply": "Exempt Sales", "cgst": "CGST", "sgst": "SGST", "igst": "IGST",
    "tcs": "TCS", "other": "Other Charges", "round": "Round Off" },
  "units": { "Kt.": "Bag", "Qtl": "Qtl" } } }
```

Party names and the item names on the bill must also exist in Tally with the same spelling. `salesSupply` is optional (else `sales`).
A fixed-amount service has no unit, so its bill is listed as a problem and entered by hand.

## Permissions

What each role can create, edit, delete and view is set by the admin on the Users page and kept in Firestore, `meta/roles`.
The defaults and the module list are in `app/shared/roles.ts`; the API checks every save against them.
Users with the old role `sales` count as Sales 1.
