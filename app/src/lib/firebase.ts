import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';

/*
 * Firebase Authentication only: the data itself goes through our API (/api, a Netlify Function).
 * The web config comes from VITE_FIREBASE_* (see app/.env.example). These values are public by design.
 */
const env = import.meta.env;
export const configured = !!env.VITE_FIREBASE_API_KEY;

const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY || 'missing',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID,
});
export const auth = getAuth(app);
if (env.VITE_FIREBASE_AUTH_EMULATOR) connectAuthEmulator(auth, env.VITE_FIREBASE_AUTH_EMULATOR, { disableWarnings: true });

/** the signed-in user's name, for Booked by / Created by */
export const userName = () => {
  const u = auth.currentUser;
  return u ? u.displayName || (u.email || '').split('@')[0] : '';
};
