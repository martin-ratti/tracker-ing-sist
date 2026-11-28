import React, { useState, useRef, useEffect } from 'react';
import { Search, X, Crosshair } from 'lucide-react';
import { MATERIAS_GRAFO } from './graphDependencies';
import type { EstadoMateria } from '../../../types/plan';
import { normalizeText, matchesMateriaSearch } from '../../../utils/materiaSearch';

interface GraphSearchBarProps {
  onSelectSubject: (id: number) => void;
  estados: Record<number, EstadoMateria>;
}

export const GraphSearchBar: React.FC<GraphSearchBarProps> = ({ onSelectSubject, estados }) => {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const itemsRef = useRef<(HTMLButtonElement | null)[]>([]);

  const cleanQuery = normalizeText(query);

  const filtered = cleanQuery
    ? MATERIAS_GRAFO.filter(m => matchesMateriaSearch(m, query)).slice(0, 7)
    : [];

  const [prevCleanQuery, setPrevCleanQuery] = useState(cleanQuery);
  if (prevCleanQuery !== cleanQuery) {
    setPrevCleanQuery(cleanQuery);
    setSelectedIndex(0);
  }

  // Asegurar que el elemento seleccionado esté visible en el scroll
  useEffect(() => {
    if (isOpen && itemsRef.current[selectedIndex]) {
      const el = itemsRef.current[selectedIndex];
      if (typeof el?.scrollIntoView === 'function') {
        el.scrollIntoView({
          block: 'nearest'
        });
      }
    }
  }, [selectedIndex, isOpen]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleSelect = (id: number) => {
    onSelectSubject(id);
    setQuery('');
    setIsOpen(false);
    setSelectedIndex(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen || filtered.length === 0) {
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && filtered.length > 0) {
        e.preventDefault();
        setIsOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => (prev + 1) % filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => (prev - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[selectedIndex] || filtered[0];
      if (target) {
        handleSelect(target.id);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative z-20 w-48 sm:w-64 2xl:w-80 4k:w-96 font-mono text-xs 2xl:text-sm">
      <div className="relative">
        <Search className="absolute left-2.5 2xl:left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 2xl:w-4.5 2xl:h-4.5 text-slate-400 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={e => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder="Enfocar materia..."
          aria-label="Buscar materia para enfocar en el grafo"
          className="w-full bg-(--bg-surface)/90 backdrop-blur-md border border-(--border-color) rounded-xl 2xl:rounded-2xl pl-8 2xl:pl-10.5 pr-7 2xl:pr-9 py-1.5 2xl:py-2.5 text-xs 2xl:text-sm text-(--text-body) placeholder:text-slate-500 focus:outline-none focus:border-(--color-primary) shadow-lg transition-colors"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setIsOpen(false);
              setSelectedIndex(0);
            }}
            aria-label="Limpiar búsqueda"
            className="absolute right-2 2xl:right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-(--text-body)"
          >
            <X className="w-3.5 h-3.5 2xl:w-4.5 2xl:h-4.5" />
          </button>
        )}
      </div>

      {isOpen && filtered.length > 0 && (
        <div 
          role="listbox" 
          aria-label="Sugerencias de materias"
          className="absolute top-full left-0 right-0 mt-1.5 2xl:mt-2 bg-(--bg-surface) border border-(--border-color) rounded-xl 2xl:rounded-2xl shadow-2xl overflow-hidden py-1 2xl:py-1.5 divide-y divide-(--border-color) max-h-72 2xl:max-h-96 overflow-y-auto"
        >
          {filtered.map((m, idx) => {
            const est = estados[m.id] || 'pendiente';
            const isSelected = idx === selectedIndex;
            return (
              <button
                key={m.id}
                ref={el => { itemsRef.current[idx] = el; }}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => handleSelect(m.id)}
                onMouseEnter={() => setSelectedIndex(idx)}
                className={`w-full px-3 2xl:px-4 py-2 2xl:py-2.5 text-left transition-colors flex items-center justify-between gap-2 group cursor-pointer ${
                  isSelected 
                    ? 'bg-(--bg-elevated) ring-1 ring-inset ring-(--color-primary)/50 text-(--color-primary)' 
                    : 'hover:bg-(--bg-elevated)'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-semibold text-(--text-body) group-hover:text-(--color-primary) truncate">
                    {m.nombreCompleto || m.nombre}
                  </div>
                  <div className="text-[10px] 2xl:text-xs text-slate-500">
                    {m.nivel}º Año · #{m.id}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 2xl:gap-2 shrink-0">
                  <span className={`text-[9px] 2xl:text-[11px] px-1.5 2xl:px-2 py-0.2 2xl:py-0.5 rounded border font-semibold ${
                    est === 'aprobada'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      : est === 'regular'
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-500 border-(--border-color)'
                  }`}>
                    {est}
                  </span>
                  <Crosshair className="w-3.5 h-3.5 2xl:w-4 2xl:h-4 text-slate-400 group-hover:text-(--color-primary)" />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
