import React, { useEffect, useCallback, useMemo, useState } from 'react';
import { PlannedGridItem } from './planning';
import { calculateLayerCounts } from './drawingService';
import { loadSession } from '../../../services/authService';
import { mockMode } from './planningApi';
import { NetworkPanel } from './NetworkPanel';
import { NetworkOverlay, layerKey, type Overlay } from './NetworkOverlay';
import { usePlanningCanvas, TOOL_TO_KIND_MAP } from './usePlanningCanvas';
import type { PlanningSandboxProps } from './planning';
import { ApprovedAssets } from './ApprovedAssets';
type ReviewProps = PlanningSandboxProps & {
  reviewTarget?:{id:string}|null; consumeReview?:()=>void;
};
export type { PlanningSandboxProps } from './planning';
export { DEFAULT_PLANNING_LAYERS } from './usePlanningCanvas';
import { DraftSwitcherModal } from './draftSwitcher';
import { PlanningBottomToolbar } from './bottomToolBar';
import { DraftValidationCard } from './draftValidation';
import { MapLayer } from '../../layout/mapLayerFloatingCard';
import { GridAssetIcon } from '../../common/GridAssetIcon';
import { normalizeAssetKind } from '../../common/gridAssetSvg';
import './planningSandbox.css';
import { Trash2, CheckCircle2 } from 'lucide-react';
import { CanvasValidation, useCanvasValidation } from './CanvasValidation';
import { selectionInfo, useDeletePrompt } from './PlanningDelete';
import './planningV2.css';

