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

export default function LoginArrivalScene({
  children,
  enabled = false,
  reducedMotion = false,
}) {
  const progress = useSharedValue(enabled ? 0 : 1);

  useEffect(() => {
    cancelAnimation(progress);

    if (!enabled) {
      progress.set(1);
      return undefined;
    }

    progress.set(0);
    // El menú llega mientras las estrellas del fondo global se asientan tras el despegue.
    progress.set(
      withDelay(
        reducedMotion ? 0 : 120,
        withTiming(1, {
          duration: reducedMotion ? 160 : 620,
          easing: EASE_OUT,
          reduceMotion: ReduceMotion.Never,
        }),
      ),
    );

    return () => cancelAnimation(progress);
  }, [enabled, progress, reducedMotion]);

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
