import * as React from "react";
import styles from "./style.module.scss";

// Figma plugin windows can't be resized by dragging their frame, so these
// handles on the right edge, bottom edge and bottom-right corner ask the
// plugin code to resize the window instead.

type Axis = "x" | "y" | "xy";

interface DragStart {
  axis: Axis;
  // Distance from the pointer to the window's right and bottom edges when
  // the drag started, so the edge stays exactly that far from the pointer.
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
}

const postResize = (width: number, height: number, done = false) => {
  parent.postMessage(
    { pluginMessage: { type: "resize", width, height, done } },
    "*"
  );
};

const ResizeHandles: React.FunctionComponent = () => {
  const dragStart = React.useRef<DragStart | null>(null);
  const lastSent = React.useRef({ width: 0, height: 0 });

  // Measured from the pointer's position inside the window rather than how
  // far it moved on screen: the window grows from its top-left corner, so
  // this stays right even when Figma's zoom makes screen pixels differ from
  // the window's, and a late resize can't make the edge drift.
  const getSize = (e: React.PointerEvent) => {
    const start = dragStart.current;
    return {
      width:
        start.axis === "y"
          ? start.width
          : Math.round(e.clientX + start.offsetX),
      height:
        start.axis === "x"
          ? start.height
          : Math.round(e.clientY + start.offsetY)
    };
  };

  const handlePointerDown = (axis: Axis) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    dragStart.current = {
      axis,
      offsetX: window.innerWidth - e.clientX,
      offsetY: window.innerHeight - e.clientY,
      width: window.innerWidth,
      height: window.innerHeight
    };
    lastSent.current = { width: window.innerWidth, height: window.innerHeight };
  };

  // Each move is sent straight away: waiting for the next frame only adds
  // delay on top of the trip through the plugin code.
  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragStart.current) return;
    // The button was released somewhere the window never heard about
    // (outside it, before it caught up): finish the drag instead of
    // resizing on hover.
    if (e.buttons === 0) {
      handlePointerUp(e);
      return;
    }
    const size = getSize(e);
    if (
      size.width === lastSent.current.width &&
      size.height === lastSent.current.height
    ) {
      return;
    }
    lastSent.current = size;
    postResize(size.width, size.height);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!dragStart.current) return;
    const { width, height } = getSize(e);
    dragStart.current = null;
    const target = e.target as Element;
    if (target.hasPointerCapture(e.pointerId)) {
      target.releasePointerCapture(e.pointerId);
    }
    postResize(width, height, true);
  };

  const handleProps = (axis: Axis) => ({
    onPointerDown: handlePointerDown(axis),
    onPointerMove: handlePointerMove,
    onPointerUp: handlePointerUp,
    onPointerCancel: handlePointerUp
  });

  return (
    <>
      <div className={styles.edgeRight} {...handleProps("x")} />
      <div className={styles.edgeBottom} {...handleProps("y")} />
      <div className={styles.corner} {...handleProps("xy")}>
        <svg viewBox="0 0 10 10" className={styles.grip}>
          <path d="M9 1L1 9M9 5L5 9" />
        </svg>
      </div>
    </>
  );
};

export default ResizeHandles;
