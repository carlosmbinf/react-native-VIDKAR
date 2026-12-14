import { Canvas, Picture, PointMode, Skia, StrokeCap, createPicture } from "@shopify/react-native-skia";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, useWindowDimensions } from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import useSystemReducedMotion from "../../hooks/useSystemReducedMotion";
import { registerCosmicLogoutHost } from "../../services/session/cosmicLogout";
import { createStarLayers, createWarpStars, flattenStarLayers, getCosmosPalette, groupStarRuns, groupWarpStars } from "./cosmosModel";

const SPACE = "#02050d";
// Curva suave y simétrica: el velo empieza a cubrir el menú desde el primer cuadro; la
// aceleración del salto ya la pone el dibujo (velocidad = p²).
const EASE_IN_OUT = Easing.bezier(0.45, 0, 0.55, 1);
// Tiempo para que el login quede montado debajo antes de revelarlo.
const SETTLE_MS = 380;

const WARP_STAR = "#dbeafe";

// progress: 0 → 1 las mismas estrellas del fondo global se estiran en un salto mientras
// la app se funde en el espacio; 1 → 2 el velo se retira sobre la galaxia del login.
export default function CosmicLogoutHost({ isDarkMode = true }) {
  const { width, height } = useWindowDimensions();
  const palette = getCosmosPalette(isDarkMode);
  const stars = useMemo(
    () => flattenStarLayers(createStarLayers({ width, height }), palette.starAlpha),
    [height, palette.starAlpha, width],
  );
  // Tramos con el mismo grosor y brillo: cada uno se dibuja con una sola llamada.
  const runs = useMemo(() => groupStarRuns(stars), [stars]);
  const skyColor = palette.sky[0];
  const starColor = palette.star;
  const reducedMotion = useSystemReducedMotion();
  const [active, setActive] = useState(false);
  const progress = useSharedValue(0);
  const warp = useMemo(() => groupWarpStars(createWarpStars()), []);

  const animateTo = useCallback(
    (target, duration, easing) =>
      new Promise((resolve) => {
        progress.set(
          withTiming(target, { duration, easing, reduceMotion: ReduceMotion.Never }, () => {
            "worklet";
            scheduleOnRN(resolve);
          }),
        );
      }),
    [progress],
  );

  useEffect(
    () =>
      registerCosmicLogoutHost(async (logout) => {
        progress.set(0);
        setActive(true);
        try {
          await animateTo(1, reducedMotion ? 180 : 1000, EASE_IN_OUT);
          await logout();
          await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
          await animateTo(2, reducedMotion ? 180 : 900, EASE_IN_OUT);
        } finally {
          setActive(false);
          progress.set(0);
        }
      }),
    [animateTo, progress, reducedMotion],
  );

  // Al entrar no se funde el velo entero: sus estrellas coinciden con las del fondo y solo
  // el cielo se va cubriendo; al salir sí se desvanece sobre el viaje del login.
  const veilStyle = useAnimatedStyle(() => {
    const p = progress.get();
    return { opacity: p <= 1 ? 1 : 2 - p };
  });
  const farewellStyle = useAnimatedStyle(() => {
    const p = progress.get();
    const fadeIn = Math.min(1, Math.max(0, (p - 0.45) / 0.4));
    return {
      opacity: p <= 1 ? fadeIn : Math.max(0, 1 - (p - 1) * 2.5),
      transform: [{ translateY: (1 - fadeIn) * 8 }],
    };
  });

  const motion = reducedMotion ? 0 : 1;
  const picture = useDerivedValue(() => {
    const p = Math.min(progress.get(), 1);
    const leave = Math.max(0, progress.get() - 1);
    const speed = p * p * motion;
    // Cielo: primero el color del fondo actual tapa el menú, luego se oscurece al espacio.
    const cover = Math.min(1, p * 1.7);
    const k = Math.min(1, Math.max(0, (p - 0.2) / 0.8));
    const night = k * k * (3 - 2 * k);
    return createPicture(
      (canvas) => {
        const rect = Skia.XYWHRect(0, 0, width, height);
        const fill = Skia.Paint();
        fill.setColor(Skia.Color(skyColor));
        fill.setAlphaf(cover);
        canvas.drawRect(rect, fill);
        fill.setColor(Skia.Color(SPACE));
        fill.setAlphaf(cover * night);
        canvas.drawRect(rect, fill);

        const paint = Skia.Paint();
        paint.setStrokeCap(StrokeCap.Round);
        const cx = width / 2;
        const cy = height * 0.42;
        const reach = Math.hypot(width, height) * 0.62;
        const push = 1 + speed * 1.4 + leave * 1.2;
        // Dos pasadas: el color de estrella del tema se cruza con el blanco del espacio.
        for (let pass = 0; pass < 2; pass += 1) {
          const tint = pass === 0 ? 1 - night : night;
          if (tint <= 0.01) continue;
          paint.setColor(Skia.Color(pass === 0 ? starColor : WARP_STAR));
          for (let g = 0; g < runs.length; g += 1) {
            const run = runs[g];
            const segments = [];
            for (let i = run.start; i < run.end; i += 1) {
              const dx = stars.xs[i] - cx;
              const dy = stars.ys[i] - cy;
              const dist = Math.hypot(dx, dy) || 1;
              const ux = dx / dist;
              const uy = dy / dist;
              const head = dist * push;
              const tail = Math.min(head - 0.01, Math.max(0, head - speed * (24 + dist * 0.55)));
              segments.push({ x: cx + ux * tail, y: cy + uy * tail }, { x: cx + ux * head, y: cy + uy * head });
            }
            paint.setAlphaf(run.alpha * tint * (1 - leave));
            paint.setStrokeWidth(run.width);
            canvas.drawPoints(PointMode.Lines, segments, paint);
          }
        }
        // Estrellas extra del salto que aparecen con la velocidad, agrupadas por profundidad.
        paint.setColor(Skia.Color(WARP_STAR));
        for (let g = 0; g < warp.length; g += 1) {
          const group = warp[g];
          const segments = [];
          for (let i = 0; i < group.angles.length; i += 1) {
            const depth = group.radii[i];
            const r = depth * reach * (1 + speed * 1.8 + leave * 1.2);
            const length = 1.5 + speed * reach * 0.32 * depth;
            const dx = Math.cos(group.angles[i]);
            const dy = Math.sin(group.angles[i]);
            segments.push({ x: cx + dx * r, y: cy + dy * r }, { x: cx + dx * (r + length), y: cy + dy * (r + length) });
          }
          paint.setAlphaf(Math.min(1, 0.22 + group.depth * 0.85) * p * (1 - leave));
          paint.setStrokeWidth(0.8 + group.depth * 1.7);
          canvas.drawPoints(PointMode.Lines, segments, paint);
        }
      },
      { x: 0, y: 0, width, height },
    );
  });

  if (!active) return null;

  return (
    <Animated.View
      accessibilityLabel="Cerrando sesión"
      accessibilityLiveRegion="polite"
      pointerEvents="auto"
      style={[StyleSheet.absoluteFill, veilStyle]}
    >
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        <Picture picture={picture} />
      </Canvas>
      <Animated.View pointerEvents="none" style={[styles.farewell, farewellStyle]}>
        <Text style={styles.farewellTitle}>Hasta pronto</Text>
        <Text style={styles.farewellSubtitle}>Volviendo al espacio</Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  farewell: {
    alignItems: "center",
    bottom: "18%",
    left: 0,
    position: "absolute",
    right: 0,
  },
  farewellTitle: {
    color: "#ffffff",
    fontSize: 22,
    fontWeight: "800",
    letterSpacing: 0.4,
  },
  farewellSubtitle: {
    color: "rgba(191, 219, 254, 0.8)",
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 2.4,
    marginTop: 6,
    textTransform: "uppercase",
  },
});
