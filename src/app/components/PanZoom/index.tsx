import * as React from "react";
import PanZoomprovider from "./PanZoomProvider";

interface Props {
  children?: any;
  panSpeedRatio?: number;
  zoomFactor?: {
    max: number;
    min: number;
  };
  test?: boolean;
  zoomScale?: number;
  // Return false for points (in client coordinates) where dragging
  // shouldn't pan, such as inside the shape.
  canPanAt?: (clientX: number, clientY: number) => boolean;
}

interface RefObject {
  getScale: () => number;
}

interface Transform {
  scale: number;
  x: number;
  y: number;
}

const tetsModeStyles = {
  wrapper: {
    background: "rgba(0,0,0,0.1)"
  },
  container: {
    border: "3px solid #0044ff"
  }
};

// How fast pinching and ctrl/cmd + scrolling zoom: the scale changes by
// e^(-deltaY * ZOOM_SPEED) per wheel event, so every step feels the same
// at any zoom level.
const ZOOM_SPEED = 0.01;
// A mouse wheel notch reports a much bigger delta than a pinch does; cap it
// so one notch zooms by about a quarter instead of jumping.
const MAX_ZOOM_DELTA = 30;
// One press of + or -.
const KEY_ZOOM_STEP = 1.25;

const PanZoom = React.forwardRef((props: Props, ref: React.Ref<RefObject>) => {
  const wrapperRef = React.useRef<HTMLDivElement>(null);
  const [isPanning, setIsPanning] = React.useState(false);
  const [canPanHere, setCanPanHere] = React.useState(false);
  const lastPointer = React.useRef({ x: 0, y: 0 });

  // The latest transform lives in a ref so every wheel and pointer event
  // builds on the previous one, even when several arrive before React
  // re-renders. The state copy is updated at most once per frame.
  const [transform, setTransform] = React.useState<Transform>({
    scale: props.zoomScale,
    x: 0,
    y: 0
  });
  const transformRef = React.useRef(transform);
  const frame = React.useRef<number | null>(null);

  const updateTransform = (update: (current: Transform) => Transform) => {
    transformRef.current = update(transformRef.current);
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      setTransform(transformRef.current);
    });
  };

  React.useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    []
  );

  // The scale currently on screen, which dragging maths measures against.
  React.useImperativeHandle(ref, () => ({
    getScale() {
      return transform.scale;
    }
  }));

  const clampScale = (scale: number) =>
    Math.min(props.zoomFactor.max, Math.max(props.zoomFactor.min, scale));

  // Zooms so the content under (clientX, clientY) stays under it.
  const zoomAt = (factor: number, clientX?: number, clientY?: number) => {
    const box = wrapperRef.current.getBoundingClientRect();
    // The content is centred in the wrapper and scales around its centre.
    const centerX = box.left + box.width / 2;
    const centerY = box.top + box.height / 2;
    const px = (clientX === undefined ? centerX : clientX) - centerX;
    const py = (clientY === undefined ? centerY : clientY) - centerY;

    updateTransform(current => {
      const scale = clampScale(current.scale * factor);
      const ratio = scale / current.scale;
      return {
        scale,
        x: px - (px - current.x) * ratio,
        y: py - (py - current.y) * ratio
      };
    });
  };

  // WHEEL: pinch (or ctrl/cmd + scroll) zooms, plain scrolling pans.
  // Added by hand because React's wheel listener is passive, and the
  // default has to be stopped so the browser doesn't zoom the whole page.
  React.useEffect(() => {
    const wrapper = wrapperRef.current;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const delta = Math.max(
          -MAX_ZOOM_DELTA,
          Math.min(MAX_ZOOM_DELTA, e.deltaY)
        );
        zoomAt(Math.exp(-delta * ZOOM_SPEED), e.clientX, e.clientY);
      } else {
        updateTransform(current => ({
          ...current,
          x: current.x - e.deltaX / props.panSpeedRatio,
          y: current.y - e.deltaY / props.panSpeedRatio
        }));
      }
    };
    wrapper.addEventListener("wheel", handleWheel, { passive: false });
    return () => wrapper.removeEventListener("wheel", handleWheel);
  });

  // DRAG TO PAN
  // Dragging empty canvas moves the view, following the pointer 1:1.
  // Control points (marked with data-no-pan) and the points props.canPanAt
  // rejects, such as the inside of the shape, don't pan.
  const isPannableAt = (e: React.MouseEvent) =>
    !(e.target as HTMLElement).closest("[data-no-pan]") &&
    (!props.canPanAt || props.canPanAt(e.clientX, e.clientY));

  // Show the hand cursor only where dragging will pan.
  const handleOnMouseMove = (e: React.MouseEvent) => {
    if (!isPanning) setCanPanHere(isPannableAt(e));
  };

  const handleOnMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if (!isPannableAt(e)) return;

    lastPointer.current = { x: e.clientX, y: e.clientY };
    setIsPanning(true);
  };

  React.useEffect(() => {
    if (!isPanning) return;

    const handleMove = (e: MouseEvent) => {
      const dx = e.clientX - lastPointer.current.x;
      const dy = e.clientY - lastPointer.current.y;
      lastPointer.current = { x: e.clientX, y: e.clientY };

      if (dx !== 0 || dy !== 0) {
        updateTransform(current => ({
          ...current,
          x: current.x + dx,
          y: current.y + dy
        }));
      }
    };
    const handleUp = () => setIsPanning(false);

    document.addEventListener("mousemove", handleMove);
    document.addEventListener("mouseup", handleUp);
    return () => {
      document.removeEventListener("mousemove", handleMove);
      document.removeEventListener("mouseup", handleUp);
    };
  }, [isPanning]);

  // KEYS: + and - zoom around the centre, 0 resets the view.
  const handleOnKeyDown = (e: React.KeyboardEvent) => {
    if (e.keyCode === 187) {
      zoomAt(KEY_ZOOM_STEP);
    } else if (e.keyCode === 189) {
      zoomAt(1 / KEY_ZOOM_STEP);
    } else if (e.keyCode === 48) {
      updateTransform(() => ({ x: 0, y: 0, scale: 1 }));
    }
  };

  return (
    <PanZoomprovider.Provider value={transform.scale}>
      <div
        id="pan-zoom-wrapper"
        ref={wrapperRef}
        style={{
          ...(props.test ? tetsModeStyles.wrapper : {}),
          outline: "none",
          overflow: "hidden",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "var(--canvas-clr)",
          width: "100%",
          height: "100%",
          cursor: isPanning ? "grabbing" : canPanHere ? "grab" : "default"
        }}
        onMouseMove={handleOnMouseMove}
        onMouseDown={handleOnMouseDown}
        onKeyDown={handleOnKeyDown}
        tabIndex={0}
      >
        <div
          id="pan-zoom-element"
          data-scale={transform.scale}
          data-pos-x={transform.x}
          data-pos-y={transform.y}
          style={{
            ...(props.test ? tetsModeStyles.container : {}),
            width: "fit-content",
            height: "fit-content",
            transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`
          }}
        >
          {props.children}
        </div>
      </div>
    </PanZoomprovider.Provider>
  );
});

PanZoom.defaultProps = {
  panSpeedRatio: 1.4,
  test: false,
  zoomScale: 1,
  zoomFactor: {
    max: 3,
    min: 0.3
  }
} as Partial<Props>;

export default PanZoom;
