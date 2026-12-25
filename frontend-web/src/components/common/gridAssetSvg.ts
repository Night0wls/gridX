import type * as maplibregl from 'maplibre-gl';

export type GridAssetKind =
  | 'substation'
  | 'transformer'
  | 'pole'
  | 'switch'
  | 'meter'
  | 'home_connection';

export type GridAssetVisualState =
  | 'normal'
  | 'outage'
  | 'open'
  | 'critical'
  | 'draft';

export interface GridAssetSvgOptions {
  state?: GridAssetVisualState;
  color?: string;
  strokeColor?: string;
  isCritical?: boolean;
  size?: number;
}

export interface GridAssetMapIconDef {
  id: string;
  kind: GridAssetKind;
  options?: GridAssetSvgOptions;
}

/**
 * Utility GIS / IEC 60617 default accent colors.
 * Red is reserved strictly for faults/outages and critical alarms —
 * healthy substations use deep navy so they never read as faults.
 */
export const ASSET_DEFAULT_COLORS: Record<GridAssetKind, string> = {
  substation: '#1E3A8A',
  transformer: '#1D4ED8',
  pole: '#0F766E',
  switch: '#334155',
  meter: '#0F766E',
  home_connection: '#0284C7',
};

export function normalizeAssetKind(rawKind: string): GridAssetKind {
  const k = rawKind.trim().toLowerCase();
  if (k === 'substations' || k === 'substation') return 'substation';
  if (k === 'transformers' || k === 'transformer') return 'transformer';
  if (k === 'poles' || k === 'pole') return 'pole';
  if (k === 'switches' || k === 'switch') return 'switch';
  if (k === 'meters' || k === 'meter') return 'meter';
  if (k === 'home_connection') return 'home_connection';
  return 'pole';
}

export function resolveAssetColors(
  kind: GridAssetKind,
  options: GridAssetSvgOptions = {}
): {
  accent: string;
  surface: string;
  badgeRing?: string;
  dashed?: boolean;
} {
  const state = options.state ?? 'normal';
  let accent = options.color ?? ASSET_DEFAULT_COLORS[kind];
  let surface = '#FFFFFF';
  let badgeRing: string | undefined;
  let dashed = false;

  if (state === 'outage') {
    accent = options.color ?? '#DC2626';
    surface = '#FEF2F2';
  } else if (state === 'open') {
    accent = options.color ?? '#D97706';
    surface = '#FFFBEB';
  } else if (state === 'draft') {
    accent = options.color ?? ASSET_DEFAULT_COLORS[kind];
    surface = '#EFF6FF';
    dashed = true;
  }

  if (options.isCritical || state === 'critical') {
    badgeRing = state === 'outage' ? '#DC2626' : '#D97706';
  }

  return { accent, surface, badgeRing, dashed };
}

/**
 * Builds crisp 48x48 IEC 60617 / Esri Utility Network-style SVG artwork for
 * electrical distribution assets (white-filled geometric symbols with high-
 * contrast colored strokes and clear visual hierarchy).
 */
