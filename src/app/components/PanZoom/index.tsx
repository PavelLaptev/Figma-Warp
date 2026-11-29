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
  getScale: (val) => void;
}

const tetsModeStyles = {
  wrapper: {
    background: "rgba(0,0,0,0.1)"
  },
  container: {
    border: "3px solid #0044ff"
  }
};

const PanZoom = React.forwardRef((props: Props, ref: React.Ref<RefObject>) => {
  const [isPanning, setIsPanning] = React.useState(false);
  const [canPanHere, setCanPanHere] = React.useState(false);
  const lastPointer = React.useRef({ x: 0, y: 0 });
  const [transform, setTransform] = React.useState({
    scale: props.zoomScale,
    x: 0,
    y: 0
  });

  const returnZoomMinOrMax = () => {
    let correctionIndex = 0.05;
    if (transform.scale < props.zoomFactor.min) {
      setTransform({
        ...transform,
        scale: props.zoomFactor.min + correctionIndex
      });
    }
    if (transform.scale > props.zoomFactor.max) {
      setTransform({
        ...transform,
        scale: props.zoomFactor.max - correctionIndex
      });
    }
  };

  React.useImperativeHandle(ref, () => ({
    getScale() {
      return transform.scale;
    }
  }));

  const handleOnWheel = (e: any) => {
    // DETECT PAN
    if (e.deltaX !== 0 || e.deltaY !== 0) {
      setTransform(prevState => ({
        ...transform,
        x: prevState.x - e.deltaX / props.panSpeedRatio,
        y: prevState.y - e.deltaY / props.panSpeedRatio
      }));
    }

    // DETECT PINCH
    if (e.ctrlKey || e.metaKey) {
      setTransform(prevState => ({
        ...transform,
        scale: prevState.scale - e.deltaY / 100
      }));
      returnZoomMinOrMax();
    }
  };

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
        setTransform(prevState => ({
          ...prevState,
          x: prevState.x + dx,
          y: prevState.y + dy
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

  // ON KEY PRESSED
  const handleOnKeyDown = e => {
    // PLUS/MINUS KEYS
    let zoomIndex = 0.5;

    // IF MINUS PRESSED
    if (
      e.keyCode === 189 &&
      transform.scale > props.zoomFactor.min &&
      transform.scale < props.zoomFactor.max
    ) {
      setTransform(prevState => ({
        ...transform,
        scale: prevState.scale - zoomIndex
      }));
    }

    // IF PLUS PRESSED
    if (
      e.keyCode === 187 &&
      transform.scale > props.zoomFactor.min &&
      transform.scale < props.zoomFactor.max
    ) {
      setTransform(prevState => ({
        ...transform,
        scale: prevState.scale + zoomIndex
      }));
    }

    // IF ZERO PRESSED
    if (e.keyCode === 48) {
      setTransform({
        x: 0,
        y: 0,
        scale: 1
      });
    }
  };

  const handleOnKeyUp = () => {
    returnZoomMinOrMax();
  };

  return (
    <PanZoomprovider.Provider value={transform.scale}>
      <div
        id="pan-zoom-wrapper"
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
        onWheel={handleOnWheel}
        onMouseMove={handleOnMouseMove}
        onMouseDown={handleOnMouseDown}
        onKeyDown={handleOnKeyDown}
        onKeyUp={handleOnKeyUp}
        tabIndex={0}
      >
        <div
          ref={ref as any}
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
