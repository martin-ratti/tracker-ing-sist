import React from 'react';
import { ElectivasContent } from './electivas/ElectivasContent';

interface MobileElectivasViewProps {
  onBack: () => void;
  onClose: () => void;
}

export const MobileElectivasView: React.FC<MobileElectivasViewProps> = ({ onBack, onClose }) => {
  return (
    <div className="flex flex-col h-full overflow-hidden animate-in fade-in duration-200">
      <ElectivasContent variant="mobile" onBack={onBack} onClose={onClose} />
    </div>
  );
};
