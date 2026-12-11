"use client";

/* Black Owl — the look layer.

   Everything in this file is presentation: which scene stands behind the
   studio, whether it is dawn or night, and the motion that keeps the scene
   alive. Nothing here touches a generation, the history or a store the studio
   reads, so the studio behaves exactly as it did before the redesign. */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type Theme = "dawn" | "night";
export type SceneId = "peaks" | "meadow" | "cliff" | "tide" | "signal";
export type SceneMode = SceneId | "auto";

export interface Scene {
  id: SceneId;
  label: string;
  src: string;
  /** A small copy for the blurred outer field and for the picker. */
  small: string;
  /** Already a night picture: it is not graded down in Night. */
  nocturne?: boolean;
}

export const SCENES: readonly Scene[] = [
  { id: "peaks", label: "Dawn peaks", src: "/scenes/scene-1.webp", small: "/scenes/scene-1-sm.webp" },
  { id: "meadow", label: "Meadow", src: "/scenes/scene-2.webp", small: "/scenes/scene-2-sm.webp" },
  { id: "cliff", label: "Cliff house", src: "/scenes/scene-3.webp", small: "/scenes/scene-3-sm.webp" },
  { id: "tide", label: "Glass tide", src: "/scenes/scene-4.webp", small: "/scenes/scene-4-sm.webp" },
  {
    id: "signal",
    label: "Night signal",
    src: "/scenes/scene-5.webp",
    small: "/scenes/scene-5-sm.webp",
    nocturne: true,
  },
];

/** The rotation Auto walks, per theme. Night leads with the night picture and
    grades two of the day scenes down to dusk around it. */
const ROTATION: Record<Theme, SceneId[]> = {
  dawn: ["peaks", "cliff", "meadow", "tide"],
  night: ["signal", "cliff", "peaks"],
};

/** Long enough that a change of scene never competes with work in progress. */
const ROTATE_MS = 22000;

const STORE_KEY = "blackowl.look.v1";

interface LookState {
  theme: Theme;
  mode: SceneMode;
  calm: boolean;
}

interface Look extends LookState {
  scene: Scene;
  /** The scene that was on before the last change, kept for the crossfade. */
  previous: Scene | null;
  ready: boolean;
  setTheme: (theme: Theme) => void;
  setMode: (mode: SceneMode) => void;
  setCalm: (calm: boolean) => void;
}

const LookContext = createContext<Look | null>(null);

export function useLook(): Look {
  const look = useContext(LookContext);
  if (!look) throw new Error("useLook outside LookProvider");
  return look;
}

function sceneById(id: SceneId): Scene {
  return SCENES.find((scene) => scene.id === id) ?? SCENES[0]!;
}

