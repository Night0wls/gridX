import React, { useEffect, useRef, useState } from 'react';
import type { PlanningDraftRecord } from './planningService';

export interface DraftSwitcherModalProps {
  isOpen: boolean;
  initialMode?: 'switch' | 'create';
  activeDraftCode: string;
  drafts: PlanningDraftRecord[];
  isLoading?: boolean;
  onClose: () => void;
  onSelectDraft: (draftCode: string) => void;
  onCreateDraft: (draftCode: string, title?: string) => Promise<void>;
}

export const DraftSwitcherModal: React.FC<DraftSwitcherModalProps> = ({
  isOpen,
  initialMode = 'switch',
  activeDraftCode,
  drafts,
  isLoading = false,
  onClose,
  onSelectDraft,
  onCreateDraft,
}) => {
  const [newCode, setNewCode] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const codeInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setCreateError(null);
    if (initialMode === 'create') {
      codeInputRef.current?.focus();
    }
  }, [isOpen, initialMode]);

  if (!isOpen) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCode.trim().toUpperCase();
    if (!trimmed || isCreating) return;

    setIsCreating(true);
    setCreateError(null);
    try {
      await onCreateDraft(trimmed, newTitle.trim() || undefined);
      setNewCode('');
      setNewTitle('');
      onClose();
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : 'Unable to create draft.'
      );
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div
      className="gx-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Planning drafts"
      onClick={onClose}
    >
      <div className="gx-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="gx-modal-header">
          <h3>
            {initialMode === 'create'
              ? 'Create New Planning Draft'
              : 'Planning Drafts'}
          </h3>
          <button type="button" onClick={onClose} aria-label="Close modal">
            ×
          </button>
        </div>

        <form
          onSubmit={(e) => void handleCreate(e)}
          className="gx-create-draft-form"
        >
          <input
            ref={codeInputRef}
            type="text"
            placeholder="Draft code (e.g. DRAFT-MRT-2026-02)"
            value={newCode}
            onChange={(e) => setNewCode(e.target.value)}
            required
          />
          <input
            type="text"
            placeholder="Optional description"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
          />
          <button type="submit" disabled={isCreating || !newCode.trim()}>
            {isCreating ? 'Creating...' : 'Create & Switch'}
          </button>
        </form>

        {createError && (
          <div className="gx-draft-create-error" role="alert">
            {createError}
          </div>
        )}

        <div className="gx-draft-list">
          {isLoading ? (
            <div className="gx-draft-empty">Loading drafts...</div>
          ) : drafts.length === 0 ? (
            <div className="gx-draft-empty">No saved drafts found.</div>
          ) : (
            drafts.map((draft) => {
              const isCurrent = draft.draftCode === activeDraftCode;
              return (
                <button
                  key={draft.draftCode}
                  type="button"
                  onClick={() => {
                    onSelectDraft(draft.draftCode);
                    onClose();
                  }}
                  className={`gx-draft-item ${isCurrent ? 'is-active' : ''}`}
                >
                  <div>
                    <strong>{draft.draftCode}</strong>
                    {draft.title && <span> • {draft.title}</span>}
                  </div>
                  <span>{draft.itemCount ?? draft.items?.length ?? 0} items</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export default DraftSwitcherModal;