export type GemKind = "brilliant" | "lozenge" | "emerald" | "sparkle";
export type GemTone = "cyan" | "sapphire" | "sky" | "slate";

export interface GemParticle {
  id: number;
  kind: GemKind;
  tone: GemTone;
  x: number;
  y: number;
  vx: number;
  vy: number;
  baseSpeed: number;
  wanderAngle: number;
  wanderBias: number;
  wanderFreq: number;
  size: number;
  depth: number;
  baseOpacity: number;
  rotation: number;
  rotSpeed: number;
  rotPulse: number;
  phase: number;
  shimmerSpeed: number;
  hoverAmount: number;
  neighborHover: number;
  pulseAmount: number;
}

export interface ClickWave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  speed: number;
  age: number;
  duration: number;
  triggeredIds: Set<number>;
}

export interface EdgePulse {
  fromId: number;
  toId: number;
  progress: number;
  duration: number;
  intensity: number;
}

export interface ClickSparkle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  age: number;
  duration: number;
  rotation: number;
  spin: number;
  tone: GemTone;
}

export type ClosestCapableTarget = {
  closest?: (selector: string) => unknown;
};

export const GEM_COUNT = 30;

const INTERACTIVE_SELECTOR =
  'a, button, input, select, textarea, label, [role="button"], [role="combobox"], [role="menuitem"], [role="option"], header';

const GEM_KINDS: readonly GemKind[] = ["brilliant"];

const GEM_TONES: readonly GemTone[] = ["cyan", "slate", "sapphire", "sky", "cyan", "slate"];

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Frame-rate-independent exponential smoothing between current and target. */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

/** Deterministic Mulberry32 PRNG for balanced initial distribution. */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Gently attenuates gem opacity directly behind the central hero text/form
 * so foreground typography stays crisp while keeping the constellation unified.
 */
export function computeHeroAttenuation(nx: number, ny: number): number {
  const dx = (nx - 0.5) / 0.26;
  const dy = (ny - 0.5) / 0.17;
  const distance = Math.hypot(dx, dy);
  return 0.45 + 0.55 * smoothstep(0.5, 1.35, distance);
}

/** Returns true when a pointer event originated inside an interactive UI control. */
export function shouldIgnoreClickTarget(target: ClosestCapableTarget | null): boolean {
  if (!target || typeof target.closest !== "function") {
    return false;
  }
  return Boolean(target.closest(INTERACTIVE_SELECTOR));
}

/** Generates 30 independent physics-driven gems distributed smoothly across the viewport. */
export function generateGems(width: number, height: number, seed = 0x5d1a00d): GemParticle[] {
  const rand = createSeededRandom(seed);
  const safeW = Math.max(width, 320);
  const safeH = Math.max(height, 480);
  const topBound = Math.min(96, safeH * 0.12);

  const cols = 6;
  const rows = 5;
  const gems: GemParticle[] = [];

  for (let i = 0; i < GEM_COUNT; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const nx = clamp((col + 0.16 + rand() * 0.68) / cols, 0.04, 0.96);
    const ny = clamp((row + 0.15 + rand() * 0.7) / rows, 0.04, 0.95);

    const x = nx * safeW;
    const y = topBound + ny * (safeH - topBound - 24);
    const depth = 0.38 + rand() * 0.62;
    const kind = GEM_KINDS[(i + Math.floor(rand() * 2)) % GEM_KINDS.length];
    const tone = GEM_TONES[(i + Math.floor(rand() * 3)) % GEM_TONES.length];

    const rawBaseSize = kind === "sparkle" ? 10 + rand() * 6 : 12 + rand() * 13;
    const size = rawBaseSize * (0.78 + depth * 0.34);
    const baseSpeed = 14 + rand() * 22;
    const wanderAngle = rand() * Math.PI * 2;

    gems.push({
      id: i,
      kind,
      tone,
      x,
      y,
      vx: Math.cos(wanderAngle) * baseSpeed,
      vy: Math.sin(wanderAngle) * baseSpeed,
      baseSpeed,
      wanderAngle,
      wanderBias: (rand() - 0.5) * 0.36,
      wanderFreq: 0.28 + rand() * 0.55,
      size,
      depth,
      baseOpacity: 0.24 + depth * 0.18 + rand() * 0.08,
      rotation: rand() * Math.PI * 2,
      rotSpeed: (rand() < 0.5 ? -1 : 1) * (0.14 + rand() * 0.32),
      rotPulse: 0,
      phase: rand() * Math.PI * 2,
      shimmerSpeed: 0.7 + rand() * 1.1,
      hoverAmount: 0,
      neighborHover: 0,
      pulseAmount: 0,
    });
  }

  return gems;
}

/** Spawns an expanding energy wave and micro-sparkle burst at click coordinates. */
export function createClickEffect(
  x: number,
  y: number,
  maxRadius = 240,
  random: () => number = Math.random,
): { wave: ClickWave; sparkles: ClickSparkle[] } {
  const speed = 340;
  const wave: ClickWave = {
    x,
    y,
    radius: 6,
    maxRadius,
    speed,
    age: 0,
    duration: maxRadius / speed,
    triggeredIds: new Set<number>(),
  };

  const sparkleCount = 7;
  const sparkles: ClickSparkle[] = [];
  for (let i = 0; i < sparkleCount; i++) {
    const angle = (i / sparkleCount) * Math.PI * 2 + (random() - 0.5) * 0.45;
    const sparkSpeed = 38 + random() * 48;
    sparkles.push({
      x,
      y,
      vx: Math.cos(angle) * sparkSpeed,
      vy: Math.sin(angle) * sparkSpeed,
      size: 3.5 + random() * 3.5,
      age: 0,
      duration: 0.45 + random() * 0.25,
      rotation: random() * Math.PI,
      spin: (random() - 0.5) * 4,
      tone: i % 2 === 0 ? "cyan" : "sapphire",
    });
  }

  return { wave, sparkles };
}
