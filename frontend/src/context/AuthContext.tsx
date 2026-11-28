import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import type { UserAuth, SyncConflictInfo, SyncResolutionChoice } from '../services/api';
import {
  getStoredUser,
  saveAuthSession,
  clearAuthSession,
  checkAuthMe,
  loginApi,
  registerApi,
  syncUserProgressOnAuthWithConflict,
  resolveSyncConflict,
  sendWelcomeEmailApi,
  setSyncConflictPending
} from '../services/api';
import {
  isFirebaseConfigured,
  signInWithGoogle,
  signInWithEmail,
  signUpWithEmail,
  signOutFirebase,
  onFirebaseAuthStateChanged
} from '../services/firebase';

export const AUTH_ACTIVATED_EVENT = 'utn-auth-activated';

interface AuthContextType {
  user: UserAuth | null;
  isFirebase: boolean;
  isAuthModalOpen: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  completeAuth: (authUser: UserAuth, options?: { localOnly?: boolean }) => void;
  logout: () => void;
  syncConflict: SyncConflictInfo | null;
  handleResolveSyncConflict: (choice: SyncResolutionChoice) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode; onUserChanged?: (localOnly?: boolean) => void }> = ({
  children,
  onUserChanged
}) => {
  const [user, setUser] = useState<UserAuth | null>(() => getStoredUser());
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [syncConflict, setSyncConflict] = useState<SyncConflictInfo | null>(null);
  const [firebaseAuthActivated, setFirebaseAuthActivated] = useState(() => Boolean(getStoredUser()));

  const activateFirebaseAuth = useCallback(() => {
    setFirebaseAuthActivated(prev => {
      if (!prev && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(AUTH_ACTIVATED_EVENT));
      }
      return true;
    });
  }, []);

  // Escuchar sesión en Firebase (solo si hay sesión previa o el usuario inició flujo Auth) o verificar backend tradicional
  useEffect(() => {
    if (isFirebaseConfigured) {
      if (!firebaseAuthActivated) return;

      const unsubscribe = onFirebaseAuthStateChanged((fbUser) => {
        if (fbUser) {
          const authUser: UserAuth = {
            id: fbUser.uid,
            email: fbUser.email || 'usuario@firebase'
          };
          saveAuthSession('', authUser, 'firebase');
          setUser(authUser);
        } else {
          // Si Firebase confirma que el usuario cerró sesión, limpiar cualquier sesión zombi local
          const stored = getStoredUser();
          if (stored) {
            clearAuthSession();
          }
          setUser(null);
        }
      });
      return () => unsubscribe();
    } else {
      checkAuthMe()
        .then(currentUser => {
          setUser(currentUser);
        })
        .catch(() => {
          setUser(null);
        });
    }
  }, [firebaseAuthActivated]);

  const openAuthModal = useCallback(() => {
    if (isFirebaseConfigured) {
      activateFirebaseAuth();
    }
    setIsAuthModalOpen(true);
  }, [activateFirebaseAuth]);

  const closeAuthModal = useCallback(() => setIsAuthModalOpen(false), []);

  const completeAuth = useCallback((authUser: UserAuth, options?: { localOnly?: boolean }) => {
    setUser(authUser);
    setIsAuthModalOpen(false);

    // Enviar correo de bienvenida en el primer inicio de sesión o registro (si hay backend de correos activo)
    if (authUser.email && authUser.email.includes('@')) {
      const welcomeKey = `utn_welcome_sent_${authUser.id}`;
      if (!localStorage.getItem(welcomeKey)) {
        sendWelcomeEmailApi(authUser.email).then(success => {
          if (success) {
            localStorage.setItem(welcomeKey, 'true');
          }
        }).catch(() => {});
      }
    }

    if (onUserChanged) onUserChanged(options?.localOnly);
  }, [onUserChanged]);

  const handleResolveSyncConflict = useCallback(async (choice: SyncResolutionChoice) => {
    if (!syncConflict) return;
    await resolveSyncConflict(syncConflict, choice);
    setSyncConflictPending(false);
    setSyncConflict(null);
    if (onUserChanged) onUserChanged(true);
  }, [syncConflict, onUserChanged]);

  const loginWithGoogle = useCallback(async () => {
    activateFirebaseAuth();
    const fbUser = await signInWithGoogle();
    const authUser: UserAuth = {
      id: fbUser.uid,
      email: fbUser.email || 'usuario@google'
    };
    saveAuthSession('', authUser, 'firebase');
    const outcome = await syncUserProgressOnAuthWithConflict(fbUser.uid);
    if (outcome.conflict) {
      setSyncConflictPending(true);
      setSyncConflict(outcome.conflict);
    }
    completeAuth(authUser, { localOnly: true });
  }, [activateFirebaseAuth, completeAuth]);

  const login = useCallback(async (email: string, password: string) => {
    if (isFirebaseConfigured) {
      activateFirebaseAuth();
      const fbUser = await signInWithEmail(email, password);
      const authUser: UserAuth = {
        id: fbUser.uid,
        email: fbUser.email || email
      };
      saveAuthSession('', authUser, 'firebase');
      const outcome = await syncUserProgressOnAuthWithConflict(fbUser.uid);
      if (outcome.conflict) {
        setSyncConflictPending(true);
        setSyncConflict(outcome.conflict);
      }
      completeAuth(authUser, { localOnly: true });
    } else {
      const res = await loginApi(email, password);
      if (res.user?.id) {
        const outcome = await syncUserProgressOnAuthWithConflict(res.user.id);
        if (outcome.conflict) {
          setSyncConflictPending(true);
          setSyncConflict(outcome.conflict);
        }
      }
      completeAuth(res.user, { localOnly: true });
    }
  }, [activateFirebaseAuth, completeAuth]);

  const register = useCallback(async (email: string, password: string) => {
    if (isFirebaseConfigured) {
      activateFirebaseAuth();
      const fbUser = await signUpWithEmail(email, password);
      const authUser: UserAuth = {
        id: fbUser.uid,
        email: fbUser.email || email
      };
      saveAuthSession('', authUser, 'firebase');
      const outcome = await syncUserProgressOnAuthWithConflict(fbUser.uid);
      if (outcome.conflict) {
        setSyncConflictPending(true);
        setSyncConflict(outcome.conflict);
      }
      completeAuth(authUser, { localOnly: true });
    } else {
      const res = await registerApi(email, password);
      if (res.user?.id) {
        const outcome = await syncUserProgressOnAuthWithConflict(res.user.id);
        if (outcome.conflict) {
          setSyncConflictPending(true);
          setSyncConflict(outcome.conflict);
        }
      }
      completeAuth(res.user, { localOnly: true });
    }
  }, [activateFirebaseAuth, completeAuth]);

  const logout = useCallback(() => {
    if (isFirebaseConfigured) {
      signOutFirebase().catch(() => {});
    }
    setSyncConflictPending(false);
    clearAuthSession();
    setSyncConflict(null);
    setUser(null);
    if (onUserChanged) onUserChanged(true);
  }, [onUserChanged]);

  const value = useMemo<AuthContextType>(() => ({
    user,
    isFirebase: isFirebaseConfigured,
    isAuthModalOpen,
    openAuthModal,
    closeAuthModal,
    login,
    register,
    loginWithGoogle,
    completeAuth,
    logout,
    syncConflict,
    handleResolveSyncConflict
  }), [
    user,
    isAuthModalOpen,
    openAuthModal,
    closeAuthModal,
    login,
    register,
    loginWithGoogle,
    completeAuth,
    logout,
    syncConflict,
    handleResolveSyncConflict
  ]);

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

export const useOptionalAuth = (): AuthContextType | null => {
  return useContext(AuthContext) ?? null;
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth debe usarse dentro de un AuthProvider');
  }
  return context;
};
