import React, { useEffect, useRef, useState } from 'react';
import { useUI, type ToastItem } from '../../context/UIContext';
import { X } from 'lucide-react';

const VARIANT_STYLES: Record<ToastItem['variant'], { border: string; dot: string; bg: string }> = {
  success: {
    border: 'border-l-(--color-aprobada)',
    dot: 'bg-(--color-aprobada)',
    bg: 'shadow-[0_8px_30px_rgba(0,0,0,0.7),0_0_12px_var(--color-aprobada-glow)]'
  },
  warning: {
    border: 'border-l-(--color-regular)',
    dot: 'bg-(--color-regular)',
    bg: 'shadow-[0_8px_30px_rgba(0,0,0,0.7),0_0_12px_var(--color-regular-glow)]'
  },
  error: {
    border: 'border-l-rose-500',
    dot: 'bg-rose-500',
    bg: 'shadow-[0_8px_30px_rgba(0,0,0,0.7),0_0_12px_rgba(244,63,94,0.4)]'
  },
  info: {
    border: 'border-l-(--color-primary)',
    dot: 'bg-(--color-primary)',
    bg: 'shadow-[0_8px_30px_rgba(0,0,0,0.7),0_0_15px_var(--color-primary-glow)]'
  }
};

const SingleToast: React.FC<{
  toast: ToastItem;
  onDismiss: (id: string) => void;
  popoverId: string;
}> = ({ toast, onDismiss, popoverId }) => {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    timerRef.current = setTimeout(() => {
      onDismiss(toast.id);
    }, toast.duration);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [toast.id, toast.duration, onDismiss, paused]);

  const style = VARIANT_STYLES[toast.variant];

  return (
    <div
      role="alert"
      tabIndex={0}
      onClick={() => onDismiss(toast.id)}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setPaused(false);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onDismiss(toast.id);
        }
      }}
      className={`toast-item relative w-full sm:w-auto text-left bg-(--bg-surface)/95 backdrop-blur-md border border-(--border-color) border-l-4 ${style.border} text-(--text-body) px-4 py-2.5 rounded-lg text-xs md:text-sm font-mono flex items-center justify-between gap-3 sm:gap-4 transition-all duration-200 hover:scale-[1.01] ${style.bg} animate-in fade-in slide-in-from-bottom-3 cursor-pointer shadow-lg`}
    >
      <div className="flex items-center gap-2 flex-1 min-w-0">
        <span aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 animate-pulse ${style.dot}`} />
        <span className="flex-1 whitespace-normal sm:whitespace-nowrap">{toast.message}</span>
      </div>

      {toast.action && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toast.action?.onClick();
            onDismiss(toast.id);
          }}
          className="px-2.5 py-1 rounded bg-(--bg-elevated) hover:bg-(--bg-base) border border-(--border-color) text-xs font-bold text-(--color-primary) transition-all active:scale-95 shrink-0 cursor-pointer shadow-xs"
        >
          {toast.action.label}
        </button>
      )}

      <button
        type="button"
        {...(typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function'
          ? { popoverTarget: popoverId, popoverTargetAction: 'hide' }
          : {})}
        onClick={(e) => {
          e.stopPropagation();
          onDismiss(toast.id);
        }}
        aria-label="Cerrar notificación"
        className="p-1 rounded-md text-slate-400 hover:text-(--text-body) hover:bg-(--bg-elevated) transition-colors shrink-0 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>

      <div
        aria-hidden="true"
        className="toast-progress-bar absolute bottom-0 left-0 h-0.5 rounded-full bg-(--text-body)/30"
        style={{
          animation: `shrinkBar ${toast.duration}ms linear forwards`,
          animationPlayState: paused ? 'paused' : 'running'
        }}
      />
    </div>
  );
};

export const Toast: React.FC = () => {
  const { toasts, dismissToast } = useUI();
  const popoverRef = useRef<HTMLDivElement>(null);
  const announcedIdsRef = useRef<Set<string>>(new Set());
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const popoverId = 'toast-notifications-region';

  useEffect(() => {
    const el = popoverRef.current;
    if (!el) return;

    if (toasts.length > 0) {
      if (typeof el.showPopover === 'function') {
        try {
          if (el.matches(':popover-open')) {
            el.hidePopover();
          }
          el.showPopover();
        } catch {
          // Ignorar en entornos sin soporte completo del top-layer
        }
      }

      const latest = toasts[toasts.length - 1];
      if (latest && !announcedIdsRef.current.has(latest.id)) {
        announcedIdsRef.current.add(latest.id);
        const docWithNotify = document as Document & { ariaNotify?: (msg: string) => void };
        if (typeof docWithNotify.ariaNotify === 'function') {
          docWithNotify.ariaNotify(
            latest.action ? `${latest.message}. Acciones disponibles` : latest.message
          );
        }
      }
    } else {
      announcedIdsRef.current.clear();
      if (typeof el.hidePopover === 'function') {
        try {
          if (el.matches(':popover-open')) {
            el.hidePopover();
          }
        } catch {
          // Ignorar
        }
      }
    }
  }, [toasts]);

  const handleDismiss = (id: string) => {
    const region = popoverRef.current;
    const wasFocusedInside = Boolean(
      region && document.activeElement && region.contains(document.activeElement)
    );
    if (!wasFocusedInside && document.activeElement instanceof HTMLElement) {
      prevFocusRef.current = document.activeElement;
    }

    dismissToast(id);

    if (wasFocusedInside) {
      requestAnimationFrame(() => {
        const remainingClose = region?.querySelector<HTMLButtonElement>('button[aria-label="Cerrar notificación"]');
        if (remainingClose) {
          remainingClose.focus();
        } else if (prevFocusRef.current?.isConnected) {
          prevFocusRef.current.focus();
        }
      });
    }
  };

  const supportsPopover =
    typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';

  return (
    <div
      id={popoverId}
      ref={popoverRef}
      role="region"
      aria-label="Notificaciones"
      aria-live="polite"
      {...(supportsPopover ? ({ popover: 'manual' } as Record<string, string>) : {})}
      className={`toast-popover-region flex flex-col-reverse gap-2 w-auto max-w-[calc(100vw-2rem)] sm:max-w-2xl md:max-w-3xl px-2 sm:px-4 safe-bottom items-center ${
        toasts.length === 0 ? 'pointer-events-none hidden' : 'pointer-events-auto'
      }`}
    >
      {toasts.map(toast => (
        <SingleToast
          key={toast.id}
          toast={toast}
          onDismiss={handleDismiss}
          popoverId={popoverId}
        />
      ))}
    </div>
  );
};
