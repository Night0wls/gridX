import React from 'react';
import './bottomToolBar.css';
import { PlanningToolId } from './planning';
import { PLANNING_TOOLS } from './simulationEngine';

export interface BottomToolDockProps {
  activeTool: PlanningToolId;
  onSelectTool: (tool: PlanningToolId) => void;
  onShowDraft: () => void;
  onDeleteItem: () => void;
  canDeleteItem: boolean;
  draftCount: number;
  isDraftOpen?: boolean;
}

export const BottomToolDock: React.FC<BottomToolDockProps> = ({
  activeTool,
  onSelectTool,
  onShowDraft,
  onDeleteItem,
  canDeleteItem,
  draftCount,
  isDraftOpen = false,
}) => {
  return (
    <div
      className="gx-dock"
      role="toolbar"
      aria-label="Planning sandbox drawing and selection tools"
    >
      {PLANNING_TOOLS.map((tool) => {
        const isActive = activeTool === tool.id;
        return (
          <button
            key={tool.id}
            type="button"
            onClick={() => onSelectTool(tool.id)}
            aria-pressed={isActive}
            className={`gx-dock-btn ${isActive ? 'is-active' : ''}`}
          >
            <span className="gx-dock-label">{tool.label}</span>
          </button>
        );
      })}

      <span className="gx-dock-divider" aria-hidden="true" />

      <button
        type="button"
        onClick={onShowDraft}
        aria-pressed={isDraftOpen}
        className={`gx-dock-btn is-draft ${isDraftOpen ? 'is-draft-open' : ''}`}
      >
        <span className="gx-dock-plus" aria-hidden="true">
          +
        </span>
        <span className="gx-dock-label">Show draft</span>
        <span className="gx-dock-count">{draftCount}</span>
      </button>

      <button
        type="button"
        onClick={onDeleteItem}
        disabled={!canDeleteItem}
        className="gx-dock-btn is-delete"
        aria-label="Delete selected or latest draft item"
      >
        <span className="gx-dock-label">Delete item</span>
      </button>
    </div>
  );
};

export default BottomToolDock;