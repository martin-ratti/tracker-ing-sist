import React, { useEffect } from 'react';
import { useTracker } from '../../context/TrackerContext';
import { useHistoryBack } from '../../hooks/useHistoryBack';
import { useModalAnimation } from '../../hooks/useModalAnimation';
import { ElectivasContent } from './electivas/ElectivasContent';

export const ElectivasDrawer: React.FC = () => {
  const { electivasOpen, setElectivasOpen } = useTracker();
  const { isMounted, isVisible } = useModalAnimation(electivasOpen, 300);

  useHistoryBack(electivasOpen, () => setElectivasOpen(false));

  useEffect(() => {
    if (!electivasOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setElectivasOpen(false);
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [electivasOpen, setElectivasOpen]);

  if (!isMounted) return null;

  return (
    <div data-testid="electivas-drawer" className="hidden md:block fixed inset-0 z-50 overflow-hidden">
      <div
        className={`absolute inset-0 bg-black/65 backdrop-blur-sm transition-opacity duration-300 ease-out ${
          isVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        aria-hidden="true"
        onClick={() => setElectivasOpen(false)}
      />

      <div className="fixed inset-y-0 right-0 max-w-full flex pl-0 sm:pl-10 pointer-events-none">
        <div
          className={`w-full sm:w-screen max-w-xl 2xl:max-w-4xl 4k:max-w-5xl bg-(--bg-surface) border-l border-(--border-color) shadow-2xl flex flex-col pointer-events-auto transform transition-transform duration-300 ease-out ${
            isVisible ? 'translate-x-0' : 'translate-x-full'
          }`}
        >
          <ElectivasContent variant="drawer" onClose={() => setElectivasOpen(false)} />
        </div>
      </div>
    </div>
  );
};