export function LookProvider({ children }: { children: ReactNode }) {
  /* Server and first client paint agree on Dawn/Auto; the visitor's own choice
     is read after mount so hydration never sees two different documents. */
  const [state, setState] = useState<LookState>({ theme: "dawn", mode: "auto", calm: false });
  const [ready, setReady] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<LookState>;
        setState((current) => ({
          theme: saved.theme === "night" ? "night" : saved.theme === "dawn" ? "dawn" : current.theme,
          mode:
            saved.mode === "auto" || SCENES.some((scene) => scene.id === saved.mode)
              ? (saved.mode as SceneMode)
              : current.mode,
          calm: typeof saved.calm === "boolean" ? saved.calm : current.calm,
        }));
      } else if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
        setState((current) => ({ ...current, theme: "night" }));
      }
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        setState((current) => ({ ...current, calm: true }));
      }
    } catch {
      /* A blocked storage just means the defaults hold. */
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch {
      /* ignore */
    }
  }, [ready, state]);

  /* Auto walks the rotation on its own clock; holding a scene, or Calm, stops
     the walk — the picker is the pause control. */
  useEffect(() => {
    if (state.mode !== "auto" || state.calm) return;
    const timer = window.setInterval(() => setTick((n) => n + 1), ROTATE_MS);
    return () => window.clearInterval(timer);
  }, [state.mode, state.calm]);

  const scene = useMemo(() => {
    if (state.mode !== "auto") return sceneById(state.mode);
    const rotation = ROTATION[state.theme];
    return sceneById(rotation[tick % rotation.length]!);
  }, [state.mode, state.theme, tick]);

  /* The leaving scene is derived during render, so the frame that brings the
     new picture in already has the old one under it — no blank beat between. */
  const [pair, setPair] = useState<{ current: Scene; previous: Scene | null }>({
    current: scene,
    previous: null,
  });
  if (pair.current.id !== scene.id) setPair({ current: scene, previous: pair.current });
  const previous = pair.previous;

  /* Preload the next scene of the rotation so the crossfade never waits. */
  useEffect(() => {
    if (state.mode !== "auto") return;
    const rotation = ROTATION[state.theme];
    const next = sceneById(rotation[(tick + 1) % rotation.length]!);
    const image = new Image();
    image.src = next.src;
  }, [state.mode, state.theme, tick]);

  const setTheme = useCallback((theme: Theme) => {
    setTick(0);
    setState((current) => ({ ...current, theme }));
  }, []);
  const setMode = useCallback((mode: SceneMode) => setState((current) => ({ ...current, mode })), []);
  const setCalm = useCallback((calm: boolean) => setState((current) => ({ ...current, calm })), []);

  const value = useMemo<Look>(
    () => ({ ...state, scene, previous, ready, setTheme, setMode, setCalm }),
    [state, scene, previous, ready, setTheme, setMode, setCalm],
  );

  return <LookContext.Provider value={value}>{children}</LookContext.Provider>;
}

/* ---------- the scene ---------- */

/** Two stacked pictures: the one leaving and the one arriving. The arriving
    one is keyed by id, so each change replays the crossfade and restarts the
    slow drift from its own first frame. */
function SceneLayers({ variant }: { variant: "outer" | "stage" }) {
  const { scene, previous } = useLook();
  const src = (entry: Scene) => (variant === "outer" ? entry.small : entry.src);
  return (
    <>
      {previous && previous.id !== scene.id && (
        <span
          key={previous.id}
          className="bo-scene-img"
          data-leaving
          data-nocturne={previous.nocturne || undefined}
          style={{ backgroundImage: `url(${src(previous)})` }}
          aria-hidden
        />
      )}
      <span
        key={scene.id}
        className="bo-scene-img"
        data-nocturne={scene.nocturne || undefined}
        style={{ backgroundImage: `url(${src(scene)})` }}
        aria-hidden
      />
    </>
  );
}

/** The field outside the frame: the same scene, blurred and pulled back. */
export function OuterField() {
  return (
    <div className="bo-outer" aria-hidden>
      <SceneLayers variant="outer" />
      <span className="bo-outer-veil" />
    </div>
  );
}

/** The crisp scene inside the frame, with pointer parallax, a drifting light
    and a few motes carried on the air. */
export function StageScene() {
  const { theme, calm } = useLook();
  const ref = useRef<HTMLDivElement>(null);

  /* Pointer parallax, eased on the compositor: the pointer only writes two
     custom properties and a single rAF moves the layer toward them. */
  useEffect(() => {
    const node = ref.current;
    if (!node || calm) return;
    if (window.matchMedia("(hover: none)").matches) return;
    let tx = 0;
    let ty = 0;
    let x = 0;
    let y = 0;
    let frame = 0;
    const onMove = (event: PointerEvent) => {
      tx = (event.clientX / window.innerWidth - 0.5) * 2;
      ty = (event.clientY / window.innerHeight - 0.5) * 2;
      if (!frame) frame = requestAnimationFrame(step);
    };
    const step = () => {
      x += (tx - x) * 0.06;
      y += (ty - y) * 0.06;
      node.style.setProperty("--px", x.toFixed(4));
      node.style.setProperty("--py", y.toFixed(4));
      frame = Math.abs(tx - x) + Math.abs(ty - y) > 0.001 ? requestAnimationFrame(step) : 0;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(frame);
    };
  }, [calm]);

  return (
    <div className="bo-stage-scene" ref={ref} aria-hidden>
      <div className="bo-stage-layers">
        <SceneLayers variant="stage" />
      </div>
      <span className="bo-stage-grade" />
      <span className="bo-stage-glow" />
      {!calm && <Motes theme={theme} />}
      <span className="bo-stage-veil" />
    </div>
  );
}

