import { createRandom } from "../loguin/space/spaceJourneyModel";

// Paletas del fondo cósmico global. En claro las "estrellas" son puntos índigo suaves
// sobre un cielo de amanecer; en oscuro, el mismo cielo nocturno del viaje del login.
export const COSMOS_PALETTES = {
  dark: {
    sky: ["#02050d", "#071331", "#120a26"],
    star: "#e2e8f0",
    starAlpha: 0.9,
    glow: "rgba(147, 197, 253, 0.55)",
    nebulaPrimary: ["rgba(37, 99, 235, 0.20)", "rgba(37, 99, 235, 0)"],
    nebulaSecondary: ["rgba(147, 51, 234, 0.16)", "rgba(147, 51, 234, 0)"],
    // Fondo de tema translúcido: las pantallas que lo usan dejan ver las estrellas.
    themeBackground: "rgba(2, 6, 18, 0.38)",
  },
  light: {
    sky: ["#f8fafc", "#e9efff", "#f1ebff"],
    star: "#4f46e5",
    starAlpha: 0.55,
    glow: "rgba(99, 102, 241, 0.34)",
    nebulaPrimary: ["rgba(99, 102, 241, 0.26)", "rgba(99, 102, 241, 0)"],
    nebulaSecondary: ["rgba(14, 165, 233, 0.22)", "rgba(14, 165, 233, 0)"],
    themeBackground: "rgba(248, 250, 252, 0.45)",
  },
};

export function getCosmosPalette(isDarkMode) {
  return isDarkMode ? COSMOS_PALETTES.dark : COSMOS_PALETTES.light;
}

// Estrellas deterministas en tres capas: lejanas (finas), cercanas (titilan) y unas
// pocas brillantes con halo. La densidad escala con el área para tablets.
export function createStarLayers({ width, height, seed = 20261214 }) {
  const random = createRandom(seed);
  const area = Math.max(1, width * height);
  const farCount = Math.round(Math.min(260, Math.max(90, area / 1500)));
  const nearCount = Math.round(farCount * 0.45);
  const brightCount = Math.max(4, Math.round(farCount / 28));
  const point = () => ({ x: random.next() * width, y: random.next() * height });
  const far = Array.from({ length: farCount }, point);
  const near = Array.from({ length: nearCount }, point);
  const bright = Array.from({ length: brightCount }, () => ({ ...point(), r: 1.1 + random.next() * 1.1 }));
  return { far, near, bright };
}

// Estrellas del salto al cerrar sesión, en arreglos planos para el hilo de UI.
export function createWarpStars(count = 220, seed = 7) {
  const random = createRandom(seed);
  const angles = [];
  const radii = [];
  for (let i = 0; i < count; i += 1) {
    angles.push(random.next() * Math.PI * 2);
    radii.push(0.04 + Math.pow(random.next(), 0.7) * 0.96);
  }
  return { angles, radii };
}

// Estrellas del fondo global en arreglos planos para el hilo de UI, con el mismo grosor y
// brillo medio con que las dibuja CosmosBackdrop: el velo de cierre de sesión parte de ellas
// sin que se note el cambio de capa.
export function flattenStarLayers(layers, starAlpha) {
  const xs = [];
  const ys = [];
  const widths = [];
  const alphas = [];
  const push = (star, width, alpha) => {
    xs.push(star.x);
    ys.push(star.y);
    widths.push(width);
    alphas.push(alpha);
  };
  for (const star of layers.far) push(star, 1.1, starAlpha * 0.7 * 0.78);
  for (const star of layers.near) push(star, 2, starAlpha * 0.72);
  for (const star of layers.bright) push(star, star.r * 2, starAlpha);
  return { xs, ys, widths, alphas };
}

// Tramos consecutivos de estrellas con el mismo grosor y brillo (lejanas, cercanas y cada
// brillante), para dibujar cada tramo en una sola llamada.
export function groupStarRuns({ widths, alphas }) {
  const runs = [];
  for (let i = 0; i < widths.length; i += 1) {
    const last = runs[runs.length - 1];
    if (last && last.width === widths[i] && last.alpha === alphas[i]) last.end = i + 1;
    else runs.push({ start: i, end: i + 1, width: widths[i], alpha: alphas[i] });
  }
  return runs;
}

// Estrellas del salto agrupadas en franjas de profundidad (grosor y brillo por franja).
export function groupWarpStars({ angles, radii }, bands = 4) {
  const groups = Array.from({ length: bands }, (_, band) => ({ depth: (band + 0.5) / bands, angles: [], radii: [] }));
  for (let i = 0; i < angles.length; i += 1) {
    const band = Math.min(bands - 1, Math.floor(radii[i] * bands));
    groups[band].angles.push(angles[i]);
    groups[band].radii.push(radii[i]);
  }
  return groups.filter((group) => group.angles.length > 0);
}
