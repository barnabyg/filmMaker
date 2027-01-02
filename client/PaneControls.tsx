import { useLayoutEffect, useRef, useState } from "react";
import "./pane-controls.css";

const layouts = {
  create: {
    left: "Cast and settings",
    right: "Planning options",
    minLeft: 320,
    minRight: 536,
    center: 600,
  },
  render: {
    left: "Film summary",
    right: "Workflow check",
    minLeft: 320,
    minRight: 464,
    center: 745,
  },
  test: {
    left: "",
    right: "Test settings",
    minLeft: 0,
    minRight: 815,
    center: 700,
  },
  queue: {
    left: "",
    right: "Shot queue",
    minLeft: 0,
    minRight: 475,
    center: 820,
  },
  review: {
    left: "",
    right: "Review tools",
    minLeft: 0,
    minRight: 680,
    center: 840,
  },
  storyboard: {
    left: "Shot list",
    right: "Shot inspector",
    minLeft: 320,
    minRight: 464,
    center: 700,
  },
};
type Workspace = keyof typeof layouts;
type Widths = { left?: number; right?: number };
type Side = keyof Widths;

function readWidths(key: string): Widths {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? "{}");
    return {
      left: Number.isFinite(data?.left) ? data.left : undefined,
      right: Number.isFinite(data?.right) ? data.right : undefined,
    };
  } catch {
    return {};
  }
}
function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max));
}

export function PaneControls({ workspace }: { workspace: Workspace }) {
  const overlay = useRef<HTMLDivElement>(null);
  const drag = useRef<{ start: number; width: number } | null>(null);
  const [size, setSize] = useState({
    width: 0,
    gap: 0,
    left: 0,
    right: 0,
    key: "",
  });
  const [preferences, setPreferences] = useState<Widths>({});
  useLayoutEffect(() => {
    const area = overlay.current;
    const parent = area?.parentElement;
    if (!area || !parent) return;
    function measure() {
      if (!area || !parent) return;
      const width = area.clientWidth;
      if (!width) return;
      const key = `filmMaker.panes.${workspace}.${window.innerWidth >= 2240 ? "wide" : "standard"}`;
      // Temporarily read the native grid tracks to keep reset in sync with CSS.
      const previous = parent.style.cssText;
      parent.style.removeProperty("grid-template-columns");
      parent.style.removeProperty("--rail");
      parent.style.removeProperty("--editor");
      const css = getComputedStyle(parent);
      const columns = css.gridTemplateColumns.split(" ");
      const rail = parent.querySelector(".storyboard-overview");
      const left = rail
        ? parseFloat(getComputedStyle(rail).gridTemplateColumns)
        : parseFloat(columns[0]);
      const right = parseFloat(columns.at(-1) ?? "");
      parent.style.cssText = previous;
      setSize({ width, gap: parseFloat(css.columnGap), left, right, key });
      setPreferences(readWidths(key));
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => {
      observer.disconnect();
      parent.style.removeProperty("grid-template-columns");
      parent.style.removeProperty("--rail");
      parent.style.removeProperty("--editor");
    };
  }, [workspace]);
  const { left, right, minLeft, minRight, center } = layouts[workspace];
  const budget = size.width - (left ? 2 : 1) * size.gap - center;
  const usable = budget >= minLeft + minRight;
  const leftWidth = left
    ? clamp(preferences.left ?? size.left, minLeft, budget - minRight)
    : 0;
  const rightWidth = clamp(
    preferences.right ?? size.right,
    minRight,
    budget - leftWidth,
  );
  useLayoutEffect(() => {
    const style = overlay.current?.parentElement?.style;
    if (!style) return;
    if (!usable) {
      style.removeProperty("grid-template-columns");
      style.removeProperty("--rail");
      style.removeProperty("--editor");
      return;
    }
    if (workspace === "storyboard") {
      style.setProperty("--rail", `${leftWidth}px`);
      style.setProperty("--editor", `${rightWidth}px`);
    } else {
      style.gridTemplateColumns = `${leftWidth ? `${leftWidth}px ` : ""}minmax(0,1fr) ${rightWidth}px`;
    }
  }, [usable, leftWidth, rightWidth, workspace]);

  function divider(
    side: Side,
    label: string,
    width: number,
    min: number,
    max: number,
  ) {
    const direction = side === "left" ? 1 : -1;
    const instructions =
      "Drag or use Left and Right arrows. Double-click or press Enter to reset.";
    function change(value?: number) {
      const next = {
        ...preferences,
        [side]: value === undefined ? undefined : clamp(value, min, max),
      };
      setPreferences(next);
      try {
        localStorage.setItem(size.key, JSON.stringify(next));
      } catch {
        /* Resizing still works when browser storage is disabled. */
      }
    }
    return (
      <hr
        tabIndex={0}
        aria-label={`${label} width`}
        aria-orientation="vertical"
        aria-valuemin={Math.round(min)}
        aria-valuemax={Math.round(max)}
        aria-valuenow={Math.round(width)}
        aria-valuetext={`${Math.round(width)} pixels`}
        aria-description={instructions}
        title={instructions}
        style={{ [side]: width, width: size.gap }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { start: event.clientX, width };
        }}
        onPointerMove={(event) => {
          if (
            drag.current &&
            event.currentTarget.hasPointerCapture(event.pointerId)
          )
            change(
              drag.current.width +
                direction * (event.clientX - drag.current.start),
            );
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onDoubleClick={() => change()}
        onKeyDown={(event) => {
          const step = event.shiftKey ? 48 : 16;
          switch (event.key) {
            case "Home":
              change(min);
              break;
            case "End":
              change(max);
              break;
            case "ArrowLeft":
              change(width - direction * step);
              break;
            case "ArrowRight":
              change(width + direction * step);
              break;
            case "Enter":
              change();
              break;
            default:
              return;
          }
          event.preventDefault();
        }}
      />
    );
  }
  return (
    <div className="pane-controls" ref={overlay}>
      {usable &&
        left &&
        divider("left", left, leftWidth, minLeft, budget - rightWidth)}
      {usable &&
        divider("right", right, rightWidth, minRight, budget - leftWidth)}
    </div>
  );
}
