import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { BlurMask, Canvas, Group, RoundedRect, SweepGradient, vec } from "@shopify/react-native-skia";
import {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from "react-native-reanimated";

const PAD = 14;
const RADIUS = 28;
const TRACE_MS = 1500;
const TRACE_COLORS = [
  "rgba(110,231,255,0)",
  "rgba(110,231,255,0)",
  "rgba(125,211,252,0.95)",
  "#ffffff",
  "rgba(96,165,250,0.85)",
  "rgba(110,231,255,0)",
];
const TRACE_POSITIONS = [0, 0.6, 0.82, 0.9, 0.95, 1];

/**
 * Borde de luz de la tarjeta: al revelarse, un destello recorre el contorno
 * completo una vez y queda un halo tenue. No hay bucle permanente.
 */
export default function LoginCardAura({ revealed = false, reducedMotion = false, launching = false }) {
  const [size, setSize] = useState(null);
  const angle = useSharedValue(0);
  const trace = useSharedValue(0);
  const halo = useSharedValue(0);

  useEffect(() => {
    cancelAnimation(angle);
    cancelAnimation(trace);
    cancelAnimation(halo);
    if (!revealed || launching) {
      halo.set(withTiming(0, { duration: 220, reduceMotion: ReduceMotion.Never }));
      trace.set(0);
      return undefined;
    }
    if (reducedMotion) {
      halo.set(withTiming(1, { duration: 200, reduceMotion: ReduceMotion.Never }));
      return undefined;
    }
    angle.set(0);
    angle.set(withDelay(260, withTiming(Math.PI * 2, {
      duration: TRACE_MS,
      easing: Easing.inOut(Easing.cubic),
      reduceMotion: ReduceMotion.Never,
    })));
    trace.set(withSequence(
      withDelay(260, withTiming(1, { duration: 260, reduceMotion: ReduceMotion.Never })),
      withDelay(TRACE_MS - 600, withTiming(0, { duration: 520, reduceMotion: ReduceMotion.Never })),
    ));
    halo.set(withDelay(260 + TRACE_MS - 420, withTiming(1, {
      duration: 900,
      easing: Easing.out(Easing.cubic),
      reduceMotion: ReduceMotion.Never,
    })));
    return () => {
      cancelAnimation(angle);
      cancelAnimation(trace);
      cancelAnimation(halo);
    };
  }, [angle, halo, launching, reducedMotion, revealed, trace]);

  const width = size ? size.width : 0;
  const height = size ? size.height : 0;
  const center = vec(PAD + width / 2, PAD + height / 2);
  const transform = useDerivedValue(() => [{ rotate: angle.get() }]);
  const traceOpacity = useDerivedValue(() => trace.get());
  const glowOpacity = useDerivedValue(() => trace.get() * 0.8);
  const haloOpacity = useDerivedValue(() => halo.get() * 0.55);

  return (
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
      onLayout={(event) => setSize(event.nativeEvent.layout)}
    >
      {size ? (
        <Canvas pointerEvents="none" style={[styles.canvas, { width: width + PAD * 2, height: height + PAD * 2 }]}>
          <RoundedRect x={PAD} y={PAD} width={width} height={height} r={RADIUS} style="stroke" strokeWidth={5} color="#3B82F6" opacity={haloOpacity}>
            <BlurMask blur={9} style="normal" />
          </RoundedRect>
          <Group opacity={glowOpacity}>
            <RoundedRect x={PAD} y={PAD} width={width} height={height} r={RADIUS} style="stroke" strokeWidth={7}>
              <SweepGradient c={center} origin={center} transform={transform} colors={TRACE_COLORS} positions={TRACE_POSITIONS} />
              <BlurMask blur={7} style="normal" />
            </RoundedRect>
          </Group>
          <Group opacity={traceOpacity}>
            <RoundedRect x={PAD} y={PAD} width={width} height={height} r={RADIUS} style="stroke" strokeWidth={1.6}>
              <SweepGradient c={center} origin={center} transform={transform} colors={TRACE_COLORS} positions={TRACE_POSITIONS} />
            </RoundedRect>
          </Group>
        </Canvas>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  canvas: {
    position: "absolute",
    left: -PAD,
    top: -PAD,
  },
});
