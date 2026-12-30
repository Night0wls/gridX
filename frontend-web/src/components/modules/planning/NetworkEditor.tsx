import type { PlannedGridItem, PlanningWireConnection } from './planning';

const defaults = {
  POLE: { feeder_code: '', pole_type: 'SPUN_CONCRETE', status: 'GOOD', height_meters: null },
  TRANSFORMER: { pole_code: '', rated_kva: 0, primary_voltage_v: null, secondary_voltage_v: null },
  SWITCH: { pole_code: '', switch_type: 'AIR_BREAK_SWITCH', normal_state: 'CLOSED',
    current_state: 'CLOSED', rated_current_amps: null },
  CONDUCTOR: { start_pole_code: '', end_pole_code: '', voltage_level: '400V_LV', conductor_type: 'ABC_70MM' },
  METER: { transformer_code: '', customer_name: '', account_no: '', contract_demand_kva: 0,
    tariff_category: 'DOMESTIC', priority_level: 'STANDARD', is_critical: false, is_energized: true },
};
type Kind = keyof typeof defaults;
type ElementInput = {
  element_type: Kind; code: string;
  properties: Record<string, string | number | boolean | null>;
  geometry?: {type: string; coordinates: number[] | number[][]} | null;
};
export type DraftInput = {draft_name: string; description: string | null; staged_elements: ElementInput[]};
const choices: Record<string,string[]> = {
  pole_type: ['SPUN_CONCRETE','TUBULAR_STEEL','WOODEN','LATTICE'],
  status: ['GOOD','DAMAGED','NEEDS_REPLACEMENT'],
  normal_state: ['CLOSED','OPEN'], current_state: ['CLOSED','OPEN'],
  switch_type: ['AIR_BREAK_SWITCH','DDLO_FUSE','AUTO_RECLOSER','LOAD_BREAK_SWITCH'],
  voltage_level: ['400V_LV','11kV','33kV'],
  conductor_type: ['ABC_70MM','ABC_50MM','BARE_ALL_ALUMINIUM','COPPER'],
  tariff_category: ['DOMESTIC','COMMERCIAL','INDUSTRIAL','RELIGIOUS'],
  priority_level: ['STANDARD','HIGH_PRIORITY_HOSPITAL','HIGH_PRIORITY_WATER_PUMP'],
};
function make(kind: Kind, code = ''): ElementInput {
  return {element_type:kind, code, properties:{...defaults[kind]},
    geometry: kind === 'POLE' || kind === 'METER' ? {type:'Point',coordinates:[]} : null};
}

export function fromCanvas(code:string, items:PlannedGridItem[], wires:PlanningWireConnection[]) {
  const byId = new Map(items.map(i => [i.id,i]));
  const connected = (item:PlannedGridItem) => wires.flatMap(w =>
    w.fromAssetId === item.id ? [byId.get(w.toAssetId)] : w.toAssetId === item.id ? [byId.get(w.fromAssetId)] : []);
  const elements = items.filter(item=>!item.liveReference).map(item => {
    const kind = ({pole:'POLE', transformer:'TRANSFORMER', switch:'SWITCH', home_connection:'METER',
      line:'CONDUCTOR'} as const)[item.kind];
    const e = make(kind,item.generatedAssetId);
    const {lat,lng} = item.position;
    if (kind !== 'CONDUCTOR' && lng != null && lat != null) e.geometry = {type:'Point',coordinates:[lng,lat]};
    if(kind==='POLE'){
      e.properties.feeder_code=item.feederCode||'';
      if(item.poleType)e.properties.pole_type=item.poleType;
    }
    const links = connected(item);
    if(kind==='SWITCH'){
      e.properties.switch_type=item.switchType||'AIR_BREAK_SWITCH';
      e.properties.normal_state=e.properties.current_state=item.switchState||'CLOSED';
    }
    if (kind === 'TRANSFORMER' || kind === 'SWITCH') {
      e.properties.pole_code = links.find(i => i?.kind === 'pole')?.generatedAssetId || '';
      if(item.sourceAssetId===links.find(i=>i?.kind==='pole')?.id)delete e.geometry;
      if (kind === 'TRANSFORMER') {
        e.properties.rated_kva = item.capacityKva;
        e.properties.primary_voltage_v=item.voltageSpec==='33kV'?33000:11000;
        e.properties.secondary_voltage_v=400;
      }
    }
    if (kind === 'METER') {
      const tx = links.find(i => i?.kind === 'transformer') ||
        links.flatMap(i => i?.kind === 'pole' ? connected(i) : []).find(i => i?.kind === 'transformer');
      e.properties.transformer_code = tx?.generatedAssetId || '';
      e.properties.contract_demand_kva = item.capacityKva;
    }
    return e;
  });
  for (const w of wires) {
    const a = byId.get(w.fromAssetId), b = byId.get(w.toAssetId);
    if (a?.kind !== 'pole' || b?.kind !== 'pole') continue;
    const span = make('CONDUCTOR',w.id.toUpperCase());
    span.properties.start_pole_code = a.generatedAssetId;
    span.properties.end_pole_code = b.generatedAssetId;
    span.properties.voltage_level = w.voltage ?? (w.kind === 'mv_line' ? '11kV' : '400V_LV');
    if(w.conductorType)span.properties.conductor_type=w.conductorType;
    elements.push(span);
  }
  return {draft_name:code, description:null, staged_elements:elements};
}

