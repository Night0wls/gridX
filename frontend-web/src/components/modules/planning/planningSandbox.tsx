import React, { useEffect, useMemo, useState } from 'react';
import { PlannedGridItem } from './planning';
import { calculateLayerCounts } from './drawingService';
import { loadSession } from '../../../services/authService';
import { mockMode } from './planningApi';
import { NetworkPanel } from './NetworkPanel';
import { NetworkOverlay, layerKey, type Overlay } from './NetworkOverlay';
import { usePlanningCanvas } from './usePlanningCanvas';
import type { PlanningSandboxProps } from './planning';
import { ApprovedAssets } from './ApprovedAssets';
type ReviewProps = PlanningSandboxProps & {
  reviewTarget?:{id:string}|null; consumeReview?:()=>void;
};
export type { PlanningSandboxProps } from './planning';
export { DEFAULT_PLANNING_LAYERS } from './usePlanningCanvas';
import { DraftSwitcherModal } from './draftSwitcher';
import { DrawingLayer } from './DrawingLayer';
import { metres, passed } from './drawingRules';
import { DraftValidationCard } from './draftValidation';
import { MapLayer } from '../../layout/mapLayerFloatingCard';
import './planningSandbox.css';
import { Trash2, CheckCircle2, Undo2, Redo2 } from 'lucide-react';
import { CanvasValidation, useCanvasValidation } from './CanvasValidation';
import { selectionInfo, useDeletePrompt } from './PlanningDelete';
import './planningV2.css';

import './toolDock.css';

export const PlanningSandbox: React.FC<ReviewProps> = props => {
  const user = loadSession();
  if (user?.role === 'FIELD_SURVEYOR') return <div role="alert">Planning requires an engineer or administrator account.</div>;
  if (!mockMode && (!user || user.access_token !== props.accessToken || user.access_token.startsWith('mock-')))
    return <div role="alert">AUTH_TOKEN_MISSING · Sign in again with the backend running.</div>;
  return <Canvas {...props} />;
};

