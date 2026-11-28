import type {
  Auth,
  GoogleAuthProvider,
  User
} from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import type { Analytics } from 'firebase/analytics';
import type { ProgresoUsuario } from '../types/plan';

// Configuración leída de variables de entorno Vite
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'tracker-isi-utn-6f213.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'tracker-isi-utn-6f213',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'tracker-isi-utn-6f213.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '155271149492',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:155271149492:web:7a547c34e36dc81e7824e1',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-N85G9T5JNH'
};

// Verifica si las credenciales mínimas de Firebase están presentes
export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
  firebaseConfig.apiKey !== 'AIzaSy_REPLACE_WITH_YOUR_KEY' &&
  firebaseConfig.projectId
);

let auth: Auth | null = null;
let db: Firestore | null = null;
const analytics: Analytics | null = null;
let googleProvider: GoogleAuthProvider | null = null;

export { auth, db, analytics, googleProvider };

interface LoadedFirebaseModules {
  authMod: typeof import('firebase/auth');
  firestoreMod: typeof import('firebase/firestore');
  auth: Auth;
  db: Firestore;
  googleProvider: GoogleAuthProvider;
}

let sdkPromise: Promise<LoadedFirebaseModules | null> | null = null;

async function loadFirebaseSdk(): Promise<LoadedFirebaseModules | null> {
  if (!isFirebaseConfigured) {
    return null;
  }
  if (!sdkPromise) {
    sdkPromise = (async () => {
      try {
        const [appMod, authMod, firestoreMod] = await Promise.all([
          import('firebase/app'),
          import('firebase/auth'),
          import('firebase/firestore')
        ]);

        const appInst = appMod.getApps().length === 0
          ? appMod.initializeApp(firebaseConfig)
          : appMod.getApps()[0];

        const authInst = authMod.getAuth(appInst);
        let dbInst: Firestore;
        try {
          dbInst = firestoreMod.initializeFirestore(appInst, {
            localCache: firestoreMod.persistentLocalCache({
              tabManager: firestoreMod.persistentMultipleTabManager()
            })
          });
        } catch {
          dbInst = firestoreMod.getFirestore(appInst);
        }

        const provider = new authMod.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });

        auth = authInst;
        db = dbInst;
        googleProvider = provider;

        return {
          authMod,
          firestoreMod,
          auth: authInst,
          db: dbInst,
          googleProvider: provider
        };
      } catch (err) {
        console.warn('⚠️ Error al inicializar Firebase SDK:', err);
        sdkPromise = null;
        return null;
      }
    })();
  }
  return sdkPromise;
}

export function getCurrentFirebaseUid(): string | null {
  return auth?.currentUser?.uid ?? null;
}

/**
 * Autenticación con Google (Popup)
 */
export async function signInWithGoogle(): Promise<User> {
  const sdk = await loadFirebaseSdk();
  if (!sdk) {
    throw new Error('Firebase Auth no está configurado. Configura las variables VITE_FIREBASE_* en .env');
  }
  const result = await sdk.authMod.signInWithPopup(sdk.auth, sdk.googleProvider);
  return result.user;
}

/**
 * Autenticación con Email y Contraseña
 */
export async function signInWithEmail(email: string, pass: string): Promise<User> {
  const sdk = await loadFirebaseSdk();
  if (!sdk) {
    throw new Error('Firebase Auth no está configurado.');
  }
  const result = await sdk.authMod.signInWithEmailAndPassword(sdk.auth, email, pass);
  return result.user;
}

/**
 * Registro con Email y Contraseña
 */
export async function signUpWithEmail(email: string, pass: string): Promise<User> {
  const sdk = await loadFirebaseSdk();
  if (!sdk) {
    throw new Error('Firebase Auth no está configurado.');
  }
  const result = await sdk.authMod.createUserWithEmailAndPassword(sdk.auth, email, pass);
  return result.user;
}

/**
 * Cierre de sesión en Firebase
 */
export async function signOutFirebase(): Promise<void> {
  const sdk = await loadFirebaseSdk();
  if (sdk) {
    await sdk.authMod.signOut(sdk.auth);
  }
}

type AuthListener = (user: User | null) => void;
const authListeners = new Set<AuthListener>();
let firebaseAuthUnsubscribe: (() => void) | null = null;
let authResolvedOnce = false;
let lastAuthUser: User | null = null;

function ensureAuthHubSubscribed(): void {
  if (firebaseAuthUnsubscribe || !isFirebaseConfigured) return;
  void loadFirebaseSdk().then((sdk) => {
    if (!sdk || authListeners.size === 0 || firebaseAuthUnsubscribe) return;
    firebaseAuthUnsubscribe = sdk.authMod.onAuthStateChanged(sdk.auth, (fbUser) => {
      authResolvedOnce = true;
      lastAuthUser = fbUser;
      authListeners.forEach((listener) => listener(fbUser));
    });
  });
}

/**
 * Escucha cambios en el estado de autenticación compartiendo una única suscripción real de Firebase Auth
 */
