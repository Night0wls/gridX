import { MousePointer2, Waypoints, Trash2 } from 'lucide-react';
import { GridAssetIcon } from '../../common/GridAssetIcon';
import type { PlanningToolMode } from './planning';
import './bottomToolBar.css';

const tools = [
  ['select', 'Select', null, '#0b57d0'],
  ['add-pole', 'Pole', 'pole', '#0b57d0'],
  ['draw-line', 'Conductor', null, '#7c3aed'],
  ['add-switch', 'Switch', 'switch', '#b45309'],
  ['add-transformer', 'Transformer', 'transformer', '#0284c7'],
  ['connect-home', 'Meter', 'meter', '#059669'],
] as const;

export function PlanningBottomToolbar({
  activeTool,
  allowed,
  onSelectTool,
  onDelete,
  canDelete,
}: {
  activeTool: PlanningToolMode;
  allowed: Record<PlanningToolMode, boolean>;
  onSelectTool: (tool: PlanningToolMode) => void;
  onDelete: () => void;
  canDelete: boolean;
}) {
  return (
    <div className="plan-dock" role="group" aria-label="Planning tools">
      {tools.map(([tool, label, kind, color]) => (
        <button
          key={tool}
          disabled={!allowed[tool]}
          title={
            allowed[tool]
              ? label
              : tool === 'connect-home'
                ? 'Select a transformer first'
                : 'Select an eligible pole without conflicting equipment'
          }
          aria-pressed={tool === activeTool}
          onClick={() => onSelectTool(tool)}
        >
          {kind ? (
            <GridAssetIcon size={20} kind={kind} color={color} />
          ) : tool === 'select' ? (
            <MousePointer2 size={18} />
          ) : (
            <Waypoints size={18} color={color} />
          )}
          {label}
        </button>
      ))}
      <button className="remove" disabled={!canDelete} onClick={onDelete}>
        <Trash2 size={18} />
        Delete asset
      </button>
    </div>
  );
}
export default PlanningBottomToolbar;
