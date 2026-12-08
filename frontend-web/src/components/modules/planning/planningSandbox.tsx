import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PlannedAssetKind,
  PlannedGridItem,
  PlanningHistorySnapshot,
  PlanningLayerCounts,
  PlanningLayerToggles,
  PlanningToolMode,
  PlanningWireConnection,
} from './planning';
import {
  calculateLayerCounts,
  createPlannedAsset,
  createWireConnection,
  loadInitialPlanningDraft,
  promotePlanningDraftMock,
  saveDraftToLocalMock,
} from './planningService';
import { PlanningBottomToolbar } from './bottomToolBar';
import { MapLayer } from '../../layout/mapLayerFloatingCard';
import { GisMapViewport } from '../gis/GisMap';
import './planningSandbox.css';