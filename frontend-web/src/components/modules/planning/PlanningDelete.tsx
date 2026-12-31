import { metres, removeBranch } from './drawingRules';
import { useEffect, useRef, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import type { PlanningHistorySnapshot } from './planning';

type Request = {
  title:string; message:string; affected:string; label:string;
  run:()=>Promise<void>; reversible?:boolean;
};

export function DeletePrompt({request,close}:{request:Request;close:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null);
  const [waiting,setWaiting]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    const modal=ref.current!;
    modal.showModal();
    return ()=>modal.close();
  },[]);
  async function confirm(){
    if(waiting)return;
    setWaiting(true);
    try {await request.run(); close();}
    catch(e){setError(e instanceof Error?e.message:'Could not delete selection.');setWaiting(false);}
  }
  return <dialog className="v2-delete-dialog" ref={ref} aria-labelledby="v2-question"
    onCancel={e=>{e.preventDefault();if(!waiting)close();}}
    onClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
    <header><span><Trash2 size={22}/></span><button disabled={waiting} onClick={close} aria-label="Close"><X size={17}/></button></header>
    <h2 id="v2-question">{request.title}</h2>
    <p>{request.message}</p><div>{request.affected}</div>
    <p>{request.reversible?'You can undo this edit. Validation will update.':'This cannot be undone. Live assets stay unchanged.'}</p>
    {error && <p role="alert">{error}</p>}
    <footer><button disabled={waiting} autoFocus onClick={close}>Cancel</button>
      <button className="danger" disabled={waiting} onClick={()=>void confirm()}><Trash2 size={16}/>{waiting?'Deleting…':request.label}</button>
    </footer>
  </dialog>;
}

export function useDeletePrompt() {
  const [request,ask]=useState<Request|null>(null);
  return {ask,dialog:request && <DeletePrompt request={request} close={()=>ask(null)}/>};
}

export function selectionInfo({items,wires}:PlanningHistorySnapshot,id:string|null) {
  const item=items.find(i=>i.id===id);
  const wire=wires.find(w=>w.id===id);
  if(!id||(!wire&&!item)||item?.liveReference)return null;
  const next=removeBranch({items,wires},id);
  const keptItems=new Set(next.items);
  const keptWires=new Set(next.wires);
  const gone=items.filter(i=>!i.liveReference&&!keptItems.has(i));
  const lost=wires.filter(w=>!keptWires.has(w));
  if(lost.some(w=>w.status!=='draft'))return null;
  const summary=[...gone.map(i=>i.generatedAssetId),lost.length+' connection(s)'].join(' · ');
  const label=(key:string)=>items.find(i=>i.id===key)?.generatedAssetId || key;
  if (wire && wire.status==='draft') {
    const from=items.find(i=>i.id===wire.fromAssetId)?.position;
    const to=items.find(i=>i.id===wire.toAssetId)?.position;
    const meters=from&&to?metres(from,to):null;
    const length=meters==null?'':' · ≈ '+meters.toFixed(1)+' m';
    const detail=label(wire.fromAssetId)+' → '+label(wire.toAssetId)+length;
    return {
      name:wire.kind==='service_drop'?'Service wire':'Conductor',detail,
      title:'Delete selected wire?',label:'Delete wire',
      affected:summary,message:'This also removes dependent draft equipment downstream of the selected connection.',
      next,
    };
  }
  if (!item || item.status!=='draft') return null;
  const connected=wires.filter(w=>w.fromAssetId===id||w.toAssetId===id);
  if(connected.some(w=>w.status!=='draft')) return null;
  const count=connected.length;
  const detail=count+' connected '+(count===1?'wire':'wires');
  return {
    name:item.generatedAssetId,detail,title:'Delete '+item.generatedAssetId+'?',
    label:count?'Delete asset and wires':'Delete asset',
    message:'The listed draft assets and dependent connections will be removed together.',
    affected:summary,next,
  };
}