const BASE_MAP_ZOOM = 16;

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
  const {
    canvasRef, currentDraftCode, drafts, isDraftModalOpen,
    setIsDraftModalOpen, draftModalMode, isLoadingDrafts, activeLayers,
    isLayerCardOpen, setIsLayerCardOpen, isLayerCardMinimized, setIsLayerCardMinimized,
    isValidationOpen, setIsValidationOpen, activeTool, items,
    wires, baseCounts, undoStack, redoStack,
    pendingWireSourceId, focusedItemId, isSaving, isPromoting,
    apiError, isValidationBlocked, handleLayersUpdate, handleToggleLayer,
    handleSelectTool, handleCanvasClick, handleAssetClick, handleUndo,
    handleRedo, handleManualSave, handlePromoteDraft, handleRetryLastAction,
    handleSwitchDraft, handleCreateDraft, openDraftModal, children,
    mapViewport, isCollapsed, ready, savedId, removeDraft, setFocusedItemId, deleteSelection, lastFailedAction
  } = usePlanningCanvas(props);
  const [refresh,setRefresh]=useState(0);
  const preview=useCanvasValidation(currentDraftCode,items,wires,ready&&!mockMode&&!network,refresh);
  const canSubmit=preview.report?.overall==='PASS' && preview.report.violations.length===0;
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
    affected:currentDraftCode+' · '+items.length+' assets · '+wires.length+' wires',
  });
  const locked = network || !ready || !!dialog;
  const toggleValidation = () => {
    if (network) {closeNetwork();return;}
    if(!isValidationOpen)setRefresh(n=>n+1);
    setIsValidationOpen(prev => !prev);
  };
  const getProjectedPercent = useCallback(
    (item: PlannedGridItem) => {
      if (
        mapViewport &&
        typeof item.position.lng === 'number' &&
        typeof item.position.lat === 'number'
      ) {
        const projected = mapViewport.projectLngLat(
          item.position.lng,
          item.position.lat
        );
        if (projected) {
          return projected;
        }
      }
      return {
        xPercent: item.position.xPercent,
        yPercent: item.position.yPercent,
      };
    },
    [mapViewport]
  );

  const liveLayerCounts = useMemo(() => {
    if (!inspecting) return calculateLayerCounts(baseCounts, items);
    const counts = {poles:0, meters:0, transformers:0, switches:0};
    for (const {properties:p} of overlay.features) {
      const key = layerKey(p.asset_type);
      if (key in counts && (!p.is_draft || p.draft_id === overlay.id)) counts[key as keyof typeof counts]++;
    }
    return counts;
  }, [baseCounts, items, inspecting, overlay]);

  const visibleItems = useMemo(() => {
    return items.filter((item) => {
      if (item.kind === 'transformer') return activeLayers.transformers;
      if (item.kind === 'pole') return activeLayers.poles;
      if (item.kind === 'switch') return activeLayers.switches;
      if (item.kind === 'home_connection') return activeLayers.meters;
      return true;
    });
  }, [items, activeLayers]);

  const projectedPositionById = useMemo(() => {
    const map = new Map<string, { xPercent: number; yPercent: number }>();
    for (const item of visibleItems) {
      map.set(item.id, getProjectedPercent(item));
    }
    return map;
  }, [visibleItems, getProjectedPercent]);

  const selected = selectionInfo({items,wires},focusedItemId);
  const selectionVisible = visibleItems.some(i=>i.id===focusedItemId) ||
    (activeLayers.conductors && wires.some(w=>w.id===focusedItemId &&
      projectedPositionById.has(w.fromAssetId) && projectedPositionById.has(w.toAssetId)));
  const pendingWireSourceLabel = useMemo(() => {
    if (!pendingWireSourceId) return null;
    const source = items.find((item) => item.id === pendingWireSourceId);
    return source ? source.generatedAssetId : null;
  }, [items, pendingWireSourceId]);

  const currentZoom = mapViewport?.zoom ?? BASE_MAP_ZOOM;
  const safeZoom = currentZoom > 0 ? currentZoom : BASE_MAP_ZOOM;
  const markerScale = Math.max(0.5, Math.min(1.8, BASE_MAP_ZOOM / safeZoom));
  const isPlacingMode = Boolean(TOOL_TO_KIND_MAP[activeTool]);

  const markerStyle = (item: PlannedGridItem): React.CSSProperties => {
    const coords = projectedPositionById.get(item.id) ?? {
      xPercent: item.position.xPercent,
      yPercent: item.position.yPercent,
    };

    return {
      left: `${coords.xPercent}%`,
      top: `${coords.yPercent}%`,
      '--gx-marker-scale': markerScale,
    } as React.CSSProperties;
  };

  return (
    <section
      className={`gx-sandbox-shell is-full-width ${
        isCollapsed ? 'is-sidebar-collapsed' : ''
      }`}
      aria-label="Planning Mode Workspace"
    >
      <div
        ref={canvasRef}
        onClick={locked ? undefined : handleCanvasClick}
        className={`gx-sandbox-canvas ${
          isPlacingMode ? 'is-placing-cursor' : ''
        }`}
      >
        {children}
        {dialog}
        <div className="v2-key" onClick={e=>e.stopPropagation()}>
          <span>Live network</span><span>Draft</span>
          {!inspecting && <b role="status"><CheckCircle2 size={14}/>{lastFailedAction?'Check connection':!ready?'Loading…':isSaving?'Saving…':savedId?'Draft saved':'New drawing'}</b>}
        </div>

        {!mockMode && !inspecting && <ApprovedAssets viewport={mapViewport} layers={activeLayers}/>}
        {inspecting && <NetworkOverlay overlay={overlay} selected={networkSelection} onPick={id=>{if(!editing)setNetworkSelection(id);}} viewport={mapViewport} layers={activeLayers} />}
        {!inspecting && activeLayers.conductors && (
          <svg
            className="gx-sandbox-wires-svg"
            aria-label="Planned Wire Connections"
          >
            {wires.map((wire) => {
              const fromCoords = projectedPositionById.get(wire.fromAssetId);
              const toCoords = projectedPositionById.get(wire.toAssetId);
              if (!fromCoords || !toCoords) return null;

              const isServiceDrop = wire.kind === 'service_drop';

              return (
                <g key={wire.id}
                  role="button" tabIndex={0} aria-label={'Select wire '+wire.id}
                  onKeyDown={e=>{if(!locked && (e.key==='Enter'||e.key===' ')){e.preventDefault();setFocusedItemId(wire.id);}}}
                  onClick={e=>{e.stopPropagation();if(!locked){handleSelectTool('select');setFocusedItemId(focusedItemId===wire.id?null:wire.id);}}}>
                  <line className="v2-hit" x1={fromCoords.xPercent+'%'} y1={fromCoords.yPercent+'%'}
                    x2={toCoords.xPercent+'%'} y2={toCoords.yPercent+'%'}
                    style={{stroke:focusedItemId===wire.id?'#7C3AED45':'transparent',pointerEvents:activeTool==='select'?'stroke':'none'}}/>
                  <line
                    x1={`${fromCoords.xPercent}%`}
                    y1={`${fromCoords.yPercent}%`}
                    x2={`${toCoords.xPercent}%`}
                    y2={`${toCoords.yPercent}%`}
                    className={`gx-wire-line ${
                      isServiceDrop ? 'is-service-drop' : 'is-lv-line'
                    }`}
                  />
                </g>
              );
            })}
          </svg>
        )}

        <div className="gx-sandbox-markers-layer">
          {!inspecting && visibleItems.map((item) => {
            const isSelected = focusedItemId === item.id;
            const isWireSource = pendingWireSourceId === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={(e) => {if(!locked)handleAssetClick(e, item);}}
                style={markerStyle(item)}
                className={`gx-planned-marker is-${item.kind} ${
                  isSelected ? 'is-selected' : ''
                } ${isWireSource ? 'is-wire-source' : ''}`}
                aria-label={item.generatedAssetId}
                title={`${item.generatedAssetId} • ${item.label} (${item.voltageSpec})`}
              >
                <GridAssetIcon
                  kind={normalizeAssetKind(item.kind)}
                  state="draft"
                  size={28}
                  className="shrink-0 drop-shadow-sm"
                />
              </button>
            );
          })}
        </div>

        <div onClick={(e) => e.stopPropagation()}>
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
          <button
            type="button"
            onClick={() => void handleManualSave()}
            disabled={locked || isSaving || isPromoting}
            className="gx-save-draft-btn"
          >
            {isSaving ? 'Saving...' : 'Save Draft'}
          </button>

          <button
            type="button"
            onClick={toggleValidation}
            className="gx-validate-btn"
          >
            {network ? 'Back to map' : isValidationOpen ? 'Hide Validation' : 'Validate Draft'}
          </button>

          {!mockMode && !network && <button className="gx-draft-switch-btn" onClick={showNetwork} disabled={!ready||isSaving}>Network drafts</button>}
          {!mockMode && !network && <button className="gx-promote-btn"
            title={canSubmit?'Review network details before sending for approval':'Validation must pass before submission'}
            disabled={!canSubmit||!ready||isSaving||!items.length||!!lastFailedAction}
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
          {!mockMode && isValidationOpen && ready && !network &&
            <CanvasValidation code={currentDraftCode} preview={preview}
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

        {!network && selectionVisible && selected && activeTool==='select' && <div className="v2-selection" onClick={e=>e.stopPropagation()}>
          <div><strong>{selected.name}</strong><small>{selected.detail}</small></div>
          <span>Selected</span><button aria-label="Clear selection" onClick={()=>setFocusedItemId(null)}>×</button>
        </div>}
        {ready && !network && <PlanningBottomToolbar
          activeTool={activeTool}
          onSelectTool={handleSelectTool}
          pendingWireSourceLabel={pendingWireSourceLabel}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
        >
          <button type="button" className="gx-tool-btn v2-danger"
            disabled={!canRemove || !selectionVisible || !selected || activeTool!=='select'}
            onClick={()=>selected && ask({...selected,reversible:true,run:()=>deleteSelection(selected.next)})}>
            <Trash2 size={15}/> Delete selected
          </button>
        </PlanningBottomToolbar>}
      </div>
    </section>
  );
};

export default PlanningSandbox;
