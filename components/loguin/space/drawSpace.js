// Dibujo del viaje espacial sobre un SkCanvas. Corre como worklet dentro de
// createPicture en el hilo de UI; no toca estado de React.
// En Skia 2.x SkPath es inmutable: los trazos se construyen con Skia.PathBuilder
// y se dibujan con builder.build().
import { BlendMode, ClipOp, PaintStyle, PointMode, Skia, StrokeCap, TileMode } from "@shopify/react-native-skia";

import {
  EARTH_INDEX,
  GALAXY_COLORS,
  JOURNEY,
  PLANETS,
  REST_LIGHT,
  STAR_COLORS,
  add,
  clamp,
  dot,
  flashAmount,
  galaxyCamera,
  lerp,
  lookAt,
  mix3,
  normalize,
  planetPosition,
  project,
  rotateY,
  settleProgress,
  solarCamera,
  sub,
  toViewSpace,
} from "./spaceJourneyModel";

const ALPHA_LEVELS = [0.3, 0.58, 0.92];

// Alfa como texto fijo: evita notación científica (1e-7) dentro de rgba().
function fmtAlpha(value) {
  "worklet";
  return clamp(value).toFixed(3);
}

function glow(canvas, x, y, r, colors, positions, plus = true) {
  "worklet";
  if (r <= 0.5) return;
  const paint = Skia.Paint();
  paint.setShader(Skia.Shader.MakeRadialGradient({ x, y }, r, colors.map((c) => Skia.Color(c)), positions, TileMode.Clamp));
  if (plus) paint.setBlendMode(BlendMode.Plus);
  canvas.drawCircle(x, y, r, paint);
}

function drawStars(canvas, view, cam, data, alpha, time, streak) {
  "worklet";
  if (alpha <= 0) return;
  const buckets = [[], [], [], [], [], [], [], [], []];
  const { x, y, z, bucket } = data.stars;
  for (let i = 0; i < x.length; i += 1) {
    const v = [x[i], y[i], z[i]];
    const d = dot(v, cam.f);
    if (d <= 0.05) continue;
    const sx = view.cx + (dot(v, cam.r) / d) * view.f;
    const sy = view.cy - (dot(v, cam.u) / d) * view.f;
    if (sx < -4 || sx > view.width + 4 || sy < -4 || sy > view.height + 4) continue;
    const b = buckets[bucket[i]];
    b.push({ x: sx, y: sy });
    if (streak > 0) b.push({ x: sx, y: sy - streak });
  }
  const paint = Skia.Paint();
  paint.setStrokeCap(StrokeCap.Round);
  for (let k = 0; k < 9; k += 1) {
    if (!buckets[k].length) continue;
    const level = k % 3;
    const twinkle = 0.78 + 0.22 * Math.sin(time * 1.6 + k * 2.1);
    paint.setColor(Skia.Color(STAR_COLORS[Math.floor(k / 3)]));
    paint.setAlphaf(clamp(alpha * ALPHA_LEVELS[level] * twinkle));
    paint.setStrokeWidth(streak > 0 ? 1.1 : 0.9 + level * 0.55);
    canvas.drawPoints(streak > 0 ? PointMode.Lines : PointMode.Points, buckets[k], paint);
  }
}

