import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import type { EstadoMateria, Materia, Electiva, NotaMateria, ProgresoUsuario, PerfilAlumno, MetaExamen, MetaGlobalizador } from '../types/plan';
import { MATERIAS_MAP, MATERIAS_TRONCALES, ELECTIVAS_MAP } from '../data/plan2023';
import {
  fetchProgress,
  getLocalProgress,
  getStoredUser,
  getStoredAuthProvider,
  persistProgress,
  clearProgress,
  safeSaveProgressToStorage,
  sanitizeProgress,
  getSyncStatus,
  subscribeSyncStatus,
  forceSyncNow,
  isOwnWriteEcho,
  isSyncConflictPending,
  type SyncStatus
} from '../services/api';
import { decodeProgress } from '../utils/share';
import { subscribeToUserProgress, onFirebaseAuthStateChanged, isFirebaseConfigured } from '../services/firebase';
import { AUTH_ACTIVATED_EVENT } from './AuthContext';
import {
  UIContext,
  UIProvider,
  useUI,
  type UIContextType,
  type GridFilterOption,
  type ToastAction,
  type ToastOptions,
  type ToastItem
} from './UIContext';
import {
  puedeRegularMateria as checkPuedeRegular,
  puedeAprobarMateria as checkPuedeAprobar,
  puedeRendirFinal as checkPuedeRendirFinal,
  esMateriaCursable as checkEsCursable,
  esMateriaRendible as checkEsRendible,
  puedeRegularElectiva as checkPuedeRegularElectiva,
  esElectivaCursable as checkEsElectivaCursable
} from '../utils/correlativesEngine';
import { applyCascade } from '../utils/cascadeEngine';
import {
  computeAcademicStats,
  type AcademicStats,
  type ProximaMetaInfo
} from '../utils/academicCalculations';
import { downloadBackupJson, parseBackupJson } from '../utils/backupManager';

export type { GridFilterOption, ToastAction, ToastOptions, ToastItem, UIContextType };
export { UIProvider, useUI };
export type { ProximaMetaInfo };
export type Stats = AcademicStats;

export interface AcademicTrackerContextType {
  estados: Record<number, EstadoMateria>;
  estadosElectivas: Record<number, EstadoMateria>;
  notas: Record<number, NotaMateria>;
  ppsHoras: number;
  setPpsHoras: (hs: number) => void;
  perfil: PerfilAlumno;
  setPerfil: (p: PerfilAlumno) => void;
  metasExamen: Record<number, MetaExamen>;
  setMetaExamen: (materiaId: number, meta: MetaExamen) => void;
  removeMetaExamen: (materiaId: number) => void;
  metasGlobalizador: Record<number, MetaGlobalizador>;
  setMetaGlobalizador: (materiaId: number, meta: MetaGlobalizador) => void;
  removeMetaGlobalizador: (materiaId: number) => void;
  aprobarGlobalizador: (materiaId: number) => boolean;
  isViewingShared: boolean;
  sharedName: string | null;
  exitSharedMode: () => void;
  importSharedProgress: () => void;
  toggleMateriaEstado: (id: number) => void;
  setEstadoDirecto: (id: number, estado: EstadoMateria) => boolean;
  toggleElectivaEstado: (id: number) => void;
  setNotaMateria: (id: number, nota: NotaMateria) => void;
  puedeRegularMateria: (m: Materia) => boolean;
  puedeAprobarMateria: (m: Materia) => boolean;
  puedeRendirFinal: (m: Materia) => boolean;
  esMateriaCursable: (m: Materia) => boolean;
  esMateriaRendible: (m: Materia) => boolean;
  puedeRegularElectiva: (e: Electiva) => boolean;
  esElectivaCursable: (e: Electiva) => boolean;
  stats: Stats;
  resetAll: () => void;
  reloadProgress: (localOnly?: boolean) => void;
  syncStatus: SyncStatus;
  syncNowFromCloud: () => Promise<void>;
  exportBackupJson: () => void;
  importBackupJson: (jsonStr: string) => boolean;
  cascadeConfirmDialog: {
    isOpen: boolean;
    materiaNombre: string;
    totalAfectadas: number;
    materiasAfectadas: string[];
    onConfirm: () => void;
  } | null;
  closeCascadeConfirmDialog: () => void;
}

export type TrackerContextType = AcademicTrackerContextType & UIContextType;

const TrackerContext = createContext<AcademicTrackerContextType | undefined>(undefined);

