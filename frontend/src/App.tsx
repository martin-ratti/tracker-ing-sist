import React, { useState, lazy, Suspense, useMemo, useRef, useEffect } from 'react';
import { ThemeProvider } from './context/ThemeContext';
import { UIProvider } from './context/UIContext';
import { TrackerProvider, useTracker } from './context/TrackerContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import {
  Header,
  BottomNav,
  Toast,
  ErrorBoundary,
  GridView,
  GraphSkeleton,
  ElectivasDrawer,
  SubjectModal,
  HelpModal,
  AuthModal,
  ProfileModal,
  ShareModal,
  CascadeConfirmModal,
  SyncConflictModal,
  NotFoundView
} from './components';

const NetworkGraph = lazy(() => import('./components/views/NetworkGraph').then(m => ({ default: m.NetworkGraph })));
const CalendarModal = lazy(() => import('./components/modals/CalendarModal').then(m => ({ default: m.CalendarModal })));
const PrintableReportModal = lazy(() => import('./components/modals/PrintableReportModal').then(m => ({ default: m.PrintableReportModal })));
const StatsModal = lazy(() => import('./components/modals/StatsModal').then(m => ({ default: m.StatsModal })));
const TitlesModal = lazy(() => import('./components/modals/TitlesModal').then(m => ({ default: m.TitlesModal })));

const AuthShortcutRegistrar: React.FC = () => {
  const { openAuthModal } = useAuth();
  const authShortcuts = useMemo(() => ({ a: openAuthModal }), [openAuthModal]);
  useKeyboardShortcuts(authShortcuts);
  return null;
};

