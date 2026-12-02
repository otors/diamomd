import { useTheme } from "@/components/theme-provider";
import { useEffect, useRef } from "react";
import {
  clamp,
  computeHeroAttenuation,
  createClickEffect,
  damp,
  generateGems,
  shouldIgnoreClickTarget,
  smoothstep,
  type ClickSparkle,
  type ClickWave,
  type ClosestCapableTarget,
  type EdgePulse,
  type GemParticle,
  type GemTone,
} from "./gem-background-utils";

interface TonePalette {
  facetLight: string;
  facetMid: string;
  facetDark: string;
  stroke: string;
  glow: string;
}

type ThemePalette = Record<GemTone, TonePalette>;

interface ActiveEdge {
  a: number;
  b: number;
  strength: number;
  cursorBoost: number;
  hoverBoost: number;
}

const LIGHT_PALETTE: ThemePalette = {
  cyan: {
    facetLight: "rgba(10, 177, 255, 0.42)",
    facetMid: "rgba(10, 177, 255, 0.26)",
    facetDark: "rgba(3, 105, 161, 0.20)",
    stroke: "rgba(10, 177, 255, 0.68)",
    glow: "rgba(10, 177, 255, 0.34)",
  },
  sapphire: {
    facetLight: "rgba(100, 140, 255, 0.38)",
    facetMid: "rgba(100, 140, 255, 0.24)",
    facetDark: "rgba(37, 99, 235, 0.18)",
    stroke: "rgba(100, 140, 255, 0.62)",
    glow: "rgba(100, 140, 255, 0.30)",
  },
  sky: {
    facetLight: "rgba(14, 165, 233, 0.34)",
    facetMid: "rgba(3, 105, 161, 0.22)",
    facetDark: "rgba(3, 105, 161, 0.14)",
    stroke: "rgba(3, 105, 161, 0.54)",
    glow: "rgba(10, 177, 255, 0.26)",
  },
  slate: {
    facetLight: "rgba(148, 163, 184, 0.38)",
    facetMid: "rgba(148, 163, 184, 0.24)",
    facetDark: "rgba(100, 116, 139, 0.18)",
    stroke: "rgba(100, 116, 139, 0.52)",
    glow: "rgba(148, 163, 184, 0.28)",
  },
};

const DARK_PALETTE: ThemePalette = {
  cyan: {
    facetLight: "rgba(125, 211, 252, 0.48)",
    facetMid: "rgba(10, 177, 255, 0.30)",
    facetDark: "rgba(10, 177, 255, 0.16)",
    stroke: "rgba(10, 177, 255, 0.80)",
    glow: "rgba(10, 177, 255, 0.44)",
  },
  sapphire: {
    facetLight: "rgba(147, 197, 253, 0.44)",
    facetMid: "rgba(100, 140, 255, 0.28)",
    facetDark: "rgba(96, 165, 250, 0.16)",
    stroke: "rgba(100, 140, 255, 0.72)",
    glow: "rgba(100, 140, 255, 0.38)",
  },
  sky: {
    facetLight: "rgba(125, 211, 252, 0.40)",
    facetMid: "rgba(56, 189, 248, 0.24)",
    facetDark: "rgba(14, 165, 233, 0.14)",
    stroke: "rgba(125, 211, 252, 0.64)",
    glow: "rgba(125, 211, 252, 0.34)",
  },
  slate: {
    facetLight: "rgba(203, 213, 225, 0.34)",
    facetMid: "rgba(148, 163, 184, 0.22)",
    facetDark: "rgba(100, 116, 139, 0.14)",
    stroke: "rgba(148, 163, 184, 0.56)",
    glow: "rgba(148, 163, 184, 0.26)",
  },
};

const CURSOR_FIELD_RADIUS = 230;
const CURSOR_CORE_RADIUS = 54;
const HOVER_HIT_RADIUS = 38;
const MAX_WAVES = 6;
const MAX_EDGE_PULSES = 36;
const MAX_SPARKLES = 48;

