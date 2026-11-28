import React, { useState } from 'react';
import { useTracker } from '../../../context/TrackerContext';
import { MATERIAS_ELECTIVAS, MATERIAS_MAP, MATERIAS_TRONCALES } from '../../../data/plan2023';
import { X, Sparkles, CheckCircle2, Clock, BookOpen, ChevronLeft, FolderOpen, ExternalLink } from 'lucide-react';
import { DRIVE_ELECTIVAS_ROOT_URL, getDriveUrlForMateria, hasSpecificDriveFolder } from '../../../data/driveLinks';

interface ElectivasContentProps {
  variant: 'drawer' | 'mobile';
  onClose: () => void;
  onBack?: () => void;
}

export const ElectivasContent: React.FC<ElectivasContentProps> = ({ variant, onClose, onBack }) => {
  const {
    estadosElectivas,
    estados,
    toggleMateriaEstado,
    toggleElectivaEstado,
    esElectivaCursable,
    stats
  } = useTracker();

  const [nivelFilter, setNivelFilter] = useState<number | 'todos'>('todos');
  const isMobile = variant === 'mobile';

  const filteredElectivas = MATERIAS_ELECTIVAS.filter(
    e => nivelFilter === 'todos' || e.nivel === nivelFilter
  );

  const seminario = MATERIAS_TRONCALES.find(m => m.esAdusiSolo && m.id === 99);
  const showSeminario = Boolean(seminario && (!isMobile || nivelFilter === 'todos' || nivelFilter === 3));

  return (
    <>
      {/* Header del Panel */}
      <div className={isMobile
        ? 'p-3.5 sm:p-4 border-b border-(--border-color) bg-(--bg-elevated) shrink-0'
        : 'p-4 sm:p-5 border-b border-(--border-color) bg-(--bg-elevated)'
      }>
        {isMobile ? (
          <div className="flex items-center justify-between gap-2 mb-3">
            <button
              type="button"
              onClick={onBack}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-(--bg-surface) border border-(--border-color) text-xs font-mono font-bold text-(--text-body) hover:bg-(--bg-base) transition-colors min-h-9"
            >
              <ChevronLeft className="w-4 h-4 text-(--color-primary)" />
              <span>Menú</span>
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <div className="p-1.5 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0 text-left">
                <h3 className="font-syne font-bold text-xs sm:text-sm text-(--text-body) truncate">Materias Electivas</h3>
                <p className="text-[10px] font-mono text-slate-500 truncate">Plan 2023 · UTN FRRo</p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar panel"
              className="p-2 rounded-xl text-slate-400 hover:text-(--text-body) hover:bg-(--bg-surface) transition-colors min-w-9 min-h-9 flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-400">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-syne font-bold text-base sm:text-lg text-(--text-body) tracking-wide">
                  Materias Electivas
                </h2>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Plan 2023 · UTN FRRo
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar panel de electivas"
              className="p-2 rounded-xl text-slate-400 hover:text-(--text-body) hover:bg-(--bg-surface) active:scale-90 transition-all min-w-9 min-h-9 flex items-center justify-center shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        )}

        {/* Medidor de horas para Título */}
        <div className={isMobile
          ? 'bg-(--bg-surface) rounded-xl p-3 border border-(--border-color) space-y-2.5'
          : 'bg-(--bg-base) rounded-xl p-3.5 border border-(--border-color) space-y-3'
        }>
          <div>
            <div className="flex justify-between text-xs font-mono mb-1">
              <span className={`text-slate-500 dark:text-slate-300 font-semibold ${isMobile ? 'text-[11px]' : ''}`}>
                {isMobile ? 'Meta Ingeniería (20 hs):' : 'Meta de Ingeniería:'}
              </span>
              <span className="text-amber-600 dark:text-amber-400 font-bold whitespace-nowrap">
                {stats.horasElectivasAprobadas} / 20 hs ({Math.min(Math.round((stats.horasElectivasAprobadas / 20) * 100), 100)}%)
              </span>
            </div>
            <div className={`h-2 rounded-full ${isMobile ? 'bg-slate-200 dark:bg-slate-900 border border-(--border-color)' : 'bg-slate-200 dark:bg-slate-800'} overflow-hidden`}>
              <div
                className="h-full bg-linear-to-r from-amber-500 to-emerald-400 transition-all duration-500"
                style={{ width: `${Math.min((stats.horasElectivasAprobadas / 20) * 100, 100)}%` }}
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-(--border-color) text-[11px] font-mono text-slate-600 dark:text-slate-400">
            <span>Requisito ADUSI (4 hs):</span>
            {stats.horasElectivasAprobadas >= 4 ? (
              <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1 font-bold whitespace-nowrap">
                <CheckCircle2 className="w-3.5 h-3.5" /> Cumplido ({stats.horasElectivasAprobadas} hs)
              </span>
            ) : (
              <span className={`whitespace-nowrap ${isMobile ? 'text-amber-600 dark:text-amber-400 font-bold' : 'text-slate-600 dark:text-slate-400'}`}>
                Faltan {4 - stats.horasElectivasAprobadas} hs
              </span>
            )}
          </div>

          {!isMobile && (
            <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 italic bg-(--bg-base) p-1.5 rounded border border-(--border-color)">
              * Las horas que figuran en la grilla son las que suman directamente al total (Resolución Plan 2023).
            </div>
          )}
        </div>

        {/* Acceso a Carpeta de Electivas en Google Drive */}
        <a
          href={DRIVE_ELECTIVAS_ROOT_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={`${isMobile ? 'mt-2.5' : 'mt-3'} flex items-center justify-between p-2 rounded-xl border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/15 text-amber-700 dark:text-amber-300 font-mono text-xs transition-colors shadow-xs`}
          title="Abrir carpeta compartida de Electivas en Google Drive"
        >
          <span className="flex items-center gap-2 font-semibold">
            <FolderOpen className={`${isMobile ? 'w-3.5 h-3.5' : 'w-4 h-4'} text-amber-500`} />
            <span className={isMobile ? 'text-[11px]' : ''}>Carpeta de Electivas en Drive</span>
          </span>
          <ExternalLink className="w-3.5 h-3.5 opacity-70" />
        </a>

        {/* Filtros por nivel */}
        <div className={isMobile
          ? 'flex items-center gap-1 mt-3 font-mono text-xs overflow-x-auto no-scrollbar py-0.5'
          : 'flex items-center gap-1.5 mt-4 font-mono text-xs'
        }>
          <span className={isMobile
            ? 'text-slate-500 dark:text-slate-400 text-[10px] uppercase font-bold shrink-0 mr-1'
            : 'text-slate-600 dark:text-slate-400 text-[11px]'
          }>
            Nivel:
          </span>
          {(['todos', 2, 3, 4, 5] as const).map(nivel => (
            <button
              key={nivel}
              type="button"
              onClick={() => setNivelFilter(nivel)}
              className={`${isMobile ? 'px-2 py-1 rounded-lg text-[10px] shrink-0' : 'px-2.5 py-1 rounded-lg text-[11px]'} font-medium transition-colors ${
                nivelFilter === nivel
                  ? 'bg-amber-500/20 border border-amber-500/50 text-amber-900 dark:text-amber-300 font-bold shadow-sm'
                  : 'bg-(--bg-surface) border border-(--border-color) text-slate-600 dark:text-slate-400 hover:text-(--text-body) hover:bg-(--bg-base)'
              }`}
            >
              {nivel === 'todos' ? 'Todas' : `${nivel}º Año`}
            </button>
          ))}
        </div>
      </div>

      {/* Lista de Electivas y Seminario Integrador */}
      <div className={isMobile
        ? 'flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3 no-scrollbar overscroll-contain safe-bottom'
        : 'flex-1 overflow-y-auto p-5 space-y-4'
      }>
        {showSeminario && seminario && (() => {
          const estSem = estados[seminario.id] || 'pendiente';
          const reqRegOk = seminario.reqRegular.every(c => {
            const e = estados[c] || 'pendiente';
            return e === 'regular' || e === 'aprobada';
          });
          const reqAprOk = Array.isArray(seminario.reqAprobada)
            ? seminario.reqAprobada.every(c => (estados[c] || 'pendiente') === 'aprobada')
            : true;
          const puedeCursar = estSem === 'pendiente' && reqRegOk && reqAprOk;

          let cardStyle = 'bg-(--bg-elevated) border-pink-500/30 text-slate-600 dark:text-slate-300';
          let statusBadge = (
            <span className="text-[10px] px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-400 font-mono font-medium">
              Pendiente
            </span>
          );

          if (estSem === 'aprobada') {
            cardStyle = 'card-aprobada-theme text-(--text-body)';
            statusBadge = (
              <span
                className="text-[10px] px-2 py-0.5 rounded font-mono border flex items-center gap-1 font-medium"
                style={{
                  color: 'var(--color-aprobada)',
                  borderColor: 'var(--color-aprobada-border)',
                  backgroundColor: 'var(--color-aprobada-bg)'
                }}
              >
                <CheckCircle2 className="w-3 h-3" /> Aprobado
              </span>
            );
          } else if (estSem === 'regular') {
            cardStyle = 'card-regular-theme text-(--text-body)';
            statusBadge = (
              <span
                className="text-[10px] px-2 py-0.5 rounded font-mono border flex items-center gap-1 font-medium"
                style={{
                  color: 'var(--color-regular)',
                  borderColor: 'var(--color-regular-border)',
                  backgroundColor: 'var(--color-regular-bg)'
                }}
              >
                <Clock className="w-3 h-3" /> Regular
              </span>
            );
          } else if (puedeCursar) {
            cardStyle = 'card-cursable-theme glow-cursable-theme text-(--text-body)';
            statusBadge = (
              <span
                className="text-[10px] px-2 py-0.5 rounded font-mono border flex items-center gap-1 font-medium"
                style={{
                  color: 'var(--color-cursable)',
                  borderColor: 'var(--color-cursable-border)',
                  backgroundColor: 'var(--color-cursable-bg)'
                }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full animate-ping"
                  style={{ backgroundColor: 'var(--color-cursable)' }}
                />
                {' '}Cursable
              </span>
            );
          }

          return (
            <div className={isMobile ? 'space-y-1.5' : undefined}>
              <div className={`flex items-center ${isMobile ? 'gap-1.5 px-0.5' : 'gap-2 mb-2'}`}>
                <BookOpen className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400" />
                <span className={`${isMobile ? 'text-[10px]' : 'text-[11px]'} font-mono font-bold text-pink-700 dark:text-pink-300 uppercase tracking-wider`}>
                  Título Intermedio ADUSI
                </span>
              </div>
              <article
                className={`relative ${isMobile ? 'w-full text-left p-3 rounded-2xl transition-all duration-200 select-none shadow-xs' : 'p-4 rounded-xl card-interactive'} border hover:border-pink-500/40 ${cardStyle}`}
              >
                <button
                  type="button"
                  aria-label={`${seminario.nombreCompleto}, estado: ${estSem}. Presiona Enter para cambiar estado.`}
                  onClick={() => toggleMateriaEstado(seminario.id)}
                  className={`absolute inset-0 z-0 w-full h-full ${isMobile ? 'rounded-2xl' : 'rounded-xl'} cursor-pointer focus-visible:outline-2 focus-visible:outline-(--color-primary) focus-visible:outline-offset-2`}
                />
                <div className="relative z-10 pointer-events-none flex items-start justify-between gap-2 mb-1.5">
                  <div>
                    <span className={`${isMobile ? 'text-[9px] mr-1.5' : 'text-[10px] mr-2'} font-mono text-pink-600 dark:text-pink-400 font-bold`}>
                      3er NIVEL · ADUSI
                    </span>
                    <h3 className={`font-semibold ${isMobile ? 'text-xs font-syne' : 'text-sm font-mono'} leading-snug text-(--text-body) mt-0.5`}>
                      {seminario.nombreCompleto}
                    </h3>
                    <p className={`${isMobile ? 'text-[9px] text-slate-500 mt-0.5' : 'text-[10px] text-slate-600 dark:text-slate-400 mt-1'} font-mono`}>
                      Requerido para tramitar el título de ADUSI. No computa para Ingeniería.
                    </p>
                  </div>
                  <span className={`${isMobile ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-xs'} rounded bg-pink-500/10 border border-pink-500/30 text-pink-700 dark:text-pink-300 font-mono font-bold shrink-0 whitespace-nowrap`}>
                    {seminario.horas} hs
                  </span>
                </div>

                <div className="relative z-10 pointer-events-none flex items-center justify-between mt-2 pt-2 border-t border-(--border-color) text-[10px] font-mono">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-slate-600 dark:text-slate-400">Cuatrimestral</span>
                    <span className="text-slate-400 dark:text-slate-600">•</span>
                    {statusBadge}
                  </div>
                  <a
                    href={getDriveUrlForMateria(seminario.id, seminario.nivel)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="pointer-events-auto px-2 py-0.5 rounded text-pink-600 dark:text-pink-400 hover:bg-pink-500/10 transition-colors flex items-center gap-1 font-semibold focus-visible:outline-2 focus-visible:outline-(--color-primary) focus-visible:outline-offset-1"
                    title="Abrir carpeta de Drive del Seminario Integrador"
                    aria-label="Abrir carpeta de Drive del Seminario Integrador"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-pink-500" />
                    <span>Drive</span>
                  </a>
                </div>

                {/* Correlativas del Seminario (compartidas entre desktop y móvil) */}
                {(seminario.reqRegular.length > 0 || (Array.isArray(seminario.reqAprobada) && seminario.reqAprobada.length > 0)) && (
                  <div className={`relative z-10 pointer-events-none ${isMobile ? 'mt-2 pt-1.5 text-[9px]' : 'mt-2.5 pt-2 text-[10px]'} border-t border-(--border-color) font-mono space-y-1`}>
                    {seminario.reqRegular.length > 0 && (
                      <div className="text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-1">
                        <span className="text-slate-600 dark:text-slate-500 font-medium">Regulares:</span>
                        {seminario.reqRegular.map(reqId => {
                          const reqEst = estados[reqId] || 'pendiente';
                          const ok = reqEst === 'regular' || reqEst === 'aprobada';
                          return (
                            <span key={reqId} className={`px-1.5 py-0.5 rounded border ${ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-medium' : 'bg-slate-200/80 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-400'}`}>
                              {MATERIAS_MAP[reqId]?.nombre || `#${reqId}`}
                            </span>
                          );
                        })}
                      </div>
                    )}
                    {Array.isArray(seminario.reqAprobada) && seminario.reqAprobada.length > 0 && (
                      <div className="text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-1">
                        <span className="text-slate-600 dark:text-slate-500 font-medium">Aprobadas:</span>
                        {seminario.reqAprobada.map(reqId => {
                          const ok = (estados[reqId] || 'pendiente') === 'aprobada';
                          return (
                            <span key={reqId} className={`px-1.5 py-0.5 rounded border ${ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-medium' : 'bg-slate-200/80 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-400'}`}>
                              {MATERIAS_MAP[reqId]?.nombre || `#${reqId}`}
                            </span>
                          );
                        })}
                      </div>
                    )}
                    {Array.isArray(seminario.reqRendirAprobada) && (
                      <div className="text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-1 pt-1 border-t border-(--border-color)">
                        <span className="text-slate-600 dark:text-slate-500 font-medium">Para Rendir Final:</span>
                        <span className={`px-1.5 py-0.5 rounded border font-bold ${
                          seminario.reqRendirAprobada.every(id => (estados[id] || 'pendiente') === 'aprobada')
                            ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/15 border-amber-500/35 text-amber-800 dark:text-amber-300'
                        }`}>
                          Todo 1º, 2º y 3º año ({seminario.reqRendirAprobada.filter(id => (estados[id] || 'pendiente') === 'aprobada').length}/{seminario.reqRendirAprobada.length})
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </article>
            </div>
          );
        })()}

        {/* Divisor Electivas Optativas */}
        <div className={`flex items-center ${isMobile ? 'gap-1.5 pt-1 px-0.5' : 'gap-2 pt-1'}`}>
          <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
          <span className={`${isMobile ? 'text-[10px]' : 'text-[11px]'} font-mono font-bold text-amber-700 dark:text-amber-300 uppercase tracking-wider`}>
            Electivas Optativas
          </span>
        </div>

        {filteredElectivas.length === 0 ? (
          <p className={`${isMobile ? 'text-xs py-6' : 'text-sm py-8'} font-mono text-slate-600 italic text-center`}>
            No hay electivas disponibles para este nivel.
          </p>
        ) : (
          <div className={isMobile ? 'space-y-3' : 'grid grid-cols-1 2xl:grid-cols-2 gap-3.5'}>
            {filteredElectivas.map(e => {
              const est = estadosElectivas[e.id] || 'pendiente';
              const cursable = esElectivaCursable(e);

              let cardStyle = 'bg-(--bg-elevated) border-(--border-color) text-slate-600 dark:text-slate-300';
              let statusBadge = (
                <span className="text-[10px] px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-400 font-mono border border-slate-300 dark:border-slate-700/60 font-medium">
                  Pendiente
                </span>
              );

              if (est === 'aprobada') {
                cardStyle = 'card-aprobada-theme text-(--text-body)';
                statusBadge = (
                  <span
                    className="text-[10px] px-2 py-0.5 rounded font-mono border flex items-center gap-1 font-medium whitespace-nowrap"
                    style={{
                      color: 'var(--color-aprobada)',
                      borderColor: 'var(--color-aprobada-border)',
                      backgroundColor: 'var(--color-aprobada-bg)'
                    }}
                  >
                    <CheckCircle2 className="w-3 h-3" /> Aprobada (+{e.horas} hs)
                  </span>
                );
              } else if (est === 'regular') {
                cardStyle = 'card-regular-theme text-(--text-body)';
                statusBadge = (
                  <span
                    className="text-[10px] px-2 py-0.5 rounded font-mono border flex items-center gap-1 font-medium whitespace-nowrap"
                    style={{
                      color: 'var(--color-regular)',
                      borderColor: 'var(--color-regular-border)',
                      backgroundColor: 'var(--color-regular-bg)'
                    }}
                  >
                    <Clock className="w-3 h-3" /> Regular
                  </span>
                );
              } else if (cursable) {
                cardStyle = 'card-cursable-theme glow-cursable-theme text-(--text-body)';
                statusBadge = (
                  <span
                    className="text-[10px] px-2 py-0.5 rounded font-mono border flex items-center gap-1 font-medium whitespace-nowrap"
                    style={{
                      color: 'var(--color-cursable)',
                      borderColor: 'var(--color-cursable-border)',
                      backgroundColor: 'var(--color-cursable-bg)'
                    }}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full animate-ping"
                      style={{ backgroundColor: 'var(--color-cursable)' }}
                    />
                    {' '}Cursable
                  </span>
                );
              }

              return (
                <article
                  key={e.id}
                  className={`relative ${isMobile ? 'p-3 rounded-2xl transition-all duration-200 select-none shadow-xs hover:border-slate-400 dark:hover:border-slate-600' : 'p-4 rounded-xl card-interactive hover:border-slate-500/50'} border ${cardStyle}`}
                >
                  <button
                    type="button"
                    aria-label={`${e.nombre}, nivel ${e.nivel}, estado: ${est}. Presiona Enter para cambiar estado.`}
                    onClick={() => toggleElectivaEstado(e.id)}
                    className={`absolute inset-0 z-0 w-full h-full ${isMobile ? 'rounded-2xl' : 'rounded-xl'} cursor-pointer focus-visible:outline-2 focus-visible:outline-(--color-primary) focus-visible:outline-offset-2`}
                  />
                  <div className={`relative z-10 pointer-events-none flex items-start justify-between gap-2 ${isMobile ? 'mb-1' : 'mb-1.5'}`}>
                    <div>
                      <span className={`${isMobile ? 'text-[9px] mr-1.5' : 'text-[10px] mr-2'} font-mono text-amber-600 dark:text-amber-400 font-bold`}>
                        {e.nivel}º NIVEL
                      </span>
                      <h4 className={`font-semibold ${isMobile ? 'text-xs font-syne' : 'text-sm font-mono'} leading-snug text-(--text-body) mt-0.5`}>
                        {e.nombre}
                      </h4>
                    </div>

                    <div className="text-right shrink-0">
                      <span className={`${isMobile ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-xs'} rounded bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 font-mono font-bold whitespace-nowrap`}>
                        +{e.horas} hs
                      </span>
                    </div>
                  </div>

                  <div className="relative z-10 pointer-events-none flex items-center justify-between mt-2 pt-2 border-t border-(--border-color) text-[10px] font-mono">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-slate-500 dark:text-slate-400">{e.tipo} ({e.cuatrimestre})</span>
                      <span className="text-slate-400 dark:text-slate-600">•</span>
                      {statusBadge}
                    </div>
                    <a
                      href={getDriveUrlForMateria(e.id, e.nivel)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="pointer-events-auto px-2 py-0.5 rounded text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 transition-colors flex items-center gap-1 font-semibold focus-visible:outline-2 focus-visible:outline-(--color-primary) focus-visible:outline-offset-1"
                      title={hasSpecificDriveFolder(e.id) ? `Abrir carpeta de Drive de ${e.nombre}` : 'Abrir carpeta general de Electivas en Drive (sin carpeta propia)'}
                      aria-label={`Abrir carpeta de Drive de ${e.nombre}`}
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-amber-500" />
                      <span>Drive</span>
                    </a>
                  </div>

                  {(e.reqRegular.length > 0 || e.reqAprobada.length > 0) && (
                    <div className={`relative z-10 pointer-events-none ${isMobile ? 'mt-2 pt-1.5 text-[9px]' : 'mt-2.5 pt-2 text-[10px]'} border-t border-(--border-color) font-mono space-y-1`}>
                      {e.reqRegular.length > 0 && (
                        <div className="text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1">
                          <span className="font-semibold text-slate-600 dark:text-slate-400">Regulares:</span>
                          {e.reqRegular.map(reqId => {
                            const reqEst = estados[reqId] || 'pendiente';
                            const ok = reqEst === 'regular' || reqEst === 'aprobada';
                            return (
                              <span
                                key={reqId}
                                className={`px-1.5 py-0.5 rounded border ${
                                  ok
                                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-medium'
                                    : 'bg-slate-200/80 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-400'
                                }`}
                              >
                                {MATERIAS_MAP[reqId]?.nombre || `#${reqId}`}
                              </span>
                            );
                          })}
                        </div>
                      )}

                      {e.reqAprobada.length > 0 && (
                        <div className="text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1">
                          <span className="font-semibold text-slate-600 dark:text-slate-400">Aprobadas:</span>
                          {e.reqAprobada.map(reqId => {
                            const reqEst = estados[reqId] || 'pendiente';
                            const ok = reqEst === 'aprobada';
                            return (
                              <span
                                key={reqId}
                                className={`px-1.5 py-0.5 rounded border ${
                                  ok
                                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-medium'
                                    : 'bg-slate-200/80 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-400'
                                }`}
                              >
                                {MATERIAS_MAP[reqId]?.nombre || `#${reqId}`}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
};