const TrackerMain: React.FC = () => {
  const {
    viewMode,
    reloadProgress,
    setViewMode,
    electivasOpen,
    setElectivasOpen,
    calendarOpen,
    setCalendarOpen,
    reportOpen,
    setReportOpen,
    setProfileModalOpen,
    statsModalOpen,
    setStatsModalOpen,
    shareModalOpen,
    setShareModalOpen,
    isViewingShared,
    sharedName,
    exitSharedMode,
    importSharedProgress,
    openMobileDrawer,
  } = useTracker();
  const [titlesModalOpen, setTitlesModalOpen] = useState(false);
  const [helpModalOpen, setHelpModalOpen] = useState(false);

  const [currentPath, setCurrentPath] = useState(() => {
    if (typeof window === 'undefined') return '/';
    return window.location.pathname;
  });

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(window.location.pathname);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const isNotFound = useMemo(() => {
    return currentPath !== '/' && currentPath !== '' && currentPath !== '/index.html';
  }, [currentPath]);

  const electivasOpenRef = useRef(electivasOpen);
  useEffect(() => {
    electivasOpenRef.current = electivasOpen;
  }, [electivasOpen]);

  const shortcuts = useMemo(
    () => ({
      'g': () => setViewMode('grafo'),
      'm': () => setViewMode('malla'),
      'e': () => setElectivasOpen(!electivasOpenRef.current),
      'c': () => setCalendarOpen(true),
      't': () => setTitlesModalOpen(true),
      'r': () => setReportOpen(true),
      'p': () => setProfileModalOpen(true),
      's': () => setShareModalOpen(true),
      '?': () => setHelpModalOpen(true),
    }),
    [setViewMode, setElectivasOpen, setCalendarOpen, setReportOpen, setProfileModalOpen, setShareModalOpen]
  );

  useKeyboardShortcuts(shortcuts);

  return (
    <AuthProvider onUserChanged={reloadProgress}>
      <AuthShortcutRegistrar />
      {isNotFound ? (
        <NotFoundView 
          onNavigateHome={() => {
            if (typeof window !== 'undefined') window.history.pushState(null, '', '/');
            setCurrentPath('/');
          }}
          onNavigateMalla={() => {
            if (typeof window !== 'undefined') window.history.pushState(null, '', '/');
            setCurrentPath('/');
            setViewMode('malla');
          }}
          onNavigateGrafo={() => {
            if (typeof window !== 'undefined') window.history.pushState(null, '', '/');
            setCurrentPath('/');
            setViewMode('grafo');
          }}
          onOpenCalendar={() => {
            if (typeof window !== 'undefined') window.history.pushState(null, '', '/');
            setCurrentPath('/');
            setCalendarOpen(true);
          }}
        />
      ) : (
        <div className={`bg-(--bg-base) text-(--text-body) flex flex-col selection:bg-cyan-500/30 selection:text-cyan-200 ${
          viewMode === 'grafo' ? 'h-dvh overflow-hidden' : 'min-h-screen'
        }`}>
          {/* Enlace accesible para saltar al contenido principal (WCAG 2.4.1) */}
          <a 
            href="#main-content" 
            className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:bg-cyan-400 focus:text-slate-950 focus:font-bold focus:rounded-xl focus:shadow-2xl focus:outline-none"
          >
            Saltar al contenido principal
          </a>

          {/* Banner de Modo Compartido (Solo Lectura) */}
          {isViewingShared && (
            <div className="bg-sky-600 text-white px-4 py-2 text-xs font-mono flex flex-wrap items-center justify-between gap-2 z-40 border-b border-sky-400/50 shadow-md shrink-0">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-white animate-ping" />
                <span>
                  Estás visualizando el progreso compartido de <strong className="underline">{sharedName || 'Estudiante'}</strong> (Solo Lectura)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={importSharedProgress}
                  className="px-2.5 py-1 rounded bg-white text-sky-950 font-bold hover:bg-sky-100 transition-colors shadow-sm"
                  title="Guardar este avance en tu cuenta o navegador"
                >
                  Importar como mi progreso
                </button>
                <button
                  onClick={exitSharedMode}
                  className="px-2.5 py-1 rounded bg-sky-900/80 hover:bg-sky-900 border border-sky-400/50 text-white transition-colors"
                  title="Volver a tu progreso personal"
                >
                  Volver a mi progreso
                </button>
              </div>
            </div>
          )}

          {/* Barra superior con navegación, filtros y métricas */}
          <Header 
            onOpenTitles={() => setTitlesModalOpen(true)}
            onOpenHelp={() => setHelpModalOpen(true)}
          />

          {/* Contenido principal según vista seleccionada */}
          <main id="main-content" className={`flex-1 relative ${viewMode === 'grafo' ? 'min-h-0 overflow-hidden pb-16 sm:pb-0' : 'pb-16 sm:pb-0'}`}>
            <div key={viewMode} className="view-transition-enter h-full w-full">
              {viewMode === 'grafo' ? (
                <Suspense fallback={<GraphSkeleton />}>
                  <NetworkGraph />
                </Suspense>
              ) : (
                <GridView />
              )}
            </div>
          </main>

          {/* Panel lateral de Electivas */}
          <ElectivasDrawer />

          {/* Modal de detalles de Materia y Notas */}
          <SubjectModal />

          {/* Modal de Seguimiento de Títulos (ADUSI / Ingeniería) */}
          {titlesModalOpen && (
            <Suspense fallback={null}>
              <TitlesModal
                isOpen={titlesModalOpen}
                onClose={() => setTitlesModalOpen(false)}
              />
            </Suspense>
          )}

          {/* Modal de Ficha Curricular Imprimible / PDF */}
          {reportOpen && (
            <Suspense fallback={null}>
              <PrintableReportModal />
            </Suspense>
          )}

          {/* Modal de Perfil de Alumno */}
          <ProfileModal />

          {/* Modal de Estadísticas Avanzadas */}
          {statsModalOpen && (
            <Suspense fallback={null}>
              <StatsModal
                isOpen={statsModalOpen}
                onClose={() => setStatsModalOpen(false)}
              />
            </Suspense>
          )}

          {/* Modal de Compartir Progreso */}
          <ShareModal
            isOpen={shareModalOpen}
            onClose={() => setShareModalOpen(false)}
          />

          {/* Modal de Guía / Ayuda */}
          <HelpModal 
            isOpen={helpModalOpen} 
            onClose={() => setHelpModalOpen(false)} 
          />

          {/* Modal de Autenticación / Nube */}
          <AuthModal />

          {/* Modal de Confirmación de Reseteo en Cascada (> 3 materias afectadas) */}
          <CascadeConfirmModal />

          {/* Barra de navegación inferior móvil */}
          <BottomNav 
            onOpenMenu={() => openMobileDrawer('menu')} 
            onOpenElectivas={() => openMobileDrawer('electivas')} 
          />
        </div>
      )}

      {/* Modal de Calendario Académico Oficial y Metas (compartido entre vista principal y 404) */}
      {calendarOpen && (
        <Suspense fallback={null}>
          <CalendarModal />
        </Suspense>
      )}

      {/* Confirmación única de conflicto al vincular cuenta con datos previos */}
      <SyncConflictModal />

      {/* Notificaciones flotantes */}
      <Toast />
    </AuthProvider>
  );
};

export default function App() {
  return (
    <ThemeProvider>
      <ErrorBoundary>
        <UIProvider>
          <TrackerProvider>
            <TrackerMain />
          </TrackerProvider>
        </UIProvider>
      </ErrorBoundary>
    </ThemeProvider>
  );
}