function drawPolygon(ctx: CanvasRenderingContext2D, points: readonly [number, number][], fillStyle: string): void {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i][0], points[i][1]);
  }
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();
}

function drawBrilliantGem(ctx: CanvasRenderingContext2D, r: number, colors: TonePalette): void {
  // Exact 5-facet geometry from the Diamo.md icon (24x24 viewBox centered at 12, 12)
  const s = r / 12;
  const pt = (x: number, y: number): [number, number] => [(x - 12) * s, (y - 12) * s];

  const leftCrown: [number, number][] = [pt(0, 8.60938), pt(5.3964, 3.21298), pt(10.7929, 8.60938)];
  const centerCrown: [number, number][] = [pt(6.4571, 2.85938), pt(17.5429, 2.85938), pt(12, 8.40228)];
  const rightCrown: [number, number][] = [pt(18.6036, 3.21298), pt(24, 8.60938), pt(13.2071, 8.60938)];
  const leftPavilion: [number, number][] = [pt(11.5, 21.1094), pt(0, 9.60938), pt(11.5, 9.60938)];
  const rightPavilion: [number, number][] = [pt(12.5, 9.60938), pt(24, 9.60938), pt(12.5, 21.1094)];

  const facets: { points: [number, number][]; fill: string }[] = [
    { points: leftCrown, fill: colors.facetLight },
    { points: centerCrown, fill: colors.facetMid },
    { points: rightCrown, fill: colors.facetLight },
    { points: leftPavilion, fill: colors.facetMid },
    { points: rightPavilion, fill: colors.facetDark },
  ];

  ctx.strokeStyle = colors.stroke;
  for (const facet of facets) {
    drawPolygon(ctx, facet.points, facet.fill);
    ctx.stroke();
  }
}

function drawSparkleStar(ctx: CanvasRenderingContext2D, r: number, colors: TonePalette): void {
  const outer = r * 0.95;
  const inner = r * 0.22;

  ctx.beginPath();
  ctx.moveTo(0, -outer);
  ctx.quadraticCurveTo(inner * 0.5, -inner * 0.5, outer, 0);
  ctx.quadraticCurveTo(inner * 0.5, inner * 0.5, 0, outer);
  ctx.quadraticCurveTo(-inner * 0.5, inner * 0.5, -outer, 0);
  ctx.quadraticCurveTo(-inner * 0.5, -inner * 0.5, 0, -outer);
  ctx.closePath();

  ctx.fillStyle = colors.facetLight;
  ctx.fill();
  ctx.strokeStyle = colors.stroke;
  ctx.stroke();
}

