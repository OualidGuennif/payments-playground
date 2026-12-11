// Spec: knowledge/components/ui-package.md
// The ambience's particles (ADR-029, owner 2026-12-11): light snow, petals, warm motes or leaves,
// sparse and slow, on a canvas under the page and a strip over its foot. A falling particle lands
// on the drift there: a flake throws up a tiny puff and melts in, a petal or a leaf bounces, lies
// down and fades. The agentic store keeps a copy (src/lib/ambience-field.ts) because it builds without
// packages/; ambience-field.test.ts keeps the two equal.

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
  /** An out-of-focus flake close to the eye: larger, fainter, blurred. */
  soft: boolean;
  /** Seconds since it landed on the drift, or -1 while it falls. */
  landed: number;
  /** Seconds it rests on the drift before it is gone. */
  rest: number;
};

/** A grain thrown up where a flake lands: it rises a few pixels and falls back. */
type Grain = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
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
  /** Seconds a landed particle rests on the drift. */
  rest: [number, number];
};

const MODELS: Record<AmbienceSeason, SeasonModel> = {
  winter: {
    areaPer: 15_000,
    min: 22,
    max: 110,
    speed: [12, 44],
    size: [0.6, 2.2],
    sway: [4, 18],
    alpha: [0.25, 0.85],
    spin: 0,
    soft: 0.05,
    rest: [0.9, 2.2],
  },
  spring: {
    areaPer: 30_000,
    min: 10,
    max: 46,
    speed: [10, 26],
    size: [2.2, 4.4],
    sway: [10, 30],
    alpha: [0.3, 0.65],
    spin: 0.9,
    soft: 0,
    rest: [2.5, 4.5],
  },
  summer: {
    areaPer: 34_000,
    min: 10,
    max: 40,
    speed: [-16, -5],
    size: [1.2, 3],
    sway: [6, 16],
    alpha: [0.22, 0.6],
    spin: 0,
    soft: 0.2,
    rest: [0, 0],
  },
  autumn: {
    areaPer: 34_000,
    min: 9,
    max: 40,
    speed: [18, 40],
    size: [3, 5.6],
    sway: [14, 36],
    alpha: [0.32, 0.68],
    spin: 1.4,
    soft: 0,
    rest: [3, 5],
  },
};

/** "quiet" is for a working page, a flow or a form: under half the particles, a third smaller,
 *  none out of focus (owner, 2026-12-11). Every page takes it, the store's too since its full
 *  snow buried the flagship (owner, 2026-12-11); "full" waits for a page that asks for more. */
export type AmbienceTone = "full" | "quiet";

function modelFor(season: AmbienceSeason, tone: AmbienceTone): SeasonModel {
  const model = MODELS[season];
  if (tone === "full") return model;
  return {
    ...model,
    areaPer: model.areaPer / 0.45,
    min: Math.ceil(model.min * 0.5),
    max: Math.round(model.max * 0.45),
    size: [model.size[0] * 0.65, model.size[1] * 0.65],
    soft: 0,
  };
}

/** How many particles a page of this size gets. */
export function particleCount(
  season: AmbienceSeason,
  width: number,
  height: number,
  tone: AmbienceTone = "full",
): number {
  const model = modelFor(season, tone);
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
    y: anywhere ? Math.random() * height * 0.9 : rising ? height + 12 : -12,
    size: soft ? model.size[1] * 1.3 : lerp(model.size, depth),
    speed: lerp(model.speed, soft ? 1 : depth),
    sway: lerp(model.sway, Math.random()),
    swayRate: 0.06 + Math.random() * 0.16,
    phase: Math.random() * Math.PI * 2,
    alpha: soft ? model.alpha[0] : lerp(model.alpha, depth),
    spin: (Math.random() - 0.5) * 2 * model.spin,
    angle: Math.random() * Math.PI * 2,
    soft,
    landed: -1,
    rest: lerp(model.rest, Math.random()),
  };
}

/** A falling particle fades in over the top 40 px. */
export function topFade(y: number): number {
  if (y < 0) return 0;
  return Math.min(1, y / 40);
}

/** A rising particle fades in over the bottom 60 px and out under the top 80 px. */
export function riseFade(y: number, height: number): number {
  if (y < 0 || y > height) return 0;
  return Math.min(1, y / 80, (height - y) / 60);
}

/** A landed particle's opacity: whole for the first third of its rest, then gone by its end. */
export function restFade(landed: number, rest: number): number {
  if (rest <= 0 || landed >= rest) return 0;
  const fadeFrom = rest / 3;
  return landed <= fadeFrom ? 1 : 1 - (landed - fadeFrom) / (rest - fadeFrom);
}

/** A round particle's picture: a solid core that fades to nothing at its rim, drawn once per
 *  colour, so a flake is a soft dot and never a ring. A soft one fades from its centre. */
