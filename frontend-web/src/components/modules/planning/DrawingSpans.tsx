import { metres } from './drawingRules';
import type {
  MapPoint,
  PlannedGridItem,
  PlanningWireConnection,
} from './planning';
import type { DrawingMap } from './useDrawingMap';

type Props = {
  map: DrawingMap;
  wires: PlanningWireConnection[];
  showConductors: boolean;
  selectable: boolean;
  selected?: PlanningWireConnection;
  source?: PlannedGridItem;
  cursor: MapPoint | null;
  limit: number | null;
  distance: number | null;
  onPick: (id: string) => void;
  onInspect: (id: string) => void;
};

export function DrawingSpans({
  map,
  wires,
  showConductors,
  selectable,
  selected,
  source,
  cursor,
  limit,
  distance,
  onPick,
  onInspect,
}: Props) {
  const { all, visible, positions, moving, location } = map;
  const end = cursor && location(cursor);
  return (
    <svg className="plan-spans" aria-label="Planned connections">
      {wires.map(w => {
        const a = all.get(w.fromAssetId),
          b = all.get(w.toAssetId);
        if (!a || !b) return null;
        const span = a.kind === 'pole' && b.kind === 'pole';
        if (span ? !showConductors : !visible(b)) return null;
        const u = positions.get(a.id)!,
          v = positions.get(b.id)!;
        const d = span
          ? metres(
              moving?.id === a.id ? moving.position : a.position,
              moving?.id === b.id ? moving.position : b.position
            )
          : null;
        const coords = { x1: u.x, y1: u.y, x2: v.x, y2: v.y };
        return (
          <g
            key={w.id}
            tabIndex={span ? 0 : undefined}
            role={span ? 'button' : undefined}
            aria-label={span ? 'Select conductor ' + w.id : undefined}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onPick(w.id);
              }
            }}
            onClick={() => onPick(w.id)}
            onContextMenu={e => {
              e.preventDefault();
              onInspect(w.id);
            }}
          >
            {span && (
              <line
                {...coords}
                stroke={selected === w ? '#93c5fd' : 'transparent'}
                strokeWidth={14}
                style={{
                  pointerEvents: selectable ? 'stroke' : 'none',
                  cursor: 'pointer',
                }}
              />
            )}
            <line
              {...coords}
              stroke={
                limit != null && d != null && d > limit ? '#b91c1c' : '#7c3aed'
              }
              strokeWidth={span ? 3 : 1.7}
              strokeDasharray={w.kind === 'service_drop' ? '4 5' : undefined}
            />
            {d != null && (
              <text x={(u.x + v.x) / 2} y={(u.y + v.y) / 2 - 10}>
                {d.toFixed(1)} m
              </text>
            )}
          </g>
        );
      })}
      {source && end && (
        <g>
          <line
            x1={positions.get(source.id)?.x}
            y1={positions.get(source.id)?.y}
            x2={end.x}
            y2={end.y}
            stroke={
              distance != null && limit != null && distance > limit
                ? '#dc2626'
                : '#7c3aed'
            }
            strokeWidth={2}
            strokeDasharray="5 4"
          />
          {distance != null && (
            <text x={end.x} y={end.y - 18}>
              {distance.toFixed(1)} m
            </text>
          )}
        </g>
      )}
    </svg>
  );
}
