import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

const EASE_OUT = Easing.bezier(0.16, 1, 0.3, 1);
const ARRIVAL_DELAY_MS = 120;
const ARRIVAL_MS = 620;
// Duración completa de la llegada: quien la active debe mantenerla al menos este tiempo.
export const LOGIN_ARRIVAL_TOTAL_MS = ARRIVAL_DELAY_MS + ARRIVAL_MS;
export const LOGIN_ARRIVAL_REDUCED_MS = 160;

export default function LoginArrivalScene({
  children,
  enabled = false,
  reducedMotion = false,
}) {
  const progress = useSharedValue(enabled ? 0 : 1);

  // Una vez empezada, la llegada termina aunque `enabled` se apague antes: nunca salta
  // al final a mitad de la transición.
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    cancelAnimation(progress);
    progress.set(0);
    // El menú llega mientras las estrellas del fondo global se asientan tras el despegue.
    progress.set(
      withDelay(
        reducedMotion ? 0 : ARRIVAL_DELAY_MS,
        withTiming(1, {
          duration: reducedMotion ? LOGIN_ARRIVAL_REDUCED_MS : ARRIVAL_MS,
          easing: EASE_OUT,
          reduceMotion: ReduceMotion.Never,
        }),
      ),
    );

    return undefined;
  }, [enabled, progress, reducedMotion]);

  useEffect(() => () => cancelAnimation(progress), [progress]);

  const arrivalStyle = useAnimatedStyle(() => {
    const value = progress.get();
    return {
      opacity: value,
      transform: [
        { translateY: reducedMotion ? 0 : (1 - value) * 26 },
        { scale: reducedMotion ? 1 : 0.96 + value * 0.04 },
      ],
    };
  }, [reducedMotion]);

  return (
    <Animated.View
      collapsable={false}
      style={[styles.container, arrivalStyle]}
    >
      <View style={styles.content}>{children}</View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: "100%",
  },
  content: {
    flex: 1,
  },
});
