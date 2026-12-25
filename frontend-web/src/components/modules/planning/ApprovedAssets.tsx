import { useEffect, useState } from 'react';
import { loadSession } from '../../../services/authService';
import type { GisMapViewport } from '../gis/GisMap';
import type { PlanningLayerToggles } from './planning';
import { NetworkOverlay, type Overlay } from './NetworkOverlay';
import { apiFetch, mockMode } from './planningApi';

// Preserve the dashboard's existing layers. Only show additional live
// features that retain a Planning draft ID after promotion.
export function ApprovedAssets({viewport,layers}:{viewport:GisMapViewport|null;layers:PlanningLayerToggles}){
  const [features,setFeatures]=useState<Overlay['features']>([]);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if(mockMode || !loadSession() || loadSession()?.access_token.startsWith('mock-'))return;
    let stopped=false, pending=false;
    async function refresh(){
      if(pending || document.hidden)return;
      pending=true;
      try{
        const data=await apiFetch<Pick<Overlay,'features'>>('/gis/layers');
        if(!stopped){
          setFeatures(data.features.filter(f=>f.properties.is_draft===false && !!f.properties.draft_id));
          setFailed(false);
        }
      }catch{if(!stopped)setFailed(true);}
      finally{pending=false;}
    }
    void refresh();
    const timer=window.setInterval(refresh,30000);
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{
      stopped=true;clearInterval(timer);
      window.removeEventListener('focus',refresh);
      document.removeEventListener('visibilitychange',refresh);
    };
  },[]);
  return <div className="gx-approved-layer" style={{position:'absolute',inset:0,pointerEvents:'none'}}>
    {failed && <span role="status" className="gx-live-warning">Approved assets could not refresh</span>}
    {layers.feeders && !!features.length && <NetworkOverlay viewport={viewport} layers={layers}
      overlay={{id:'',code:'',features}} selected={null} onPick={()=>{}}/>}
  </div>;
}
