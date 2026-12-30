import {connectedPoles} from './drawingRules';
import { useEffect, useMemo, useState } from 'react';
import { planningErrorMessage, apiFetch } from './planningApi';
import { fromCanvas, type DraftInput } from './NetworkEditor';
import type { PlanningHistorySnapshot } from './planning';
import { evaluateDraftValidation } from './networkRules';
import type { PlanningFeasibility } from './networkRules';

type LivePoint = {
  properties: {asset_type:string; is_draft:boolean; feeder_code?:string};
  geometry?: {type:string;coordinates:number[]};
};

async function calculate(data:DraftInput) {
  // Nearest live feeder is an estimate for preview only. The approval form
  // still requires the engineer to provide the real connection details.
  const missing = data.staged_elements.filter(e=>e.element_type==='POLE' && !e.properties.feeder_code);
  if (missing.length) {
    const {features} = await apiFetch<{features:LivePoint[]}>('/gis/layers');
    const poles = features.filter(p=>p.properties.asset_type==='POLE' && p.properties.is_draft===false &&
      p.properties.feeder_code && p.geometry?.type==='Point');
    for (const pole of missing) {
      const [lng,lat] = pole.geometry!.coordinates as number[];
      let best = Infinity;
      for (const p of poles) {
        const [x,y] = p.geometry!.coordinates;
        const dist = Math.hypot((lng-x)*Math.cos(lat*Math.PI/180),lat-y);
        if (dist < best) { best=dist; pole.properties.feeder_code=p.properties.feeder_code!; }
      }
      if (!pole.properties.feeder_code) throw new Error('A live feeder and map coordinates are needed to check this pole.');
    }
  }
  for (const e of data.staged_elements) {
    if (e.properties.pole_code==='') throw new Error('Connect '+e.code+' to a pole to validate this draft.');
    if (e.element_type==='METER') {
      if (!e.properties.transformer_code) throw new Error('Connect '+e.code+' to its transformer, directly or through a pole.');
      e.properties.account_no='CHECK-'+crypto.randomUUID().slice(0,16);
      e.properties.customer_name='Preview only';
    }
  }
  return apiFetch<PlanningFeasibility>('/planning/preview','POST',data);
}

// The network form represents one mounting pole and one meter supply.
// Do not silently pick the first connection or ignore an unsupported wire.
function connectionErrors({items,wires}:PlanningHistorySnapshot) {
  const nodes=new Map(items.map(item=>[item.id,item]));
  const links=new Map(items.map(item=>[item.id,new Set<string>()]));
  const problems:string[]=[];
  const connected=connectedPoles({items,wires});
  for(const wire of wires){
    const a=nodes.get(wire.fromAssetId), b=nodes.get(wire.toAssetId);
    if(!a || !b || a===b){problems.push('A wire needs two different endpoints.');continue;}
    const pair=[a.kind,b.kind].sort().join('/');
    if(!['pole/pole','pole/transformer','pole/switch','home_connection/pole','home_connection/transformer'].includes(pair)){
      problems.push('Unsupported connection between '+a.generatedAssetId+' and '+b.generatedAssetId+'.');
      continue;
    }
    links.get(a.id)!.add(b.id);
    links.get(b.id)!.add(a.id);
  }
  const neighbours=(id:string,kind:string)=>Array.from(links.get(id)??[]).filter(k=>nodes.get(k)?.kind===kind);
  for(const item of items){
    if(item.liveReference)continue;
    if(item.kind==='pole'&&!connected.has(item.id)){
      problems.push('Use Conductor from a live pole to connect '+item.generatedAssetId+'.');
    }
    const poles=neighbours(item.id,'pole');
    if(item.kind==='transformer'||item.kind==='switch'){
      if(!poles.length) problems.push('Connect '+item.generatedAssetId+' to a pole.');
      if(poles.length>1) problems.push('Choose one mounting pole for '+item.generatedAssetId+'.');
    }
    if(item.kind==='home_connection'){
      const direct=neighbours(item.id,'transformer');
      const sources=new Set(direct.length?direct:poles.flatMap(id=>neighbours(id,'transformer')));
      if(!sources.size) problems.push('Connect '+item.generatedAssetId+' to a transformer directly or through its pole.');
      if(sources.size>1) problems.push('Choose one transformer for '+item.generatedAssetId+' by connecting it directly.');
    }
  }
  return problems;
}

