// Modelo del viaje espacial del login: datos deterministas, cámaras y línea de
// tiempo. Las funciones marcadas como worklet corren en el hilo de UI dentro del
// dibujo de Skia; también son puras para poder probarlas en Node.

export const JOURNEY = {
  // Segundos desde que empieza el viaje.
  galaxyEnd: 3.45,
  solarStart: 2.95,
  flashAt: 3.12,
  settleStart: 6.0,
  settleDuration: 0.9,
  reveal: 6.3,
  end: 6.9,
};

export const CAPTIONS = [
  { id: "galaxy", from: 0.4, to: 2.6, title: "Vía Láctea", subtitle: "100.000 años luz" },
  { id: "solar", from: 3.4, to: 5.4, title: "Sistema solar", subtitle: "Sol, Mercurio, Venus, Tierra, Marte, Júpiter y Saturno" },
  { id: "earth", from: 5.6, to: 6.6, title: "Tierra", subtitle: "Bienvenido a VIDKAR" },
];

// kind coincide con PLANET_KIND del sombreador.
export const PLANETS = [
  { id: "mercury", kind: 1, orb: 58, rad: 3.4, spd: 1.6, a0: 2.2, tilt: 0.05, atm: [0, 0, 0], atmK: 0, color: "#a8a29e" },
  { id: "venus", kind: 2, orb: 88, rad: 6.2, spd: 1.2, a0: 1.05, tilt: 0.05, atm: [1, 0.84, 0.59], atmK: 0.5, color: "#f5deb3" },
  { id: "earth", kind: 0, orb: 124, rad: 6.6, spd: 1, a0: 0.55, tilt: 0.41, atm: [0.38, 0.67, 1], atmK: 0.8, color: "#60a5fa" },
  { id: "mars", kind: 3, orb: 162, rad: 4.6, spd: 0.8, a0: 4.4, tilt: 0.44, atm: [1, 0.59, 0.43], atmK: 0.4, color: "#f97316" },
  { id: "jupiter", kind: 4, orb: 250, rad: 19, spd: 0.4, a0: 1.25, tilt: 0.05, atm: [0, 0, 0], atmK: 0, color: "#e7c9a0" },
  { id: "saturn", kind: 5, orb: 345, rad: 16, spd: 0.3, a0: 0.15, tilt: 0.47, atm: [0, 0, 0], atmK: 0, color: "#f1dfb0", ring: true },
];
export const EARTH_INDEX = 2;

export const GALAXY_COLORS = ["#ffe0b6", "#b0ccff", "#ff8cba", "#ffffff"];
export const STAR_COLORS = ["#ffffff", "#cfe0ff", "#ffd9b0"];

export function clamp(x, a = 0, b = 1) {
  "worklet";
  return x < a ? a : x > b ? b : x;
}

export function lerp(a, b, k) {
  "worklet";
  return a + (b - a) * k;
}