function drawGalaxy(canvas, view, t, data) {
  "worklet";
  const g = galaxyCamera(t);
  const cam = g.cam;
  const fade = 1 - clamp((t - 2.85) / 0.5);
  drawStars(canvas, view, cam, data, 1, t, 0);
  const core = project(view, cam, [0, 0, 0]);
  if (core && fade > 0) {
    canvas.save();
    canvas.translate(core[0], core[1]);
    canvas.scale(1, clamp(Math.abs(cam.f[1]) + 0.25, 0.3, 1));
    glow(canvas, 0, 0, 380 * core[2], [
      `rgba(255,214,160,${fmtAlpha(0.55 * fade)})`,
      `rgba(255,170,110,${fmtAlpha(0.18 * fade)})`,
      `rgba(120,140,255,${fmtAlpha(0.06 * fade)})`,
      "rgba(80,100,255,0)",
    ], [0, 0.2, 0.6, 1]);
    canvas.restore();
  }
  const cs = Math.cos(g.spin);
  const sn = Math.sin(g.spin);
  const streak = clamp((g.progress - 0.62) / 0.3);
  const buckets = [];
  const scales = [];
  for (let k = 0; k < 12; k += 1) {
    buckets.push([]);
    scales.push(0);
  }
  const { x, y, z, bucket, size } = data.galaxy;
  for (let i = 0; i < x.length; i += 1) {
    const p = project(view, cam, [x[i] * cs - z[i] * sn, y[i], x[i] * sn + z[i] * cs]);
    if (!p || p[0] < -20 || p[0] > view.width + 20 || p[1] < -20 || p[1] > view.height + 20) continue;
    const b = bucket[i];
    buckets[b].push({ x: p[0], y: p[1] });
    if (streak > 0) {
      const k = streak * 0.09 * clamp(p[2] * 4, 0.2, 3);
      buckets[b].push({ x: p[0] - (p[0] - view.cx) * k, y: p[1] - (p[1] - view.cy) * k });
    }
    scales[b] += size[i] * p[2];
  }
  const paint = Skia.Paint();
  paint.setStrokeCap(StrokeCap.Round);
  paint.setBlendMode(BlendMode.Plus);
  for (let k = 0; k < 12; k += 1) {
    const n = buckets[k].length / (streak > 0 ? 2 : 1);
    if (!n) continue;
    paint.setColor(Skia.Color(GALAXY_COLORS[Math.floor(k / 3)]));
    paint.setAlphaf(clamp(fade * ALPHA_LEVELS[k % 3] * (1 - streak * 0.55)));
    paint.setStrokeWidth(clamp((scales[k] / n) * 5.5, 0.7, lerp(4.5, 1.3, streak)));
    canvas.drawPoints(streak > 0 ? PointMode.Lines : PointMode.Points, buckets[k], paint);
  }
  const sun = project(view, cam, g.sun);
  if (sun) {
    const r = 1.6 + Math.pow(g.approach, 5) * 46;
    glow(canvas, sun[0], sun[1], r * 6, ["rgba(255,236,200,0.9)", "rgba(255,190,110,0.35)", "rgba(255,150,60,0)"], [0, 0.2, 1]);
  }
}

function drawSun(canvas, x, y, r, alpha, t) {
  "worklet";
  if (alpha <= 0) return;
  glow(canvas, x, y, r * 11, [`rgba(255,170,80,${fmtAlpha(0.3 * alpha)})`, `rgba(255,120,40,${fmtAlpha(0.1 * alpha)})`, "rgba(255,90,20,0)"], [0, 0.25, 1]);
  const flicker = 1 + Math.sin(t * 7) * 0.03 + Math.sin(t * 13.3) * 0.02;
  glow(canvas, x, y, r * 2.6 * flicker, [`rgba(255,240,200,${fmtAlpha(0.95 * alpha)})`, `rgba(255,190,90,${fmtAlpha(0.45 * alpha)})`, "rgba(255,140,40,0)"], [0, 0.4, 1]);
  const ray = Skia.Paint();
  ray.setBlendMode(BlendMode.Plus);
  for (let k = 0; k < 14; k += 1) {
    const a = t * 0.05 + (k / 14) * Math.PI * 2;
    const len = r * (3.2 + 1.6 * Math.sin(t * 1.3 + k * 2.1));
    const ex = x + Math.cos(a) * len;
    const ey = y + Math.sin(a) * len;
    const w = r * 0.14;
    const path = Skia.PathBuilder.Make();
    path.moveTo(x - Math.sin(a) * w, y + Math.cos(a) * w);
    path.lineTo(ex, ey);
    path.lineTo(x + Math.sin(a) * w, y - Math.cos(a) * w);
    path.close();
    ray.setShader(Skia.Shader.MakeLinearGradient({ x, y }, { x: ex, y: ey }, [Skia.Color(`rgba(255,220,160,${fmtAlpha(0.35 * alpha)})`), Skia.Color("rgba(255,200,120,0)")], null, TileMode.Clamp));
    canvas.drawPath(path.build(), ray);
  }
  const disc = Skia.Paint();
  disc.setAlphaf(alpha);
  disc.setShader(Skia.Shader.MakeRadialGradient({ x, y }, r, ["#fffdf2", "#ffe08a", "#ffaa3c", "#ff7a1a"].map((c) => Skia.Color(c)), [0, 0.55, 0.85, 1], TileMode.Clamp));
  canvas.drawCircle(x, y, r, disc);
}

