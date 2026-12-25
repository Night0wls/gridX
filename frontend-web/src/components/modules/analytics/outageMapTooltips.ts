import type * as maplibregl from 'maplibre-gl';

export interface ConductorArrowIconDef {
  id: string;
  fill: string;
  stroke: string;
}

export const CONDUCTOR_ARROW_ICONS: readonly ConductorArrowIconDef[] = [
  { id: 'conductor-arrow-33kV', fill: '#DC2626', stroke: '#FFFFFF' },
  { id: 'conductor-arrow-11kV', fill: '#D97706', stroke: '#FFFFFF' },
  { id: 'conductor-arrow-400V', fill: '#0D9488', stroke: '#FFFFFF' },
  { id: 'conductor-arrow-default', fill: '#64748B', stroke: '#FFFFFF' },
  { id: 'conductor-arrow-outage', fill: '#EF4444', stroke: '#FFFFFF' },
] as const;

export function buildConductorArrowSvg(fill: string, stroke: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M5 4.5 L19 12 L5 19.5 L8.8 12 Z" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round" /></svg>`;
}

function loadArrowSvgAsImage(svgMarkup: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image(24, 24);
    img.onload = () => resolve(img);
    img.onerror = err => reject(err);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
  });
}

export async function registerConductorArrowIcons(
  map: maplibregl.Map
): Promise<void> {
  await Promise.all(
    CONDUCTOR_ARROW_ICONS.map(async def => {
      if (map.hasImage(def.id)) return;
      const img = await loadArrowSvgAsImage(
        buildConductorArrowSvg(def.fill, def.stroke)
      );
      if (!map.hasImage(def.id)) {
        map.addImage(def.id, img, { pixelRatio: 2 });
      }
    })
  );
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function badgeHtml(text: string, bg: string, fg: string): string {
  return `<span style="display:inline-block;padding:1px 6px;border-radius:9999px;font-size:10px;font-weight:700;background:${bg};color:${fg};line-height:1.4;">${escapeHtml(text)}</span>`;
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function toBool(value: unknown): boolean {
  return value === true || value === 'true';
}

export function buildNodeTooltipHtml(props: Record<string, unknown>): string {
  const code = escapeHtml(props.code || 'Asset');
  const kind = String(props.kind || 'POLE');
  const isOutage = toBool(props.is_outage);
  const isOrigin = toBool(props.is_origin);
  const isDraft = toBool(props.is_draft);

  const badges: string[] = [];
  if (isOrigin) badges.push(badgeHtml('POWER FAILS HERE', '#FEE2E2', '#B91C1C'));
  if (isOutage) badges.push(badgeHtml('NO POWER', '#FEE2E2', '#B91C1C'));
  if (isDraft) badges.push(badgeHtml('DRAFT', '#DBEAFE', '#1D4ED8'));

  const rows: string[] = [];
  let subtitle: string;

  if (kind === 'SUBSTATION') {
    subtitle = 'Primary Substation';
    const name = props.name ? String(props.name) : '';
    if (name && name !== String(props.code)) {
      rows.push(`<div>${escapeHtml(name)}</div>`);
    }
    const capacity = toFiniteNumber(props.capacity_mva);
    if (capacity !== null && capacity > 0) {
      rows.push(`<div>Capacity: <strong>${capacity.toFixed(1)} MVA</strong></div>`);
    }
  } else if (kind === 'TRANSFORMER') {
    subtitle = 'Distribution Transformer';
    const poleCode = props.pole_code ? String(props.pole_code) : '';
    const ratedKva = toFiniteNumber(props.rated_kva);
    const admdLoadKva = toFiniteNumber(props.dynamic_admd_load_kva);
    const utilizationPct = toFiniteNumber(props.utilization_pct);
    const loadStatus = props.load_status ? String(props.load_status) : '';

    if (loadStatus === 'OVERLOADED') {
      badges.push(badgeHtml('OVERLOADED', '#FEE2E2', '#B91C1C'));
    } else if (loadStatus === 'HIGH_LOAD') {
      badges.push(badgeHtml('HIGH LOAD', '#FEF3C7', '#B45309'));
    } else if (loadStatus) {
      badges.push(badgeHtml(loadStatus, '#DCFCE7', '#15803D'));
    }

    if (poleCode) {
      rows.push(`<div>Mounted on: <strong style="font-family:monospace">${escapeHtml(poleCode)}</strong></div>`);
    }
    if (admdLoadKva !== null && ratedKva !== null && ratedKva > 0) {
      const pctText =
        utilizationPct !== null ? ` (${utilizationPct.toFixed(1)}%)` : '';
      rows.push(
        `<div>Load: <strong>${admdLoadKva.toFixed(1)} / ${ratedKva} kVA${escapeHtml(pctText)}</strong></div>`
      );
    } else if (ratedKva !== null && ratedKva > 0) {
      rows.push(`<div>Rated: <strong>${ratedKva} kVA</strong></div>`);
    }
  } else if (kind === 'SWITCH') {
    subtitle = props.switch_type
      ? String(props.switch_type).replace(/_/g, ' ')
      : 'Line Switch';
    const isOpen = toBool(props.is_open_switch);
    const isPruned = toBool(props.is_pruned_switch);
    const isOverridden = toBool(props.is_overridden);
    const poleCode = props.pole_code ? String(props.pole_code) : '';

    badges.push(
      isOpen
        ? badgeHtml('OPEN', '#FEF3C7', '#B45309')
        : badgeHtml('CLOSED', '#DCFCE7', '#15803D')
    );
    if (isPruned) badges.push(badgeHtml('OUTAGE STOPS HERE', '#FEF3C7', '#92400E'));
    if (isOverridden) badges.push(badgeHtml('OVERRIDE', '#DBEAFE', '#1D4ED8'));

    if (poleCode) {
      rows.push(`<div>Mounted on: <strong style="font-family:monospace">${escapeHtml(poleCode)}</strong></div>`);
    }
  } else {
    subtitle = 'Utility Pole';
    const feederCode = props.feeder_code ? String(props.feeder_code) : '';
    if (!isOutage) {
      badges.push(badgeHtml('HAS POWER', '#DCFCE7', '#15803D'));
    }
    if (feederCode) {
      rows.push(`<div>Feeder: <strong style="font-family:monospace">${escapeHtml(feederCode)}</strong></div>`);
    }
  }

  const hint =
    kind === 'POLE' || kind === 'SWITCH' || kind === 'TRANSFORMER'
      ? '<div style="margin-top:4px;font-size:10px;color:#64748B;">Click to see who loses power</div>'
      : '';

  return `<div style="min-width:170px;max-width:250px;font-family:system-ui,-apple-system,sans-serif;color:#0F172A;font-size:11px;line-height:1.45;">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
      <strong style="font-family:monospace;font-size:12px;">${code}</strong>
      <span style="font-size:10px;color:#64748B;text-transform:uppercase;font-weight:600;">${escapeHtml(subtitle)}</span>
    </div>
    ${badges.length > 0 ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;">${badges.join('')}</div>` : ''}
    ${rows.length > 0 ? `<div style="margin-top:5px;color:#334155;">${rows.join('')}</div>` : ''}
    ${hint}
  </div>`;
}

export function buildMeterTooltipHtml(props: Record<string, unknown>): string {
  const meterNo = escapeHtml(props.code || 'Meter');
  const customerName = escapeHtml(props.customer_name || props.code || 'Customer');
  const transformerCode = props.transformer_code
    ? String(props.transformer_code)
    : '';
  const demandKva = toFiniteNumber(props.contract_demand_kva);
  const priorityLevel = String(props.priority_level || 'STANDARD');
  const isCritical = toBool(props.is_critical);
  const isOutage = toBool(props.is_outage);
  const isDraft = toBool(props.is_draft);

  const badges: string[] = [];
  if (priorityLevel === 'HIGH_PRIORITY_HOSPITAL') {
    badges.push(badgeHtml('HOSPITAL • CRITICAL', '#FEE2E2', '#B91C1C'));
  } else if (priorityLevel === 'HIGH_PRIORITY_WATER_PUMP') {
    badges.push(badgeHtml('WATER PUMP • CRITICAL', '#FEF3C7', '#B45309'));
  } else if (isCritical) {
    badges.push(badgeHtml('CRITICAL', '#FCE7F3', '#BE185D'));
  } else {
    badges.push(badgeHtml('STANDARD', '#F1F5F9', '#475569'));
  }

  badges.push(
    isOutage
      ? badgeHtml('NO POWER', '#FEE2E2', '#B91C1C')
      : badgeHtml('HAS POWER', '#DCFCE7', '#15803D')
  );
  if (isDraft) {
    badges.push(badgeHtml('DRAFT', '#DBEAFE', '#1D4ED8'));
  }

  const metaParts: string[] = [];
  if (demandKva !== null && demandKva > 0) {
    metaParts.push(`${demandKva.toFixed(1)} kVA`);
  }
  if (transformerCode) {
    metaParts.push(`TX ${transformerCode}`);
  }

  return `<div style="min-width:185px;max-width:260px;font-family:system-ui,-apple-system,sans-serif;color:#0F172A;font-size:11px;line-height:1.45;">
    <div style="font-weight:700;font-size:12px;">${customerName}</div>
    <div style="font-family:monospace;font-size:10px;color:#64748B;">${meterNo}${metaParts.length > 0 ? ` • ${escapeHtml(metaParts.join(' • '))}` : ''}</div>
    <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:5px;">${badges.join('')}</div>
  </div>`;
}

export interface SimulationModeBannerInfo {
  isActive: boolean;
  tone: 'amber' | 'blue';
  summary: string;
}

export function getSimulationModeBannerInfo(params: {
  switchOverrides: Record<string, 'OPEN' | 'CLOSED'>;
  selectedDraftId: string | null;
  draftLabel?: string | null;
}): SimulationModeBannerInfo {
  const overrideCount = Object.keys(params.switchOverrides).length;
  const hasDraft = Boolean(params.selectedDraftId);

  if (!hasDraft && overrideCount === 0) {
    return { isActive: false, tone: 'amber', summary: '' };
  }

  const parts: string[] = [];
  if (hasDraft) {
    const label =
      params.draftLabel?.trim() ||
      (params.selectedDraftId ? params.selectedDraftId.slice(0, 8) : 'Draft');
    parts.push(`plan ${label} included`);
  }
  if (overrideCount > 0) {
    parts.push(
      `${overrideCount} ${overrideCount === 1 ? 'switch' : 'switches'} changed`
    );
  }

  return {
    isActive: true,
    tone: overrideCount > 0 ? 'amber' : 'blue',
    summary: `What-if: ${parts.join(', ')}. The real network is not affected.`,
  };
}