type Preview = {report:PlanningFeasibility|null; message:string; status:string};
export function useCanvasValidation(code:string,items:PlanningHistorySnapshot['items'],
  wires:PlanningHistorySnapshot['wires'],enabled:boolean,refresh:number):Preview {
  // A result belongs to exactly one revision, even across undo or draft switches.
  const revision=useMemo(()=>({code,items,wires,enabled,refresh}),[code,items,wires,enabled,refresh]);
  const [last,setLast]=useState<(Preview & {revision:typeof revision})|null>(null);
  useEffect(()=>{
    if(!enabled || !items.some(i=>!i.liveReference))return;
    const errors=connectionErrors({items,wires});
    if(errors.length){
      setLast({revision,report:null,status:'BLOCKED',message:errors.join(' ')});
      return;
    }
    let current=true;
    const timer=setTimeout(async()=>{
      try {
        const report=await calculate(fromCanvas(code,items,wires));
        if(current)setLast({revision,report,status:report.overall,message:''});
      } catch(e) {
        if(current)setLast({revision,report:null,status:'BLOCKED',
          message:planningErrorMessage(e, 'Validation unavailable. Retry before submitting.')});
      }
    },300);
    return ()=>{current=false;clearTimeout(timer);};
  },[revision,enabled,code,items,wires]);
  if(!enabled||!items.some(i=>!i.liveReference))return {report:null,status:'',message:'Add an asset to begin.'};
  return last?.revision===revision?last:{report:null,status:'CHECKING',message:'Checking draft…'};
}

export function CanvasValidation({code,preview,onClose,onDetails,expanded,total,proposed,retry}: {
  code:string;preview:Preview;expanded:boolean;total:number;proposed:number|null;retry:()=>void;onClose:()=>void;onDetails:()=>void;
}) {
  const {report,status,message}=preview;
  const {rules,counts}=evaluateDraftValidation(report);
  return <aside className="gx-validation-card v2-results" aria-label="Draft validation">
    <div className="gx-validation-header"><div>
      <div className="gx-validation-kicker">Live feasibility</div>
      <h2 className="gx-validation-title">Draft validation</h2>
      <div className="gx-validation-meta">{code} · Preview</div>
    </div><span role="status" className={'v2-status '+(status||'WAITING')}>{status||'WAITING'}</span>
    <button className="gx-validation-close" aria-label={expanded?'Collapse validation':'Expand validation'} aria-expanded={expanded} onClick={onClose}>{expanded?'−':'+'}</button></div>
    <div className="plan-metrics">
      {proposed!=null&&<div>Next span <b>{proposed.toFixed(1)} m</b></div>}
      <div>Total conductor <b>{total.toFixed(1)} m</b></div>
      {report?.max_span_meters!=null&&<div>Longest span <b>{report.max_span_meters.toFixed(1)} m</b></div>}
      {report?.voltage_drop_pct!=null&&<div>Voltage drop <b>{report.voltage_drop_pct.toFixed(2)}%</b></div>}
      {!!report?.affected_transformers.length&&<div>Peak load <b>{Math.max(...report.affected_transformers.map(t=>t.utilization_pct)).toFixed(1)}%</b></div>}
      {message&&<p role="status">{message}</p>}
      {status==='BLOCKED'&&!report&&<button onClick={retry}>Retry validation</button>}
      {!expanded&&report?.violations[0]?.message}
    </div>
    {expanded&&<>
    {report && <>
      <div className="gx-validation-summary">{(['passed','warning','blocked'] as const).map(key=>
        <div key={key} className={'gx-summary-tile is-'+key}><div className="gx-summary-num">{counts[key]}</div>
          <div className="gx-summary-label">{key}</div></div>)}</div>
      <div className="gx-validation-section"><div className="gx-section-heading">Connection rules</div>
        <div className="gx-rule-list">{rules.map(r=><div key={r.id} className="gx-rule-item">
          <span className={'gx-rule-icon is-'+r.status}>{r.status==='passed'?'✓':r.status==='blocked'?'×':'!'}</span>
          <div className="gx-rule-content"><div className="gx-rule-title">{r.title}</div>
          <div className="gx-rule-detail">{r.detail}</div></div></div>)}
          {!rules.length && <span>No applicable checks yet.</span>}</div></div>
      <div className="gx-validation-section"><div className="gx-section-heading">Capacity impact</div>
        <p>Added ADMD {report.admd_added_load_kva.toFixed(2)} kVA</p>
        {report.affected_transformers.map(t=><div key={t.code}>
          <div className="gx-load-figures"><strong>{t.code}</strong><b>{t.utilization_pct}% · {
            report.violations.some(v=>v.element_code===t.code && v.severity==='BLOCK_ERROR')?'BLOCKED':
            report.violations.some(v=>v.element_code===t.code)?'WARNING':'PASS'}</b></div>
          <div className="gx-load-bar-track"><div className="gx-load-bar-current" style={{width:Math.min(t.utilization_pct,100)+'%'}}/></div>
          <div className="gx-rule-detail">ADMD {t.dynamic_admd_load_kva} / {t.rated_kva} kVA</div>
        </div>)}</div>
    </>}
    <div className="gx-validation-section">
      <p className="gx-rule-detail">Only pole-to-pole spans count as conductors. Confirm feeder and customer details before submission.</p>
      <button className="gx-draft-switch-btn" onClick={onDetails}>Network details</button>
    </div>
  </>}</aside>;
}
