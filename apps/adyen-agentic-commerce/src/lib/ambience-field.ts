// Spec: knowledge/components/agentic-storefront.md
// The ambience's particles, drawn on one canvas (owner 2026-12-11): light snow, petals, warm motes
// or leaves, sparse and slow, settling into a low drift at the foot of the page. A copy of
// packages/ui/ambience-field.ts, because the store builds without packages/; the root test
// packages/ui/ambience-field.test.ts keeps the two equal below this header.

export type AmbienceSeason = "winter" | "spring" | "summer" | "autumn";

type Particle = {
  x: number;
  y: number;
  size: number;
  speed: number;
  sway: number;
  swayRate: number;
  phase: number;
  alpha: number;
  spin: number;
  angle: number;
  /** An out-of-focus flake close to the eye: larger, fainter, with a halo. */
  soft: boolean;
};

type SeasonModel = {
  /** Square pixels of page per particle, so a phone gets few and a wide screen more. */
  areaPer: number;
  min: number;
  max: number;
  /** Pixels a second, far to near; negative rises (summer's motes). */
  speed: [number, number];
  size: [number, number];
  sway: [number, number];
  alpha: [number, number];
  spin: number;
  soft: number;
};

const MODELS: Record<AmbienceSeason, SeasonModel> = {
  winter: {
    areaPer: 15_000,
    min: 22,
    max: 110,
    speed: [11, 42],
    size: [0.6, 2.3],
    sway: [4, 18],
    alpha: [0.22, 0.8],
    spin: 0,
    soft: 0.08,
  },
  spring: {
    areaPer: 30_000,
    min: 10,
    max: 46,
    speed: [9, 26],
    size: [2.2, 4.6],
    sway: [10, 30],
    alpha: [0.25, 0.6],
    spin: 0.9,
    soft: 0,
  },
  summer: {
    areaPer: 34_000,
    min: 10,
    max: 40,
    speed: [-16, -5],
    size: [1.2, 3.2],
    sway: [6, 16],
    alpha: [0.2, 0.55],
    spin: 0,
    soft: 0.25,
  },
  autumn: {
    areaPer: 34_000,
    min: 9,
    max: 40,
    speed: [16, 38],
    size: [3, 6],
    sway: [14, 36],
    alpha: [0.28, 0.62],
    spin: 1.4,
    soft: 0,
  },
};

/** How many particles a page of this size gets. */
export function particleCount(season: AmbienceSeason, width: number, height: number): number {
  const model = MODELS[season];
  const wanted = Math.round((Math.max(0, width) * Math.max(0, height)) / model.areaPer);
  return Math.min(model.max, Math.max(model.min, wanted));
}

const lerp = (range: [number, number], t: number) => range[0] + (range[1] - range[0]) * t;

function spawn(model: SeasonModel, width: number, height: number, anywhere: boolean): Particle {
  // Far particles outnumber near ones, as in a real fall: depth skews toward 0.
  const depth = Math.random() ** 1.6;
  const soft = Math.random() < model.soft;
  const rising = model.speed[0] < 0;
  return {
    x: Math.random() * width,
    y: anywhere ? Math.random() * height : rising ? height + 12 : -12,
    size: soft ? model.size[1] * 1.5 : lerp(model.size, depth),
    speed: lerp(model.speed, soft ? 1 : depth),
    sway: lerp(model.sway, Math.random()),
    swayRate: 0.06 + Math.random() * 0.16,
    phase: Math.random() * Math.PI * 2,
    alpha: soft ? model.alpha[0] : lerp(model.alpha, depth),
    spin: (Math.random() - 0.5) * 2 * model.spin,
    angle: Math.random() * Math.PI * 2,
    soft,
  };
}

/** Opacity near the page's edges: a falling particle fades in under the top and settles into the
 *  drift at the bottom instead of popping in or out. */
export function edgeFade(y: number, height: number, settle: number): number {
  if (y < 0 || y > height) return 0;
  return Math.min(1, y / 40) * Math.min(1, (height - y) / settle);
}

/** A rising particle fades in over the bottom 60 px and out under the top 80 px. */
export function riseFade(y: number, height: number): number {
  if (y < 0 || y > height) return 0;
  return Math.min(1, y / 80, (height - y) / 60);
}

