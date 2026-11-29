import { log } from "../utils";

////////////////////////////////////////////////////////////////
////////////////////////////////////////////////////////////////
////////////////////////////////////////////////////////////////

// Show UI
const DEFAULT_SIZE = { width: 580, height: 480 };
const MIN_SIZE = { width: 400, height: 320 };
const SIZE_STORAGE_KEY = "window-size";

figma.showUI(__html__, DEFAULT_SIZE);

const resizeWindow = (width: number, height: number) => {
  const size = {
    width: Math.max(MIN_SIZE.width, Math.round(width)),
    height: Math.max(MIN_SIZE.height, Math.round(height))
  };
  figma.ui.resize(size.width, size.height);
  return size;
};

// Reopen at the size the window had last time.
figma.clientStorage
  .getAsync(SIZE_STORAGE_KEY)
  .then(size => {
    if (size && size.width && size.height) {
      resizeWindow(size.width, size.height);
    }
  })
  .catch(() => {});

////////////////////////////////////////////////////////////////
////////////////////////////////////////////////////////////////
////////////////////////////////////////////////////////////////

const SUPPORTED_TYPES: NodeType[] = [
  "VECTOR",
  "TEXT",
  "RECTANGLE",
  "ELLIPSE",
  "POLYGON",
  "STAR",
  "LINE"
];

// The node whose SVG the UI is currently showing. Apply only ever replaces
// this node, so the UI and the canvas can't get out of sync.
let exportedNode: SceneNode | null = null;
// Bumped on every export so a slow, outdated export can't overwrite a newer one.
let exportRequest = 0;

// Decodes UTF-8 bytes in chunks. Passing the whole array to
// String.fromCharCode.apply overflows the stack on large exports
// (image fills, long outlined text) and garbles non-ASCII characters.
const CHUNK_SIZE = 8192;
const utf8ToString = (bytes: Uint8Array): string => {
  const parts: string[] = [];
  let units: number[] = [];
  let i = 0;

  while (i < bytes.length) {
    const b = bytes[i++];
    let codePoint: number;

    if (b < 0x80) {
      codePoint = b;
    } else if (b >= 0xf0) {
      codePoint =
        ((b & 0x07) << 18) |
        ((bytes[i++] & 0x3f) << 12) |
        ((bytes[i++] & 0x3f) << 6) |
        (bytes[i++] & 0x3f);
    } else if (b >= 0xe0) {
      codePoint =
        ((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
    } else {
      codePoint = ((b & 0x1f) << 6) | (bytes[i++] & 0x3f);
    }

    if (codePoint > 0xffff) {
      codePoint -= 0x10000;
      units.push(0xd800 + (codePoint >> 10), 0xdc00 + (codePoint & 0x3ff));
    } else {
      units.push(codePoint);
    }

    if (units.length >= CHUNK_SIZE) {
      parts.push(String.fromCharCode.apply(null, units));
      units = [];
    }
  }

  parts.push(String.fromCharCode.apply(null, units));
  return parts.join("");
};

const getSVG = async (node: SceneNode) => {
  const svg = await node.exportAsync({
    format: "SVG",
    svgOutlineText: true
  });

  return utf8ToString(svg);
};

const postError = () => {
  figma.ui.postMessage({
    type: "svg-from-figma",
    event: "error"
  });
};

const init = async () => {
  const request = ++exportRequest;
  exportedNode = null;

  const node = figma.currentPage.selection[0];

  if (!node) {
    postError();
    log.error("Select some vector shape");
    return;
  }

  if (SUPPORTED_TYPES.indexOf(node.type) === -1) {
    postError();
    log.warn("convert element to vector type");
    return;
  }

  let svg: string;
  try {
    svg = await getSVG(node);
  } catch (err) {
    if (request !== exportRequest) return;
    postError();
    log.error("Couldn't export this shape");
    console.error(err);
    return;
  }

  // The selection changed while this export was running.
  if (request !== exportRequest) return;

  exportedNode = node;
  log.check("Shape selected");
  figma.ui.postMessage({
    type: "svg-from-figma",
    data: svg
  });
};

////////////////////////////////////////////////////////////////
////////////////////////////////////////////////////////////////
////////////////////////////////////////////////////////////////

const isInsideInstance = (node: BaseNode) => {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === "INSTANCE") return true;
  }
  return false;
};

// The area the SVG export covers: the rendered bounds, including strokes and
// effects, axis-aligned in page coordinates (so it also works for rotated nodes).
const getExportBox = (node: SceneNode): Rect =>
  (node as any).absoluteRenderBounds || (node as any).absoluteBoundingBox;

// Moves a node so its top-left corner lands on the given page coordinates,
// whatever its parent's position, rotation or scale.
const moveToAbsolute = (node: SceneNode, absX: number, absY: number) => {
  const [[, , currentX], [, , currentY]] = node.absoluteTransform;
  const dx = absX - currentX;
  const dy = absY - currentY;
  const parent = node.parent;

  if (parent && "absoluteTransform" in parent) {
    const [[a, b], [c, d]] = (parent as FrameNode).absoluteTransform;
    const det = a * d - b * c;
    node.x += (d * dx - b * dy) / det;
    node.y += (-c * dx + a * dy) / det;
  } else {
    node.x += dx;
    node.y += dy;
  }
};

const applyWarp = (svg: string) => {
  const node = exportedNode;
  const selected = figma.currentPage.selection[0];

  if (!node || node.removed || !selected || selected.id !== node.id) {
    log.error("Select some vector shape");
    return;
  }

  if (isInsideInstance(node)) {
    log.error("Can't replace layers inside an instance. Detach it first");
    return;
  }

  const parent = node.parent;
  const box = getExportBox(node);
  let frame: FrameNode | null = null;
  let result: VectorNode | null = null;

  try {
    frame = figma.createNodeFromSvg(svg);
    result = figma.flatten(frame.children);

    // Where the warped shape sits inside the SVG's coordinate space.
    const [[, , frameX], [, , frameY]] = frame.absoluteTransform;
    const [[, , resultX], [, , resultY]] = result.absoluteTransform;

    // Keep the original layer order (and auto-layout position).
    const index = parent.children.findIndex(child => child.id === node.id);
    parent.insertChild(index, result);
    moveToAbsolute(result, box.x + resultX - frameX, box.y + resultY - frameY);
    result.name = node.name;

    node.remove();
    figma.currentPage.selection = [result];
  } catch (err) {
    if (result && !result.removed) result.remove();
    log.error("Couldn't apply the warp to this layer");
    console.error(err);
  } finally {
    if (frame && !frame.removed) frame.remove();
  }
};

////////////////////////////////////////////////////////////////
////////////////////////////////////////////////////////////////
////////////////////////////////////////////////////////////////

init();

figma.on("selectionchange", () => {
  console.clear();
  console.log("cleared by new section");
  init();
});

figma.ui.onmessage = async msg => {
  if (msg.type === "settings-changes") {
    init();
  }

  if (msg.type === "warped-svg") {
    applyWarp(msg.data);
  }

  if (msg.type === "resize") {
    const size = resizeWindow(msg.width, msg.height);
    if (msg.done) {
      figma.clientStorage.setAsync(SIZE_STORAGE_KEY, size).catch(() => {});
    }
  }
};
