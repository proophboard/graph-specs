// Copied from prooph board (eventflow-designer/src/hooks/useViewportPopupPosition.ts).
import { RefObject, useLayoutEffect, useState } from 'react';

/**
 * Approximate height of the anchor line (cursor row) in the Monaco editor.
 * The desired `top` passed to autocomplete popups is placed ~20px below the
 * cursor, so flipping the popup above the anchor means offsetting by roughly
 * this amount above the desired top.
 */
const ANCHOR_LINE_HEIGHT = 20;

/** Minimum gap to keep between the popup and the viewport edges. */
const VIEWPORT_MARGIN = 8;

export interface DesiredPosition {
  top: number;
  left: number;
}

/**
 * Keeps a fixed-positioned popup fully within the viewport.
 *
 * Given a desired anchor position (placed just below the cursor) and a ref to
 * the popup element, this measures the rendered popup and returns an adjusted
 * position that:
 *  - flips the popup above the anchor when there isn't enough room below,
 *  - clamps the top/left so the popup never overflows the viewport edges.
 *
 * The popup element must be rendered (not display:none) for measurement.
 */
export function useViewportPopupPosition<T extends HTMLElement>(
  popupRef: RefObject<T | null>,
  desired: DesiredPosition,
): DesiredPosition {
  const [adjusted, setAdjusted] = useState<DesiredPosition>(desired);
  const { top: desiredTop, left: desiredLeft } = desired;

  useLayoutEffect(() => {
    const el = popupRef.current;
    if (!el) {
      setAdjusted({ top: desiredTop, left: desiredLeft });
      return;
    }

    const reposition = () => {
      const rect = el.getBoundingClientRect();
      const viewportHeight = window.innerHeight;
      const viewportWidth = window.innerWidth;

      let top = desiredTop;
      let left = desiredLeft;

      // Vertical: flip above the anchor if the popup would overflow the bottom
      // and there is more room above than below.
      const spaceBelow = viewportHeight - desiredTop;
      const overflowsBottom = desiredTop + rect.height + VIEWPORT_MARGIN > viewportHeight;
      if (overflowsBottom) {
        // Position where the anchor line begins, then place the popup above it.
        const anchorTop = desiredTop - ANCHOR_LINE_HEIGHT;
        const flippedTop = anchorTop - rect.height;
        const spaceAbove = anchorTop;
        if (flippedTop >= VIEWPORT_MARGIN || spaceAbove > spaceBelow) {
          top = flippedTop;
        }
      }

      // Clamp within the viewport as a final safety net (also handles popups
      // taller than the available space in either direction).
      top = Math.min(top, viewportHeight - rect.height - VIEWPORT_MARGIN);
      top = Math.max(top, VIEWPORT_MARGIN);

      left = Math.min(left, viewportWidth - rect.width - VIEWPORT_MARGIN);
      left = Math.max(left, VIEWPORT_MARGIN);

      setAdjusted({ top, left });
    };

    reposition();

    // The popup's height changes as the filtered result list grows/shrinks
    // (often without the anchor position changing), so observe size changes and
    // reposition accordingly.
    const resizeObserver = new ResizeObserver(() => reposition());
    resizeObserver.observe(el);

    return () => resizeObserver.disconnect();
  }, [desiredTop, desiredLeft, popupRef]);

  return adjusted;
}