export function easeInOutCubic(x) {
  "worklet";
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function add(a, b) {
  "worklet";
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function sub(a, b) {
  "worklet";
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function dot(a, b) {
  "worklet";
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a, b) {
  "worklet";
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function normalize(a) {
  "worklet";
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

export function mix3(a, b, k) {
  "worklet";
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
}

export function bezier3(a, b, c, k) {
  "worklet";
  const u = 1 - k;
  return [
    u * u * a[0] + 2 * u * k * b[0] + k * k * c[0],
    u * u * a[1] + 2 * u * k * b[1] + k * k * c[1],
    u * u * a[2] + 2 * u * k * b[2] + k * k * c[2],
  ];
}

export function rotateY(p, a) {
  "worklet";
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [p[0] * c - p[2] * s, p[1], p[0] * s + p[2] * c];
}

// Vista: centro de pantalla y distancia focal, escalada al ancho real.
export function createView(width, height) {
  "worklet";
  return { cx: width / 2, cy: height / 2, f: 520 * (width / 390), width, height };
}

export function lookAt(position, target) {
  "worklet";
  const f = normalize(sub(target, position));
  const r = normalize(cross(f, [0, 1, 0]));
  return { c: position, f, r, u: cross(r, f) };
}

// Devuelve [x, y, escala, profundidad] o null detrás de la cámara.
export function project(view, cam, p) {
  "worklet";
  const d = sub(p, cam.c);
  const z = dot(d, cam.f);
  if (z < 0.5) return null;
  const s = view.f / z;
  return [view.cx + dot(d, cam.r) * s, view.cy - dot(d, cam.u) * s, s, z];
}

export function toViewSpace(cam, v) {
  "worklet";
  return [dot(v, cam.r), dot(v, cam.u), -dot(v, cam.f)];
}

export function planetPosition(planet, t) {
  "worklet";
  const a = planet.a0 + planet.spd * t * 0.05;
  return [Math.cos(a) * planet.orb, 0, Math.sin(a) * planet.orb];
}

export const REST_LIGHT = normalize([-0.62, 0.42, 0.66]);

export const SUN_IN_GALAXY = (() => {
  const a = 520 * 0.0058;
  return [Math.cos(a) * 520, 0, Math.sin(a) * 520];
})();

// Cámara del tramo galáctico: vista completa, descenso y zambullida hacia el Sol.
export function galaxyCamera(t) {
  "worklet";
  const k = clamp(t / 3.1);
  const e = k < 0.55 ? easeInOutCubic(k / 0.55) * 0.5 : 0.5 + Math.pow((k - 0.55) / 0.45, 2.3) * 0.5;
  const spin = t * 0.07;
  const sun = rotateY(SUN_IN_GALAXY, spin);
  const position = bezier3(
    rotateY([0, 1900, 2300], spin * 0.3),
    add(sun, [-320, 520, 640]),
    add(sun, [0, 3, 9]),
    e,
  );
  const target = mix3([0, 0, 0], sun, easeInOutCubic(clamp(k * 1.3)));
  return { cam: lookAt(position, target), spin, sun, approach: e, progress: k };
}

// Cámara del sistema solar: vista general y acercamiento a la Tierra.
export function solarCamera(t) {
  "worklet";
  const k = clamp((t - 3.0) / 3.0);
  const e = easeInOutCubic(k);
  const earth = planetPosition(PLANETS[EARTH_INDEX], t);
  const position = bezier3([30, 170, 640], [430, 150, 330], add(earth, [-30, 11, 47]), e);
  const target = mix3([0, 0, 0], earth, easeInOutCubic(clamp((k - 0.12) / 0.88)));
  return { cam: lookAt(position, target), earth, progress: k };
}

export function settleProgress(t) {
  "worklet";
  return easeInOutCubic(clamp((t - JOURNEY.settleStart) / JOURNEY.settleDuration));
}

export function flashAmount(t) {
  "worklet";
  return clamp(1 - Math.abs(t - JOURNEY.flashAt) / 0.32);
}

export function captionAt(t) {
  "worklet";
  for (let i = 0; i < CAPTIONS.length; i += 1) {
    if (t > CAPTIONS[i].from && t < CAPTIONS[i].to) return CAPTIONS[i].id;
  }
  return "";
}

// Generador congruencial: mismas estrellas en cada arranque.
export function createRandom(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const gauss = () => Math.sqrt(-2 * Math.log(next() || 1e-6)) * Math.cos(Math.PI * 2 * next());
  return { next, gauss };
}

// Datos planos (arreglos de números) para que se copien una sola vez al hilo de UI.
export function createSpaceData({ seed = 20261214, galaxyCount = 6000, starCount = 900, beltCount = 420 } = {}) {
  const { next, gauss } = createRandom(seed);
  const bulge = Math.round(galaxyCount * 0.22);
  const galaxy = { x: [], y: [], z: [], bucket: [], size: [] };
  for (let i = 0; i < galaxyCount; i += 1) {
    let x;
    let y;
    let z;
    let color;
    let alpha;
    if (i < bulge) {
      const r = Math.abs(gauss()) * 120;
      const th = next() * Math.PI * 2;
      const ph = Math.acos(2 * next() - 1);
      x = r * Math.sin(ph) * Math.cos(th);
      y = r * Math.cos(ph) * 0.5;
      z = r * Math.sin(ph) * Math.sin(th);
      color = 0;
      alpha = next() < 0.5 ? 2 : 1;
    } else {
      const arm = i % 3 === 0 ? 2 : i % 2;
      const rr = 70 + Math.pow(next(), 0.85) * 950;
      const spread = arm === 2 ? 0.9 : 0.2 * (1.15 - rr / 1100);
      const ang = (arm === 1 ? Math.PI : 0) + rr * 0.0058 + gauss() * spread;
      const rj = rr + gauss() * 28;
      x = Math.cos(ang) * rj;
      z = Math.sin(ang) * rj;
      y = gauss() * (14 * (1 - rr / 1300) + 3);
      const q = next();
      color = q < 0.05 ? 2 : rr < 320 && q < 0.5 ? 0 : q > 0.93 ? 3 : 1;
      alpha = arm === 2 ? 0 : next() < 0.5 ? 1 : 2;
    }
    galaxy.x.push(x);
    galaxy.y.push(y);
    galaxy.z.push(z);
    // Cubeta = color * 3 + nivel de brillo; Skia dibuja una tanda de puntos por cubeta.
    galaxy.bucket.push(color * 3 + alpha);
    galaxy.size.push(0.55 + next() * 1.25);
  }
  const stars = { x: [], y: [], z: [], bucket: [], size: [] };
  for (let i = 0; i < starCount; i += 1) {
    const d = normalize([gauss(), gauss(), gauss()]);
    stars.x.push(d[0]);
    stars.y.push(d[1]);
    stars.z.push(d[2]);
    const q = next();
    stars.bucket.push((q < 0.15 ? 2 : q < 0.4 ? 1 : 0) * 3 + Math.floor(next() * 3));
    stars.size.push(0.45 + Math.pow(next(), 3) * 1.6);
  }
  const belt = { a: [], r: [], y: [] };
  for (let i = 0; i < beltCount; i += 1) {
    belt.a.push(next() * Math.PI * 2);
    belt.r.push(192 + next() * 26 + gauss() * 4);
    belt.y.push(gauss() * 2.5);
  }
  return { galaxy, stars, belt };
}