function draw(
  context: CanvasRenderingContext2D,
  season: AmbienceSeason,
  p: Particle,
  x: number,
  alpha: number,
) {
  if (p.soft) {
    context.globalAlpha = alpha * 0.35;
    context.beginPath();
    context.arc(x, p.y, p.size * 1.9, 0, Math.PI * 2);
    context.fill();
  }
  context.globalAlpha = alpha;
  if (season === "winter" || season === "summer") {
    context.beginPath();
    context.arc(x, p.y, p.size, 0, Math.PI * 2);
    context.fill();
    return;
  }
  context.save();
  context.translate(x, p.y);
  context.rotate(p.angle);
  // A petal or a leaf turns over as it falls: its width follows the turn.
  context.scale(Math.max(0.25, Math.abs(Math.cos(p.angle * 0.7))), 1);
  context.beginPath();
  if (season === "spring") {
    context.ellipse(0, 0, p.size, p.size * 0.55, 0, 0, Math.PI * 2);
  } else {
    context.moveTo(0, -p.size);
    context.quadraticCurveTo(p.size * 0.9, 0, 0, p.size);
    context.quadraticCurveTo(-p.size * 0.9, 0, 0, -p.size);
  }
  context.fill();
  context.restore();
}

/**
 * Starts the field on a canvas fixed over the viewport and returns its stop. It pauses while the
 * tab is hidden and reads `colour` again every two seconds, so a theme switch reaches it. Falling
 * particles fade out over the last `settle` pixels, the drift's height.
 */
export function startAmbienceField(
  canvas: HTMLCanvasElement,
  season: AmbienceSeason,
  colour: () => string,
  settle = 18,
): () => void {
  const context = canvas.getContext("2d");
  if (!context) return () => {};
  const model = MODELS[season];
  let width = 0;
  let height = 0;
  let particles: Particle[] = [];
  let frame = 0;
  let last = 0;
  let time = 0;
  let paint = colour();
  let sinceColour = 0;

  const resize = () => {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const count = particleCount(season, width, height);
    particles = particles.slice(0, count);
    while (particles.length < count) particles.push(spawn(model, width, height, true));
  };

  const step = (now: number) => {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    time += dt;
    sinceColour += dt;
    if (sinceColour > 2) {
      paint = colour();
      sinceColour = 0;
    }
    context.clearRect(0, 0, width, height);
    context.fillStyle = paint;
    for (let index = 0; index < particles.length; index += 1) {
      let p = particles[index] as Particle;
      p.y += p.speed * dt;
      p.angle += p.spin * dt;
      if (p.speed > 0 ? p.y > height : p.y < -12) {
        p = spawn(model, width, height, false);
        particles[index] = p;
      }
      const fade = p.speed > 0 ? edgeFade(p.y, height, settle) : riseFade(p.y, height);
      if (fade <= 0) continue;
      const x = p.x + Math.sin(time * p.swayRate * Math.PI * 2 + p.phase) * p.sway;
      draw(context, season, p, x, p.alpha * fade);
    }
    context.globalAlpha = 1;
    frame = window.requestAnimationFrame(step);
  };

  const onVisibility = () => {
    window.cancelAnimationFrame(frame);
    last = 0;
    if (document.visibilityState === "visible") frame = window.requestAnimationFrame(step);
  };

  resize();
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", onVisibility);
  frame = window.requestAnimationFrame(step);
  return () => {
    window.cancelAnimationFrame(frame);
    window.removeEventListener("resize", resize);
    document.removeEventListener("visibilitychange", onVisibility);
    context.clearRect(0, 0, width, height);
  };
}

/** The drift's outline in a 1000 × 40 box: a low, uneven bank that thins out at both ends. Seeded,
 *  so a season draws the same bank on every page and the server's markup is the browser's. */
export function driftPath(seed: number, crest = 24): string {
  let state = seed >>> 0 || 1;
  const random = () => {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
  const waves = [0, 1, 2, 3].map((index) => ({
    rate: 3 + index * 7 + random() * 6,
    phase: random() * Math.PI * 2,
    height: (1.6 - index * 0.35) * (0.6 + random() * 0.8),
  }));
  const points: string[] = [];
  for (let x = 0; x <= 1000; x += 10) {
    // Both ends taper to the floor over their last 70 units.
    const taper = Math.sqrt(Math.min(1, x / 70, (1000 - x) / 70));
    const bumps = waves.reduce(
      (sum, wave) =>
        sum + Math.sin((x / 1000) * wave.rate * Math.PI * 2 + wave.phase) * wave.height,
      0,
    );
    const top = 40 - Math.max(0, 40 - crest + bumps) * taper;
    points.push(`${x},${top.toFixed(1)}`);
  }
  return `M0,40 L${points.join(" L")} Z`;
}