export function onFirebaseAuthStateChanged(callback: (user: User | null) => void): () => void {
  if (!isFirebaseConfigured) {
    callback(null);
    return () => {};
  }

  authListeners.add(callback);
  if (authResolvedOnce) {
    callback(lastAuthUser);
  }
  ensureAuthHubSubscribed();

  return () => {
    authListeners.delete(callback);
    if (authListeners.size === 0 && firebaseAuthUnsubscribe) {
      firebaseAuthUnsubscribe();
      firebaseAuthUnsubscribe = null;
      authResolvedOnce = false;
      lastAuthUser = null;
    }
  };
}

/**
 * Elimina recursivamente campos con valor `undefined` para evitar que Firestore rechace la escritura
 */
function sanitizeForFirestore<T>(data: T): T {
  if (data === null || typeof data !== 'object') {
    return data;
  }
  if (Array.isArray(data)) {
    return data.map(sanitizeForFirestore) as unknown as T;
  }
  const cleaned: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(data)) {
    if (val !== undefined) {
      cleaned[key] = sanitizeForFirestore(val);
    }
  }
  return cleaned as T;
}

/**
 * Guarda o actualiza el progreso del alumno en Firestore
 */
export async function saveProgressToFirestore(userId: string, progress: ProgresoUsuario): Promise<void> {
  const sdk = await loadFirebaseSdk();
  if (!sdk) return;
  try {
    const userDocRef = sdk.firestoreMod.doc(sdk.db, 'users', userId);
    const sanitized = sanitizeForFirestore({
      ...progress,
      actualizadoEn: new Date().toISOString()
    });
    await sdk.firestoreMod.setDoc(userDocRef, sanitized);
  } catch (error) {
    console.error('Error al persistir progreso en Firestore:', error);
    throw error;
  }
}

/**
 * Obtiene el progreso del alumno desde Firestore
 */
export async function fetchProgressFromFirestore(userId: string): Promise<ProgresoUsuario | null> {
  const sdk = await loadFirebaseSdk();
  if (!sdk) return null;
  try {
    const userDocRef = sdk.firestoreMod.doc(sdk.db, 'users', userId);
    const docSnap = await sdk.firestoreMod.getDoc(userDocRef);
    if (docSnap.exists()) {
      return docSnap.data() as ProgresoUsuario;
    }
    return null;
  } catch (error) {
    console.error('Error al obtener progreso de Firestore:', error);
    return null;
  }
}

/**
 * Consulta directamente al servidor de Firestore (ignorando caché local) con fallback seguro a getDoc
 */
export async function fetchProgressFromFirestoreServer(userId: string): Promise<ProgresoUsuario | null> {
  const sdk = await loadFirebaseSdk();
  if (!sdk) return null;
  const userDocRef = sdk.firestoreMod.doc(sdk.db, 'users', userId);
  try {
    const docSnap = await sdk.firestoreMod.getDocFromServer(userDocRef);
    if (docSnap.exists()) {
      return docSnap.data() as ProgresoUsuario;
    }
    return null;
  } catch {
    try {
      const fallbackSnap = await sdk.firestoreMod.getDoc(userDocRef);
      if (fallbackSnap.exists()) {
        return fallbackSnap.data() as ProgresoUsuario;
      }
    } catch (err) {
      console.error('Error en fallback getDoc de Firestore:', err);
    }
    return null;
  }
}

/**
 * Espera a que todas las escrituras pendientes de Firestore se confirmen en el servidor
 */
export async function flushFirestorePendingWrites(): Promise<void> {
  const sdk = await loadFirebaseSdk();
  if (!sdk) return;
  try {
    await sdk.firestoreMod.waitForPendingWrites(sdk.db);
  } catch (err) {
    console.warn('No se pudieron confirmar escrituras pendientes en Firestore:', err);
  }
}

/**
 * Suscripción en tiempo real a los cambios del documento del usuario en Firestore.
 * Ignora ecos locales propios (hasPendingWrites) para evitar re-hidratar estado viejo durante escrituras rápidas.
 */
export function subscribeToUserProgress(
  userId: string,
  onUpdate: (progress: ProgresoUsuario, metadata: { hasPendingWrites: boolean; fromCache: boolean }) => void
): () => void {
  if (!isFirebaseConfigured) return () => {};

  let unsubscribed = false;
  let unsubscribeSnapshot: (() => void) | null = null;

  void loadFirebaseSdk().then((sdk) => {
    if (!sdk || unsubscribed) return;
    const userDocRef = sdk.firestoreMod.doc(sdk.db, 'users', userId);
    unsubscribeSnapshot = sdk.firestoreMod.onSnapshot(
      userDocRef,
      { includeMetadataChanges: true },
      (docSnap) => {
        if (docSnap.metadata.hasPendingWrites) {
          return;
        }
        if (docSnap.exists()) {
          onUpdate(docSnap.data() as ProgresoUsuario, {
            hasPendingWrites: docSnap.metadata.hasPendingWrites,
            fromCache: docSnap.metadata.fromCache
          });
        }
      },
      (error) => {
        console.warn('Error en suscripción en tiempo real de Firestore:', error);
      }
    );
  });

  return () => {
    unsubscribed = true;
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
  };
}