export function buildGridAssetSvgMarkup(
  kind: GridAssetKind,
  options: GridAssetSvgOptions = {}
): string {
  const size = options.size ?? 48;
  const { accent, surface, badgeRing, dashed } = resolveAssetColors(
    kind,
    options
  );
  const isOpenSwitch = kind === 'switch' && options.state === 'open';
  const isCritical = Boolean(options.isCritical || options.state === 'critical');
  const dashAttr = dashed ? ' stroke-dasharray="4 2.5"' : '';

  let body: string;

  switch (kind) {
    case 'substation':
      // IEC / ANSI double-bordered grid substation box with internal busbar
      body = `
        <rect x="4" y="4" width="40" height="40" rx="6" fill="#FFFFFF" opacity="0.96" />
        <rect x="6" y="6" width="36" height="36" rx="4.5" fill="${surface}" stroke="${accent}" stroke-width="3.2"${dashAttr} />
        <rect x="12.5" y="12.5" width="23" height="23" rx="2" fill="none" stroke="${accent}" stroke-width="2.2" />
        <line x1="16" y1="22" x2="32" y2="22" stroke="${accent}" stroke-width="2.6" stroke-linecap="round" />
        <line x1="20" y1="22" x2="20" y2="30" stroke="${accent}" stroke-width="2.2" stroke-linecap="round" />
        <line x1="28" y1="22" x2="28" y2="30" stroke="${accent}" stroke-width="2.2" stroke-linecap="round" />
        <circle cx="20" cy="30" r="1.8" fill="${accent}" />
        <circle cx="28" cy="30" r="1.8" fill="${accent}" />
      `;
      break;

    case 'transformer':
      // IEC 60617 twin overlapping transformer windings inside crisp bordered badge
      body = `
        <rect x="5" y="5" width="38" height="38" rx="8" fill="#FFFFFF" opacity="0.96" />
        <rect x="7" y="7" width="34" height="34" rx="6.5" fill="${surface}" stroke="${accent}" stroke-width="3"${dashAttr} />
        <line x1="24" y1="10" x2="24" y2="12.5" stroke="${accent}" stroke-width="2.4" stroke-linecap="round" />
        <circle cx="24" cy="19.5" r="7" fill="none" stroke="${accent}" stroke-width="2.6" />
        <circle cx="24" cy="28.5" r="7" fill="none" stroke="${accent}" stroke-width="2.6" />
        <line x1="24" y1="35.5" x2="24" y2="38" stroke="${accent}" stroke-width="2.4" stroke-linecap="round" />
      `;
      break;

    case 'pole':
      // Compact Esri / CEB distribution pole symbol: crisp circle with center dot (⊙)
      body = `
        <circle cx="24" cy="24" r="13.5" fill="#FFFFFF" opacity="0.95" />
        <circle cx="24" cy="24" r="11" fill="${surface}" stroke="${accent}" stroke-width="3.2"${dashAttr} />
        <circle cx="24" cy="24" r="4" fill="${accent}" />
      `;
      break;

    case 'switch':
      // High-contrast utility switchgear diamond: solid bar (CLOSED) vs lifted knife-blade (OPEN)
      body = `
        <path d="M24 3 L45 24 L24 45 L3 24 Z" fill="#FFFFFF" opacity="0.96" stroke-linejoin="round" />
        <path d="M24 5.5 L42.5 24 L24 42.5 L5.5 24 Z" fill="${surface}" stroke="${accent}" stroke-width="3.1"${dashAttr} stroke-linejoin="round" />
        <circle cx="15" cy="24" r="2.6" fill="${accent}" />
        <circle cx="33" cy="24" r="2.6" fill="${isOpenSwitch ? surface : accent}" stroke="${accent}" stroke-width="2" />
        ${
          isOpenSwitch
            ? `<line x1="16.2" y1="22.8" x2="30.5" y2="14" stroke="${accent}" stroke-width="3.2" stroke-linecap="round" />`
            : `<line x1="16.5" y1="24" x2="31.5" y2="24" stroke="${accent}" stroke-width="3.2" stroke-linecap="round" />`
        }
      `;
      break;

    case 'meter':
    case 'home_connection':
    default:
      if (isCritical) {
        // Distinct critical facility badge (Hospital / Water Utility) with high-contrast cross
        const ringColor = badgeRing ?? '#DC2626';
        body = `
          <circle cx="24" cy="24" r="20" fill="#FFFFFF" opacity="0.98" />
          <circle cx="24" cy="24" r="17.5" fill="${surface}" stroke="${ringColor}" stroke-width="3.2"${dashAttr} />
          <path d="M24 14.5 V33.5 M14.5 24 H33.5" stroke="${ringColor}" stroke-width="4.4" stroke-linecap="round" />
        `;
      } else {
        // Compact Esri-style service point square for standard domestic meters
        body = `
          <rect x="11" y="11" width="26" height="26" rx="5" fill="#FFFFFF" opacity="0.95" />
          <rect x="13.5" y="13.5" width="21" height="21" rx="3.5" fill="${surface}" stroke="${accent}" stroke-width="3"${dashAttr} />
          <rect x="20.5" y="20.5" width="7" height="7" rx="1.2" fill="${accent}" />
        `;
      }
      break;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 48 48">${body}</svg>`;
}

function loadSvgAsImage(svgMarkup: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image(48, 48);
    img.onload = () => resolve(img);
    img.onerror = err => reject(err);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
  });
}

/**
 * Registers IEC 60617 / Utility GIS SVG icons onto a MapLibre map instance.
 */
export async function registerGridAssetMapIcons(
  map: maplibregl.Map,
  definitions: GridAssetMapIconDef[]
): Promise<void> {
  await Promise.all(
    definitions.map(async def => {
      if (map.hasImage(def.id)) return;
      const svg = buildGridAssetSvgMarkup(def.kind, def.options);
      const img = await loadSvgAsImage(svg);
      if (!map.hasImage(def.id)) {
        map.addImage(def.id, img, { pixelRatio: 2 });
      }
    })
  );
}