function sprite(colour: string, soft: boolean): HTMLCanvasElement {
  const picture = document.createElement("canvas");
  picture.width = 64;
  picture.height = 64;
  const context = picture.getContext("2d");
  if (!context) return picture;
  const mask = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  mask.addColorStop(0, "rgba(0,0,0,1)");
  mask.addColorStop(soft ? 0.05 : 0.42, soft ? "rgba(0,0,0,0.7)" : "rgba(0,0,0,1)");
  mask.addColorStop(1, "rgba(0,0,0,0)");
  context.fillStyle = mask;
  context.fillRect(0, 0, 64, 64);
  context.globalCompositeOperation = "source-in";
  context.fillStyle = colour;
  context.fillRect(0, 0, 64, 64);
  return picture;
}

type Sprites = { sharp: HTMLCanvasElement; soft: HTMLCanvasElement };

function dot(
  context: CanvasRenderingContext2D,
  picture: HTMLCanvasElement,
  x: number,
  y: number,
  radius: number,
) {
  // The sprite's core is 42% of its radius: drawn 2.4 times as wide, the core is the radius.
  const extent = radius * 2.4;
  context.drawImage(picture, x - extent, y - extent, extent * 2, extent * 2);
}

function draw(
  context: CanvasRenderingContext2D,
  season: AmbienceSeason,
  sprites: Sprites,
  p: Particle,
  x: number,
  y: number,
) {
  if (season === "winter" || season === "summer") {
    dot(context, p.soft ? sprites.soft : sprites.sharp, x, y, p.soft ? p.size * 1.25 : p.size);
    return;
  }
  context.save();
  context.translate(x, y);
  context.rotate(p.angle);
  // A petal or a leaf turns over as it falls: its width follows the turn. Once down it lies flat.
  const turn = p.landed >= 0 ? 1 : Math.max(0.25, Math.abs(Math.cos(p.angle * 0.7)));
  context.scale(turn, 1);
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

/** The drift a particle lands on: its outline (`driftProfile`) and its height in pixels now. */
export type Bank = { profile: readonly number[]; height: () => number };

/** The drift's thickness at `x` on a page `width` wide, in pixels. */
export function bankAt(
  profile: readonly number[],
  bankHeight: number,
  x: number,
  width: number,
): number {
  if (profile.length === 0 || width <= 0) return 0;
  const at = Math.round((Math.min(width, Math.max(0, x)) / width) * (profile.length - 1));
  return (profile[at] ?? 0) * bankHeight;
}

const GRAIN_MAX = 48;
const GRAVITY = 140;

/** Where the field draws: `back` covers the viewport under the page; `front`, a strip along the
 *  page's foot over everything, takes a particle once it is that low, so a landing, its puff and
 *  the drift are never hidden behind a form (owner, 2026-12-11). */
export type FieldCanvases = { back: HTMLCanvasElement; front?: HTMLCanvasElement | null };

/**
 * Starts the field and returns its stop. It pauses while the tab is hidden and reads `colour` again
 * every two seconds, so a theme switch reaches it. With a `bank`, a falling particle lands on the
 * drift's top; without one it leaves at the page's foot.
 */
export function startAmbienceField(
  canvases: FieldCanvases,
  season: AmbienceSeason,
  colour: () => string,
  bank?: Bank,
  tone: AmbienceTone = "full",
): () => void {
  const context = canvases.back.getContext("2d");
  if (!context) return () => {};
  const front = canvases.front?.getContext("2d") ?? null;
  let strip = 0;
  const model = modelFor(season, tone);
  let width = 0;
  let height = 0;
  let particles: Particle[] = [];
  let grains: Grain[] = [];
  let frame = 0;
  let last = 0;
  let time = 0;
  let paint = colour();
  let sprites: Sprites = { sharp: sprite(paint, false), soft: sprite(paint, true) };
  let bankHeight = bank?.height() ?? 0;
  let sinceRead = 0;

  const resize = () => {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    width = window.innerWidth;
    height = window.innerHeight;
    canvases.back.width = Math.round(width * ratio);
    canvases.back.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (front && canvases.front) {
      strip = canvases.front.clientHeight;
      canvases.front.width = Math.round(width * ratio);
      canvases.front.height = Math.round(strip * ratio);
      // The strip draws in the page's coordinates: its top is the page's height less its own.
      front.setTransform(ratio, 0, 0, ratio, 0, -(height - strip) * ratio);
    }
    const count = particleCount(season, width, height, tone);
    particles = particles.slice(0, count);
    while (particles.length < count) particles.push(spawn(model, width, height, true));
  };

  // A flake that lands throws up two or three grains; a near one more than a far one.
  const puff = (x: number, y: number, p: Particle) => {
    const count = p.size > 1.4 ? 3 : 2;
    for (let index = 0; index < count && grains.length < GRAIN_MAX; index += 1) {
      grains.push({
        x,
        y,
        vx: (Math.random() - 0.5) * 34,
        vy: -(14 + Math.random() * 22),
        age: 0,
        life: 0.35 + Math.random() * 0.3,
        size: Math.max(0.5, p.size * 0.45),
      });
    }
  };

  const step = (now: number) => {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    time += dt;
    sinceRead += dt;
    if (sinceRead > 2) {
      const next = colour();
      if (next !== paint) {
        paint = next;
        sprites = { sharp: sprite(paint, false), soft: sprite(paint, true) };
      }
      // The drift gathers over its first minute, so its height is read again too.
      bankHeight = bank?.height() ?? 0;
      sinceRead = 0;
    }
    context.clearRect(0, 0, width, height);
    context.fillStyle = paint;
    if (front) {
      front.clearRect(0, height - strip, width, strip);
      front.fillStyle = paint;
    }
    const layer = (y: number) => (front && y > height - strip ? front : context);
    for (let index = 0; index < particles.length; index += 1) {
      let p = particles[index] as Particle;
      const x = p.x + Math.sin(time * p.swayRate * Math.PI * 2 + p.phase) * p.sway;
      let alpha: number;
      let y = p.y;
      if (p.landed >= 0) {
        p.landed += dt;
        alpha = p.alpha * restFade(p.landed, p.rest);
        // A petal or a leaf bounces once, 3 px, in its first third of a second.
        if (season !== "winter" && p.landed < 0.3) y -= Math.sin((p.landed / 0.3) * Math.PI) * 3;
        if (alpha <= 0) {
          p = spawn(model, width, height, false);
          particles[index] = p;
          continue;
        }
      } else {
        p.y += p.speed * dt;
        p.angle += p.spin * dt;
        y = p.y;
        const floor = height - (bank ? bankAt(bank.profile, bankHeight, x, width) : -8);
        if (p.speed > 0 && p.y >= floor - p.size * 0.4) {
          // Landed: it stays where it touched, swaying no more, its sway frozen into its x.
          p.y = floor - p.size * 0.4;
          p.x = x;
          p.sway = 0;
          p.landed = 0;
          if (!bank) p.rest = 0;
          if (season === "winter" && !p.soft && bank) puff(x, p.y, p);
          if (season !== "winter") p.angle = Math.round(p.angle / Math.PI) * Math.PI;
          continue;
        }
        if (p.speed < 0 && p.y < -12) {
          p = spawn(model, width, height, false);
          particles[index] = p;
          continue;
        }
        alpha = p.alpha * (p.speed > 0 ? topFade(p.y) : riseFade(p.y, height));
      }
      if (alpha <= 0) continue;
      const target = layer(y);
      target.globalAlpha = alpha;
      draw(target, season, sprites, p, x, y);
    }
    grains = grains.filter((grain) => {
      grain.age += dt;
      grain.vy += GRAVITY * dt;
      grain.x += grain.vx * dt;
      grain.y += grain.vy * dt;
      const left = 1 - grain.age / grain.life;
      if (left <= 0) return false;
      const target = layer(grain.y);
      target.globalAlpha = 0.75 * left;
      dot(target, sprites.sharp, grain.x, grain.y, grain.size);
      return true;
    });
    context.globalAlpha = 1;
    if (front) front.globalAlpha = 1;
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
    front?.clearRect(0, height - strip, width, strip);
  };
}

/** The drift's top edge in a 1000 × 40 box, one value every 10 units: a low, uneven bank that
 *  thins out at both ends. Seeded, so a season draws the same bank on every page. */
function driftTops(seed: number, crest: number): number[] {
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
  const tops: number[] = [];
  for (let x = 0; x <= 1000; x += 10) {
    // Both ends taper to the floor over their last 70 units.
    const taper = Math.sqrt(Math.min(1, x / 70, (1000 - x) / 70));
    const bumps = waves.reduce(
      (sum, wave) =>
        sum + Math.sin((x / 1000) * wave.rate * Math.PI * 2 + wave.phase) * wave.height,
      0,
    );
    tops.push(40 - Math.max(0, 40 - crest + bumps) * taper);
  }
  return tops;
}

/** The drift's outline as an SVG path in its 1000 × 40 box. */
export function driftPath(seed: number, crest = 24): string {
  const points = driftTops(seed, crest).map((top, index) => `${index * 10},${top.toFixed(1)}`);
  return `M0,40 L${points.join(" L")} Z`;
}

/** The thickness of several banks drawn over each other, as a share of the box's height (0 to 1)
 *  every 10 units: where a falling particle meets the drift's top. */
export function driftProfile(banks: readonly [seed: number, crest: number][]): number[] {
  const all = banks.map(([seed, crest]) => driftTops(seed, crest));
  return (all[0] ?? []).map((_, index) =>
    Math.max(...all.map((tops) => (40 - (tops[index] ?? 40)) / 40)),
  );
}