function drawLensFlare(canvas, view, x, y, alpha) {
  "worklet";
  if (alpha <= 0 || x < -60 || x > view.width + 60 || y < -60 || y > view.height + 60) return;
  const dx = view.cx - x;
  const dy = view.cy - y;
  const ghosts = [[0.35, 18, "120,180,255", 0.1], [0.62, 7, "255,210,150", 0.16], [0.9, 30, "110,231,255", 0.07], [1.3, 12, "170,140,255", 0.12], [1.7, 46, "90,150,255", 0.06]];
  const paint = Skia.Paint();
  paint.setBlendMode(BlendMode.Plus);
  for (let i = 0; i < ghosts.length; i += 1) {
    const [k, s, rgb, a] = ghosts[i];
    paint.setColor(Skia.Color(`rgba(${rgb},${fmtAlpha(a * alpha)})`));
    canvas.drawCircle(x + dx * k, y + dy * k, s, paint);
  }
  const streak = Skia.Paint();
  streak.setBlendMode(BlendMode.Plus);
  streak.setShader(Skia.Shader.MakeLinearGradient({ x: x - 170, y }, { x: x + 170, y }, ["rgba(140,200,255,0)", `rgba(200,230,255,${fmtAlpha(0.5 * alpha)})`, "rgba(140,200,255,0)"].map((c) => Skia.Color(c)), [0, 0.5, 1], TileMode.Clamp));
  canvas.drawRect(Skia.XYWHRect(x - 170, y - 0.8, 340, 1.6), streak);
}

function drawPlanet(canvas, effect, planet, x, y, r, rot, light, alpha) {
  "worklet";
  if (r < 0.6 || alpha <= 0) return;
  const paint = Skia.Paint();
  if (r < 1.8) {
    paint.setColor(Skia.Color(planet.color));
    paint.setAlphaf(alpha);
    canvas.drawCircle(x, y, Math.max(r, 0.8), paint);
    return;
  }
  paint.setShader(effect.makeShader([
    x, y, r, rot, planet.tilt,
    light[0], light[1], light[2],
    planet.kind, alpha,
    planet.atm[0], planet.atm[1], planet.atm[2], planet.atmK,
    planet.kind === 0 ? 0.02 : 0.07,
  ]));
  canvas.drawCircle(x, y, r + 1, paint);
  if (planet.atmK > 0) {
    const rgb = `${Math.round(planet.atm[0] * 255)},${Math.round(planet.atm[1] * 255)},${Math.round(planet.atm[2] * 255)}`;
    const halo = Skia.Paint();
    halo.setBlendMode(BlendMode.Plus);
    halo.setShader(Skia.Shader.MakeTwoPointConicalGradient(
      { x, y }, r * 0.9, { x, y }, r * 1.32,
      [`rgba(${rgb},0)`, `rgba(${rgb},${fmtAlpha(0.38 * alpha)})`, `rgba(${rgb},0)`].map((c) => Skia.Color(c)),
      [0, 0.22, 1], TileMode.Clamp,
    ));
    canvas.drawCircle(x, y, r * 1.32, halo);
  }
}

