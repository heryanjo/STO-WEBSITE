"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useLook, SCENES, type SceneMode } from "./blackowl/look";
import { OwlMark } from "./blackowl/look";
import { VIEWS, VIEW_LABELS, type GalleryView } from "./data";
import {
  ArrowUpRightIcon,
  AssetsIcon,
  CheckIcon,
  HeartIcon,
  ImageIcon,
  KeyIcon,
  MoonIcon,
  SceneIcon,
  SunIcon,
  VideoIcon,
} from "./icons";

const VIEW_ICONS: Record<GalleryView, () => React.ReactNode> = {
  image: () => <ImageIcon size={18} />,
  video: () => <VideoIcon size={18} />,
  assets: () => <AssetsIcon size={18} />,
  favorites: () => <HeartIcon size={18} />,
};

export function Topbar({
  view,
  onView,
  busy,
  keyConfigured,
  onKeys,
}: {
  view: GalleryView;
  onView: (next: GalleryView) => void;
  busy: boolean;
  keyConfigured: boolean;
  onKeys: () => void;
}) {
  const tabsRef = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  /* The indicator is measured rather than derived from equal cells, so it
     travels to the active scope whichever way the rail runs — down the frame's
     edge on a desk, across the top on a phone. */
  useEffect(() => {
    const tabs = tabsRef.current;
    if (!tabs) return;
    let live = true;
    const measure = () => {
      const active = tabs.querySelector<HTMLElement>('[aria-selected="true"]');
      if (live && active) {
        setThumb({
          x: active.offsetLeft,
          y: active.offsetTop,
          w: active.offsetWidth,
          h: active.offsetHeight,
        });
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(tabs);
    void document.fonts.ready.then(measure);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [view]);

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      const from = VIEWS.indexOf(view);
      const forward = event.key === "ArrowRight" || event.key === "ArrowDown";
      const back = event.key === "ArrowLeft" || event.key === "ArrowUp";
      const to = forward
        ? (from + 1) % VIEWS.length
        : back
          ? (from - 1 + VIEWS.length) % VIEWS.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? VIEWS.length - 1
              : -1;
      if (to < 0) return;
      event.preventDefault();
      onView(VIEWS[to]!);
      tabsRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[to]?.focus();
    },
    [onView, view],
  );

  return (
    <div className="ohf-topbar">
      <h1 className="ohf-sr">Black Owl Ai Studio — image and video generation</h1>

      {/* The brand sits in a notch cut into the frame's top edge. */}
      <div className="bo-notch bo-notch--brand ohf-enter-1">
        <OwlMark size={46} />
        <span className="bo-wordmark">
          <span className="bo-wordmark-name">Black Owl</span>
          <span className="bo-wordmark-sub">Ai Studio</span>
        </span>
      </div>

      {/* The rail: the gallery scopes, then the look of the room. */}
      <nav className="bo-rail ohf-enter-1" aria-label="Studio">
        <div className="ohf-bar">
          <div
            className="ohf-tabs"
            role="tablist"
            aria-label="Gallery scope"
            aria-orientation="vertical"
            ref={tabsRef}
            onKeyDown={onKeyDown}
          >
            <span
              className="ohf-thumb"
              data-ready={thumb !== null}
              aria-hidden
              style={
                {
                  "--thumb-x": `${thumb?.x ?? 0}px`,
                  "--thumb-y": `${thumb?.y ?? 0}px`,
                  "--thumb-w": `${thumb?.w ?? 0}px`,
                  "--thumb-h": `${thumb?.h ?? 0}px`,
                } as React.CSSProperties
              }
            />
            {VIEWS.map((id) => {
              const selected = view === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`ohf-tab-${id}`}
                  aria-selected={selected}
                  aria-controls="ohf-panel"
                  tabIndex={selected ? 0 : -1}
                  className="ohf-tab bo-tip"
                  data-view={id}
                  data-tip={VIEW_LABELS[id]}
                  aria-label={VIEW_LABELS[id]}
                  onClick={() => onView(id)}
                >
                  {VIEW_ICONS[id]()}
                  <span className="ohf-tab-label">{VIEW_LABELS[id]}</span>
                </button>
              );
            })}
          </div>

          <span className="bo-rail-rule" aria-hidden />
          <LookControls />
        </div>
      </nav>

      {/* Generations run on the visitor's own platform key: this states whether
          one is held, opens the modal that sets it, and its lamp is the studio's
          liveness. It sits in the frame's other notch. */}
      <div className="bo-notch bo-notch--key ohf-enter-1">
        <button
          type="button"
          className="ohf-key"
          data-busy={busy}
          data-ready={keyConfigured}
          onClick={onKeys}
          aria-label={keyConfigured ? "Edit platform key" : "Add platform key"}
          title={keyConfigured ? "Edit platform key" : "Add platform key"}
        >
          <span className="bo-key-glyph">
            <KeyIcon />
          </span>
          <span className="ohf-key-text">{keyConfigured ? "Your key" : "Add key"}</span>
          <span className="ohf-lamp" />
          <span className="bo-key-go" aria-hidden>
            <ArrowUpRightIcon size={14} />
          </span>
        </button>
      </div>
    </div>
  );
}

