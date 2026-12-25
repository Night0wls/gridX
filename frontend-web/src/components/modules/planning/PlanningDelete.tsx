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
  const label=(key:string)=>items.find(i=>i.id===key)?.generatedAssetId || key;
  if (wire && wire.status==='draft') {
    const from=items.find(i=>i.id===wire.fromAssetId)?.position;
    const to=items.find(i=>i.id===wire.toAssetId)?.position;
    let length='';
    if (from?.lat!=null && from.lng!=null && to?.lat!=null && to.lng!=null) {
      const dx=(from.lng-to.lng)*Math.cos((from.lat+to.lat)*Math.PI/360);
      length=' · ≈ '+(111195*Math.hypot(dx,from.lat-to.lat)).toFixed(1)+' m';
    }
    const detail=label(wire.fromAssetId)+' → '+label(wire.toAssetId)+length;
    return {
      name:wire.kind==='service_drop'?'Service wire':'Conductor',detail,
      title:'Delete selected wire?',label:'Delete wire',
      affected:detail,message:'Only this wire will be removed. Both endpoints will stay on the map.',
      next:{items,wires:wires.filter(w=>w.id!==id)},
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
    message:count?'The selected draft asset and these connections will be removed together.':'Only this draft asset will be removed.',
    affected:[item.generatedAssetId,...connected.map(w=>label(w.fromAssetId)+' → '+label(w.toAssetId))].join(' · '),
    next:{items:items.filter(i=>i.id!==id),wires:wires.filter(w=>!connected.includes(w))},
  };
}