function drawRing(canvas, view, cam, center, rad, centerDepth, front, alpha) {
  "worklet";
  if (alpha <= 0) return;
  const e1 = [1, 0, 0];
  const e2 = [0, Math.sin(0.46), Math.cos(0.46)];
  const point = (a, rr) => add(center, add([e1[0] * Math.cos(a) * rad * rr, 0, 0], [0, e2[1] * Math.sin(a) * rad * rr, e2[2] * Math.sin(a) * rad * rr]));
  const bands = [[1.25, 1.6, "rgba(196,176,136,0.42)"], [1.66, 2.3, "rgba(226,206,160,0.55)"]];
  const paint = Skia.Paint();
  const segments = 48;
  for (let k = 0; k < segments; k += 1) {
    const a0 = (k / segments) * Math.PI * 2;
    const a1 = ((k + 1) / segments) * Math.PI * 2;
    const mid = point((a0 + a1) / 2, 1.8);
    if ((dot(sub(mid, cam.c), cam.f) < centerDepth) !== front) continue;
    for (let b = 0; b < bands.length; b += 1) {
      const [r0, r1, color] = bands[b];
      const q0 = project(view, cam, point(a0, r0));
      const q1 = project(view, cam, point(a1, r0));
      const q2 = project(view, cam, point(a1, r1));
      const q3 = project(view, cam, point(a0, r1));
      if (!q0 || !q1 || !q2 || !q3) continue;
      const path = Skia.PathBuilder.Make();
      path.moveTo(q0[0], q0[1]);
      path.lineTo(q1[0], q1[1]);
      path.lineTo(q2[0], q2[1]);
      path.lineTo(q3[0], q3[1]);
      path.close();
      paint.setColor(Skia.Color(color));
      paint.setAlphaf(alpha);
      canvas.drawPath(path.build(), paint);
    }
  }
}

const MOON = { kind: 6, tilt: 0.1, atm: [0, 0, 0], atmK: 0, color: "#d6d3d1" };

function drawEarth(canvas, effect, earth, settle, fadeIn, rot, t, scene) {
  "worklet";
  const target = scene.earthTarget;
  let x = earth.pr[0];
  let y = earth.pr[1];
  let r = PLANETS[EARTH_INDEX].rad * earth.pr[2];
  let light = earth.light;
  if (settle > 0 && target.r > 0) {
    x = lerp(x, target.x, settle);
    y = lerp(y, target.y, settle);
    r = lerp(r, target.r, settle);
    light = normalize(mix3(light, REST_LIGHT, settle));
  }
  // Al despegar, el cohete lleva la tarjeta hacia la Tierra: el planeta crece un poco
  // (nos acercamos) y su atmósfera brilla cuando la tarjeta llega a él.
  const dive = scene.dive || 0;
  r *= 1 + 0.22 * dive * dive;
  const alpha = fadeIn * scene.earthAlpha;
  if (alpha <= 0) return;
  // En reposo la Luna orbita en 3D: pasa por detrás y por delante de la Tierra.
  const moonAngle = t * 0.32 * scene.motion + 2.2;
  const moonDepth = Math.sin(moonAngle);
  const moonX = x + Math.cos(moonAngle) * r * 1.75;
  const moonY = y + Math.sin(moonAngle) * r * 0.32 - Math.cos(moonAngle) * r * 0.22;
  const moonR = r * (0.13 + moonDepth * 0.025);
  const moonAlpha = alpha * settle;
  if (moonDepth < 0) drawPlanet(canvas, effect, MOON, moonX, moonY, moonR, moonAngle, REST_LIGHT, moonAlpha);
  drawPlanet(canvas, effect, PLANETS[EARTH_INDEX], x, y, r, rot, light, alpha);
  if (moonDepth >= 0) drawPlanet(canvas, effect, MOON, moonX, moonY, moonR, moonAngle, REST_LIGHT, moonAlpha);
  const impact = scene.impact || 0;
  if (impact > 0) {
    glow(canvas, x, y, r * 2.1, [`rgba(186,230,253,${fmtAlpha(0.5 * impact)})`, `rgba(56,189,248,${fmtAlpha(0.22 * impact)})`, "rgba(56,189,248,0)"], [0.35, 0.55, 1]);
  }
}

