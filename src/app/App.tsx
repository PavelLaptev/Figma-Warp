import * as React from "react";
import { flushSync } from "react-dom";
import appstyles from "./app.module.scss";
import uistyles from "./uistyles.module.scss";
import placeholderSVG from "./assets/placeholderSVG";
import PanZoom from "./components/PanZoom/";
import PanZoomprovider from "./components/PanZoom/PanZoomProvider";
import Warp from "warpjs";
import {
  createMesh,
  bindMesh,
  applyMesh,
  meshPaths,
  sendPaths
} from "../utils";
import { gsap } from "gsap";
import { Draggable } from "gsap/Draggable";
import ControlDot from "./components/ControlDot";
import Range from "./components/Range";
import Toggler from "./components/Toggler";
import ResizeHandles from "./components/ResizeHandles";
import shortid from "shortid";
import packageJson from "../../package.json";

gsap.registerPlugin(Draggable);

// Application
const App = ({}) => {
  ////////////////////////////////////////////////////////////////
  //////////////////////////// REFS ////////////////////////////
  ///////////////////////////////////////////////////////////////
  const SVGContainerRef = React.useRef(null);
  const SVGElementRef = React.useRef(null);
  const SVGControlPath = React.useRef(null);
  const SVGMeshLines = React.useRef(null);
  const SVGControlDots = React.useRef(null);
  //
  const panZommRef = React.useRef(null);
  // The last SVG from Figma and a function that loads it again, for Reset.
  const lastSVGRef = React.useRef<string | null>(null);
  const loadSVGRef = React.useRef<(svg: string) => void>(() => {});

  ////////////////////////////////////////////////////////////////
  //////////////////////////// STATES ////////////////////////////
  ///////////////////////////////////////////////////////////////
  const [appKey, setAppKey] = React.useState(shortid.generate());
  const [SVGfromFigma, setSVGfromFigma] = React.useState({
    htmlString: null as any,
    viewbox: "0 0 0 0" as string,
    currentSize: {
      width: 0 as number,
      height: 0 as number
    },
    points: []
  });

  const [complexity, setComplexity] = React.useState(2);
  const [Interpolation, setInterpolation] = React.useState(1);
  const [darkThemeState, setDarkThemeState] = React.useState(false);
  const [showSettingsState, setShowSettingsState] = React.useState(false);
  const [isWarped, setIsWarped] = React.useState(false);

  ////////////////////////////////////////////////////////////////
  ////////////////////////// USE EFFECT //////////////////////////
  ///////////////////////////////////////////////////////////////
  React.useEffect(() => {
    // Shows an SVG with a fresh, unwarped grid.
    const loadSVG = (svg: string) => {
      let warped = false;

      // Convert sttring to SVG DOM
      let SVGData = new DOMParser()
        .parseFromString(svg, "image/svg+xml")
        .getElementsByTagName("svg")[0];

      ///////////////////////////////////

      const mesh = createMesh(
        SVGData.width.baseVal.value,
        SVGData.height.baseVal.value,
        Number(complexity)
      );

      // Render the new SVG and dots right away (Reset runs inside a click,
      // where React would otherwise wait), so the warp below binds to them.
      // A new key remounts them, dropping any dragged positions.
      flushSync(() => {
        setAppKey(shortid.generate());
        setIsWarped(false);
        setSVGfromFigma({
          htmlString: SVGData.innerHTML,
          viewbox: `0 0 ${SVGData.viewBox.baseVal.width} ${SVGData.viewBox.baseVal.height}`,
          currentSize: {
            width: SVGData.width.baseVal.value,
            height: SVGData.height.baseVal.value
          },
          // A copy: the mesh's own points change while dragging.
          points: mesh.points.map(point => [...point])
        });
      });

      /////////////////////////////////

      const convertInterpolationValue = value => {
        let numValue = Number(value);
        if (numValue === 1) {
          return 500;
        } else if (numValue === 2) {
          return 100;
        } else if (numValue === 3) {
          return 10;
        }
      };

      const warp = new Warp(SVGElementRef.current);
      warp.interpolate(convertInterpolationValue(Interpolation));

      bindMesh(warp, mesh);

      const redraw = () => {
        applyMesh(warp, mesh);
        const paths = meshPaths(mesh);
        SVGControlPath.current.setAttribute("d", paths.outline);
        SVGMeshLines.current.setAttribute("d", paths.inner);
      };
      redraw();

      // Drag events can fire faster than the screen refreshes, so warp at
      // most once per frame.
      let frame: number | null = null;
      const scheduleRedraw = () => {
        if (frame !== null) return;
        frame = requestAnimationFrame(() => {
          frame = null;
          redraw();
        });
      };

      [...SVGControlDots.current.childNodes].map((item, i) => {
        Draggable.create(item, {
          type: "x,y",
          // Different from the canvas's grab hand, so it's clear the
          // point can be dragged on its own.
          cursor: "move",
          activeCursor: "move",
          onDragEnd: function() {
            this.lockAxis = false;
          },
          onDrag: function() {
            this.lockAxis = this.pointerEvent.shiftKey;

            const dragEl = this.target.getBoundingClientRect();
            const dragElHalfWidth = dragEl.width / 2;

            const dragPointX =
              (dragEl.x -
                SVGContainerRef.current.getBoundingClientRect().left +
                dragElHalfWidth) /
              panZommRef.current.getScale();
            const dragPointY =
              (dragEl.y -
                SVGContainerRef.current.getBoundingClientRect().top +
                dragElHalfWidth) /
              panZommRef.current.getScale();

            mesh.points[i] = [dragPointX, dragPointY];
            scheduleRedraw();

            if (!warped) {
              warped = true;
              setIsWarped(true);
            }
          }
        });
      });
    };
    loadSVGRef.current = loadSVG;

    // Check if we recieve Figma's SVG
    onmessage = event => {
      const message = event.data.pluginMessage;
      if (message.type === "svg-from-figma") {
        const svg = message.event === "error" ? placeholderSVG : message.data;
        lastSVGRef.current = svg;
        loadSVG(svg);
      }
    };
  }, [SVGfromFigma, complexity, Interpolation]);

  ////////////////////////////////////////////////////////////////
  ////////////////////// HANDLE FUNCTIONS ////////////////////////
  ////////////////////////////////////////////////////////////////

  const handleSettingsChanged = (value, setState) => {
    setAppKey(shortid.generate());
    setState(value);
    parent.postMessage(
      { pluginMessage: { type: "settings-changes", data: value } },
      "*"
    );
  };

  const handleComplexity = (e, setState) => {
    handleSettingsChanged(e.target.value, setState);
  };

  const handleInterpolation = (e, setState) => {
    handleSettingsChanged(e.target.value, setState);
  };

  const resetWarp = () => {
    if (lastSVGRef.current) loadSVGRef.current(lastSVGRef.current);
  };

  const applyResults = () => {
    sendPaths(SVGElementRef.current);
  };

  // The canvas pans only when dragged outside the shape's outline (the
  // polygon through the control points, which follows the warp).
  const isOutsideShape = (clientX: number, clientY: number) => {
    const path = SVGControlPath.current as SVGPathElement | null;
    const svg = path && path.ownerSVGElement;
    const matrix = path && path.getScreenCTM();
    if (!path || !svg || !matrix || !path.getAttribute("d")) return true;

    const point = svg.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    // isPointInFill is missing from TypeScript 3.8's DOM types.
    const local = point.matrixTransform(matrix.inverse());
    return !(path as any).isPointInFill(local);
  };

  ////////////////////////////////////////////////////////////////
  ///////////////////////// UI CONTROLS //////////////////////////
  ////////////////////////////////////////////////////////////////

  const UIcontrols = () => {
    return (
      <section className={uistyles.wrapper}>
        <section
          className={uistyles.settings}
          style={{ display: showSettingsState ? "flex" : "none" }}
        >
          <header className={uistyles.header}>
            <h4>Settings</h4>
            <div
              onClick={() => {
                setShowSettingsState(!showSettingsState);
              }}
              className={uistyles.closeButton}
            ></div>
          </header>
          <Range
            value={complexity}
            onChange={e => handleComplexity(e, setComplexity)}
            max={5}
            valuesName={[
              "2×2 grid",
              "3×3 grid",
              "4×4 grid",
              "5×5 grid",
              "6×6 grid"
            ]}
            label="Complexity"
          />
          <Range
            value={Interpolation}
            onChange={e => handleInterpolation(e, setInterpolation)}
            max={3}
            valuesName={["Low", "Middle", "High"]}
            label="Interpolation"
            msg={"⚠ High interpolation lowers performance speed"}
          />
          <Toggler
            name={"darkmode"}
            label={"Dark Mode"}
            checked={darkThemeState}
            onChange={(e: any) => {
              setDarkThemeState(e.target.checked);
            }}
          />
        </section>
        <button
          onClick={resetWarp}
          disabled={!isWarped}
          className={`${uistyles.button} ${uistyles.button_secondary}`}
          style={{
            marginRight: "6px"
          }}
          title="Put the points back where they started"
        >
          Reset
        </button>
        <button
          onClick={applyResults}
          className={uistyles.button}
          style={{
            marginRight: "6px"
          }}
        >
          Apply results
        </button>
        <button
          onClick={() => {
            setShowSettingsState(!showSettingsState);
          }}
          className={`${uistyles.button} ${
            showSettingsState ? uistyles.button_active : null
          }`}
        >
          <svg
            className={uistyles.settingsIcon}
            viewBox="0 0 20 19"
            fill="none"
          >
            <path
              fillRule="evenodd"
              clipRule="evenodd"
              d="M11.259 2.72282V0H8.18689V2.72285L4.30707 5.00742L1.81436 3.51855L0.222965 6.08467L2.77548 7.60926V11.3919L0.222961 12.9165L1.81435 15.4826L4.30773 13.9933L8.18689 16.2775V19H11.259V16.2775L15.1382 13.9933L17.6316 15.4826L19.223 12.9165L16.6705 11.3919V7.60924L19.223 6.08467L17.6316 3.51855L15.1389 5.00741L11.259 2.72282ZM5.84759 7.6035L9.72297 5.32155L13.5984 7.6035V11.3969L9.72297 13.6788L5.84759 11.3969V7.6035Z"
            />
          </svg>
        </button>
      </section>
    );
  };

  ////////////////////////////////////////////////////////////////
  //////////////////////////// RENDER ////////////////////////////
  ////////////////////////////////////////////////////////////////
  return (
    <PanZoomprovider.Consumer>
      {scale => (
        <div
          className={`${appstyles.app} ${
            darkThemeState ? appstyles.darkTheme : appstyles.lightTheme
          }`}
        >
          <UIcontrols />
          <p className={uistyles.version}>v{packageJson.version}</p>
          <ResizeHandles />
          <PanZoom ref={panZommRef} zoomScale={scale} canPanAt={isOutsideShape}>
            <section className={appstyles.view}>
              <div
                className={appstyles.SVG_wrapper}
                ref={SVGContainerRef}
                style={{
                  width: `${SVGfromFigma.currentSize.width}px`,
                  height: `${SVGfromFigma.currentSize.height}px`
                }}
                key={appKey}
              >
                <div
                  ref={SVGControlDots}
                  className={appstyles.SVG_dotsContainer}
                  id="svg-dot-container"
                >
                  {SVGfromFigma.points.map((item, i) => {
                    return (
                      <ControlDot
                        key={`dot-${i}`}
                        position={{ x: item[0], y: item[1] }}
                      />
                    );
                  })}
                </div>

                <svg
                  className={appstyles.SVG_container}
                  viewBox={SVGfromFigma.viewbox}
                  ref={SVGElementRef}
                  dangerouslySetInnerHTML={{ __html: SVGfromFigma.htmlString }}
                />

                <svg className={appstyles.SVG_controlPath}>
                  <path ref={SVGMeshLines} className={appstyles.SVG_path} />
                  <path
                    ref={SVGControlPath}
                    id="control-path"
                    className={appstyles.SVG_path}
                  />
                </svg>
              </div>
            </section>
          </PanZoom>
        </div>
      )}
    </PanZoomprovider.Consumer>
  );
};

export default App;