/* Dawn or night, and which scene stands behind the studio. The scene panel is
   also the pause control for everything that moves on its own. */
function LookControls() {
  const { theme, setTheme, mode, setMode, calm, setCalm, scene } = useLook();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const night = theme === "night";
  const pick = (next: SceneMode) => setMode(next);

  return (
    <div className="bo-look" ref={wrapRef}>
      <button
        type="button"
        className="bo-rail-btn bo-tip"
        data-tip={`Scene — ${mode === "auto" ? "Auto" : scene.label}`}
        aria-label="Change scene"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((value) => !value)}
      >
        <SceneIcon size={18} />
      </button>
      <button
        type="button"
        className="bo-rail-btn bo-theme bo-tip"
        data-tip={night ? "Switch to Dawn" : "Switch to Night"}
        aria-label={night ? "Switch to Dawn" : "Switch to Night"}
        aria-pressed={night}
        data-night={night}
        onClick={() => setTheme(night ? "dawn" : "night")}
      >
        <span className="bo-theme-sun">
          <SunIcon size={18} />
        </span>
        <span className="bo-theme-moon">
          <MoonIcon size={17} />
        </span>
      </button>

      {open && (
        <div className="bo-scenes" role="dialog" aria-label="Scene">
          <div className="bo-scenes-head">
            <span className="bo-scenes-title">Scene</span>
            <button
              type="button"
              className="bo-scenes-auto"
              aria-pressed={mode === "auto"}
              onClick={() => pick("auto")}
            >
              <span className="bo-scenes-auto-dot" />
              Auto
            </button>
          </div>
          <ul className="bo-scenes-grid">
            {SCENES.map((entry) => {
              const on = mode === entry.id || (mode === "auto" && scene.id === entry.id);
              return (
                <li key={entry.id}>
                  <button
                    type="button"
                    className="bo-scene-opt"
                    aria-pressed={mode === entry.id}
                    data-live={on || undefined}
                    onClick={() => pick(entry.id)}
                  >
                    <span
                      className="bo-scene-thumb"
                      style={{ backgroundImage: `url(${entry.small})` }}
                    />
                    <span className="bo-scene-name">{entry.label}</span>
                    {mode === entry.id && (
                      <span className="bo-scene-check">
                        <CheckIcon size={11} />
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          <label className="bo-calm">
            <input
              type="checkbox"
              checked={calm}
              onChange={(event) => setCalm(event.target.checked)}
            />
            <span className="bo-calm-track" aria-hidden>
              <span className="bo-calm-knob" />
            </span>
            <span className="bo-calm-text">Pause ambient motion</span>
          </label>
        </div>
      )}
    </div>
  );
}