function drawSolar(canvas, view, t, data, effect, scene) {
  "worklet";
  const fadeIn = clamp((t - JOURNEY.solarStart) / 0.45);
  const s = solarCamera(Math.min(t, JOURNEY.settleStart));
  const settle = settleProgress(t);
  const fade = fadeIn * (1 - settle);
  // En reposo las estrellas derivan lentamente para que el fondo respire.
  let starCam = s.cam;
  if (t > JOURNEY.settleStart) {
    const yaw = (t - JOURNEY.settleStart) * 0.012 * scene.motion;
    starCam = lookAt(s.cam.c, add(s.cam.c, rotateY(s.cam.f, yaw)));
  }
  drawStars(canvas, view, starCam, data, fadeIn, t, scene.streak);
  const cam = s.cam;
  if (fade > 0) {
    const orbitPaint = Skia.Paint();
    orbitPaint.setStyle(PaintStyle.Stroke);
    orbitPaint.setStrokeWidth(1);
    orbitPaint.setColor(Skia.Color("#93c5fd"));
    orbitPaint.setAlphaf(0.22 * fade * (1 - clamp((s.progress - 0.65) / 0.3)));
    for (let i = 0; i < PLANETS.length; i += 1) {
      const path = Skia.PathBuilder.Make();
      let drawing = false;
      for (let q = 0; q <= 120; q += 1) {
        const a = (q / 120) * Math.PI * 2;
        const p = project(view, cam, [Math.cos(a) * PLANETS[i].orb, 0, Math.sin(a) * PLANETS[i].orb]);
        if (!p) {
          drawing = false;
          continue;
        }
        if (drawing) path.lineTo(p[0], p[1]);
        else {
          path.moveTo(p[0], p[1]);
          drawing = true;
        }
      }
      canvas.drawPath(path.build(), orbitPaint);
    }
    const belt = [];
    const { a, r, y } = data.belt;
    for (let i = 0; i < a.length; i += 1) {
      const ang = a[i] + t * 0.03;
      const p = project(view, cam, [Math.cos(ang) * r[i], y[i], Math.sin(ang) * r[i]]);
      if (p) belt.push({ x: p[0], y: p[1] });
    }
    const beltPaint = Skia.Paint();
    beltPaint.setColor(Skia.Color("#b8a48c"));
    beltPaint.setAlphaf(0.5 * fade * (1 - clamp((s.progress - 0.55) / 0.3)));
    beltPaint.setStrokeWidth(1.3);
    beltPaint.setStrokeCap(StrokeCap.Round);
    if (belt.length) canvas.drawPoints(PointMode.Points, belt, beltPaint);
  }

  const bodies = [{ sun: true, p: [0, 0, 0] }];
  // La Tierra deja de orbitar al llegar: si siguiera, pasaría detrás de la cámara fija y
  // la proyección la descartaría, con lo que desaparecería del login a intervalos.
  const earthTime = Math.min(t, JOURNEY.settleStart);
  for (let i = 0; i < PLANETS.length; i += 1) {
    bodies.push({ planet: PLANETS[i], p: planetPosition(PLANETS[i], i === EARTH_INDEX ? earthTime : t) });
  }
  bodies.push({ moon: true, p: add(s.earth, [Math.cos(t * 0.45 + 2.4) * 17, 2.5, Math.sin(t * 0.45 + 2.4) * 17]) });
  for (let i = 0; i < bodies.length; i += 1) bodies[i].pr = project(view, cam, bodies[i].p);
  bodies.sort((m, n) => (n.pr ? n.pr[3] : 0) - (m.pr ? m.pr[3] : 0));
  let sun = null;
  let earth = null;
  const rot = t * 0.22 * scene.motion + 1.2;
  for (let i = 0; i < bodies.length; i += 1) {
    const body = bodies[i];
    const pr = body.pr;
    if (!pr) continue;
    if (body.sun) {
      sun = pr;
      drawSun(canvas, pr[0], pr[1], 22 * pr[2], fade, t);
      continue;
    }
    const light = toViewSpace(cam, normalize(sub([0, 0, 0], body.p)));
    if (body.moon) {
      drawPlanet(canvas, effect, MOON, pr[0], pr[1], 1.8 * pr[2], t * 0.1, light, fade);
      continue;
    }
    if (body.planet.kind === 0) {
      earth = { pr, light };
      continue;
    }
    if (body.planet.ring) drawRing(canvas, view, cam, body.p, body.planet.rad, pr[3], false, fade);
    drawPlanet(canvas, effect, body.planet, pr[0], pr[1], body.planet.rad * pr[2], t * 0.3 * body.planet.spd, light, fade);
    if (body.planet.ring) drawRing(canvas, view, cam, body.p, body.planet.rad, pr[3], true, fade);
  }
  if (earth) drawEarth(canvas, effect, earth, settle, fadeIn, rot, t, scene);
  if (sun) drawLensFlare(canvas, view, sun[0], sun[1], fade * 0.9);
}

