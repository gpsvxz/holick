import { initializeApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfigJson from '@/firebase-applet-config.json';

function isValidFirebaseConfig(candidate: unknown): candidate is typeof firebaseConfigJson {
  if (!candidate || typeof candidate !== 'object') return false;
  const c = candidate as Record<string, unknown>;
  return (
    typeof c.projectId === 'string' &&
    c.projectId.trim().length > 0 &&
    typeof c.apiKey === 'string' &&
    c.apiKey.trim().length > 0 &&
    typeof c.appId === 'string' &&
    c.appId.trim().length > 0
  );
}

let firebaseConfig = firebaseConfigJson;
try {
  const customEnv = (import.meta as { env?: { VITE_FIREBASE_CONFIG?: string } }).env
    ?.VITE_FIREBASE_CONFIG;
  if (customEnv) {
    const parsed = JSON.parse(customEnv);
    if (isValidFirebaseConfig(parsed)) {
      firebaseConfig = parsed;
    } else {
      console.warn('VITE_FIREBASE_CONFIG is missing required fields; using default config.');
    }
  } else if (typeof window !== 'undefined') {
    const localCustom = window.localStorage.getItem('holick_custom_firebase_config');
    if (localCustom) {
      const parsed = JSON.parse(localCustom);
      if (isValidFirebaseConfig(parsed)) {
        firebaseConfig = parsed;
      } else {
        window.localStorage.removeItem('holick_custom_firebase_config');
        console.warn('Cleared invalid custom Firebase config; using default config.');
      }
    }
  }
} catch (e) {
  console.warn('Failed to parse custom firebase config, using default', e);
}

export const ADMIN_BOOTSTRAP_EMAIL = 'goldy.emasy@gmail.com';
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_OAUTH_CLIENT_ID =
  (firebaseConfig as { oAuthClientId?: string }).oAuthClientId?.trim() || '';
const databaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId?.trim() || '(default)';
export const FIREBASE_DATABASE_ID = databaseId;

const app = initializeApp(firebaseConfig);

function createFirestoreInstance(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        // Force HTTP long-polling so WebChannel streaming cannot stall for 10s
        // behind proxied networks, preview iframes, or Capacitor WebViews.
        experimentalForceLongPolling: true,
        experimentalLongPollingOptions: { timeoutSeconds: 20 },
        ignoreUndefinedProperties: true,
      },
      databaseId
    );
  } catch {
    return getFirestore(app, databaseId);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function toSafeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length > 0 ? cleaned : `doc_${Date.now()}`;
}

async function testConnection() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    // Non-blocking connection check; permission-denied proves server reachability.
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore is operating offline or awaiting initial connection.');
    }
  }
}

testConnection().catch(() => {});
