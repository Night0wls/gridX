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
 * Shared colour-coded SVG icon component for GridX electrical assets.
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
  const { fill, stroke, badgeRing, dashed } = resolveAssetColors(kind, {
    state,
    color,
    strokeColor,
    isCritical,
  });
  const isOpenSwitch = kind === 'switch' && state === 'open';
  const dashArray = dashed ? '3.5 2.5' : undefined;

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
      {badgeRing ? (
        <circle
          cx="24"
          cy="24"
          r="22"
          fill="none"
          stroke={badgeRing}
          strokeWidth="2.8"
        />
      ) : null}

      {kind === 'substation' && (
        <>
          <path
            d="M24 4 L41 13.5 V34.5 L24 44 L7 34.5 V13.5 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.6"
            strokeDasharray={dashArray}
            strokeLinejoin="round"
          />
          <path
            d="M26.5 12.5 L18 25 H24.5 L21.5 35.5 L31 22.5 H24.5 Z"
            fill="#FFFFFF"
            stroke="#FFFFFF"
            strokeWidth="1"
            strokeLinejoin="round"
          />
        </>
      )}

      {kind === 'transformer' && (
        <>
          <rect
            x="7"
            y="7"
            width="34"
            height="34"
            rx="8"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.6"
            strokeDasharray={dashArray}
          />
          <circle
            cx="24"
            cy="19.5"
            r="6.5"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2.3"
          />
          <circle
            cx="24"
            cy="28.5"
            r="6.5"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2.3"
          />
          <line
            x1="15"
            y1="24"
            x2="33"
            y2="24"
            stroke="#FFFFFF"
            strokeWidth="1.6"
            strokeLinecap="round"
            opacity="0.85"
          />
        </>
      )}

      {kind === 'pole' && (
        <>
          <circle
            cx="24"
            cy="24"
            r="16.5"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.6"
            strokeDasharray={dashArray}
          />
          <line
            x1="24"
            y1="13"
            x2="24"
            y2="35"
            stroke="#FFFFFF"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <line
            x1="14.5"
            y1="18"
            x2="33.5"
            y2="18"
            stroke="#FFFFFF"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <circle cx="16" cy="15.5" r="1.6" fill="#FFFFFF" />
          <circle cx="32" cy="15.5" r="1.6" fill="#FFFFFF" />
          <line
            x1="18.5"
            y1="35"
            x2="29.5"
            y2="35"
            stroke="#FFFFFF"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </>
      )}

      {kind === 'switch' && (
        <>
          <path
            d="M24 5 L43 24 L24 43 L5 24 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.6"
            strokeDasharray={dashArray}
            strokeLinejoin="round"
          />
          <circle cx="16.5" cy="24" r="2.2" fill="#FFFFFF" />
          <circle cx="31.5" cy="24" r="2.2" fill="#FFFFFF" />
          {isOpenSwitch ? (
            <line
              x1="18"
              y1="22.8"
              x2="29"
              y2="15.5"
              stroke="#FFFFFF"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
          ) : (
            <line
              x1="18.5"
              y1="24"
              x2="29.5"
              y2="24"
              stroke="#FFFFFF"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
          )}
        </>
      )}

      {(kind === 'meter' || kind === 'home_connection') && (
        <>
          <circle
            cx="24"
            cy="24"
            r="15.5"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.5"
            strokeDasharray={dashArray}
          />
          <rect
            x="15.5"
            y="15.5"
            width="17"
            height="17"
            rx="3.5"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2"
          />
          <path
            d="M18.5 25 A5.5 5.5 0 0 1 29.5 25"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <line
            x1="24"
            y1="25"
            x2="27.2"
            y2="20.8"
            stroke="#FFFFFF"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="24" cy="25.5" r="1.4" fill="#FFFFFF" />
        </>
      )}
    </svg>
  );
};