function drawGem(
  ctx: CanvasRenderingContext2D,
  gem: GemParticle,
  scale: number,
  opacity: number,
  glowStrength: number,
  palette: ThemePalette,
): void {
  const colors = palette[gem.tone];
  const radius = gem.size * 0.5;

  ctx.save();
  ctx.translate(gem.x, gem.y);

  if (glowStrength > 0.01) {
    const glowRadius = radius * (2.3 + glowStrength * 1.8);
    const gradient = ctx.createRadialGradient(0, 0, radius * 0.15, 0, 0, glowRadius);
    gradient.addColorStop(0, colors.glow);
    gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.globalAlpha = clamp(glowStrength * 0.95, 0, 1);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(0, 0, glowRadius, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.rotate(gem.rotation);
  ctx.scale(scale, scale);
  ctx.globalAlpha = clamp(opacity, 0, 1);
  ctx.lineWidth = Math.max(0.9, 1.2 / Math.max(scale, 1));
  ctx.lineJoin = "round";

  drawBrilliantGem(ctx, radius, colors);

  ctx.restore();
}

function drawConnection(
  ctx: CanvasRenderingContext2D,
  a: GemParticle,
  b: GemParticle,
  edge: ActiveEdge,
  isDark: boolean,
): void {
  const baseAlpha = isDark ? 0.18 : 0.14;
  const alpha = clamp(
    edge.strength * (baseAlpha + edge.cursorBoost * 0.24 + edge.hoverBoost * 0.34),
    0,
    isDark ? 0.56 : 0.48,
  );
  if (alpha < 0.012) {
    return;
  }

  const lineWidth = 0.8 + edge.cursorBoost * 0.55 + edge.hoverBoost * 0.75;
  const highlightMix = Math.max(edge.cursorBoost, edge.hoverBoost);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineWidth = lineWidth;
  if (highlightMix > 0.2) {
    ctx.strokeStyle = isDark ? "#0AB1FF" : "#0284c7";
  } else {
    ctx.strokeStyle = isDark ? "#94a3b8" : "#64748b";
  }
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.restore();
}

function drawEdgePulse(
  ctx: CanvasRenderingContext2D,
  from: GemParticle,
  to: GemParticle,
  pulse: EdgePulse,
  isDark: boolean,
): void {
  const t = clamp(pulse.progress, 0, 1);
  const px = from.x + (to.x - from.x) * t;
  const py = from.y + (to.y - from.y) * t;
  const tailT = Math.max(0, t - 0.25);
  const tx = from.x + (to.x - from.x) * tailT;
  const ty = from.y + (to.y - from.y) * tailT;
  const fade = Math.sin(t * Math.PI) * pulse.intensity;

  ctx.save();
  ctx.globalAlpha = clamp(fade * (isDark ? 0.85 : 0.75), 0, 1);
  ctx.strokeStyle = "#0AB1FF";
  ctx.lineWidth = 1.8;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(px, py);
  ctx.stroke();

  ctx.fillStyle = isDark ? "#7dd3fc" : "#0AB1FF";
  ctx.beginPath();
  ctx.arc(px, py, 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawClickWave(ctx: CanvasRenderingContext2D, wave: ClickWave, palette: ThemePalette): void {
  const progress = clamp(wave.age / wave.duration, 0, 1);
  const fade = (1 - progress) * (1 - progress);

  ctx.save();
  ctx.translate(wave.x, wave.y);

  // Expanding circular energy ring
  ctx.globalAlpha = fade * 0.36;
  ctx.strokeStyle = palette.cyan.stroke;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(0, 0, wave.radius, 0, Math.PI * 2);
  ctx.stroke();

  // Inner faceted diamond shockwave
  const diamondRadius = wave.radius * 0.72;
  ctx.rotate(progress * 0.45);
  ctx.globalAlpha = fade * 0.28;
  ctx.strokeStyle = palette.sapphire.stroke;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(0, -diamondRadius);
  ctx.lineTo(diamondRadius, 0);
  ctx.lineTo(0, diamondRadius);
  ctx.lineTo(-diamondRadius, 0);
  ctx.closePath();
  ctx.stroke();

  ctx.restore();
}

function drawSparkle(ctx: CanvasRenderingContext2D, sparkle: ClickSparkle, palette: ThemePalette): void {
  const progress = clamp(sparkle.age / sparkle.duration, 0, 1);
  const alpha = Math.sin(progress * Math.PI) * 0.9;
  const scale = 0.65 + (1 - progress) * 0.6;

  ctx.save();
  ctx.translate(sparkle.x, sparkle.y);
  ctx.rotate(sparkle.rotation);
  ctx.scale(scale, scale);
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.lineWidth = 0.9;
  drawSparkleStar(ctx, sparkle.size, palette[sparkle.tone]);
  ctx.restore();
}

/**
 * Independent decorative canvas background rendering 30 continuously moving
 * gems connected into a dynamic constellation that responds fluidly to
 * cursor attraction/repulsion, hover chain reactions, and click energy pulses.
 */
export function GemBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { resolvedTheme } = useTheme();
  const themeRef = useRef(resolvedTheme);
  const redrawStaticRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    themeRef.current = resolvedTheme;
    redrawStaticRef.current?.();
  }, [resolvedTheme]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = canvas?.parentElement;
    if (!canvas || !container) {
      return;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionQuery.matches;

    let width = container.clientWidth || window.innerWidth;
    let height = container.clientHeight || window.innerHeight;
    const gems = generateGems(width, height);
    const waves: ClickWave[] = [];
    const edgePulses: EdgePulse[] = [];
    const sparkles: ClickSparkle[] = [];

    const pointer = {
      x: width * 0.5,
      y: height * 0.5,
      vx: 0,
      vy: 0,
      active: false,
    };

    const syncCanvasSize = () => {
      const rect = container.getBoundingClientRect();
      const nextWidth = Math.max(1, rect.width);
      const nextHeight = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (width > 1 && height > 1 && gems.length > 0) {
        const scaleX = nextWidth / width;
        const scaleY = nextHeight / height;
        for (const gem of gems) {
          gem.x = clamp(gem.x * scaleX, 16, Math.max(24, nextWidth - 16));
          gem.y = clamp(gem.y * scaleY, 96, Math.max(108, nextHeight - 16));
        }
      }

      width = nextWidth;
      height = nextHeight;

      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    syncCanvasSize();

    const stepAndRender = (elapsed: number, dt: number) => {
      const isDark = themeRef.current === "dark";
      const palette = isDark ? DARK_PALETTE : LIGHT_PALETTE;
      ctx.clearRect(0, 0, width, height);

      const topBound = Math.min(98, height * 0.13);
      const edgePadX = 38;
      const edgePadBottom = 34;
      const baseConnectDist = clamp(Math.min(width, height) * 0.25, 160, 235);

      // Decay tracked cursor velocity smoothly
      pointer.vx = damp(pointer.vx, 0, 8, dt);
      pointer.vy = damp(pointer.vy, 0, 8, dt);

      // 1. Find directly hovered gem
      let hoveredGemId = -1;
      if (pointer.active) {
        let bestDist = Infinity;
        for (const gem of gems) {
          const dist = Math.hypot(gem.x - pointer.x, gem.y - pointer.y);
          const hitRadius = HOVER_HIT_RADIUS + gem.size * 0.45;
          if (dist < hitRadius && dist < bestDist) {
            bestDist = dist;
            hoveredGemId = gem.id;
          }
        }
      }

      const motionScale = reducedMotion ? 0.25 : 1;

      // 2. Update autonomous trajectories, magnetic cursor forces, and boundary steering
      for (const gem of gems) {
        // Organic unpredictable wandering via multi-harmonic steering
        const steerNoise =
          Math.sin(elapsed * gem.wanderFreq + gem.phase) * 0.85 +
          Math.cos(elapsed * gem.wanderFreq * 0.618 + gem.phase * 1.9) * 0.65;
        gem.wanderAngle += (gem.wanderBias + steerNoise * 0.65) * dt * motionScale;

        const desiredVx = Math.cos(gem.wanderAngle) * gem.baseSpeed * motionScale;
        const desiredVy = Math.sin(gem.wanderAngle) * gem.baseSpeed * motionScale;

        gem.vx = damp(gem.vx, desiredVx, 1.8, dt);
        gem.vy = damp(gem.vy, desiredVy, 1.8, dt);

        // Cursor gravitational attraction + inner core soft repulsion + orbital swirl
        if (pointer.active) {
          const dx = pointer.x - gem.x;
          const dy = pointer.y - gem.y;
          const dist = Math.hypot(dx, dy);

          if (dist < CURSOR_FIELD_RADIUS && dist > 0.5) {
            const nx = dx / dist;
            const ny = dy / dist;
            const fieldStrength = smoothstep(CURSOR_FIELD_RADIUS, 20, dist);

            if (dist > CURSOR_CORE_RADIUS) {
              // Smooth attraction + gentle tangential swirl around cursor
              const pull = fieldStrength * 115 * (0.6 + gem.depth * 0.5) * motionScale;
              const swirlDir = gem.id % 2 === 0 ? 1 : -1;
              const swirl = fieldStrength * 44 * swirlDir * motionScale;
              gem.vx += (nx * pull - ny * swirl) * dt;
              gem.vy += (ny * pull + nx * swirl) * dt;
            } else {
              // Soft inner cushion so gems flow fluidly around the cursor tip
              const push = smoothstep(CURSOR_CORE_RADIUS, 6, dist) * 190 * motionScale;
              gem.vx -= nx * push * dt;
              gem.vy -= ny * push * dt;
            }

            // Subtle cursor wake transfer
            gem.vx += pointer.vx * fieldStrength * 0.035 * motionScale * dt;
            gem.vy += pointer.vy * fieldStrength * 0.035 * motionScale * dt;
          }
        }

        // Smooth boundary steering to keep all 30 gems continuously inside the viewport
        const steerTurn = 95 * motionScale;
        if (gem.x < edgePadX) {
          gem.vx += ((edgePadX - gem.x) / edgePadX) * steerTurn * dt;
          gem.wanderAngle = damp(gem.wanderAngle, 0, 1.2, dt);
        } else if (gem.x > width - edgePadX) {
          gem.vx -= ((gem.x - (width - edgePadX)) / edgePadX) * steerTurn * dt;
        }

        if (gem.y < topBound) {
          gem.vy += ((topBound - gem.y) / 48) * steerTurn * dt;
        } else if (gem.y > height - edgePadBottom) {
          gem.vy -= ((gem.y - (height - edgePadBottom)) / edgePadBottom) * steerTurn * dt;
        }

        // Clamp max velocity for fluid elegance
        const speed = Math.hypot(gem.vx, gem.vy);
        const maxSpeed = 140 * motionScale;
        if (speed > maxSpeed && maxSpeed > 0) {
          gem.vx = (gem.vx / speed) * maxSpeed;
          gem.vy = (gem.vy / speed) * maxSpeed;
        }

        gem.x = clamp(gem.x + gem.vx * dt, 10, width - 10);
        gem.y = clamp(gem.y + gem.vy * dt, Math.min(82, topBound - 10), height - 10);

        gem.rotPulse = damp(gem.rotPulse, 0, 3.2, dt);
        const targetHover = gem.id === hoveredGemId ? 1 : 0;
        gem.hoverAmount = damp(gem.hoverAmount, targetHover, 10, dt);
        gem.pulseAmount = damp(gem.pulseAmount, 0, 3.4, dt);

        const speedFactor = clamp(speed / Math.max(gem.baseSpeed * motionScale, 1), 0.7, 2.2);
        gem.rotation +=
          (gem.rotSpeed * speedFactor * motionScale + gem.hoverAmount * 1.15 * motionScale + gem.rotPulse) * dt;
      }

      // 3. Build dynamic constellation edges + cursor-reactive proximity boosts
      const edges: ActiveEdge[] = [];
      const neighborMap = new Map<number, { id: number; strength: number }[]>();
      const targetNeighborHover = new Float32Array(gems.length);

      for (let i = 0; i < gems.length; i++) {
        const a = gems[i];
        for (let j = i + 1; j < gems.length; j++) {
          const b = gems[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy);

          // Cursor proximity expands local connection range slightly
          let cursorBoost = 0;
          if (pointer.active) {
            const midX = (a.x + b.x) * 0.5;
            const midY = (a.y + b.y) * 0.5;
            const midDist = Math.hypot(midX - pointer.x, midY - pointer.y);
            const endDist = Math.min(
              Math.hypot(a.x - pointer.x, a.y - pointer.y),
              Math.hypot(b.x - pointer.x, b.y - pointer.y),
            );
            cursorBoost = smoothstep(230, 35, Math.min(midDist, endDist * 1.1));
          }

          const effectiveMaxDist = baseConnectDist + cursorBoost * 68;
          if (dist < effectiveMaxDist) {
            const strength = Math.pow(1 - dist / effectiveMaxDist, 1.55);
            const hoverBoost = Math.max(a.hoverAmount, b.hoverAmount);

            edges.push({ a: i, b: j, strength, cursorBoost, hoverBoost });

            const listA = neighborMap.get(a.id) ?? [];
            listA.push({ id: b.id, strength });
            neighborMap.set(a.id, listA);

            const listB = neighborMap.get(b.id) ?? [];
            listB.push({ id: a.id, strength });
            neighborMap.set(b.id, listB);

            if (a.hoverAmount > 0.05) {
              targetNeighborHover[j] = Math.max(targetNeighborHover[j], a.hoverAmount * (0.4 + strength * 0.4));
            }
            if (b.hoverAmount > 0.05) {
              targetNeighborHover[i] = Math.max(targetNeighborHover[i], b.hoverAmount * (0.4 + strength * 0.4));
            }
          }
        }
      }

      // Draw constellation connections behind gems
      for (const edge of edges) {
        drawConnection(ctx, gems[edge.a], gems[edge.b], edge, isDark);
      }

      // 4. Advance click energy waves & propagate pulses through connected edges
      const waveDt = dt * (reducedMotion ? 0.55 : 1);
      for (let i = waves.length - 1; i >= 0; i--) {
        const wave = waves[i];
        wave.age += waveDt;
        wave.radius += wave.speed * waveDt;
        if (wave.age >= wave.duration) {
          waves.splice(i, 1);
          continue;
        }

        drawClickWave(ctx, wave, palette);

        for (const gem of gems) {
          if (wave.triggeredIds.has(gem.id)) {
            continue;
          }
          const dx = gem.x - wave.x;
          const dy = gem.y - wave.y;
          const dist = Math.hypot(dx, dy);
          if (dist <= wave.radius) {
            wave.triggeredIds.add(gem.id);
            const waveStrength = smoothstep(wave.maxRadius, 12, dist);
            gem.pulseAmount = Math.max(gem.pulseAmount, 0.55 + waveStrength * 0.45);
            gem.rotPulse += 2.4 * (0.5 + waveStrength) * motionScale;

            const safeDist = Math.max(dist, 1);
            gem.vx += (dx / safeDist) * (42 + waveStrength * 48) * motionScale;
            gem.vy += (dy / safeDist) * (42 + waveStrength * 48) * motionScale;

            // Propagate energy pulse along active constellation edges
            const neighbors = neighborMap.get(gem.id);
            if (neighbors) {
              for (const neighbor of neighbors) {
                if (edgePulses.length < MAX_EDGE_PULSES) {
                  edgePulses.push({
                    fromId: gem.id,
                    toId: neighbor.id,
                    progress: 0,
                    duration: 0.34,
                    intensity: 0.55 + neighbor.strength * 0.45,
                  });
                }
              }
            }
          }
        }
      }

      for (let i = edgePulses.length - 1; i >= 0; i--) {
        const pulse = edgePulses[i];
        pulse.progress += waveDt / pulse.duration;
        const from = gems[pulse.fromId];
        const to = gems[pulse.toId];
        if (!from || !to) {
          edgePulses.splice(i, 1);
          continue;
        }
        if (pulse.progress >= 1) {
          to.pulseAmount = Math.max(to.pulseAmount, 0.55 * pulse.intensity);
          to.rotPulse += 1.1 * motionScale;
          edgePulses.splice(i, 1);
          continue;
        }
        drawEdgePulse(ctx, from, to, pulse, isDark);
      }

      // 5. Render all 30 gems with hover, neighbor ripple, pulse, and hero-safe opacity
      for (let i = 0; i < gems.length; i++) {
        const gem = gems[i];
        gem.neighborHover = damp(gem.neighborHover, targetNeighborHover[i], 8.5, dt);

        const nx = gem.x / Math.max(width, 1);
        const ny = gem.y / Math.max(height, 1);
        const heroFactor = computeHeroAttenuation(nx, ny);

        const shimmer = reducedMotion ? 0 : Math.sin(elapsed * gem.shimmerSpeed + gem.phase) * 0.05;
        const hoverPulse =
          reducedMotion || gem.hoverAmount < 0.02 ? 0 : Math.sin(elapsed * 5.2) * 0.06 * gem.hoverAmount;
        const interactive = Math.max(gem.hoverAmount, gem.neighborHover * 0.65, gem.pulseAmount);

        const scale = 1 + gem.hoverAmount * 0.46 + gem.neighborHover * 0.18 + gem.pulseAmount * 0.34 + hoverPulse;
        const opacity = (gem.baseOpacity + shimmer) * heroFactor + interactive * 0.52;
        const glowStrength = gem.hoverAmount * 0.95 + gem.neighborHover * 0.45 + gem.pulseAmount * 0.9;

        drawGem(ctx, gem, scale, opacity, glowStrength, palette);
      }

      // 6. Render click micro-sparkles on top
      for (let i = sparkles.length - 1; i >= 0; i--) {
        const sparkle = sparkles[i];
        sparkle.age += waveDt;
        if (sparkle.age >= sparkle.duration) {
          sparkles.splice(i, 1);
          continue;
        }
        const drag = Math.exp(-3.5 * waveDt);
        sparkle.vx *= drag;
        sparkle.vy *= drag;
        sparkle.x += sparkle.vx * waveDt;
        sparkle.y += sparkle.vy * waveDt;
        sparkle.rotation += sparkle.spin * waveDt;
        drawSparkle(ctx, sparkle, palette);
      }
    };

    redrawStaticRef.current = () => {
      if (reducedMotion) {
        stepAndRender(0, 0);
      }
    };

    let rafId = 0;
    let lastTimestamp = 0;
    let elapsed = 0;

    const tick = (timestamp: number) => {
      if (document.visibilityState === "hidden") {
        rafId = 0;
        return;
      }
      if (lastTimestamp === 0) {
        lastTimestamp = timestamp;
      }
      const dt = Math.min((timestamp - lastTimestamp) / 1000, 0.05);
      lastTimestamp = timestamp;
      elapsed += dt;

      stepAndRender(elapsed, dt);
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (!rafId && document.visibilityState !== "hidden") {
        lastTimestamp = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    let lastPointerTime = performance.now();

    const onPointerMove = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const nextX = event.clientX - rect.left;
      const nextY = event.clientY - rect.top;
      const now = performance.now();
      const pDt = Math.max((now - lastPointerTime) / 1000, 0.008);
      lastPointerTime = now;

      if (pointer.active) {
        pointer.vx = clamp((nextX - pointer.x) / pDt, -1400, 1400);
        pointer.vy = clamp((nextY - pointer.y) / pDt, -1400, 1400);
      }

      pointer.x = nextX;
      pointer.y = nextY;
      pointer.active = nextX >= 0 && nextX <= rect.width && nextY >= 0 && nextY <= rect.height;
    };

    const onPointerLeave = () => {
      pointer.active = false;
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || shouldIgnoreClickTarget(event.target as ClosestCapableTarget | null)) {
        return;
      }

      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      if (x < 0 || x > rect.width || y < 0 || y > rect.height) {
        return;
      }

      const { wave, sparkles: burst } = createClickEffect(x, y);
      waves.push(wave);
      if (waves.length > MAX_WAVES) {
        waves.splice(0, waves.length - MAX_WAVES);
      }

      sparkles.push(...burst);
      if (sparkles.length > MAX_SPARKLES) {
        sparkles.splice(0, sparkles.length - MAX_SPARKLES);
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        stopLoop();
      } else {
        startLoop();
      }
    };

    const onMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
      stopLoop();
      startLoop();
    };

    const resizeObserver = new ResizeObserver(() => {
      syncCanvasSize();
      if (reducedMotion) {
        stepAndRender(0, 0);
      }
    });
    resizeObserver.observe(container);

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    motionQuery.addEventListener("change", onMotionChange);

    startLoop();

    return () => {
      stopLoop();
      redrawStaticRef.current = null;
      resizeObserver.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("pointerleave", onPointerLeave);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      motionQuery.removeEventListener("change", onMotionChange);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 select-none" />;
}
