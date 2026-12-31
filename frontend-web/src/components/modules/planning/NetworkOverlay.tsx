import { GridAssetIcon } from '../../common/GridAssetIcon';
import { PLANNING_MARKER_SIZE } from './drawingRules';
import { normalizeAssetKind } from '../../common/gridAssetSvg';
import type { GisMapViewport } from '../gis/GisMap';
import type { PlanningLayerToggles } from './planning';

type XY = [number, number];
const radius = PLANNING_MARKER_SIZE / 2;
type Feature = {
  id:string; properties: { start_pole_id?:string; end_pole_id?:string; asset_type: string; code?: string; meter_no?: string; is_draft: boolean; draft_id?: string };
  geometry: {type: 'Point'; coordinates: XY} | {type: 'LineString'; coordinates: XY[]} | null;
};
export type Overlay = { id: string; code: string; features: Feature[] };
export function layerKey(kind:string) {
  return (kind === 'SWITCH' ? 'switches' : kind.toLowerCase() + 's') as keyof PlanningLayerToggles;
}

export function NetworkOverlay({ overlay, viewport, layers, selected, onPick }: {
  selected:string|null; onPick:(id:string|null)=>void;
  overlay: Overlay; viewport?: GisMapViewport | null; layers: PlanningLayerToggles;
}) {
  if (!viewport) return null;
  const project = ([x,y]:XY) => viewport.projectLngLat(x,y);
  const visible = overlay.features.filter(({properties:p}) =>
    layers[layerKey(p.asset_type)] && (!p.is_draft || p.draft_id === overlay.id))
    .sort((a,b)=>Number(a.geometry?.type==='Point')-Number(b.geometry?.type==='Point'));
  return <svg aria-label={overlay.id?'Live network and selected draft':'Approved network assets'} width="100%" height="100%"
    style={{position:'absolute', inset:0, pointerEvents:'none', zIndex: 6}}>
    {[false, true].map(staged => <g key={String(staged)} >
      {visible.map(({id,properties:p, geometry:g}, index) => {
        if (!g || p.is_draft !== staged) return null;
        const color = staged ? '#7C3AED' : '#059669';
        const pick = staged ? {style:{cursor:'pointer',pointerEvents:'auto' as const},
          onClick:(e:React.MouseEvent)=>{e.stopPropagation();onPick(selected===id?null:id);}} : {};
        if (g.type === 'Point') {
          const xy = project(g.coordinates);
          if (!xy) return null;
          const x = xy.xPercent + '%', y = xy.yPercent + '%';
          return <svg key={id} x={x} y={y} width={1} height={1} overflow="visible"
            data-planning-asset={id} {...pick}>
            <title>{p.code || p.meter_no || p.asset_type}</title>
            <circle r={14} fill="transparent" />
            <g transform={`translate(${-radius} ${-radius})`}>
              <circle cx={radius} cy={radius} r={selected===id?radius+3:radius} fill="white"
                stroke={color} strokeWidth={selected===id?3:1.5}/>
              <GridAssetIcon kind={normalizeAssetKind(p.asset_type)} size={PLANNING_MARKER_SIZE}
                color={color} state={staged?'draft':'normal'}/>
            </g>
          </svg>;
        }
        if (g.type !== 'LineString') return null;
        const coords = g.coordinates.map(project);
        return <g key={index} {...pick}>{coords.map((b,i) => {
          const a = coords[i-1];
          return a && b && <line key={i} x1={a.xPercent+'%'} y1={a.yPercent+'%'}
            x2={b.xPercent+'%'} y2={b.yPercent+'%'} stroke={color} strokeWidth={selected===id?8:staged ? 4 : 2}/>;
        })}</g>;
      })}
    </g>)}
  </svg>;
}
