import { networkOverlayFeatures, passed } from './drawingRules';
import type { PlanningFeasibility } from './networkRules';
import { useEffect, useRef, useState } from 'react';
import { loadSession } from '../../../services/authService';
import { planningErrorMessage, apiFetch, root } from './planningApi';
import type { PlanningHistorySnapshot } from './planning';
import type { Overlay } from './NetworkOverlay';
import { NetworkEditor, fromCanvas, type DraftInput } from './NetworkEditor';
import { example } from './katubedda';
import './networkPanel.css';
import { reviewsChanged } from './PlanningInbox';
import { useDeletePrompt } from './PlanningDelete';

type Draft = {
  id:string; draft_code:string; draft_name:string; description:string|null; author:string; author_id:string;
  status:string; review_notes:string|null; reviewed_by:string|null;
  feasibility: PlanningFeasibility | null;
};

export function DraftReport({draft:d}:{draft:Draft}) {
  const f = d.feasibility;
  return <section className="review-report">
    <div className="review-bar"><code>{d.draft_code}</code>
      <span className={'review-state '+d.status}>{d.status.replace(/_/g,' ')}</span></div>
    <h3>{d.draft_name}</h3>
    <small>Created by {d.author}{d.reviewed_by && ' · Reviewed by '+d.reviewed_by}</small>
    {d.description && <p>{d.description}</p>}
    {d.review_notes && <div className="review-feedback"><b>Changes requested</b><p>{d.review_notes}</p>
      <small>Edit the draft, validate your changes and submit again.</small></div>}
    {d.status==='PROMOTED_LIVE' ? <p className="PASS">Published to Live GIS. Approved assets appear in green.</p> :
      f && <>
      <div className="review-bar"><b>Feasibility</b><strong className={f.overall}>{f.overall}</strong></div>
      <dl>
        <div><dt>Longest span</dt><dd>{f.max_span_meters == null ? '—' : f.max_span_meters+' m'}</dd></div>
        <div><dt>Voltage drop</dt><dd>{f.voltage_drop_pct == null ? '—' : f.voltage_drop_pct+'%'}</dd></div>
        <div><dt>Added ADMD</dt><dd>{f.admd_added_load_kva} kVA</dd></div>
      </dl>
      {f.overall==='WARNING' && passed(f) && <p className="WARNING">
        {d.status==='PENDING_APPROVAL'
          ? 'Review these field checks before approval.'
          : 'You can submit these warnings for review.'}
      </p>}
      {f.violations.map((v,i)=><p key={i} className={v.severity === 'BLOCK_ERROR' ? 'BLOCKED':'WARNING'}>
        <b>{v.rule_code}</b> {v.message}</p>)}
      {f.affected_transformers.length>0 && <details>
        <summary>Transformer loading ({f.affected_transformers.length})</summary>
        {f.affected_transformers.map(t=><p key={t.code}>{t.code} · {t.dynamic_admd_load_kva} / {t.rated_kva} kVA
          <b> ({t.utilization_pct}%)</b></p>)}</details>}
    </>}
  </section>;
}