export function NetworkEditor({data,change}:{data:DraftInput; change:(d:DraftInput)=>void}) {
  const rows = data.staged_elements;
  const update = (i:number, edit:Partial<ElementInput>) =>
    change({...data,staged_elements:rows.map((e,j) => i === j ? {...e,...edit} : e)});
  return <>
    <label>Draft name<input required maxLength={150} value={data.draft_name}
      onChange={e=>change({...data,draft_name:e.target.value})}/></label>
    <label>Description<textarea maxLength={1000} value={data.description ?? ''}
      onChange={e=>change({...data,description:e.target.value || null})}/></label>
    <p>Check codes, coordinates and equipment ratings before saving. Use live or same-draft references.</p>
    {rows.map((row,i) => <details key={i}>
      <summary>{row.element_type} · {row.code || 'New asset'}</summary>
      <label>Code<input required maxLength={row.element_type === 'CONDUCTOR' ? 50 : 30}
        value={row.code} onChange={e=>update(i,{code:e.target.value})}/></label>
      {row.geometry?.type === 'Point' && ['Longitude','Latitude'].map((label,j) =>
        <label key={label}>{label}<input type="number" step="any" required min={j ? -90 : -180} max={j ? 90 : 180}
          value={row.geometry?.coordinates[j] as number ?? ''} onChange={e=>{
            const coords = [...row.geometry!.coordinates] as number[];
            if (!e.target.value) delete coords[j];
            else coords[j] = Number(e.target.value);
            update(i,{geometry:{type:'Point',coordinates:coords}});
          }}/></label>)}
      {row.geometry && !['POLE','METER'].includes(row.element_type) &&
        <button type="button" onClick={()=>update(i,{geometry:null})}>Use pole geometry</button>}
      {Object.entries(row.properties).map(([key,value])=>{
        const set = (v:typeof value) => update(i,{properties:{...row.properties,[key]:v}});
        const numeric = typeof value === 'number' || value === null;
        const optional = ['height_meters','primary_voltage_v','secondary_voltage_v','rated_current_amps'].includes(key);
        return <label key={key}>{key.replace(/_/g,' ')}
          {typeof value === 'boolean' ? <input type="checkbox" checked={value} onChange={e=>set(e.target.checked)}/> :
          choices[key] ? <select value={String(value)} onChange={e=>set(e.target.value)}>
            {choices[key].map(c=><option key={c}>{c}</option>)}</select> :
          <input required={!optional} type={numeric ? 'number':'text'} value={value ?? ''}
            step={numeric ? 'any' : undefined} min={numeric ? 0.000001 : undefined}
            onChange={e=>set(numeric ? e.target.value ? Number(e.target.value) : null : e.target.value)}/>}
        </label>;
      })}
      <button type="button" onClick={()=>change({...data,staged_elements:rows.filter((_,j)=>i!==j)})}>Remove from form</button>
    </details>)}
    <select aria-label="Add network element" value="" onChange={e=>{
      change({...data,staged_elements:[...rows,make(e.target.value as Kind)]});
    }}><option disabled value="">+ Add network element</option>
      {Object.keys(defaults).map(k=><option key={k}>{k}</option>)}</select>
  </>;
}
