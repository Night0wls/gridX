import React from 'react';
import {
  GridAssetKind,
  GridAssetSvgOptions,
  resolveAssetColors,
} from './gridAssetSvg';

export interface GridAssetIconProps extends GridAssetSvgOptions {
  kind: GridAssetKind;
  size?: number;
  className?: string;
  title?: string;
}

/**
 * Shared IEC 60617 / Utility GIS SVG icon component for GridX electrical assets.
 * Mirrors the exact artwork registered in MapLibre symbol layers.
 */
export const GridAssetIcon: React.FC<GridAssetIconProps> = ({
  kind,
  size = 24,
  state = 'normal',
  color,
  strokeColor,
  isCritical,
  className = '',
  title,
}) => {
  const { accent, surface, badgeRing, dashed } = resolveAssetColors(kind, {
    state,
    color,
    strokeColor,
    isCritical,
  });
  const isOpenSwitch = kind === 'switch' && state === 'open';
  const showCritical = Boolean(isCritical || state === 'critical');
  const dashArray = dashed ? '4 2.5' : undefined;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className={className}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
    >
      {title ? <title>{title}</title> : null}

      {kind === 'substation' && (
        <>
          <rect
            x="6"
            y="6"
            width="36"
            height="36"
            rx="4.5"
            fill={surface}
            stroke={accent}
            strokeWidth="3.2"
            strokeDasharray={dashArray}
          />
          <rect
            x="12.5"
            y="12.5"
            width="23"
            height="23"
            rx="2"
            fill="none"
            stroke={accent}
            strokeWidth="2.2"
          />
          <line
            x1="16"
            y1="22"
            x2="32"
            y2="22"
            stroke={accent}
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <line
            x1="20"
            y1="22"
            x2="20"
            y2="30"
            stroke={accent}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <line
            x1="28"
            y1="22"
            x2="28"
            y2="30"
            stroke={accent}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="20" cy="30" r="1.8" fill={accent} />
          <circle cx="28" cy="30" r="1.8" fill={accent} />
        </>
      )}

      {kind === 'transformer' && (
        <>
          <rect
            x="7"
            y="7"
            width="34"
            height="34"
            rx="6.5"
            fill={surface}
            stroke={accent}
            strokeWidth="3"
            strokeDasharray={dashArray}
          />
          <line
            x1="24"
            y1="10"
            x2="24"
            y2="12.5"
            stroke={accent}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <circle
            cx="24"
            cy="19.5"
            r="7"
            fill="none"
            stroke={accent}
            strokeWidth="2.6"
          />
          <circle
            cx="24"
            cy="28.5"
            r="7"
            fill="none"
            stroke={accent}
            strokeWidth="2.6"
          />
          <line
            x1="24"
            y1="35.5"
            x2="24"
            y2="38"
            stroke={accent}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </>
      )}

      {kind === 'pole' && (
        <>
          <circle
            cx="24"
            cy="24"
            r="11"
            fill={surface}
            stroke={accent}
            strokeWidth="3.2"
            strokeDasharray={dashArray}
          />
          <circle cx="24" cy="24" r="4" fill={accent} />
        </>
      )}

      {kind === 'switch' && (
        <>
          <path
            d="M24 5.5 L42.5 24 L24 42.5 L5.5 24 Z"
            fill={surface}
            stroke={accent}
            strokeWidth="3.1"
            strokeDasharray={dashArray}
            strokeLinejoin="round"
          />
          <circle cx="15" cy="24" r="2.6" fill={accent} />
          <circle
            cx="33"
            cy="24"
            r="2.6"
            fill={isOpenSwitch ? surface : accent}
            stroke={accent}
            strokeWidth="2"
          />
          {isOpenSwitch ? (
            <line
              x1="16.2"
              y1="22.8"
              x2="30.5"
              y2="14"
              stroke={accent}
              strokeWidth="3.2"
              strokeLinecap="round"
            />
          ) : (
            <line
              x1="16.5"
              y1="24"
              x2="31.5"
              y2="24"
              stroke={accent}
              strokeWidth="3.2"
              strokeLinecap="round"
            />
          )}
        </>
      )}

      {(kind === 'meter' || kind === 'home_connection') &&
        (showCritical ? (
          <>
            <circle
              cx="24"
              cy="24"
              r="17.5"
              fill={surface}
              stroke={badgeRing ?? '#DC2626'}
              strokeWidth="3.2"
              strokeDasharray={dashArray}
            />
            <path
              d="M24 14.5 V33.5 M14.5 24 H33.5"
              stroke={badgeRing ?? '#DC2626'}
              strokeWidth="4.4"
              strokeLinecap="round"
            />
          </>
        ) : (
          <>
            <rect
              x="13.5"
              y="13.5"
              width="21"
              height="21"
              rx="3.5"
              fill={surface}
              stroke={accent}
              strokeWidth="3"
              strokeDasharray={dashArray}
            />
            <rect x="20.5" y="20.5" width="7" height="7" rx="1.2" fill={accent} />
          </>
        ))}
    </svg>
  );
};