function drawGlassBackdrop(canvas, rect, alpha) {
  "worklet";
  if (!rect || rect.width <= 0 || alpha <= 0) return;
  const rrect = Skia.RRectXY(Skia.XYWHRect(rect.x, rect.y, rect.width, rect.height), rect.radius, rect.radius);
  canvas.save();
  canvas.clipRRect(rrect, ClipOp.Intersect, true);
  const layer = Skia.Paint();
  layer.setAlphaf(alpha);
  canvas.saveLayer(layer, null, Skia.ImageFilter.MakeBlur(22, 22, TileMode.Clamp, null));
  canvas.restore();
  canvas.restore();
}

// Segundos del fundido inicial de la escena sobre el cielo liso del splash.
export const INTRO_FADE_S = 0.9;

// scene: { time, earthTarget, card, glass, dive, impact, away, earthAlpha, motion, streak }

export function drawSpace(canvas, view, data, effect, scene) {
  "worklet";
  const t = scene.time;
  // Al alejarnos de la Tierra (tras el despegue) el cielo propio se retira y deja ver el
  // fondo global, mientras el planeta y las estrellas se encogen alrededor de la Tierra.
  const away = scene.away || 0;
  const sky = 1 - away;
  const bg = Skia.Paint();
  bg.setColor(Skia.Color("#02050d"));
  bg.setAlphaf(sky);
  canvas.drawRect(Skia.XYWHRect(0, 0, view.width, view.height), bg);
  // Al abrir la app el splash tiene este mismo color de cielo: la escena aparece desde él
  // con un fundido en lugar de saltar de golpe.
  const rise = clamp(t / INTRO_FADE_S);
  const dawn = rise * rise * (3 - 2 * rise);
  const fading = dawn < 1;
  if (fading) {
    const layer = Skia.Paint();
    layer.setAlphaf(dawn);
    canvas.saveLayer(layer);
  }
  glow(canvas, view.width * 0.15, view.height * 0.19, view.width * 1.08, [`rgba(30,58,138,${fmtAlpha(0.28 * sky)})`, "rgba(30,58,138,0)"], [0, 1], false);
  glow(canvas, view.width * 0.92, view.height * 0.83, view.width * 0.97, [`rgba(76,29,149,${fmtAlpha(0.2 * sky)})`, "rgba(76,29,149,0)"], [0, 1], false);
  if (away > 0) {
    const ex = scene.earthTarget.x;
    const ey = scene.earthTarget.y;
    const k = 1 - away * 0.78;
    canvas.save();
    canvas.translate(ex, ey);
    canvas.scale(k, k);
    canvas.translate(-ex, -ey);
  }
  if (t < JOURNEY.galaxyEnd) drawGalaxy(canvas, view, t, data);
  if (t > JOURNEY.solarStart) drawSolar(canvas, view, t, data, effect, scene);
  const settle = settleProgress(t);
  if (settle > 0) {
    // Luz cálida fuera de cuadro que justifica la iluminación de la Tierra.
    glow(canvas, -view.width * 0.1, view.height * 0.02, view.width * 0.9, [`rgba(255,190,120,${fmtAlpha(0.16 * settle)})`, "rgba(255,160,90,0)"], [0, 1]);
  }
  const flash = flashAmount(t);
  if (flash > 0) {
    glow(canvas, view.cx, view.cy, Math.max(view.width, view.height) * 0.62, [`rgba(255,240,215,${fmtAlpha(0.75 * flash)})`, `rgba(255,200,140,${fmtAlpha(0.38 * flash)})`, "rgba(255,170,90,0)"], [0, 0.35, 1]);
  }
  if (away > 0) canvas.restore();
  drawGlassBackdrop(canvas, scene.card, scene.glass);
  const vignette = Skia.Paint();
  vignette.setAlphaf(sky);
  vignette.setShader(Skia.Shader.MakeRadialGradient(
    { x: view.cx, y: view.cy },
    Math.max(view.width, view.height) * 0.66,
    [Skia.Color("rgba(0,0,0,0)"), Skia.Color("rgba(0,0,0,0.5)")],
    [0.45, 1],
    TileMode.Clamp,
  ));
  canvas.drawRect(Skia.XYWHRect(0, 0, view.width, view.height), vignette);
  if (fading) canvas.restore();
}