function collectCascadeAffectedNames(
  materiaId: number,
  prevEstados: Record<number, EstadoMateria>,
  prevElectivas: Record<number, EstadoMateria>,
  nextEstados: Record<number, EstadoMateria>,
  nextElectivas: Record<number, EstadoMateria>
): string[] {
  const afectadas: string[] = [];
  for (const [k, prevEst] of Object.entries(prevEstados)) {
    const num = Number(k);
    if (num !== materiaId && prevEst && prevEst !== 'pendiente' && (nextEstados[num] || 'pendiente') !== prevEst) {
      const mat = MATERIAS_MAP[num];
      if (mat) afectadas.push(mat.nombre);
    }
  }
  for (const [k, prevEst] of Object.entries(prevElectivas)) {
    const num = Number(k);
    if (prevEst && prevEst !== 'pendiente' && (nextElectivas[num] || 'pendiente') !== prevEst) {
      const ele = ELECTIVAS_MAP[num];
      if (ele) afectadas.push(ele.nombre);
    }
  }
  return afectadas;
}

function formatMissingRequirementsMessage(
  m: Materia,
  getEstado: (id: number) => EstadoMateria,
  includeRendirAprobada: boolean
): string {
  const faltaReg = m.reqRegular
    .filter(c => {
      const e = getEstado(c);
      return e !== 'regular' && e !== 'aprobada';
    })
    .map(c => MATERIAS_MAP[c]?.nombre || `#${c}`);

  const faltaAprIds = new Set<number>();
  if (m.reqAprobada === 'TODAS') {
    MATERIAS_TRONCALES
      .filter(x => x.id !== m.id && !x.esAdusiSolo && getEstado(x.id) !== 'aprobada')
      .forEach(x => faltaAprIds.add(x.id));
  } else {
    m.reqAprobada
      .filter(c => getEstado(c) !== 'aprobada')
      .forEach(c => faltaAprIds.add(c));
  }

  if (includeRendirAprobada && m.reqRendirAprobada) {
    if (m.reqRendirAprobada === 'TODAS') {
      MATERIAS_TRONCALES
        .filter(x => x.id !== m.id && !x.esAdusiSolo && getEstado(x.id) !== 'aprobada')
        .forEach(x => faltaAprIds.add(x.id));
    } else {
      m.reqRendirAprobada
        .filter(c => getEstado(c) !== 'aprobada')
        .forEach(c => faltaAprIds.add(c));
    }
  }

  const faltaAprList = Array.from(faltaAprIds);
  const msgPartes: string[] = [];
  if (faltaReg.length > 0) msgPartes.push(`Regularizar: ${faltaReg.join(', ')}`);
  if (faltaAprList.length > 0) {
    if (faltaAprList.length > 5) {
      msgPartes.push(`Aprobar ${faltaAprList.length} materias previas requeridas`);
    } else {
      msgPartes.push(`Aprobar: ${faltaAprList.map(c => MATERIAS_MAP[c]?.nombre || `#${c}`).join(', ')}`);
    }
  }
  return msgPartes.join(' • ');
}

const AcademicTrackerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialLocal = useMemo(() => {
    if (typeof window !== 'undefined') return getLocalProgress();
    return {
      estados: {},
      estadosElectivas: {},
      notas: {},
      ppsHoras: 0,
      perfil: { nombre: '', legajo: '' },
      metasExamen: {},
      metasGlobalizador: {}
    };
  }, []);

  const [estados, setEstados] = useState<Record<number, EstadoMateria>>(() => initialLocal.estados || {});
  const [estadosElectivas, setEstadosElectivas] = useState<Record<number, EstadoMateria>>(() => initialLocal.estadosElectivas || {});
  const [notas, setNotas] = useState<Record<number, NotaMateria>>(() => initialLocal.notas || {});
  const [ppsHoras, setPpsHorasState] = useState<number>(() => initialLocal.ppsHoras || 0);
  const [perfil, setPerfilState] = useState<PerfilAlumno>(() => initialLocal.perfil || { nombre: '', legajo: '' });
  const [metasExamen, setMetasExamenState] = useState<Record<number, MetaExamen>>(() => initialLocal.metasExamen || {});
  const [metasGlobalizador, setMetasGlobalizadorState] = useState<Record<number, MetaGlobalizador>>(() => initialLocal.metasGlobalizador || {});
  const [isViewingShared, setIsViewingShared] = useState(false);
  const [sharedName, setSharedName] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => getSyncStatus());
  const [firebaseSyncEnabled, setFirebaseSyncEnabled] = useState(() => {
    if (typeof window === 'undefined' || !isFirebaseConfigured) return false;
    return Boolean(getStoredUser());
  });

  useEffect(() => {
    return subscribeSyncStatus(setSyncStatus);
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured || firebaseSyncEnabled) return;
    const handleActivated = () => setFirebaseSyncEnabled(true);
    window.addEventListener(AUTH_ACTIVATED_EVENT, handleActivated);
    return () => window.removeEventListener(AUTH_ACTIVATED_EVENT, handleActivated);
  }, [firebaseSyncEnabled]);

  const ui = useContext(UIContext);
  const showToast = useCallback((
    msg: string,
    variantOrOptions: 'success' | 'warning' | 'error' | 'info' | ToastOptions = 'info'
  ) => {
    if (ui?.showToast) {
      ui.showToast(msg, variantOrOptions);
    }
  }, [ui]);

  // Detect shared progress via URL hash
  useEffect(() => {
    const handleHash = () => {
      const hash = window.location.hash;
      if (hash.startsWith('#share=')) {
        const code = hash.slice(7);
        const decoded = decodeProgress(code);
        if (decoded) {
          setEstados(decoded.estados);
          setEstadosElectivas(decoded.estadosElectivas);
          setNotas({});
          setMetasExamenState({});
          setMetasGlobalizadorState({});
          setPerfilState(decoded.perfil);
          setPpsHorasState(decoded.ppsHoras);
          setIsViewingShared(true);
          setSharedName(decoded.perfil.nombre || 'Compañero/a');
          return;
        }
      }
      setIsViewingShared(false);
      setSharedName(null);
    };

    handleHash();
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, []);

  const applyProgressToState = useCallback((data: ProgresoUsuario) => {
    const clean = typeof sanitizeProgress === 'function' ? sanitizeProgress(data) : data;
    setEstados(clean.estados || {});
    setEstadosElectivas(clean.estadosElectivas || {});
    setNotas(clean.notas || {});
    setPpsHorasState(clean.ppsHoras !== undefined ? clean.ppsHoras : 0);
    setPerfilState(clean.perfil || { nombre: '', legajo: '' });
    setMetasExamenState(clean.metasExamen || {});
    setMetasGlobalizadorState(clean.metasGlobalizador || {});
  }, []);

  // Cargar estado inicial o al refrescar
  const reloadProgress = useCallback((localOnly = false) => {
    if (window.location.hash.startsWith('#share=')) return;
    if (localOnly) {
      applyProgressToState(getLocalProgress());
      return;
    }
    fetchProgress()
      .then((data: ProgresoUsuario) => {
        applyProgressToState(data);
      })
      .catch(err => console.error('Error al cargar progreso:', err));
  }, [applyProgressToState]);

  const syncNowFromCloud = useCallback(async () => {
    if (window.location.hash.startsWith('#share=')) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      showToast('⚠️ Estás sin conexión. Tus cambios se guardan en este dispositivo y se subirán al volver internet.', 'warning');
      return;
    }
    try {
      const fresh = typeof forceSyncNow === 'function' ? await forceSyncNow() : await fetchProgress();
      applyProgressToState(fresh);
      showToast('☁️ Progreso sincronizado y actualizado con la nube', 'success');
    } catch {
      showToast('⚠️ No se pudo sincronizar con la nube en este momento', 'error');
    }
  }, [applyProgressToState, showToast]);

  const exitSharedMode = useCallback(() => {
    window.location.hash = '';
    setIsViewingShared(false);
    setSharedName(null);
    reloadProgress();
  }, [reloadProgress]);

  const importSharedProgress = useCallback(() => {
    const importedData: ProgresoUsuario = {
      estados,
      estadosElectivas,
      notas: {},
      ppsHoras,
      perfil,
      metasExamen: {},
      metasGlobalizador: {}
    };
    setNotas({});
    setMetasExamenState({});
    setMetasGlobalizadorState({});
    void persistProgress(importedData);
    window.location.hash = '';
    setIsViewingShared(false);
    setSharedName(null);
    showToast('✅ Progreso importado a tu cuenta', 'success');
  }, [estados, estadosElectivas, perfil, ppsHoras, showToast]);

  // Carga inicial sin duplicar lectura Firestore cuando ya hay sesión Firebase (la cubre onSnapshot)
  useEffect(() => {
    const hasFirebaseSession = isFirebaseConfigured && Boolean(getStoredUser()) && getStoredAuthProvider() !== 'backend';
    if (hasFirebaseSession) return;
    if (window.location.hash.startsWith('#share=')) return;
    fetchProgress()
      .then((data: ProgresoUsuario) => {
        applyProgressToState(data);
      })
      .catch(err => console.error('Error al cargar progreso:', err));
  }, [applyProgressToState]);

  // Sincronización en tiempo real con Firestore (se activa solo si hay sesión Firebase previa o el usuario abre Auth)
  useEffect(() => {
    if (!isFirebaseConfigured || !firebaseSyncEnabled) return;

    let unsubscribeSnapshot: (() => void) | null = null;
    const unsubscribeAuth = onFirebaseAuthStateChanged((fbUser) => {
      if (unsubscribeSnapshot) {
        unsubscribeSnapshot();
        unsubscribeSnapshot = null;
      }

      if (fbUser) {
        unsubscribeSnapshot = subscribeToUserProgress(fbUser.uid, (data) => {
          if (window.location.hash.startsWith('#share=')) return;
          if (typeof isSyncConflictPending === 'function' && isSyncConflictPending()) return;
          if (data) {
            if (typeof isOwnWriteEcho === 'function' && isOwnWriteEcho(data)) {
              return;
            }
            const clean = typeof sanitizeProgress === 'function' ? sanitizeProgress(data) : data;
            safeSaveProgressToStorage(clean);
            applyProgressToState(clean);
          }
        });
      }
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeSnapshot) unsubscribeSnapshot();
    };
  }, [applyProgressToState, firebaseSyncEnabled]);

  const [cascadeConfirmDialog, setCascadeConfirmDialog] = useState<{
    isOpen: boolean;
    materiaNombre: string;
    totalAfectadas: number;
    materiasAfectadas: string[];
    onConfirm: () => void;
  } | null>(null);

  const closeCascadeConfirmDialog = useCallback(() => {
    setCascadeConfirmDialog(null);
  }, []);

  // Helpers de acceso a estados
  const getEstado = useCallback((id: number): EstadoMateria => estados[id] || 'pendiente', [estados]);
  const getEstadoElectiva = useCallback((id: number): EstadoMateria => estadosElectivas[id] || 'pendiente', [estadosElectivas]);

  // Validaciones delegadas al motor puro
  const puedeRegularMateria = useCallback((m: Materia): boolean => checkPuedeRegular(m, getEstado), [getEstado]);
  const puedeAprobarMateria = useCallback((m: Materia): boolean => checkPuedeAprobar(m, getEstado), [getEstado]);
  const puedeRendirFinal = useCallback((m: Materia): boolean => checkPuedeRendirFinal(m, getEstado), [getEstado]);
  const esMateriaCursable = useCallback((m: Materia): boolean => checkEsCursable(m, getEstado), [getEstado]);
  const esMateriaRendible = useCallback((m: Materia): boolean => checkEsRendible(m, getEstado), [getEstado]);
  const puedeRegularElectiva = useCallback((e: Electiva): boolean => checkPuedeRegularElectiva(e, getEstado), [getEstado]);
  const esElectivaCursable = useCallback((e: Electiva): boolean => checkEsElectivaCursable(e, getEstadoElectiva, getEstado), [getEstadoElectiva, getEstado]);

  const notifySharedReadOnly = useCallback(() => {
    showToast('⚠️ Estás en modo de solo lectura del progreso compartido', 'warning');
  }, [showToast]);

  const executeCascadeTransition = useCallback((
    mId: number,
    mNombre: string,
    targetEstado: EstadoMateria,
    customToastMsg?: string
  ) => {
    const prevEstados = { ...estados };
    const prevElectivas = { ...estadosElectivas };

    const nextTemp = { ...estados, [mId]: targetEstado };
    const cascaded = applyCascade(nextTemp, estadosElectivas);

    setEstados(cascaded.newEstados);
    setEstadosElectivas(cascaded.newElectivas);
    void persistProgress({ estados: cascaded.newEstados, estadosElectivas: cascaded.newElectivas, notas, ppsHoras });

    const toastMsg = customToastMsg || (
      targetEstado === 'pendiente'
        ? `⚪ ${mNombre} reseteada a PENDIENTE`
        : `🟡 ${mNombre} pasada a REGULAR (correlativas ajustadas)`
    );

    showToast(toastMsg, {
      variant: 'info',
      action: {
        label: 'Deshacer',
        onClick: () => {
          setEstados(prevEstados);
          setEstadosElectivas(prevElectivas);
          void persistProgress({ estados: prevEstados, estadosElectivas: prevElectivas, notas, ppsHoras });
          showToast(`↩️ Se restauró ${mNombre} y sus materias correlativas`, 'success');
        }
      }
    });
  }, [estados, estadosElectivas, notas, ppsHoras, showToast]);

  const requestCascadeTransition = useCallback((
    mId: number,
    mNombre: string,
    targetEstado: EstadoMateria,
    customToastMsg?: string
  ) => {
    const nextTemp = { ...estados, [mId]: targetEstado };
    const cascaded = applyCascade(nextTemp, estadosElectivas);
    const afectadas = collectCascadeAffectedNames(mId, estados, estadosElectivas, cascaded.newEstados, cascaded.newElectivas);

    if (afectadas.length > 3) {
      setCascadeConfirmDialog({
        isOpen: true,
        materiaNombre: mNombre,
        totalAfectadas: afectadas.length,
        materiasAfectadas: afectadas,
        onConfirm: () => executeCascadeTransition(mId, mNombre, targetEstado, customToastMsg)
      });
    } else if (targetEstado === 'pendiente' || afectadas.length > 0) {
      executeCascadeTransition(mId, mNombre, targetEstado, customToastMsg);
    } else {
      setEstados(cascaded.newEstados);
      setEstadosElectivas(cascaded.newElectivas);
      void persistProgress({ estados: cascaded.newEstados, estadosElectivas: cascaded.newElectivas, notas, ppsHoras });
      showToast(`🟡 ${mNombre} marcada como REGULAR`);
    }
  }, [estados, estadosElectivas, notas, ppsHoras, executeCascadeTransition, showToast]);

  // Alternar estado de una materia
  const toggleMateriaEstado = useCallback((id: number) => {
    if (isViewingShared) {
      notifySharedReadOnly();
      return;
    }
    const m = MATERIAS_MAP[id];
    if (!m) return;
    const actual = getEstado(id);

    if (actual === 'pendiente') {
      if (!puedeRegularMateria(m)) {
        showToast(formatMissingRequirementsMessage(m, getEstado, false));
        return;
      }
      const nextEstados = { ...estados, [id]: 'regular' as EstadoMateria };
      setEstados(nextEstados);
      void persistProgress({ estados: nextEstados, estadosElectivas });
      showToast(`🟡 ${m.nombre} marcada como REGULAR`);
    } else if (actual === 'regular') {
      if (!puedeAprobarMateria(m)) {
        const msg = formatMissingRequirementsMessage(m, getEstado, true);
        showToast(`⚠️ No cumples con los requisitos previos para aprobar ${m.nombre}${msg ? ` (${msg})` : ''}`);
        return;
      }
      const nextEstados = { ...estados, [id]: 'aprobada' as EstadoMateria };
      setEstados(nextEstados);
      void persistProgress({ estados: nextEstados, estadosElectivas });
      showToast(`🟢 ${m.nombre} marcada como APROBADA`, { variant: 'success' });
    } else {
      requestCascadeTransition(id, m.nombre, 'pendiente');
    }
  }, [estados, estadosElectivas, getEstado, puedeRegularMateria, puedeAprobarMateria, showToast, isViewingShared, notifySharedReadOnly, requestCascadeTransition]);

  // Establecer un estado directo sin ciclo toggle
  const setEstadoDirecto = useCallback((id: number, estado: EstadoMateria): boolean => {
    if (isViewingShared) {
      notifySharedReadOnly();
      return false;
    }
    const m = MATERIAS_MAP[id];
    if (!m) return false;
    const prevEstado = getEstado(id);

    if (estado === 'regular' && !puedeRegularMateria(m)) {
      showToast(`⚠️ No cumples las correlativas para regularizar ${m.nombre}`);
      return false;
    }

    if (estado === 'aprobada' && !puedeAprobarMateria(m)) {
      const msg = formatMissingRequirementsMessage(m, getEstado, true);
      showToast(`⚠️ No cumples con los requisitos para aprobar ${m.nombre}${msg ? ` (${msg})` : ''}`);
      return false;
    }

    if (estado === 'pendiente') {
      requestCascadeTransition(id, m.nombre, 'pendiente');
      return true;
    }

    if (estado === 'regular' && prevEstado === 'aprobada') {
      requestCascadeTransition(id, m.nombre, 'regular');
      return true;
    }

    const nextEstados = { ...estados, [id]: estado };
    const cascaded = applyCascade(nextEstados, estadosElectivas);

    setEstados(cascaded.newEstados);
    setEstadosElectivas(cascaded.newElectivas);
    void persistProgress({ estados: cascaded.newEstados, estadosElectivas: cascaded.newElectivas, notas, ppsHoras });
    if (estado === 'regular') {
      showToast(`🟡 ${m.nombre} marcada como REGULAR`);
    } else if (estado === 'aprobada') {
      showToast(`🟢 ${m.nombre} marcada como APROBADA`, { variant: 'success' });
    }
    return true;
  }, [estados, estadosElectivas, notas, ppsHoras, getEstado, puedeRegularMateria, puedeAprobarMateria, showToast, isViewingShared, notifySharedReadOnly, requestCascadeTransition]);

  // Alternar estado de una electiva
  const toggleElectivaEstado = useCallback((id: number) => {
    if (isViewingShared) {
      notifySharedReadOnly();
      return;
    }
    const e = ELECTIVAS_MAP[id];
    if (!e) return;
    const actual = getEstadoElectiva(id);

    const nextElectivas = { ...estadosElectivas };

    if (actual === 'pendiente') {
      if (!puedeRegularElectiva(e)) {
        const faltaReg = e.reqRegular
          .filter(c => {
            const s = getEstado(c);
            return s !== 'regular' && s !== 'aprobada';
          })
          .map(c => MATERIAS_MAP[c]?.nombre || `#${c}`);

        const faltaApr = e.reqAprobada
          .filter(c => getEstado(c) !== 'aprobada')
          .map(c => MATERIAS_MAP[c]?.nombre || `#${c}`);

        const msgPartes: string[] = [];
        if (faltaReg.length > 0) msgPartes.push(`Regularizar: ${faltaReg.join(', ')}`);
        if (faltaApr.length > 0) msgPartes.push(`Aprobar: ${faltaApr.join(', ')}`);
        showToast(msgPartes.join(' • '));
        return;
      }
      nextElectivas[id] = 'regular';
      showToast(`🟡 Electiva "${e.nombre}" marcada como REGULAR`);
    } else if (actual === 'regular') {
      nextElectivas[id] = 'aprobada';
      showToast(`🟢 Electiva "${e.nombre}" (+${e.horas}hs) APROBADA`);
    } else {
      nextElectivas[id] = 'pendiente';
      showToast(`⚪ Electiva "${e.nombre}" reseteada a PENDIENTE`);
    }

    setEstadosElectivas(nextElectivas);
    void persistProgress({ estadosElectivas: nextElectivas });
  }, [estadosElectivas, getEstadoElectiva, puedeRegularElectiva, getEstado, showToast, isViewingShared, notifySharedReadOnly]);

  const setNotaMateria = useCallback((id: number, notaData: NotaMateria) => {
    if (isViewingShared) {
      notifySharedReadOnly();
      return;
    }
    setNotas(prev => {
      const next = { ...prev };
      if (notaData.nota === undefined || isNaN(notaData.nota)) {
        delete next[id];
      } else {
        next[id] = notaData;
      }
      void persistProgress({ notas: next });
      return next;
    });
  }, [isViewingShared, notifySharedReadOnly]);

  const setPpsHoras = useCallback((hs: number) => {
    if (isViewingShared) {
      notifySharedReadOnly();
      return;
    }
    setPpsHorasState(hs);
    void persistProgress({ ppsHoras: hs });
  }, [isViewingShared, notifySharedReadOnly]);

  const setPerfil = useCallback((p: PerfilAlumno) => {
    if (isViewingShared) {
      notifySharedReadOnly();
      return;
    }
    setPerfilState(p);
    void persistProgress({ perfil: p });
  }, [isViewingShared, notifySharedReadOnly]);

  const setMetaExamen = useCallback((materiaId: number, meta: MetaExamen) => {
    if (isViewingShared) {
      notifySharedReadOnly();
      return;
    }
    setMetasExamenState(prev => {
      const next = { ...prev, [materiaId]: meta };
      void persistProgress({ metasExamen: next });
      return next;
    });
    showToast(`🎯 Meta agendada: ${meta.turnoNombre}`);
  }, [isViewingShared, notifySharedReadOnly, showToast]);

  const removeMetaExamen = useCallback((materiaId: number) => {
    if (isViewingShared) {
      notifySharedReadOnly();
      return;
    }
    const prevMeta = metasExamen[materiaId];
    const mat = MATERIAS_MAP[materiaId];
    const nombreMat = mat ? mat.nombre : `#${materiaId}`;

    setMetasExamenState(prev => {
      const next = { ...prev };
      delete next[materiaId];
      void persistProgress({ metasExamen: next });
      return next;
    });

    if (prevMeta) {
      showToast(`🎯 Meta de examen eliminada para ${nombreMat}`, {
        variant: 'info',
        action: {
          label: 'Deshacer',
          onClick: () => {
            setMetasExamenState(prev => {
              const restored = { ...prev, [materiaId]: prevMeta };
              void persistProgress({ metasExamen: restored });
              return restored;
            });
            showToast(`↩️ Meta de final restaurada para ${nombreMat}`, 'success');
          }
        }
      });
    } else {
      showToast('Meta de examen eliminada');
    }
  }, [isViewingShared, notifySharedReadOnly, metasExamen, showToast]);

  const setMetaGlobalizador = useCallback((materiaId: number, meta: MetaGlobalizador) => {
    if (isViewingShared) {
      notifySharedReadOnly();
      return;
    }
    setMetasGlobalizadorState(prev => {
      const next = { ...prev, [materiaId]: meta };
      void persistProgress({ metasGlobalizador: next });
      return next;
    });
    const mat = MATERIAS_MAP[materiaId];
    showToast(`📅 Meta de globalizador agendada para ${mat?.nombre || `#${materiaId}`}`);
  }, [isViewingShared, notifySharedReadOnly, showToast]);

  const removeMetaGlobalizador = useCallback((materiaId: number) => {
    if (isViewingShared) {
      notifySharedReadOnly();
      return;
    }
    const prevMeta = metasGlobalizador[materiaId];
    const mat = MATERIAS_MAP[materiaId];
    const nombreMat = mat ? mat.nombre : `#${materiaId}`;

    setMetasGlobalizadorState(prev => {
      const next = { ...prev };
      delete next[materiaId];
      void persistProgress({ metasGlobalizador: next });
      return next;
    });

    if (prevMeta) {
      showToast(`📅 Meta de globalizador eliminada para ${nombreMat}`, {
        variant: 'info',
        action: {
          label: 'Deshacer',
          onClick: () => {
            setMetasGlobalizadorState(prev => {
              const restored = { ...prev, [materiaId]: prevMeta };
              void persistProgress({ metasGlobalizador: restored });
              return restored;
            });
            showToast(`↩️ Meta de globalizador restaurada para ${nombreMat}`, 'success');
          }
        }
      });
    } else {
      showToast('Meta de globalizador eliminada');
    }
  }, [isViewingShared, notifySharedReadOnly, metasGlobalizador, showToast]);

  const aprobarGlobalizador = useCallback((materiaId: number): boolean => {
    if (isViewingShared) {
      notifySharedReadOnly();
      return false;
    }
    const m = MATERIAS_MAP[materiaId];
    if (!m) return false;
    if (!puedeRegularMateria(m)) {
      showToast(`⚠️ No cumples las correlativas para regularizar ${m.nombre}`);
      return false;
    }

    const nextEstados = { ...estados, [materiaId]: 'regular' as EstadoMateria };
    const cascaded = applyCascade(nextEstados, estadosElectivas);
    const nextGlob = { ...metasGlobalizador };
    delete nextGlob[materiaId];

    setEstados(cascaded.newEstados);
    setEstadosElectivas(cascaded.newElectivas);
    setMetasGlobalizadorState(nextGlob);

    void persistProgress({
      estados: cascaded.newEstados,
      estadosElectivas: cascaded.newElectivas,
      metasGlobalizador: nextGlob,
      notas,
      ppsHoras
    });

    showToast(`🎉 ¡Felicitaciones! "${m.nombre}" pasada a Regular`, 'success');
    return true;
  }, [isViewingShared, notifySharedReadOnly, puedeRegularMateria, estados, estadosElectivas, metasGlobalizador, notas, ppsHoras, showToast]);

  const resetAll = useCallback(() => {
    if (isViewingShared) {
      notifySharedReadOnly();
      return;
    }
    setEstados({});
    setEstadosElectivas({});
    setNotas({});
    setPpsHorasState(0);
    setPerfilState({ nombre: '', legajo: '' });
    setMetasExamenState({});
    setMetasGlobalizadorState({});
    void clearProgress();
    showToast('Plan reseteado por completo.');
  }, [isViewingShared, notifySharedReadOnly, showToast]);

  // Cálculo de estadísticas académicas delegado
  const stats: Stats = useMemo(() => {
    return computeAcademicStats(
      estados,
      estadosElectivas,
      notas,
      ppsHoras,
      metasExamen,
      esMateriaCursable,
      metasGlobalizador
    );
  }, [estados, estadosElectivas, notas, ppsHoras, metasExamen, esMateriaCursable, metasGlobalizador]);

  const exportBackupJson = useCallback(() => {
    downloadBackupJson(estados, estadosElectivas, notas, ppsHoras, perfil, metasExamen, metasGlobalizador);
    showToast('💾 Copia de seguridad exportada con éxito', 'success');
  }, [estados, estadosElectivas, notas, ppsHoras, perfil, metasExamen, metasGlobalizador, showToast]);

  const importBackupJson = useCallback((jsonStr: string): boolean => {
    if (isViewingShared) {
      notifySharedReadOnly();
      return false;
    }
    const data = parseBackupJson(jsonStr);
    if (!data) {
      showToast('❌ El archivo seleccionado no tiene un formato válido', 'error');
      return false;
    }

    const newEstados = data.estados && typeof data.estados === 'object' ? data.estados : estados;
    const newElectivas = data.estadosElectivas && typeof data.estadosElectivas === 'object' ? data.estadosElectivas : estadosElectivas;
    const newNotas = data.notas && typeof data.notas === 'object' ? data.notas : notas;
    const newPps = typeof data.ppsHoras === 'number' ? data.ppsHoras : ppsHoras;
    const newPerfil = data.perfil && typeof data.perfil === 'object' ? data.perfil : perfil;
    const newMetas = data.metasExamen && typeof data.metasExamen === 'object' ? data.metasExamen : metasExamen;
    const newMetasGlobalizador = data.metasGlobalizador && typeof data.metasGlobalizador === 'object' ? data.metasGlobalizador : metasGlobalizador;

    setEstados(newEstados);
    setEstadosElectivas(newElectivas);
    setNotas(newNotas);
    setPpsHorasState(newPps);
    setPerfilState(newPerfil);
    setMetasExamenState(newMetas);
    setMetasGlobalizadorState(newMetasGlobalizador);

    void persistProgress({
      estados: newEstados,
      estadosElectivas: newElectivas,
      notas: newNotas,
      ppsHoras: newPps,
      perfil: newPerfil,
      metasExamen: newMetas,
      metasGlobalizador: newMetasGlobalizador
    });

    const aprCount = Object.values(newEstados).filter(val => val === 'aprobada').length;
    const regCount = Object.values(newEstados).filter(val => val === 'regular').length;
    const metaCount = Object.keys(newMetas).length + Object.keys(newMetasGlobalizador).length;
    showToast(`✅ Restauradas con éxito: ${aprCount} aprobadas, ${regCount} regulares y ${metaCount} metas`, 'success');
    return true;
  }, [isViewingShared, notifySharedReadOnly, estados, estadosElectivas, notas, ppsHoras, perfil, metasExamen, metasGlobalizador, showToast]);

  const value = useMemo<AcademicTrackerContextType>(() => ({
    estados,
    estadosElectivas,
    notas,
    ppsHoras,
    setPpsHoras,
    perfil,
    setPerfil,
    metasExamen,
    setMetaExamen,
    removeMetaExamen,
    metasGlobalizador,
    setMetaGlobalizador,
    removeMetaGlobalizador,
    aprobarGlobalizador,
    isViewingShared,
    sharedName,
    exitSharedMode,
    importSharedProgress,
    toggleMateriaEstado,
    setEstadoDirecto,
    toggleElectivaEstado,
    setNotaMateria,
    puedeRegularMateria,
    puedeAprobarMateria,
    puedeRendirFinal,
    esMateriaCursable,
    esMateriaRendible,
    puedeRegularElectiva,
    esElectivaCursable,
    stats,
    resetAll,
    reloadProgress,
    syncStatus,
    syncNowFromCloud,
    exportBackupJson,
    importBackupJson,
    cascadeConfirmDialog,
    closeCascadeConfirmDialog
  }), [
    estados,
    estadosElectivas,
    notas,
    ppsHoras,
    setPpsHoras,
    perfil,
    setPerfil,
    metasExamen,
    setMetaExamen,
    removeMetaExamen,
    metasGlobalizador,
    setMetaGlobalizador,
    removeMetaGlobalizador,
    aprobarGlobalizador,
    isViewingShared,
    sharedName,
    exitSharedMode,
    importSharedProgress,
    toggleMateriaEstado,
    setEstadoDirecto,
    toggleElectivaEstado,
    setNotaMateria,
    puedeRegularMateria,
    puedeAprobarMateria,
    puedeRendirFinal,
    esMateriaCursable,
    esMateriaRendible,
    puedeRegularElectiva,
    esElectivaCursable,
    stats,
    resetAll,
    reloadProgress,
    syncStatus,
    syncNowFromCloud,
    exportBackupJson,
    importBackupJson,
    cascadeConfirmDialog,
    closeCascadeConfirmDialog
  ]);

  return (
    <TrackerContext.Provider value={value}>
      {children}
    </TrackerContext.Provider>
  );
};

export const TrackerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const existingUI = useContext(UIContext);
  if (existingUI) {
    return <AcademicTrackerProvider>{children}</AcademicTrackerProvider>;
  }
  return (
    <UIProvider>
      <AcademicTrackerProvider>{children}</AcademicTrackerProvider>
    </UIProvider>
  );
};

export function useAcademicTracker(): AcademicTrackerContextType {
  const context = useContext(TrackerContext);
  if (!context) {
    throw new Error('useAcademicTracker debe usarse dentro de un TrackerProvider');
  }
  return context;
}

export function useTracker(): TrackerContextType {
  const tracker = useContext(TrackerContext);
  if (!tracker) {
    throw new Error('useTracker debe usarse dentro de un TrackerProvider');
  }
  const ui = useContext(UIContext);
  if (!ui) {
    throw new Error('useTracker debe usarse dentro de un TrackerProvider');
  }
  return useMemo(() => ({ ...ui, ...tracker }), [ui, tracker]);
}
