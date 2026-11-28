import { useEffect } from 'react';

export function useKeyboardShortcuts(shortcuts: Record<string, () => void>) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const contentEditableAttr = target?.getAttribute?.('contenteditable');
      const isEditable = Boolean(
        target?.isContentEditable ||
        contentEditableAttr === '' ||
        contentEditableAttr === 'true' ||
        contentEditableAttr === 'plaintext-only'
      );
      if (
        e.altKey ||
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        isEditable ||
        Boolean(document.querySelector('dialog[open]'))
      ) {
        return;
      }

      const key = e.key.toLowerCase();
      const combo = (e.ctrlKey || e.metaKey) ? `ctrl+${key}` : key;

      if (shortcuts[combo]) {
        e.preventDefault();
        shortcuts[combo]();
      }
    };

    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [shortcuts]);
}