/** Pollen by day, embers by night: a few dozen points on a single canvas,
    paused whenever the tab is hidden. */
function Motes({ theme }: { theme: Theme }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = 0;
    let height = 0;
    const resize = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const count = width < 700 ? 22 : 42;
    const motes = Array.from({ length: count }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.6 + Math.random() * 1.8,
      vx: (Math.random() - 0.5) * 0.00012,
      vy: -(0.00004 + Math.random() * 0.00016),
      phase: Math.random() * Math.PI * 2,
    }));
    const tint = theme === "night" ? "255, 196, 128" : "255, 250, 238";

    let frame = 0;
    let last = performance.now();
    const draw = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      ctx.clearRect(0, 0, width, height);
      for (const mote of motes) {
        mote.x += mote.vx * dt + Math.sin(now / 2400 + mote.phase) * 0.00006 * dt;
        mote.y += mote.vy * dt;
        if (mote.y < -0.02) {
          mote.y = 1.02;
          mote.x = Math.random();
        }
        if (mote.x < -0.02) mote.x = 1.02;
        if (mote.x > 1.02) mote.x = -0.02;
        const flicker = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(now / 900 + mote.phase * 3));
        const px = mote.x * width;
        const py = mote.y * height;
        const glow = ctx.createRadialGradient(px, py, 0, px, py, mote.r * 4);
        glow.addColorStop(0, `rgba(${tint}, ${flicker})`);
        glow.addColorStop(1, `rgba(${tint}, 0)`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(px, py, mote.r * 4, 0, Math.PI * 2);
        ctx.fill();
      }
      frame = requestAnimationFrame(draw);
    };
    const start = () => {
      if (frame) return;
      last = performance.now();
      frame = requestAnimationFrame(draw);
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const onVisibility = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", onVisibility);
    start();
    return () => {
      stop();
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [theme]);

  return <canvas ref={ref} className="bo-motes" />;
}

/* ---------- the clock ---------- */

/** Set on its edge like a spine label: the hour, then the day. It is the one
    piece of the frame that is always changing, so the studio never reads as a
    still. Rendered after mount — the time is the visitor's, not the server's. */
export function FrameClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  if (!now) return <div className="bo-clock" aria-hidden />;
  const time = now.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  const day = now.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  return (
    <div className="bo-clock" aria-hidden>
      <span className="bo-clock-time">
        {time.replace(/\s/g, "\u00a0").split("").map((char, index) => (
          <span key={`${index}-${char}`} className="bo-clock-char">
            {char}
          </span>
        ))}
      </span>
      <span className="bo-clock-day">{day}</span>
    </div>
  );
}

/* ---------- the mark ---------- */

export function OwlMark({ size = 40, className = "" }: { size?: number; className?: string }) {
  return (
    <span className={`bo-mark ${className}`} style={{ width: size, height: size }} aria-hidden>
      <span className="bo-mark-art">
        {/* The mark is a flat gold drawing; a plain img keeps it crisp and the
            sheen rides over it through a mask of the same file. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/bo-mark-sm.png" alt="" />
        <span className="bo-mark-sheen" />
      </span>
    </span>
  );
}

/* ---------- the root ---------- */

/** The studio's root element, dressed with the look: theme and calm ride on it
    as attributes so the stylesheet alone decides what they change. */
export function LookRoot({
  className,
  style,
  children,
}: {
  className: string;
  style?: React.CSSProperties;
  children: ReactNode;
}) {
  const { theme, calm, ready } = useLook();
  return (
    <div
      className={className}
      style={style}
      data-theme={theme}
      data-calm={calm || undefined}
      data-look-ready={ready || undefined}
    >
      <OuterField />
      {children}
    </div>
  );
}
