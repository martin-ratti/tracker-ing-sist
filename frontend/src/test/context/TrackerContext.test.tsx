import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import React from 'react';
import { TrackerProvider, useTracker } from '../../context/TrackerContext';
import { MATERIAS_MAP } from '../../data/plan2023';
import { encodeProgress } from '../../utils/share';

vi.mock('../../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/api')>();
  return {
    ...actual,
    fetchProgress: vi.fn().mockResolvedValue({
      estados: {},
      estadosElectivas: {},
      notas: {},
      ppsHoras: 0,
      perfil: { nombre: '', legajo: '' },
      metasExamen: {},
    }),
    getLocalProgress: vi.fn().mockReturnValue({
      estados: {},
      estadosElectivas: {},
      notas: {},
      ppsHoras: 0,
      perfil: { nombre: '', legajo: '' },
      metasExamen: {},
    }),
    persistProgress: vi.fn(),
    clearProgress: vi.fn(),
  };
});

vi.mock('../services/firebase', () => ({
  subscribeToUserProgress: vi.fn(),
  onFirebaseAuthStateChanged: vi.fn(() => () => {}),
  isFirebaseConfigured: false,
}));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <TrackerProvider>{children}</TrackerProvider>
);

describe('TrackerContext - Lógica de Negocio y Progreso Académico', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('useTracker debe lanzar error si se utiliza fuera del TrackerProvider', () => {
    expect(() => renderHook(() => useTracker())).toThrow(
      'useTracker debe usarse dentro de un TrackerProvider'
    );
  });

  it('debe inicializar con estadísticas en cero y materias pendientes', () => {
    const { result } = renderHook(() => useTracker(), { wrapper });

    expect(result.current.stats.aprobadasCount).toBe(0);
    expect(result.current.stats.regularesCount).toBe(0);
    expect(result.current.stats.porcentajeCarrera).toBe(0);
    expect(result.current.stats.promedioConAplazos).toBeNull();
    expect(result.current.stats.promedioSinAplazos).toBeNull();
  });

  it('debe alternar estados con toggleMateriaEstado (pendiente -> regular -> aprobada -> pendiente)', () => {
    const { result } = renderHook(() => useTracker(), { wrapper });

    expect(result.current.estados[1] || 'pendiente').toBe('pendiente');

    act(() => {
      result.current.toggleMateriaEstado(1);
    });
    expect(result.current.estados[1]).toBe('regular');
    expect(result.current.stats.regularesCount).toBe(1);

    act(() => {
      result.current.toggleMateriaEstado(1);
    });
    expect(result.current.estados[1]).toBe('aprobada');
    expect(result.current.stats.aprobadasCount).toBe(1);
    expect(result.current.stats.regularesCount).toBe(0);

    act(() => {
      result.current.toggleMateriaEstado(1);
    });
    expect(result.current.estados[1]).toBe('pendiente');
    expect(result.current.stats.aprobadasCount).toBe(0);
  });

  it('debe permitir asignar estado regular y luego aprobada con setEstadoDirecto', () => {
    const { result } = renderHook(() => useTracker(), { wrapper });

    act(() => {
      result.current.setEstadoDirecto(2, 'regular');
    });
    expect(result.current.estados[2]).toBe('regular');

    act(() => {
      result.current.setEstadoDirecto(2, 'aprobada');
    });
    expect(result.current.estados[2]).toBe('aprobada');
  });

  it('debe validar correlatividades para cursar materias de 2do nivel', () => {
    const { result } = renderHook(() => useTracker(), { wrapper });
    const fisica2 = MATERIAS_MAP[10];

    expect(result.current.esMateriaCursable(fisica2)).toBe(false);

    act(() => {
      result.current.setEstadoDirecto(1, 'regular');
    });
    act(() => {
      result.current.setEstadoDirecto(3, 'regular');
    });

    expect(result.current.esMateriaCursable(fisica2)).toBe(true);
  });

  it('debe calcular promedio académico de materias aprobadas correctamente', () => {
    const { result } = renderHook(() => useTracker(), { wrapper });

    act(() => {
      result.current.setEstadoDirecto(1, 'regular');
    });
    act(() => {
      result.current.setEstadoDirecto(1, 'aprobada');
    });
    act(() => {
      result.current.setEstadoDirecto(2, 'regular');
    });
    act(() => {
      result.current.setEstadoDirecto(2, 'aprobada');
    });

    act(() => {
      result.current.setNotaMateria(1, { nota: 8 });
    });
    act(() => {
      result.current.setNotaMateria(2, { nota: 6 });
    });

    expect(result.current.stats.promedio).toBe(7);
    expect(result.current.stats.promedioSinAplazos).toBe(7);
  });

  it('debe gestionar metas de examen (alta, consulta y baja)', () => {
    const { result } = renderHook(() => useTracker(), { wrapper });

    expect(result.current.stats.metasCount).toBe(0);

    act(() => {
      result.current.setMetaExamen(1, {
        materiaId: 1,
        turnoId: 'feb-2026-l1',
        turnoNombre: 'Febrero Llamado 1',
        fechaEstimada: '2026-02-16',
      });
    });

    expect(result.current.stats.metasCount).toBe(1);
    expect(result.current.metasExamen[1]).toBeDefined();
    expect(result.current.metasExamen[1].turnoId).toBe('feb-2026-l1');

    act(() => {
      result.current.removeMetaExamen(1);
    });

    expect(result.current.stats.metasCount).toBe(0);
    expect(result.current.metasExamen[1]).toBeUndefined();
  });

  it('resetAll debe reiniciar todo el estado a valores iniciales', () => {
    const { result } = renderHook(() => useTracker(), { wrapper });

    act(() => {
      result.current.setEstadoDirecto(1, 'regular');
    });
    act(() => {
      result.current.setNotaMateria(1, { nota: 9 });
      result.current.setPpsHoras(50);
    });

    expect(result.current.stats.regularesCount).toBe(1);
    expect(result.current.ppsHoras).toBe(50);

    act(() => {
      result.current.resetAll();
    });

    expect(result.current.stats.aprobadasCount).toBe(0);
    expect(result.current.stats.regularesCount).toBe(0);
    expect(result.current.ppsHoras).toBe(0);
    expect(result.current.estados).toEqual({});
  });

  it('debe importar y exportar backup JSON correctamente', () => {
    const { result } = renderHook(() => useTracker(), { wrapper });

    globalThis.URL.createObjectURL = vi.fn().mockReturnValue('blob:test');
    globalThis.URL.revokeObjectURL = vi.fn();

    act(() => {
      result.current.exportBackupJson();
    });

    const validJson = JSON.stringify({
      estados: { 1: 'aprobada', 2: 'regular' },
      estadosElectivas: { 201: 'aprobada' },
      notas: { 1: { nota: 10 } },
      ppsHoras: 100,
      perfil: { nombre: 'Martín', legajo: '48210' },
      metasExamen: {}
    });

    let success = false;
    act(() => {
      success = result.current.importBackupJson(validJson);
    });
    expect(success).toBe(true);
    expect(result.current.estados[1]).toBe('aprobada');
    expect(result.current.perfil.nombre).toBe('Martín');

    act(() => {
      success = result.current.importBackupJson('no es json');
    });
    expect(success).toBe(false);

    act(() => {
      success = result.current.importBackupJson('null');
    });
    expect(success).toBe(false);
  });

  it('debe gestionar electivas, dimApproved y criticalChainActive', () => {
    const { result } = renderHook(() => useTracker(), { wrapper });

    // Habilitar correlativas de electiva 201: 5 regular, 6 y 8 aprobadas
    act(() => {
      result.current.setEstadoDirecto(5, 'regular');
    });
    act(() => {
      result.current.setEstadoDirecto(6, 'regular');
    });
    act(() => {
      result.current.setEstadoDirecto(6, 'aprobada');
    });
    act(() => {
      result.current.setEstadoDirecto(8, 'regular');
    });
    act(() => {
      result.current.setEstadoDirecto(8, 'aprobada');
    });

    act(() => {
      result.current.toggleElectivaEstado(201);
    });
    expect(result.current.estadosElectivas[201]).toBe('regular');

    // 2do toggle: regular -> aprobada
    act(() => {
      result.current.toggleElectivaEstado(201);
    });
    expect(result.current.estadosElectivas[201]).toBe('aprobada');

    // 3er toggle: aprobada -> pendiente
    act(() => {
      result.current.toggleElectivaEstado(201);
    });
    expect(result.current.estadosElectivas[201]).toBe('pendiente');

    act(() => {
      result.current.setDimApproved(true);
      result.current.setCriticalChainActive(true);
    });
    expect(result.current.dimApproved).toBe(true);
    expect(result.current.criticalChainActive).toBe(true);
  });

  it('debe calcular countdown de meta derivando fecha desde el turno cuando fechaEstimada no está seteada', () => {
    const { result } = renderHook(() => useTracker(), { wrapper });

    act(() => {
      result.current.setEstadoDirecto(1, 'regular');
      result.current.setMetaExamen(1, {
        materiaId: 1,
        turnoId: 'feb-2026-l1',
        turnoNombre: 'Febrero 1° Llamado'
      });
    });

    expect(result.current.metasExamen[1]).toBeDefined();
    expect(result.current.stats.proximaMeta).toBeDefined();

    act(() => {
      result.current.removeMetaExamen(1);
    });
    expect(result.current.metasExamen[1]).toBeUndefined();
  });

  it('al eliminar una meta debe emitir un Toast con acción Deshacer y permitir restaurarla', () => {
    const { result } = renderHook(() => useTracker(), { wrapper });

    act(() => {
      result.current.setMetaExamen(1, {
        materiaId: 1,
        turnoId: 'feb-2026-l1',
        turnoNombre: 'Febrero 1° Llamado',
        fechaEstimada: '2026-02-16'
      });
    });

    expect(result.current.metasExamen[1]).toBeDefined();

    act(() => {
      result.current.removeMetaExamen(1);
    });

    expect(result.current.metasExamen[1]).toBeUndefined();
    // Debe existir un toast con acción Deshacer
    const toastConUndo = result.current.toasts.find(t => t.action?.label === 'Deshacer');
    expect(toastConUndo).toBeDefined();

    // Ejecutar el Deshacer
    act(() => {
      toastConUndo?.action?.onClick();
    });

    // La meta debe quedar restaurada
    expect(result.current.metasExamen[1]).toBeDefined();
    expect(result.current.metasExamen[1].turnoId).toBe('feb-2026-l1');
  });

  it('al resetear una materia a pendiente debe emitir Toast con Deshacer y permitir restaurar', () => {
    const { result } = renderHook(() => useTracker(), { wrapper });

    // Aprobamos una materia sin correlativas complejas
    act(() => {
      result.current.setEstadoDirecto(3, 'regular');
    });
    act(() => {
      result.current.setEstadoDirecto(3, 'aprobada'); // Física I
    });
    expect(result.current.estados[3]).toBe('aprobada');

    act(() => {
      result.current.setEstadoDirecto(3, 'pendiente');
    });

    expect(result.current.estados[3]).toBe('pendiente');
    const toastUndo = result.current.toasts.find(t => t.action?.label === 'Deshacer');
    expect(toastUndo).toBeDefined();

    // Ejecutamos Deshacer
    act(() => {
      toastUndo?.action?.onClick();
    });

    expect(result.current.estados[3]).toBe('aprobada');
  });

  it('debe abrir cascadeConfirmDialog cuando desaprobar una materia afecta a más de 3 correlativas', () => {
    const { result } = renderHook(() => useTracker(), { wrapper });

    // 1. Regularizamos 1, 2 y 3
    act(() => { result.current.setEstadoDirecto(1, 'regular'); });
    act(() => { result.current.setEstadoDirecto(2, 'regular'); });
    act(() => { result.current.setEstadoDirecto(3, 'regular'); });

    // 2. Aprobamos 1, 2 y 3
    act(() => { result.current.setEstadoDirecto(1, 'aprobada'); });
    act(() => { result.current.setEstadoDirecto(2, 'aprobada'); });
    act(() => { result.current.setEstadoDirecto(3, 'aprobada'); });

    // 3. Regularizamos las 4 correlativas que dependen de 1: 9, 10, 17 y 18
    act(() => { result.current.setEstadoDirecto(9, 'regular'); });
    act(() => { result.current.setEstadoDirecto(10, 'regular'); });
    act(() => { result.current.setEstadoDirecto(17, 'regular'); });
    act(() => { result.current.setEstadoDirecto(18, 'regular'); });

    // 4. Aprobamos las 4 correlativas
    act(() => { result.current.setEstadoDirecto(9, 'aprobada'); });
    act(() => { result.current.setEstadoDirecto(10, 'aprobada'); });
    act(() => { result.current.setEstadoDirecto(17, 'aprobada'); });
    act(() => { result.current.setEstadoDirecto(18, 'aprobada'); });

    expect(result.current.estados[1]).toBe('aprobada');
    expect(result.current.estados[9]).toBe('aprobada');
    expect(result.current.estados[10]).toBe('aprobada');
    expect(result.current.estados[17]).toBe('aprobada');
    expect(result.current.estados[18]).toBe('aprobada');

    // Intentamos resetear Análisis 1 (id 1). Desaprobarla afecta a 9, 10, 17 y 18 (4 materias > 3):
    act(() => {
      result.current.toggleMateriaEstado(1);
    });

    // Como afecta a más de 3 materias, abre el diálogo de confirmación
    expect(result.current.cascadeConfirmDialog).not.toBeNull();
    expect(result.current.cascadeConfirmDialog?.isOpen).toBe(true);
    expect(result.current.cascadeConfirmDialog?.totalAfectadas).toBe(4);

    // Si cancela:
    act(() => {
      result.current.closeCascadeConfirmDialog();
    });
    expect(result.current.cascadeConfirmDialog).toBeNull();
    expect(result.current.estados[1]).toBe('aprobada'); // Se mantiene aprobada

    // Si confirma:
    act(() => {
      result.current.toggleMateriaEstado(1);
    });
    expect(result.current.cascadeConfirmDialog?.isOpen).toBe(true);
    act(() => {
      result.current.cascadeConfirmDialog?.onConfirm();
    });

    // Ahora sí se resetean en cascada
    expect(result.current.estados[1]).toBe('pendiente');
    expect(result.current.estados[9]).toBe('pendiente');
    expect(result.current.estados[10]).toBe('pendiente');
    expect(result.current.estados[17]).toBe('pendiente');
    expect(result.current.estados[18]).toBe('pendiente');
  });

  it('cuando una materia tiene nota y cambia de estado preserva la nota pero no computa en promedio hasta volver a aprobada', () => {
    const { result } = renderHook(() => useTracker(), { wrapper });

    // Regularizamos y aprobamos Sistemas y Procesos (id 8)
    act(() => {
      result.current.setEstadoDirecto(8, 'regular');
    });
    act(() => {
      result.current.setEstadoDirecto(8, 'aprobada');
    });
    // Le asignamos una calificación
    act(() => {
      result.current.setNotaMateria(8, { nota: 9 });
    });

    expect(result.current.estados[8]).toBe('aprobada');
    expect(result.current.notas[8]?.nota).toBe(9);
    expect(result.current.stats.promedio).toBe(9);

    // Al apretarla (toggle de aprobada -> pendiente):
    act(() => {
      result.current.toggleMateriaEstado(8);
    });

    expect(result.current.estados[8]).toBe('pendiente');
    // La nota se preserva pero el promedio no la computa por estar pendiente
    expect(result.current.notas[8]?.nota).toBe(9);
    expect(result.current.stats.promedio).toBeNull();

    // Si vuelve a marcarla como regular y luego aprobada, vuelve a computar automáticamente
    act(() => {
      result.current.setEstadoDirecto(8, 'regular');
    });
    expect(result.current.stats.promedio).toBeNull();

    act(() => {
      result.current.setEstadoDirecto(8, 'aprobada');
    });
    expect(result.current.stats.promedio).toBe(9);

    // Si se elimina explícitamente la nota
    act(() => {
      result.current.setNotaMateria(8, { nota: undefined });
    });
    expect(result.current.notas[8]).toBeUndefined();
    expect(result.current.stats.promedio).toBeNull();
  });

  it('permite aprobar una materia por promoción si cumple requisitos de cursada aunque las correlativas previas solo estén regulares', () => {
    const { result } = renderHook(() => useTracker(), { wrapper });

    // AM II (id 9) requiere regularizar AM I (1) y Álgebra (2)
    act(() => {
      result.current.setEstadoDirecto(1, 'regular');
    });
    act(() => {
      result.current.setEstadoDirecto(2, 'regular');
    });

    expect(result.current.estados[9] || 'pendiente').toBe('pendiente');

    // Clic en AM II -> pasa a REGULAR
    act(() => {
      result.current.toggleMateriaEstado(9);
    });
    expect(result.current.estados[9]).toBe('regular');

    // Clic en AM II estando regular: como cumple requisitos de cursada,
    // se puede promocionar/aprobar directamente!
    act(() => {
      result.current.toggleMateriaEstado(9);
    });
    expect(result.current.estados[9]).toBe('aprobada');

    // Clic en AM II estando aprobada -> pasa a PENDIENTE
    act(() => {
      result.current.toggleMateriaEstado(9);
    });
    expect(result.current.estados[9]).toBe('pendiente');
  });

  it('permite pasar directamente de pendiente a aprobada con setEstadoDirecto por régimen de promoción', () => {
    const { result } = renderHook(() => useTracker(), { wrapper });

    // AM I (1) no tiene correlativas previas, debe poder pasarse a aprobada directamente
    act(() => {
      result.current.setEstadoDirecto(1, 'aprobada');
    });
    expect(result.current.estados[1]).toBe('aprobada');

    // Física II (10) requiere AM I (1) y Física I (3) regular. Seteamos Física I regular.
    act(() => {
      result.current.setEstadoDirecto(3, 'regular');
    });
    // Física II puede aprobarse directamente desde pendiente por promoción
    act(() => {
      result.current.setEstadoDirecto(10, 'aprobada');
    });
    expect(result.current.estados[10]).toBe('aprobada');
  });

  it('en modo compartido (#share=) bloquea mutaciones y no mezcla notas ni metas propias al importar', () => {
    const shareCode = encodeProgress({
      estados: { 1: 'aprobada' },
      estadosElectivas: {},
      perfil: { nombre: 'Compañero', legajo: '99999' },
      ppsHoras: 50,
    });
    window.location.hash = `#share=${shareCode}`;

    try {
      const { result } = renderHook(() => useTracker(), { wrapper });
      expect(result.current.isViewingShared).toBe(true);
      expect(result.current.estados[1]).toBe('aprobada');
      expect(result.current.notas).toEqual({});
      expect(result.current.metasExamen).toEqual({});
      expect(result.current.metasGlobalizador).toEqual({});

      act(() => {
        result.current.setNotaMateria(1, { nota: 9, fecha: '2026-01-01', folio: '' });
        result.current.setPpsHoras(120);
        result.current.setPerfil({ nombre: 'Otro', legajo: '111' });
        result.current.setMetaExamen(2, { materiaId: 2, turnoId: 't1', fecha: '2026-07-10', hora: '09:00', notas: '' });
        result.current.setMetaGlobalizador(1, {
          id: 'g1',
          materiaId: 1,
          fecha: '2026-06-15',
          hora: '08:00',
          notas: '',
          estado: 'pendiente',
        });
        result.current.removeMetaExamen(2);
        result.current.resetAll();
        result.current.importBackupJson(JSON.stringify({ estados: { 3: 'aprobada' }, ppsHoras: 100 }));
      });

      expect(result.current.estados[1]).toBe('aprobada');
      expect(result.current.estados[3]).toBeUndefined();
      expect(result.current.ppsHoras).toBe(50);
      expect(result.current.perfil.nombre).toBe('Compañero');
      expect(result.current.notas).toEqual({});
      expect(result.current.metasExamen).toEqual({});
      expect(result.current.metasGlobalizador).toEqual({});

      act(() => {
        result.current.importSharedProgress();
      });

      expect(result.current.isViewingShared).toBe(false);
      expect(result.current.estados[1]).toBe('aprobada');
      expect(result.current.notas).toEqual({});
      expect(result.current.metasExamen).toEqual({});
      expect(result.current.metasGlobalizador).toEqual({});
    } finally {
      window.location.hash = '';
    }
  });

  it('degradar con setEstadoDirecto de aprobada a regular aplica cascada con opción Deshacer', () => {
    const { result } = renderHook(() => useTracker(), { wrapper });

    act(() => {
      result.current.setEstadoDirecto(1, 'aprobada');
    });
    act(() => {
      result.current.setEstadoDirecto(2, 'aprobada');
    });
    act(() => {
      result.current.setEstadoDirecto(18, 'regular'); // Economía requiere AM I (1) y Álgebra (2) aprobadas
    });
    expect(result.current.estados[18]).toBe('regular');

    let ok = false;
    act(() => {
      ok = result.current.setEstadoDirecto(1, 'regular');
    });

    expect(ok).toBe(true);
    expect(result.current.estados[1]).toBe('regular');
    expect(result.current.estados[18]).toBe('pendiente');
    const latestToast = result.current.toasts[result.current.toasts.length - 1];
    expect(latestToast?.action?.label).toMatch(/Deshacer/i);

    act(() => {
      latestToast?.action?.onClick();
    });

    expect(result.current.estados[1]).toBe('aprobada');
    expect(result.current.estados[18]).toBe('regular');
  });

  it('aprobarGlobalizador valida correlativas atómicamente y conserva meta si falla', () => {
    const { result } = renderHook(() => useTracker(), { wrapper });

    // Caso 1: #9 (AM II) sin correlativas previas -> debe fallar y conservar metaGlobalizador
    act(() => {
      result.current.setMetaGlobalizador(9, {
        id: 'glb-9',
        materiaId: 9,
        fecha: '2026-06-20',
        hora: '10:00',
        notas: '',
        estado: 'pendiente',
      });
    });

    let approved9 = true;
    act(() => {
      approved9 = result.current.aprobarGlobalizador(9);
    });
    expect(approved9).toBe(false);
    expect(result.current.estados[9] || 'pendiente').toBe('pendiente');
    expect(result.current.metasGlobalizador[9]?.estado).toBe('pendiente');

    // Caso 2: #1 (AM I) sí cumple correlativas -> regulariza y limpia la meta pendiente
    act(() => {
      result.current.setMetaGlobalizador(1, {
        id: 'glb-1',
        materiaId: 1,
        fecha: '2026-06-21',
        hora: '10:00',
        notas: '',
        estado: 'pendiente',
      });
    });

    let approved1 = false;
    act(() => {
      approved1 = result.current.aprobarGlobalizador(1);
    });
    expect(approved1).toBe(true);
    expect(result.current.estados[1]).toBe('regular');
    expect(result.current.metasGlobalizador[1]).toBeUndefined();
  });
});