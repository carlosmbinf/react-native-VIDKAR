import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import FontAwesome5 from "@expo/vector-icons/FontAwesome5";
import Animated, {
  cancelAnimation,
  Easing,
  interpolateColor,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

const EASE_OUT = Easing.bezier(0.16, 1, 0.3, 1);
// Radio compartido con los TextInput del login para que el anillo de foco calce justo.
export const LOGIN_FIELD_RADIUS = 14;

/**
 * Marco animado de un campo del login: brillo al enfocar, borde rojo en error y
 * una marca de verificación cuando el valor es válido. Decorativo: el TextInput
 * conserva su propia accesibilidad.
 */
export default function LoginFieldShell({
  children,
  borderColor = "#3B6190",
  focused = false,
  valid = false,
  error = false,
  reducedMotion = false,
}) {
  const focus = useSharedValue(0);
  const danger = useSharedValue(0);
  const check = useSharedValue(valid ? 1 : 0);

  useEffect(() => {
    focus.set(withTiming(focused ? 1 : 0, { duration: reducedMotion ? 0 : 240, easing: EASE_OUT, reduceMotion: ReduceMotion.Never }));
  }, [focus, focused, reducedMotion]);

  useEffect(() => {
    danger.set(withTiming(error ? 1 : 0, { duration: reducedMotion ? 0 : 200, reduceMotion: ReduceMotion.Never }));
  }, [danger, error, reducedMotion]);

  useEffect(() => {
    cancelAnimation(check);
    if (reducedMotion) {
      check.set(valid ? 1 : 0);
      return undefined;
    }
    check.set(valid
      ? withSequence(withTiming(0, { duration: 0 }), withSpring(1, { damping: 11, stiffness: 260, reduceMotion: ReduceMotion.Never }))
      : withTiming(0, { duration: 140, reduceMotion: ReduceMotion.Never }));
    return () => cancelAnimation(check);
  }, [check, reducedMotion, valid]);

  const ringStyle = useAnimatedStyle(() => {
    const f = focus.get();
    const d = danger.get();
    const base = interpolateColor(f, [0, 1], [borderColor, "rgba(110,231,255,0.95)"]);
    return {
      borderWidth: 1 + f * 0.5,
      borderColor: interpolateColor(d, [0, 1], [base, "rgba(248,113,113,0.95)"]),
      shadowColor: d > 0.5 ? "#F87171" : "#38BDF8",
      shadowOpacity: 0.45 * Math.max(f, d),
      shadowRadius: 9,
    };
  });

  const checkStyle = useAnimatedStyle(() => ({
    opacity: check.get(),
    transform: [{ scale: 0.4 + check.get() * 0.6 }, { rotate: `${(1 - check.get()) * -40}deg` }],
  }));

  return (
    <View style={styles.wrap}>
      {/* El campo de Paper cuadra sus esquinas superiores al enfocarse: se recorta al radio común. */}
      <View style={styles.clip}>{children}</View>
      <Animated.View pointerEvents="none" style={[styles.ring, ringStyle]} />
      <Animated.View pointerEvents="none" accessible={false} importantForAccessibility="no" style={[styles.check, checkStyle]}>
        <FontAwesome5 name="check" size={10} color="#03121F" />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "relative",
  },
  clip: {
    borderRadius: LOGIN_FIELD_RADIUS,
    overflow: "hidden",
  },
  // Es el único borde del campo (el TextInput no dibuja el suyo): mismo radio que el recorte,
  // así las esquinas quedan completas; al enfocar cambia de color y aparece un brillo suave.
  ring: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    borderRadius: LOGIN_FIELD_RADIUS,
    shadowOffset: { width: 0, height: 0 },
  },
  check: {
    position: "absolute",
    right: -6,
    top: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#6EE7FF",
    borderWidth: 2,
    borderColor: "#0B1830",
  },
});
