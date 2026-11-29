import * as React from "react";
import styles from "./style.module.scss";

// Figma plugin windows can't be resized by dragging their frame, so these
// handles on the right edge, bottom edge and bottom-right corner ask the
// plugin code to resize the window instead.

type Axis = "x" | "y" | "xy";

interface DragStart {
  axis: Axis;
  pointerX: number;
  pointerY: number;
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
  const pendingSize = React.useRef<{ width: number; height: number } | null>(
    null
  );
  const frame = React.useRef<number | null>(null);

  const getSize = (e: React.PointerEvent) => {
    const start = dragStart.current;
    return {
      width:
        start.axis === "y"
          ? start.width
          : Math.round(start.width + e.screenX - start.pointerX),
      height:
        start.axis === "x"
          ? start.height
          : Math.round(start.height + e.screenY - start.pointerY)
    };
  };

  const handlePointerDown = (axis: Axis) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    dragStart.current = {
      axis,
      pointerX: e.screenX,
      pointerY: e.screenY,
      width: window.innerWidth,
      height: window.innerHeight
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragStart.current) return;
    pendingSize.current = getSize(e);

    // Send at most one resize per frame.
    if (frame.current === null) {
      frame.current = requestAnimationFrame(() => {
        frame.current = null;
        if (pendingSize.current) {
          postResize(pendingSize.current.width, pendingSize.current.height);
        }
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!dragStart.current) return;
    const { width, height } = getSize(e);
    dragStart.current = null;
    pendingSize.current = null;
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current);
      frame.current = null;
    }
    (e.target as Element).releasePointerCapture(e.pointerId);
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
