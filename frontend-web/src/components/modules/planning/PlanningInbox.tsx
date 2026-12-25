import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthSession } from '../../../services/authService';
import { apiFetch, mockMode } from './planningApi';
import './review.css';

type Task = {
  id:string; code:string; name:string; author:string; reason?:string;
  at:string; kind:'pending'|'returned'|'approved';
};
type Feed = {user:string; rows:Task[]; failed:boolean};
const key=(task:Task)=>[task.id,task.at,task.kind].join('/');
const title={pending:'Awaiting approval',returned:'Changes requested',approved:'Approved · Live GIS'};
export const reviewsChanged=()=>window.dispatchEvent(new Event('gridx:planning-review'));

export function usePlanningInbox(session:AuthSession|null,goToPlanning:()=>void){
  const user=session?.user_id??'';
  const enabled=!!session && session.role!=='FIELD_SURVEYOR' && !mockMode &&
    !session.access_token.startsWith('mock-');
  const [feed,setFeed]=useState<Feed|null>(null);
  const [opened,setOpened]=useState(false);
  const [target,setTarget]=useState<{id:string}|null>(null);
  const consume=useCallback(()=>setTarget(null),[]);
  const dialog=useRef<HTMLDialogElement>(null);
  const [seen,setSeen]=useState<string[]>([]);
  const storageKey='gridx.planning.read.'+user;
  const [version,setVersion]=useState(0);
  const refresh=useCallback(()=>setVersion(n=>n+1),[]);
  useEffect(()=>{
    setOpened(false);setTarget(null);setFeed(null);
    try {
      const ids=JSON.parse(localStorage.getItem(storageKey)||'[]');
      setSeen(Array.isArray(ids)?ids:[]);
    }catch{setSeen([]);}
  },[storageKey]);
  useEffect(()=>{
    if(!enabled)return;
    let active=true;
    let timer:number;
    async function poll(){
      try {
        const rows=await apiFetch<Task[]>('/planning/notifications');
        if(active)setFeed({user,rows,failed:false});
      }catch{
        if(active)setFeed(old=>({user,rows:old?.user===user?old.rows:[],failed:true}));
      }finally{
        if(active)timer=window.setTimeout(poll,20000);
      }
    }
    void poll();
    window.addEventListener('focus',refresh);
    window.addEventListener('gridx:planning-review',refresh);
    return ()=>{
      active=false;clearTimeout(timer);
      window.removeEventListener('focus',refresh);
      window.removeEventListener('gridx:planning-review',refresh);
    };
  },[enabled,user,version,refresh,session?.access_token]);
  useEffect(()=>{
    const modal=dialog.current;
    if(opened && modal && !modal.open)modal.showModal();
    return ()=>modal?.close();
  },[opened]);
  const rows=enabled && feed?.user===user ? feed.rows:[];
  const unread=rows.filter(t=>!seen.includes(key(t))).length;
  function mark(ids:string[]){
    const next=[...new Set([...ids,...seen])].slice(0,500);
    setSeen(next);
    try{localStorage.setItem(storageKey,JSON.stringify(next));}catch{/* tab only */}
  }
  const panel=opened && <dialog ref={dialog} className="gx-review-inbox" aria-label="Planning notifications"
    onCancel={()=>setOpened(false)} onClick={e=>{if(e.target===e.currentTarget)setOpened(false);}}>
    <div>
      <header><strong>Planning notifications</strong><button onClick={()=>setOpened(false)} aria-label="Close notifications">×</button></header>
      <div className="review-bar"><span>{unread} unread</span>
        {unread>0 && <button onClick={()=>mark(rows.map(key))}>Mark all as read</button>}</div>
      {!enabled ? <p>No planning reviews for this account.</p> :
        !feed ? <p>Checking reviews…</p> :
        feed.failed ? <p role="alert">Unable to refresh reviews. <button onClick={refresh}>Retry</button></p> :
        !rows.length && <p>No reviews waiting.</p>}
      {rows.map(t=><button type="button" key={key(t)} className={'review-row '+t.kind}
        onClick={()=>{mark([key(t)]);setOpened(false);setTarget({id:t.id});goToPlanning();}}>
        <span>{!seen.includes(key(t))?'● ':''}{title[t.kind]}</span>
        <strong>{t.code} · {t.name}</strong>
        {t.reason && <p>{t.reason}</p>}
        <small>{t.author} · {new Date(t.at).toLocaleString()}</small>
      </button>)}
    </div>
  </dialog>;
  return {unread,open:()=>{refresh();setOpened(true);},panel,target,consume};
}

