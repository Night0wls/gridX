import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../services/api';
import { ApiHttpError } from '../../../services/http';
import type {
  OutageTraceResult,
  OverloadReportResponse,
  PlanningDraft,
} from '../../../types';
import {
  defaultFaultTypeForKind,
  EMPTY_ANALYTICS_NETWORK,
  parseGisLayersToAnalyticsNetwork,
  type AnalyticsNetworkSnapshot,
  type FaultOriginKind,
  type FaultType,
} from './outageTraversal';
import {
  chooseInitialOrigin,
  findStartOrigin,
  UNSUPPORTED_START_MESSAGE,
} from './outageOrigin';

function formatErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiHttpError) {
    return err.error_code ? `${err.detail} (${err.error_code})` : err.detail;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

export interface AnalyticsFocusRequest {
  coordinates: [number, number];
  nonce: number;
}

/**
 * @param startAssetId Asset picked on another screen. The first outage check
 *   starts there instead of at the default switch.
 * @param onStartHandled Called once that asset has been used.
 */
export function useAnalyticsData(
  startAssetId: string | null = null,
  onStartHandled?: () => void
) {
  const [network, setNetwork] = useState<AnalyticsNetworkSnapshot>(
    EMPTY_ANALYTICS_NETWORK
  );
  const [overloadReport, setOverloadReport] =
    useState<OverloadReportResponse | null>(null);
  const [drafts, setDrafts] = useState<PlanningDraft[]>([]);

  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);
  const [selectedOriginCode, setSelectedOriginCode] = useState<string>('');
  const [faultType, setFaultType] = useState<FaultType>('AIR_BREAK_SWITCH_OPEN');
  const [switchOverrides, setSwitchOverrides] = useState<
    Record<string, 'OPEN' | 'CLOSED'>
  >({});

  const [traceResult, setTraceResult] = useState<OutageTraceResult | null>(null);
  const [isLoadingNetwork, setIsLoadingNetwork] = useState<boolean>(true);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [isTracing, setIsTracing] = useState<boolean>(false);
  const [traceError, setTraceError] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] =
    useState<AnalyticsFocusRequest | null>(null);
  const [networkLoadKey, setNetworkLoadKey] = useState<string>('');
  const [reloadNonce, setReloadNonce] = useState(0);

  const loadSeqRef = useRef(0);
  const traceSeqRef = useRef(0);
  const focusSeqRef = useRef(0);
  const pendingStartRef = useRef(startAssetId);
  const onStartHandledRef = useRef(onStartHandled);
  // Lets a refresh keep the place being checked without reloading on every pick.
  const originCodeRef = useRef('');

  const focusOnCoordinates = useCallback((coords: [number, number]) => {
    focusSeqRef.current += 1;
    setFocusRequest({
      coordinates: [coords[0], coords[1]],
      nonce: focusSeqRef.current,
    });
  }, []);

  const clearFocusRequest = useCallback(() => {
    setFocusRequest(null);
  }, []);

  const effectiveSwitchStates = useMemo(
    () => ({ ...network.switchDefaults, ...switchOverrides }),
    [network.switchDefaults, switchOverrides]
  );

  const executeTrace = useCallback(
    async (params: {
      originCode: string;
      faultType: FaultType;
      overrides: Record<string, 'OPEN' | 'CLOSED'>;
      draftId: string | null;
    }) => {
      if (!params.originCode) return;

      const seq = ++traceSeqRef.current;
      setIsTracing(true);
      setTraceError(null);

      try {
        const result = await api.runOutageTrace(
          params.originCode,
          params.faultType,
          {
            draftId: params.draftId,
            switchOverrides: params.overrides,
          }
        );

        if (seq !== traceSeqRef.current) return;

        setTraceResult(result);
      } catch (err) {
        if (seq !== traceSeqRef.current) return;
        setTraceError(
          formatErrorMessage(err, 'Failed to execute outage trace.')
        );
      } finally {
        if (seq === traceSeqRef.current) {
          setIsTracing(false);
        }
      }
    },
    []
  );

  // Load available planning drafts once (non-fatal if endpoint not deployed yet)
  useEffect(() => {
    let active = true;
    api
      .getDrafts()
      .then(list => {
        if (!active) return;
        setDrafts(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (!active) return;
        setDrafts([]);
      });
    return () => {
      active = false;
    };
  }, [reloadNonce]);

  // Load GIS network layers & transformer overload report whenever draft_id changes
  useEffect(() => {
    const seq = ++loadSeqRef.current;

    Promise.all([
      api.getGisLayers(undefined, selectedDraftId ?? undefined),
      api.getTransformerOverload({
        draftId: selectedDraftId ?? undefined,
      }),
    ])
      .then(([gisResponse, overload]) => {
        if (seq !== loadSeqRef.current) return;

        setNetworkError(null);
        const parsed = parseGisLayersToAnalyticsNetwork(gisResponse);
        setNetwork(parsed);
        setNetworkLoadKey(`${selectedDraftId ?? 'live'}:${seq}`);
        setOverloadReport(overload);
        setSwitchOverrides({});

        const requestedAssetId = pendingStartRef.current;
        pendingStartRef.current = null;
        const nextOrigin = requestedAssetId
          ? findStartOrigin(parsed, requestedAssetId)
          : chooseInitialOrigin(parsed, originCodeRef.current);
        if (requestedAssetId) onStartHandledRef.current?.();

        originCodeRef.current = nextOrigin?.code ?? '';
        if (nextOrigin) {
          const nextFault = defaultFaultTypeForKind(nextOrigin.kind);
          setSelectedOriginCode(nextOrigin.code);
          setFaultType(nextFault);
          void executeTrace({
            originCode: nextOrigin.code,
            faultType: nextFault,
            overrides: {},
            draftId: selectedDraftId,
          });
        } else {
          setSelectedOriginCode('');
          setTraceResult(null);
          setTraceError(requestedAssetId ? UNSUPPORTED_START_MESSAGE : null);
        }
      })
      .catch(err => {
        if (seq !== loadSeqRef.current) return;
        setNetworkError(
          formatErrorMessage(
            err,
            'Unable to load live network layers or transformer loading report.'
          )
        );
      })
      .finally(() => {
        if (seq === loadSeqRef.current) {
          setIsLoadingNetwork(false);
        }
      });
  }, [selectedDraftId, reloadNonce, executeTrace]);

  const selectDraft = useCallback((draftId: string | null) => {
    setIsLoadingNetwork(true);
    setNetworkError(null);
    setSelectedDraftId(draftId);
  }, []);

  const selectOrigin = useCallback(
    (code: string, explicitKind?: FaultOriginKind) => {
      const opt = network.originOptions.find(o => o.code === code);
      const kind: FaultOriginKind = explicitKind ?? opt?.kind ?? 'POLE';
      const nextFault = defaultFaultTypeForKind(kind);

      originCodeRef.current = code;
      setSelectedOriginCode(code);
      setFaultType(nextFault);
      void executeTrace({
        originCode: code,
        faultType: nextFault,
        overrides: switchOverrides,
        draftId: selectedDraftId,
      });
    },
    [network.originOptions, switchOverrides, selectedDraftId, executeTrace]
  );

  const runTrace = useCallback(() => {
    if (!selectedOriginCode) return;
    void executeTrace({
      originCode: selectedOriginCode,
      faultType,
      overrides: switchOverrides,
      draftId: selectedDraftId,
    });
  }, [
    selectedOriginCode,
    faultType,
    switchOverrides,
    selectedDraftId,
    executeTrace,
  ]);

  const toggleSwitchOverride = useCallback(
    (switchCode: string) => {
      const liveDefault = network.switchDefaults[switchCode] ?? 'CLOSED';
      const currentEffective = switchOverrides[switchCode] ?? liveDefault;
      const nextState: 'OPEN' | 'CLOSED' =
        currentEffective === 'OPEN' ? 'CLOSED' : 'OPEN';

      const nextOverrides = { ...switchOverrides };
      if (nextState === liveDefault) {
        delete nextOverrides[switchCode];
      } else {
        nextOverrides[switchCode] = nextState;
      }

      setSwitchOverrides(nextOverrides);

      if (selectedOriginCode) {
        void executeTrace({
          originCode: selectedOriginCode,
          faultType,
          overrides: nextOverrides,
          draftId: selectedDraftId,
        });
      }
    },
    [
      network.switchDefaults,
      switchOverrides,
      selectedOriginCode,
      faultType,
      selectedDraftId,
      executeTrace,
    ]
  );

  const resetSwitchOverrides = useCallback(() => {
    setSwitchOverrides({});
    if (selectedOriginCode) {
      void executeTrace({
        originCode: selectedOriginCode,
        faultType,
        overrides: {},
        draftId: selectedDraftId,
      });
    }
  }, [selectedOriginCode, faultType, selectedDraftId, executeTrace]);

  const resetSimulation = useCallback(() => {
    if (selectedDraftId !== null) {
      setIsLoadingNetwork(true);
      setNetworkError(null);
      setSwitchOverrides({});
      setSelectedDraftId(null);
    } else {
      resetSwitchOverrides();
    }
  }, [selectedDraftId, resetSwitchOverrides]);

  const clearTrace = useCallback(() => {
    traceSeqRef.current += 1;
    setIsTracing(false);
    setTraceError(null);
    setTraceResult(null);
    originCodeRef.current = '';
    setSelectedOriginCode('');
    setSwitchOverrides({});
  }, []);

  const refreshAll = useCallback(() => {
    setIsLoadingNetwork(true);
    setNetworkError(null);
    setReloadNonce(prev => prev + 1);
  }, []);

  return {
    network,
    overloadReport,
    drafts,
    selectedDraftId,
    selectedOriginCode,
    switchOverrides,
    effectiveSwitchStates,
    traceResult,
    isLoadingNetwork,
    networkError,
    isTracing,
    traceError,
    networkLoadKey,
    focusRequest,
    focusOnCoordinates,
    clearFocusRequest,
    selectDraft,
    selectOrigin,
    runTrace,
    toggleSwitchOverride,
    resetSwitchOverrides,
    resetSimulation,
    clearTrace,
    refreshAll,
  };
}
