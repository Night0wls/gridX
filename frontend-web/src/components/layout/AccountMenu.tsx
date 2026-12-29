import React, { useEffect, useRef, useState } from 'react';
import { LogOut } from 'lucide-react';

interface AccountMenuProps {
  onSignOut: () => void;
}

/** "•••" button that opens the account menu, so one click never signs the user out. */
export const AccountMenu: React.FC<AccountMenuProps> = ({ onSignOut }) => {
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handleOutside = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setIsOpen(false);
      toggleRef.current?.focus();
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isOpen]);

  return (
    <div ref={menuRef} className="gx-account-menu">
      <button
        ref={toggleRef}
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        className="gx-more-btn"
        aria-label="Account options"
        aria-expanded={isOpen}
      >
        •••
      </button>

      {isOpen && (
        <div className="gx-account-popover">
          <button
            type="button"
            onClick={onSignOut}
            className="gx-account-item"
          >
            <LogOut size={14} strokeWidth={2} aria-hidden="true" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
};