type Props = PlanningHistorySnapshot & {
  initialId?:string; prepare:boolean; selected:string|null; setSelected:(id:string|null)=>void;
  code:string; onEditing:(value:boolean)=>void; onClose:()=>void; onOverlay:(layer:Overlay|null)=>void;
};
export function NetworkPanel({initialId,prepare,selected,setSelected,items,wires,code,onClose,onOverlay,onEditing}:Props) {
  const user = loadSession();
  const {ask,dialog}=useDeletePrompt();
  const [features,setFeatures]=useState<Overlay['features']>([]);
  const picked=features.find(f=>f.id===selected);
  const admin = user?.role === 'SUPER_ADMIN';
  const [list,setList] = useState<Draft[]>([]);
  const [draft,setDraft] = useState<Draft|null>(null);
  const [form,setForm] = useState<DraftInput|null>(()=>prepare?fromCanvas(code,items,wires):null);
  const [notes,setNotes] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const panel = useRef<HTMLElement>(null);
  const active = useRef(true);
  useEffect(()=>{
    onEditing(Boolean(form || notes.trim() || busy));
    return ()=>onEditing(false);
  },[form, notes, busy, onEditing]);
  const editable = draft && (admin || draft.author_id === user?.user_id) &&
    ['STAGED_DRAFT','REJECTED'].includes(draft.status);
  const path = root + '/' + draft?.id;

  async function run(task:()=>Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try { await task(); }
    catch (e) { setError(planningErrorMessage(e, String(e))); }
    finally { setBusy(false); panel.current?.scrollTo(0,0); }
  }
  async function refresh() { setList(await apiFetch<Draft[]>(root)); }
  useEffect(()=>{
    active.current = true;
    void run(async()=>{if(initialId)await open(initialId);await refresh();});
    return ()=>{ active.current = false; };
  },[]);
  function reset() {
    setSelected(null); setFeatures([]);
    setDraft(null); setForm(null); setNotes(''); onOverlay(null);
  }
  async function open(id:string) {
    if (!active.current) return;
    reset();
    if (!id) return;
    const d = await apiFetch<Draft>(root+'/'+id);
    if (!active.current) return;
    setDraft(d);
    onOverlay({id:d.id,code:d.draft_code,features:[]});
    const promoted = d.status === 'PROMOTED_LIVE';
    const layer = await apiFetch<Pick<Overlay,'features'>>('/gis/layers'+
      (promoted ? '' : '?draft_id='+d.id));
    if (!active.current) return;
    const visible = networkOverlayFeatures(layer.features, d.id, promoted);
    setFeatures(visible.filter(f=>f.properties.is_draft));
    onOverlay({id:d.id,code:d.draft_code,features:visible});
  }
  async function save() {
    if (!form) return;
    const d = await apiFetch<Draft>(draft ? path : root,draft ? 'PUT':'POST',form);
    reviewsChanged();
    setForm(null);
    setNotice('Saved '+d.draft_code+'.');
    await open(d.id);
    await refresh();
  }
  async function action(name:'submit'|'reject'|'promote') {
    if (!draft) return;
    if(name!=='reject'&&(busy||!passed(draft.feasibility)))return;
    if (name==='promote' && !window.confirm('Promote to live GIS · '+draft.draft_code+'?')) return;
    await apiFetch(path+'/'+name,'POST',name==='reject' ? {review_notes:notes.trim()} : undefined);
    reviewsChanged();
    setNotice(draft.draft_code+' · '+({submit:'Submitted',reject:'Rejected',promote:'Promoted to live GIS'})[name]);
    await open(draft.id);
    await refresh();
  }
  function remove(element?:Overlay['features'][number]){
    if(!draft || !editable)return;
    const kind=element?.properties.asset_type;
    const links=kind==='POLE'?features.filter(({properties:p})=>p.asset_type==='CONDUCTOR' &&
      (p.start_pole_id===element?.id || p.end_pole_id===element?.id)):[];
    const query=links.map(f=>'wire_id='+encodeURIComponent(f.id)).join('&');
    const label=element?'Delete selected':'Delete network draft';
    ask({title:label+'?',label,
      message:element?'Remove this staged element'+(links.length?' and '+links.length+' connected conductors':'')+' and recalculate validation.':
        'Remove the entire network draft and its staged elements. Your separate drawing stays saved.',
      affected:[draft.draft_code,element?.properties.code || element?.properties.meter_no || element?.id,
        ...links.map(f=>f.properties.code || f.id)].filter(Boolean).join(' · '),
      run:async()=>{
        await apiFetch(path+(element?'/elements/'+kind+'/'+element.id+(query?'?'+query:''):''),'DELETE');
        reviewsChanged();
        await run(async()=>{await open(element?draft.id:'');await refresh();});
      }});
  }
  return <aside className="gx-validation-card gx-network" ref={panel} aria-busy={busy}>
    {dialog}
    <header><strong>{form?'Network details':draft?'Draft review':'Network drafts'}</strong>
      <button disabled={busy} onClick={onClose}>Close</button></header>
    {busy && <div role="status">Loading…</div>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="BLOCKED">{error}</p>}
    <fieldset disabled={busy}>
      {!form && <>
        <div className="review-bar"><b>Open a draft</b>
          <button onClick={()=>void run(async()=>{await refresh(); if(draft) await open(draft.id);})}>Refresh</button>
        </div>
        <select aria-label="Network draft" value={draft?.id ?? ''} onChange={e=>void run(()=>open(e.target.value))}>
          <option value="">Select a network draft</option>
          {list.map(d=><option key={d.id} value={d.id}>{d.draft_code} · {d.draft_name} · {d.status}</option>)}
        </select>
        {draft && <button onClick={()=>void run(()=>open(''))}>All network drafts</button>}
      </>}
      {!draft && !form && <>
        {admin && list.some(d=>d.status==='PENDING_APPROVAL') && <section>
          <b>Awaiting approval</b>
          {list.filter(d=>d.status==='PENDING_APPROVAL').map(d=><button className="review-open" key={d.id}
            onClick={()=>void run(()=>open(d.id))}>{d.draft_name} · {d.draft_code} →</button>)}
        </section>}
        <section><b>Create from your drawing</b>
        <p>{code} · {items.filter(i=>!i.liveReference).length} assets · {wires.length} wires</p>
        <p>Check the network details before submitting. Your drawing stays separate.</p>
        <button className="primary" onClick={()=>setForm(fromCanvas(code,items,wires))}>Use drawing ({items.filter(i=>!i.liveReference).length})</button></section>
        <button onClick={()=>setForm({draft_name:'',description:null,staged_elements:[]})}>Blank draft</button>
        <button onClick={()=>setForm(example)}>Katubedda example</button>
      </>}
      {form && <form onSubmit={e=>{e.preventDefault();void run(save);}}
        onInvalidCapture={e=>{const box=(e.target as HTMLElement).closest('details');if(box) box.open=true;}}>
        {prepare && !draft && <p>Confirm the feeder and any customer details. Create and validate the network draft, then confirm submission. Nothing has been submitted yet.</p>}
        {draft?.review_notes && <div className="review-feedback"><b>Changes requested</b><p>{draft.review_notes}</p></div>}
        <p>Expand an asset to edit it. Only pole-to-pole wires count as spans.</p>
        <NetworkEditor data={form} change={setForm}/>
        <button className="primary" type="submit">{draft ? 'Update' : 'Create'} &amp; validate</button>
        <button type="button" onClick={()=>{if (window.confirm("Discard unsaved form changes?")) setForm(null);}}>Cancel</button>
      </form>}
      {draft && !form && <>
        <DraftReport draft={draft}/>

        {editable && <>
          <button onClick={()=>void run(async()=>setForm(await apiFetch<DraftInput>(path+'/edit-data')))}>Edit</button>
          {draft.status==='STAGED_DRAFT' && <button className="primary"
            disabled={busy || !!error || !passed(draft.feasibility)}
            onClick={()=>void run(()=>action('submit'))}>Submit for approval</button>}
          <section className="review-tools"><b>Manage staged elements</b>
          <select aria-label="Staged element" value={selected||''} onChange={e=>setSelected(e.target.value||null)}>
            <option value="">Select a staged asset or conductor</option>
            {features.map(({id,properties:p})=><option key={id} value={id}>{p.asset_type} · {p.code || p.meter_no || id}</option>)}
          </select>
          <button className="v2-danger" disabled={!picked} onClick={()=>remove(picked)}>Delete selected</button>
          <button className="v2-danger" onClick={()=>remove()}>Delete network draft</button>
          </section>
        </>}
        {admin && draft.status==='PENDING_APPROVAL' && <>
          <button className="primary" disabled={busy||!!error||!passed(draft.feasibility)} onClick={()=>void run(()=>action('promote'))}>Approve &amp; promote</button>
          <label>Reason for returning this draft<textarea placeholder="Explain what the engineer should change" rows={3} maxLength={1000} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
          <button className="v2-danger" disabled={!notes.trim()} onClick={()=>void run(()=>action('reject'))}>Reject</button>
        </>}
      </>}
    </fieldset>
  </aside>;
}
