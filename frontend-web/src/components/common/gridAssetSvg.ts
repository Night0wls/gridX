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

export const ASSET_DEFAULT_COLORS: Record<GridAssetKind, string> = {
  substation: '#DC2626',
  transformer: '#0B57D0',
  pole: '#D97706',
  switch: '#475569',
  meter: '#10B981',
  home_connection: '#0EA5E9',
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
): { fill: string; stroke: string; badgeRing?: string; dashed?: boolean } {
  const state = options.state ?? 'normal';
  let fill = options.color ?? ASSET_DEFAULT_COLORS[kind];
  let stroke = options.strokeColor ?? '#FFFFFF';
  let badgeRing: string | undefined;
  let dashed = false;

  if (state === 'outage') {
    fill = options.color ?? '#EF4444';
  } else if (state === 'open') {
    fill = options.color ?? '#F59E0B';
  } else if (state === 'draft') {
    fill = options.color ?? ASSET_DEFAULT_COLORS[kind];
    dashed = true;
  }

  if (options.isCritical || state === 'critical') {
    badgeRing = '#F59E0B';
  }

  return { fill, stroke, badgeRing, dashed };
}

/**
 * Builds crisp 48x48 colour-coded SVG artwork for electrical grid assets.
 * Used both for MapLibre symbol layers (via Image) and React UI consistency.
 */
export function buildGridAssetSvgMarkup(
  kind: GridAssetKind,
  options: GridAssetSvgOptions = {}
): string {
  const size = options.size ?? 48;
  const { fill, stroke, badgeRing, dashed } = resolveAssetColors(kind, options);
  const isOpenSwitch = kind === 'switch' && options.state === 'open';
  const dashAttr = dashed ? ' stroke-dasharray="3.5 2.5"' : '';

  const outerRing = badgeRing
    ? `<circle cx="24" cy="24" r="22" fill="none" stroke="${badgeRing}" stroke-width="2.8" />`
    : '';

  let body = '';

  switch (kind) {
    case 'substation':
      body = `
        <path d="M24 4 L41 13.5 V34.5 L24 44 L7 34.5 V13.5 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.6"${dashAttr} stroke-linejoin="round" />
        <path d="M26.5 12.5 L18 25 H24.5 L21.5 35.5 L31 22.5 H24.5 Z" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="1" stroke-linejoin="round" />
      `;
      break;

    case 'transformer':
      body = `
        <rect x="7" y="7" width="34" height="34" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="2.6"${dashAttr} />
        <circle cx="24" cy="19.5" r="6.5" fill="none" stroke="#FFFFFF" stroke-width="2.3" />
        <circle cx="24" cy="28.5" r="6.5" fill="none" stroke="#FFFFFF" stroke-width="2.3" />
        <line x1="15" y1="24" x2="33" y2="24" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round" opacity="0.85" />
      `;
      break;

    case 'pole':
      body = `
        <circle cx="24" cy="24" r="16.5" fill="${fill}" stroke="${stroke}" stroke-width="2.6"${dashAttr} />
        <line x1="24" y1="13" x2="24" y2="35" stroke="#FFFFFF" stroke-width="2.8" stroke-linecap="round" />
        <line x1="14.5" y1="18" x2="33.5" y2="18" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" />
        <circle cx="16" cy="15.5" r="1.6" fill="#FFFFFF" />
        <circle cx="32" cy="15.5" r="1.6" fill="#FFFFFF" />
        <line x1="18.5" y1="35" x2="29.5" y2="35" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" />
      `;
      break;

    case 'switch':
      body = `
        <path d="M24 5 L43 24 L24 43 L5 24 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.6"${dashAttr} stroke-linejoin="round" />
        <circle cx="16.5" cy="24" r="2.2" fill="#FFFFFF" />
        <circle cx="31.5" cy="24" r="2.2" fill="#FFFFFF" />
        ${
          isOpenSwitch
            ? '<line x1="18" y1="22.8" x2="29" y2="15.5" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" />'
            : '<line x1="18.5" y1="24" x2="29.5" y2="24" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" />'
        }
      `;
      break;

    case 'meter':
    case 'home_connection':
    default:
      body = `
        <circle cx="24" cy="24" r="15.5" fill="${fill}" stroke="${stroke}" stroke-width="2.5"${dashAttr} />
        <rect x="15.5" y="15.5" width="17" height="17" rx="3.5" fill="none" stroke="#FFFFFF" stroke-width="2" />
        <path d="M18.5 25 A5.5 5.5 0 0 1 29.5 25" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" />
        <line x1="24" y1="25" x2="27.2" y2="20.8" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" />
        <circle cx="24" cy="25.5" r="1.4" fill="#FFFFFF" />
      `;
      break;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 48 48">${outerRing}${body}</svg>`;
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
 * Registers colour-coded SVG icons onto a MapLibre map instance.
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
