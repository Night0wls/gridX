import React from 'react';
import { PlanningToolMode } from './planning';
import './bottomToolBar.css';

export interface PlanningBottomToolbarProps {
  readOnly?: boolean;
  activeTool: PlanningToolMode;
  onSelectTool: (tool: PlanningToolMode) => void;
  pendingWireSourceLabel?: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  children?: React.ReactNode;
}

interface ToolButtonConfig {
  mode: PlanningToolMode;
  label: string;
  swatchClass: string;
  activeClass: string;
}

const TOOL_BUTTONS: ToolButtonConfig[] = [
  {
    mode: 'select',
    label: 'Select',
    swatchClass: 'gx-tool-swatch--select',
    activeClass: 'is-active',
  },
  {
    mode: 'add-transformer',
    label: '+ Transformer',
    swatchClass: 'gx-tool-swatch--transformer',
    activeClass: 'is-active--transformer',
  },
  {
    mode: 'add-pole',
    label: '+ Pole',
    swatchClass: 'gx-tool-swatch--pole',
    activeClass: 'is-active--pole',
  },
  {
    mode: 'add-switch',
    label: '+ Switch',
    swatchClass: 'gx-tool-swatch--switch',
    activeClass: 'is-active--switch',
  },
  {
    mode: 'draw-line',
    label: 'Connect Wire',
    swatchClass: 'gx-tool-swatch--line',
    activeClass: 'is-active--line',
  },
  {
    mode: 'connect-home',
    label: 'Connect Home',
    swatchClass: 'gx-tool-swatch--home',
    activeClass: 'is-active--home',
  },
];

export const PlanningBottomToolbar: React.FC<PlanningBottomToolbarProps> = ({
  readOnly = false,
  activeTool,
  onSelectTool,
  pendingWireSourceLabel,
  canUndo,
  canRedo,
  onUndo,
  onRedo, children,
}) => {
  const getHintText = () => {
    if (activeTool === 'draw-line') {
      return pendingWireSourceLabel
        ? `From: ${pendingWireSourceLabel} → Click target asset`
        : 'Click source asset to start wire';
    }
    if (activeTool === 'add-transformer') return 'Click map to place transformer';
    if (activeTool === 'add-pole') return 'Click map to place pole';
    if (activeTool === 'add-switch') return 'Click map to place switch';
    if (activeTool === 'connect-home') return 'Click map to place home connection';
    return null;
  };

  const hintText = getHintText();

  return (
    <div
      className="gx-bottom-toolbar"
      role="toolbar"
      aria-label="Planning Mode Bottom Toolbar"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="gx-toolbar-group">
        {TOOL_BUTTONS.map((btn) => {
          const isActive = activeTool === btn.mode;
          return (
            <button
              key={btn.mode}
              disabled={readOnly && btn.mode !== 'select'}
              title={readOnly && btn.mode !== 'select' ? 'Choose an editable draft or create a new one' : undefined}
              type="button"
              onClick={() => onSelectTool(btn.mode)}
              className={`gx-tool-btn ${isActive ? btn.activeClass : ''}`}
              aria-pressed={isActive}
            >
              <span
                className={`gx-tool-swatch ${btn.swatchClass}`}
                aria-hidden="true"
              />
              <span>{btn.label}</span>
            </button>
          );
        })}
      </div>

      <div className="gx-toolbar-divider" aria-hidden="true" />

      <div className="gx-toolbar-group">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          className="gx-tool-btn"
          aria-label="Undo last planning action"
        >
          <span>Undo</span>
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          className="gx-tool-btn"
          aria-label="Redo planning action"
        >
          <span>Redo</span>
        </button>
      </div>

      {children}
      {hintText && (
        <>
          <div className="gx-toolbar-divider" aria-hidden="true" />
          <span className="gx-toolbar-hint">{hintText}</span>
        </>
      )}
    </div>
  );
};

export default PlanningBottomToolbar;