function Canvas(props: ReviewProps) {
  const [review,setReview]=useState<{id:string;seq:number}>({id:'',seq:0});
  const [prepare,setPrepare]=useState(false);
  const [network,setNetwork]=useState(false);
  const [networkSelection,setNetworkSelection]=useState<string|null>(null);
  const {ask,dialog}=useDeletePrompt();
  const [editing, setEditing] = useState(false);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [meterCount,setMeterCount]=useState(0);
  const [live,setLive]=useState<PlannedGridItem[]>([]);
  const [proposed,setProposed]=useState<number|null>(null);
  const canvas=usePlanningCanvas(props);
  const {
    canvasRef, currentDraftCode, drafts, isDraftModalOpen,
    setIsDraftModalOpen, draftModalMode, isLoadingDrafts, activeLayers,
    isLayerCardOpen, setIsLayerCardOpen, isLayerCardMinimized, setIsLayerCardMinimized,
    isValidationOpen, setIsValidationOpen, items,
    wires, baseCounts, undoStack, redoStack,
    focusedItemId, isSaving, isPromoting,
    apiError, isValidationBlocked, handleLayersUpdate, handleToggleLayer,
    handleSelectTool, handleUndo,
    handleRedo, handleManualSave, handlePromoteDraft, handleRetryLastAction,
    handleSwitchDraft, handleCreateDraft, openDraftModal,
    mapViewport, isCollapsed, ready, savedId, removeDraft, deleteSelection, lastFailedAction
  } = canvas;
  const [refresh,setRefresh]=useState(0);
  const preview=useCanvasValidation(currentDraftCode,items,wires,ready&&!mockMode&&!network,refresh);
  const canSubmit=passed(preview.report);
  useEffect(()=>{
    const recheck=()=>setRefresh(n=>n+1);
    window.addEventListener('focus',recheck);
    return ()=>window.removeEventListener('focus',recheck);
  },[]);
  const inspecting = network && !!overlay;
  const canRemove = !editing && ready && !isSaving && !isPromoting && !inspecting && !network;
  const closeNetwork = () => {
    if (editing && !window.confirm('Close the network panel? Unsaved form changes will be lost.')) return;
    setReview(prev=>({...prev,id:''}));
    setOverlay(null); setPrepare(false); setNetwork(false); setNetworkSelection(null);
  };
  const showNetwork = () => { setNetwork(true); setIsValidationOpen(false); handleSelectTool('select'); };
  useEffect(()=>{
    const target=props.reviewTarget;
    if(!target || isSaving || dialog || (!ready && !apiError))return;
    props.consumeReview?.();
    if(editing && !window.confirm('Leave the current form and open this review? Unsaved form changes will be lost.'))return;
    setOverlay(null);setNetworkSelection(null);setPrepare(false);setIsDraftModalOpen(false);
    setReview(prev=>({id:target.id,seq:prev.seq+1}));
    showNetwork();
  },[props.reviewTarget,ready,isSaving,apiError,dialog]);
  const deleteAll = () => ask({
    title:'Delete draft '+currentDraftCode+'?',label:'Delete draft',run:removeDraft,
    message:'This removes the entire drawing, including all its staged assets and wires. Separate network drafts stay unchanged.',
    affected:currentDraftCode+' · '+items.filter(i=>!i.liveReference).length+' assets · '+wires.length+' wires',
  });
  const locked = network || !ready || !!dialog || isDraftModalOpen;
  const total=useMemo(()=>{
    const index=new Map(items.map(i=>[i.id,i]));
    return wires.reduce((sum,w)=>{
      const a=index.get(w.fromAssetId),b=index.get(w.toAssetId);
      return sum+(a?.kind==='pole'&&b?.kind==='pole'?metres(a.position,b.position)??0:0);
    },0)
  },[items,wires]);
  const toggleValidation = () => {
    if (network) {closeNetwork();return;}

    setIsValidationOpen(prev => !prev);
  };
  const liveLayerCounts = useMemo(() => {
    if (!inspecting) return calculateLayerCounts({...baseCounts,meters:baseCounts.meters+meterCount}, [...live,...items.filter(i=>!i.liveReference)]);
    const counts = {poles:0, meters:0, transformers:0, switches:0};
    for (const {properties:p} of overlay.features) {
      const key = layerKey(p.asset_type);
      if (key in counts && (!p.is_draft || p.draft_id === overlay.id)) counts[key as keyof typeof counts]++;
    }
    return counts;
  }, [baseCounts, items, inspecting, overlay, live, meterCount]);

  const selected=useMemo(()=>selectionInfo({items,wires},focusedItemId),[items,wires,focusedItemId]);
  return (
    <section
      className={`gx-sandbox-shell is-full-width ${
        isCollapsed ? 'is-sidebar-collapsed' : ''
      }`}
      aria-label="Planning Mode Workspace"
    >
      <div
        ref={canvasRef}
        className="gx-sandbox-canvas">
        <DrawingLayer canvas={canvas} live={live} locked={locked} hidden={inspecting}
          onDistance={setProposed} selection={selected} canRemove={canRemove} remove={()=>{
            if(selected)ask({...selected,reversible:true,run:()=>deleteSelection(selected.next)});
          }}/>
        {dialog}
        <div className="v2-key" onClick={e=>e.stopPropagation()}>
          <span>Live network</span><span>Draft</span>
          {!inspecting && <b role="status"><CheckCircle2 size={14}/>{lastFailedAction?'Check connection':!ready?'Loading…':isSaving?'Saving…':savedId?'Draft saved':'New drawing'}</b>}
        </div>

        {!mockMode && !inspecting && <ApprovedAssets onSources={setLive} onMeterCount={setMeterCount} viewport={mapViewport} layers={activeLayers}/>}
        {inspecting && <NetworkOverlay overlay={overlay} selected={networkSelection} onPick={id=>{if(!editing)setNetworkSelection(id);}} viewport={mapViewport} layers={activeLayers} />}
        <div onClick={e=>e.stopPropagation()}>
          <MapLayer
            draftCode={inspecting ? overlay.code : currentDraftCode}
            layers={activeLayers}
            counts={liveLayerCounts}
            isOpen={isLayerCardOpen}
            isMinimized={isLayerCardMinimized}
            onToggleLayer={handleToggleLayer}
            onChangeLayers={handleLayersUpdate}
            onToggleMinimize={() => setIsLayerCardMinimized((prev) => !prev)}
            onClose={() => setIsLayerCardOpen(false)}
            onReopen={() => {
              setIsLayerCardOpen(true);
              setIsLayerCardMinimized(false);
            }}
          />
        </div>

        <div
          className="gx-sandbox-top-actions"
          onClick={(e) => e.stopPropagation()}
        >
          <span className="gx-draft-pill">Layer: {inspecting ? overlay.code : currentDraftCode}</span>

          <select
            disabled={editing || inspecting || isSaving}
            aria-label="Switch draft layer"
            value={currentDraftCode}
            onChange={(e) => handleSwitchDraft(e.target.value)}
            className="gx-draft-select"
          >
            {!drafts.some(d=>d.draftCode===currentDraftCode) && drafts.length>0 && <option value={currentDraftCode}>{currentDraftCode}</option>}
            {drafts.length === 0 ? (
              <option value={currentDraftCode}>{currentDraftCode}</option>
            ) : (
              drafts.map((d) => (
                <option key={d.draftCode} value={d.draftCode}>
                  {d.draftCode}
                  {d.title ? ` • ${d.title}` : ''}
                </option>
              ))
            )}
          </select>

          <button
            type="button"
            disabled={editing || inspecting || isSaving}
            onClick={() => openDraftModal('create')}
            className="gx-new-draft-btn"
          >
            + New Draft
          </button>

          <button
            type="button"
            disabled={editing || inspecting || isSaving}
            onClick={() => openDraftModal('switch')}
            className="gx-draft-switch-btn"
          >
            Drafts
          </button>

          <button className="v2-danger" disabled={!canRemove || !savedId} onClick={deleteAll}>
            <Trash2 size={14}/> Delete draft</button>
          <span style={{flex:1}}/>
          {!network&&<>
          <button className="gx-draft-switch-btn" title="Undo" aria-label="Undo" disabled={locked||!undoStack.length} onClick={handleUndo}><Undo2 size={16}/></button>
          <button className="gx-draft-switch-btn" title="Redo" aria-label="Redo" disabled={locked||!redoStack.length} onClick={handleRedo}><Redo2 size={16}/></button>
          </>}
          <button
            type="button"
            onClick={() => void handleManualSave()}
            disabled={locked || isSaving || isPromoting}
            className="gx-save-draft-btn"
          >
            {isSaving ? 'Saving...' : 'Save Draft'}
          </button>

          {(network||mockMode)&&<button
            type="button"
            onClick={toggleValidation}
            className="gx-validate-btn"
          >
            {network ? 'Back to map' : isValidationOpen ? 'Less detail' : 'Validation details'}
          </button>}

          {!mockMode && !network && <button className="gx-draft-switch-btn" onClick={showNetwork} disabled={!ready||isSaving}>Network drafts</button>}
          {!mockMode && !network && <button className="gx-promote-btn"
            title={canSubmit?'Review network details before sending for approval':'Validation must pass before submission'}
            disabled={!canSubmit||locked||!ready||isSaving||!items.length||!!lastFailedAction}
            onClick={()=>{setPrepare(true);showNetwork();}}>Submit for approval</button>}
          {mockMode && items.length > 0 && (
            <button
              type="button"
              onClick={() => void handlePromoteDraft()}
              disabled={isValidationBlocked || isPromoting || isSaving}
              title={
                isValidationBlocked
                  ? 'Resolve blocked rules before promoting draft'
                  : 'Promote draft to live map'
              }
              className="gx-promote-btn"
            >
              {isPromoting
                ? 'Promoting...'
                : `Promote Draft (${items.length})`}
            </button>
          )}
        </div>

        {apiError && (
          <div
            className="gx-api-error-banner"
            role="alert"
            onClick={(e) => e.stopPropagation()}
          >
            <span>{apiError}</span>
            <button
              type="button"
              onClick={() => void handleRetryLastAction()}
              disabled={isSaving || isPromoting}
            >
              Retry
            </button>
          </div>
        )}

        <div onClick={(e) => e.stopPropagation()}>
          {!mockMode && ready && !network &&
            <CanvasValidation code={currentDraftCode} preview={preview} expanded={isValidationOpen} total={total} proposed={proposed} retry={()=>setRefresh(n=>n+1)}
              onClose={toggleValidation} onDetails={showNetwork}/>}
          {!mockMode && network && <NetworkPanel initialId={review.id} prepare={prepare} selected={networkSelection} setSelected={setNetworkSelection} key={currentDraftCode+'-'+review.seq}
            code={currentDraftCode} items={items} wires={wires} onOverlay={setOverlay}
            onEditing={setEditing} onClose={closeNetwork} />}
          {mockMode && <DraftValidationCard
            draftCode={currentDraftCode}
            items={items}
            wires={wires}
            isOpen={isValidationOpen}
            onClose={() => setIsValidationOpen(false)}
          />}
        </div>

        <div onClick={(e) => e.stopPropagation()}>
          <DraftSwitcherModal
            isOpen={isDraftModalOpen}
            initialMode={draftModalMode}
            activeDraftCode={currentDraftCode}
            drafts={drafts}
            isLoading={isLoadingDrafts}
            onClose={() => setIsDraftModalOpen(false)}
            onSelectDraft={handleSwitchDraft}
            onCreateDraft={handleCreateDraft}
          />
        </div>


      </div>
    </section>
  );
};

export default PlanningSandbox;
