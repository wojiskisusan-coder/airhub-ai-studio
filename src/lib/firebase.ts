import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  Firestore,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const app = initializeApp(firebaseConfig);

function createFirestoreInstance(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
        experimentalAutoDetectLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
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

export function formatAppError(err: unknown, fallback = 'Unable to complete action.'): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!raw) return fallback;
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
      if (parsed.error) {
        if (parsed.error.toLowerCase().includes('permission')) {
          return 'Permission denied while syncing encrypted data. Please refresh and verify your sign-in.';
        }
        return parsed.error;
      }
    } catch {
      // not JSON
    }
  }
  return raw;
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export const BLUEPRINT_LIMITS = {
  UID_MAX: 128,
  UID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  DISPLAY_NAME_MAX: 60,
  HANDLE_MIN: 2,
  HANDLE_MAX: 32,
  HANDLE_PATTERN: /^@[a-zA-Z0-9_]+$/,
  ROLE_MAX: 60,
  COMPANY_MAX: 60,
  INDUSTRY_MAX: 60,
  SKILL_MAX: 32,
  SKILLS_MAX_COUNT: 12,
  WEBSITE_MAX: 180,
  LOCATION_MAX: 60,
  BIO_MAX: 200,
  GROUP_NAME_MAX: 64,
  GROUP_DESC_MAX: 300,
  GROUP_CATEGORY_MAX: 40,
  AVATAR_URL_MAX: 150000,
  ACCENT_COLOR_PATTERN: /^#[0-9A-Fa-f]{6}$/,
  EMAIL_MAX: 120,
  LAST_PREVIEW_MAX: 120,
  CIPHERTEXT_MAX: 20000,
  IV_MAX: 64,
  ATTACHMENT_ID_MAX: 64,
  ATTACHMENT_NAME_MAX: 180,
  ATTACHMENT_MIME_MAX: 100,
  ATTACHMENT_MAX_BYTES: 104857600,
  ATTACHMENT_URL_MAX: 300,
  TOKEN_PATTERN: /^[a-zA-Z0-9_]+$/,
  TOKEN_MAX: 64,
  FCM_TOKEN_MAX: 512,
  WEBPUSH_ENDPOINT_MAX: 1000,
  PLATFORM_MAX: 64,
  PHONE_MIN: 7,
  PHONE_MAX: 32,
  PHONE_PATTERN: /^\+[1-9]\d{6,14}$/,
} as const;

export function makeConversationId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('__');
}

export function normalizeHandle(raw: string, fallbackName: string): string {
  const cleaned = raw
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9_]/g, '')
    .slice(0, BLUEPRINT_LIMITS.HANDLE_MAX - 1);
  if (cleaned.length >= 1) return `@${cleaned}`;
  const fromName = fallbackName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 20);
  return `@${fromName || 'user'}`;
}
