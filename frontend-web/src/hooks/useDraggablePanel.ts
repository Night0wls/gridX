import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';

interface Offset {
  x: number;
  y: number;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface DraggablePanelBinding<T extends HTMLElement = HTMLDivElement> {
  bindPanel: (node: T | null) => void;
  isDragging: boolean;
  panelStyle: CSSProperties;
  handleProps: {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
    onDoubleClick: () => void;
    style: CSSProperties;
    title: string;
  };
  resetPosition: () => void;
}

const INTERACTIVE_SELECTOR = 'button, a, input, select, textarea, [role="button"]';

export function useDraggablePanel<T extends HTMLElement = HTMLDivElement>(
  margin: number = 12
): DraggablePanelBinding<T> {
  const panelElementRef = useRef<T | null>(null);
  const bindPanel = useCallback((node: T | null) => {
    panelElementRef.current = node;
  }, []);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<DragState | null>(null);

  const resetPosition = useCallback(() => {
    setOffset({ x: 0, y: 0 });
  }, []);

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;

      const target = event.target as HTMLElement | null;
      if (target?.closest(INTERACTIVE_SELECTOR)) return;

      const panel = panelElementRef.current;
      let minX = -Infinity;
      let maxX = Infinity;
      let minY = -Infinity;
      let maxY = Infinity;

      if (panel) {
        const rect = panel.getBoundingClientRect();
        const topBound = Math.max(margin, 72);

        minX = offset.x + (margin - rect.left);
        maxX = offset.x + (window.innerWidth - margin - rect.right);
        minY = offset.y + (topBound - rect.top);
        maxY = offset.y + (window.innerHeight - margin - rect.bottom);

        if (minX > maxX) {
          minX = offset.x;
          maxX = offset.x;
        }
        if (minY > maxY) {
          minY = offset.y;
          maxY = offset.y;
        }
      }

      dragRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originX: offset.x,
        originY: offset.y,
        minX,
        maxX,
        minY,
        maxY,
      };
      setIsDragging(true);
      event.preventDefault();
    },
    [margin, offset.x, offset.y]
  );

  useEffect(() => {
    if (!isDragging) return;

    const handleMove = (event: PointerEvent) => {
      const state = dragRef.current;
      if (!state || event.pointerId !== state.pointerId) return;

      const nextX = Math.min(
        state.maxX,
        Math.max(state.minX, state.originX + (event.clientX - state.startX))
      );
      const nextY = Math.min(
        state.maxY,
        Math.max(state.minY, state.originY + (event.clientY - state.startY))
      );

      setOffset({ x: nextX, y: nextY });
    };

    const handleEnd = (event: PointerEvent) => {
      const state = dragRef.current;
      if (!state || event.pointerId !== state.pointerId) return;
      dragRef.current = null;
      setIsDragging(false);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleEnd);
    window.addEventListener('pointercancel', handleEnd);

    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleEnd);
      window.removeEventListener('pointercancel', handleEnd);
    };
  }, [isDragging]);

  const panelStyle: CSSProperties = {
    transform:
      offset.x === 0 && offset.y === 0
        ? undefined
        : `translate3d(${offset.x}px, ${offset.y}px, 0)`,
    willChange: isDragging ? 'transform' : undefined,
  };

  return {
    bindPanel,
    isDragging,
    panelStyle,
    handleProps: {
      onPointerDown,
      onDoubleClick: resetPosition,
      style: {
        cursor: isDragging ? 'grabbing' : 'grab',
        userSelect: 'none',
        touchAction: 'none',
      },
      title: 'Drag to move (double-click to reset)',
    },
    resetPosition,
  };
}
