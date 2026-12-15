import {
  Canvas,
  Circle,
  Group,
  LinearGradient,
  Points,
  RadialGradient,
  Rect,
  vec,
} from "@shopify/react-native-skia";
import React, { useEffect, useMemo } from "react";
import { StyleSheet, useWindowDimensions } from "react-native";
import {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useDerivedValue,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import useSystemReducedMotion from "../../hooks/useSystemReducedMotion";
import { cosmosArrival, cosmosArrivalFocus } from "./cosmosArrival";
import { createStarLayers, getCosmosPalette } from "./cosmosModel";

const TWINKLE = { duration: 4200, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.Never };

// Fondo cósmico del menú principal y el login: cielo, dos nebulosas y estrellas que
// titilan despacio. Es decorativo: no recibe toques ni aparece para lectores de pantalla.
// Sin foco (otra pantalla encima) deja de titilar y no vuelve a dibujarse.
export default function CosmosBackdrop({ isDarkMode, active = true }) {
  const { width, height } = useWindowDimensions();
  const reducedMotion = useSystemReducedMotion();
  const palette = getCosmosPalette(isDarkMode);
  const layers = useMemo(() => createStarLayers({ width, height }), [width, height]);
  const twinkle = useSharedValue(0.5);

  useEffect(() => {
    cancelAnimation(twinkle);
    if (!active) return undefined;
    if (reducedMotion) {
      twinkle.set(0.5);
      return undefined;
    }
    twinkle.set(0);
    twinkle.set(withRepeat(withTiming(1, TWINKLE), -1, true));
    return () => cancelAnimation(twinkle);
  }, [active, reducedMotion, twinkle]);

  // Tras el despegue del login la cámara se aleja de la Tierra: las estrellas empiezan
  // "cerca" (ampliadas alrededor del planeta) y se asientan en su sitio.
  // El centro va dentro de la transformación (no como `origin` derivado: un origen
  // animado congelaba el dibujo durante la llegada).
  const arrivalTransform = useDerivedValue(() => {
    const focus = cosmosArrivalFocus.get();
    const ox = width * focus.x;
    const oy = height * focus.y;
    return [
      { translateX: ox },
      { translateY: oy },
      { scale: 1.6 - cosmosArrival.get() * 0.6 },
      { translateX: -ox },
      { translateY: -oy },
    ];
  });
  const arrivalAlpha = useDerivedValue(() => Math.min(1, cosmosArrival.get() * 1.8));
  const nebulaAlpha = useDerivedValue(() => 0.35 + cosmosArrival.get() * 0.65);
  const nearOpacity = useDerivedValue(() => (0.45 + twinkle.get() * 0.55) * arrivalAlpha.get());
  const farOpacity = useDerivedValue(() => (1 - twinkle.get() * 0.45) * arrivalAlpha.get());

  return (
    <Canvas
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      <Rect x={0} y={0} width={width} height={height}>
        <LinearGradient start={vec(0, 0)} end={vec(width * 0.35, height)} colors={palette.sky} />
      </Rect>
      <Group opacity={nebulaAlpha}>
      <Circle cx={width * 0.88} cy={height * 0.1} r={width * 0.75}>
        <RadialGradient c={vec(width * 0.88, height * 0.1)} r={width * 0.75} colors={palette.nebulaPrimary} />
      </Circle>
      <Circle cx={width * 0.08} cy={height * 0.82} r={width * 0.85}>
        <RadialGradient c={vec(width * 0.08, height * 0.82)} r={width * 0.85} colors={palette.nebulaSecondary} />
      </Circle>
      </Group>
      <Group transform={arrivalTransform}>
      <Group opacity={farOpacity}>
        <Points points={layers.far} mode="points" color={palette.star} opacity={palette.starAlpha * 0.7} strokeWidth={1.1} strokeCap="round" />
      </Group>
      <Group opacity={nearOpacity}>
        <Points points={layers.near} mode="points" color={palette.star} opacity={palette.starAlpha} strokeWidth={2} strokeCap="round" />
        {layers.bright.map((star, index) => (
          <Group key={index}>
            <Circle cx={star.x} cy={star.y} r={star.r * 4}>
              <RadialGradient c={vec(star.x, star.y)} r={star.r * 4} colors={[palette.glow, "rgba(0,0,0,0)"]} />
            </Circle>
            <Circle cx={star.x} cy={star.y} r={star.r} color={palette.star} opacity={palette.starAlpha} />
          </Group>
        ))}
      </Group>
      </Group>
    </Canvas>
  );
}
