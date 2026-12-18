// Puts the Firebase service-account key on the Netlify site, for the API function.
//   node scripts/set-firebase-key.mjs "C:\path\to\mill-sales-c2241-firebase-adminsdk-xxxx.json"
// Run it from the repo root, signed in with the Netlify CLI (netlify login) and linked to the site (netlify link).
// The key never goes into the repo. On the free Netlify plan settings cannot be marked secret; these
// are safe anyway because only names starting with VITE_ are put into the browser build.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const file = process.argv[2];
if (!file) { console.error('Give the path of the downloaded JSON key file.'); process.exit(1); }
const k = JSON.parse(readFileSync(file, 'utf8'));
const site = JSON.parse(readFileSync('.netlify/state.json', 'utf8')).siteId;
const cli = join(process.env.APPDATA || '', 'npm/node_modules/netlify-cli/bin/run.js');
const netlify = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });

const account = JSON.parse(netlify('api', 'getSite', '--data', JSON.stringify({ site_id: site })).stdout).account_slug;
for (const [key, value] of [['FIREBASE_CLIENT_EMAIL', k.client_email], ['FIREBASE_PRIVATE_KEY', k.private_key], ['FIREBASE_PROJECT_ID', k.project_id]]) {
  netlify('api', 'deleteEnvVar', '--data', JSON.stringify({ account_id: account, site_id: site, key }));
  const r = netlify('api', 'createEnvVars', '--data', JSON.stringify({ account_id: account, site_id: site, body: [{ key, values: [{ context: 'all', value }] }] }));
  console.log(r.status === 0 ? `Set ${key}` : `Could not set ${key}: ${(r.stderr || r.stdout).slice(0, 300)}`);
}
