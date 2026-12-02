import { readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const dotenv = process.env.FIREBASE_ENV?.trim()
  || readFileSync(new URL('../.env', import.meta.url), 'utf8');
const env = parseEnv(dotenv);
const variables = {
  apiKey: 'FIREBASE_API_KEY',
  authDomain: 'FIREBASE_AUTH_DOMAIN',
  projectId: 'FIREBASE_PROJECT_ID',
  storageBucket: 'FIREBASE_STORAGE_BUCKET',
  messagingSenderId: 'FIREBASE_MESSAGING_SENDER_ID',
  appId: 'FIREBASE_APP_ID',
};

const missing = Object.values(variables).filter(name => !env[name]?.trim());
if (missing.length) throw new Error('Missing Firebase configuration: ' + missing.join(', '));

const config = Object.fromEntries(Object.entries(variables).map(([key, name]) => [key, env[name]]));
writeFileSync(new URL('../dist/firebase-config.mjs', import.meta.url),
  'export const firebaseConfig = ' + JSON.stringify(config, null, 2) + ';\n');
