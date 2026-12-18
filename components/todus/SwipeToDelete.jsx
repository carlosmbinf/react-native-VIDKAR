import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import * as Haptics from "expo-haptics";
import React from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import { useTheme } from "react-native-paper";
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  interpolateColor,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

const ACTION_WIDTH = 92;
const ARM_RATIO = 0.48; // fraccion del ancho de la fila a partir de la cual soltar elimina
const TIMING = { duration: 180, easing: Easing.out(Easing.cubic) };

const haptic = (kind) => {
  if (Platform.OS === "web") return;
  if (kind === "arm") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  else Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
};

// Panel rojo que crece con el gesto. Pasado el umbral se "arma": se intensifica el
// color, el icono crece y el texto cambia a "Suelta"; al soltar se elimina.
function DeleteAction({ translation, progress, rowWidth, armed, onPress }) {
  const armStyle = useAnimatedStyle(() => ({
    width: Math.max(ACTION_WIDTH, -translation.value),
    backgroundColor: interpolateColor(armed.value, [0, 1], ["#ef4444", "#b91c1c"]),
  }));
  const iconStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.6], [0, 1], Extrapolation.CLAMP),
    transform: [
      { scale: interpolate(progress.value, [0, 1], [0.5, 1], Extrapolation.CLAMP) * (1 + armed.value * 0.18) },
      { rotate: `${armed.value * -14}deg` },
    ],
  }));
  const idleText = useAnimatedStyle(() => ({ opacity: (1 - armed.value) * interpolate(progress.value, [0.4, 1], [0, 1], Extrapolation.CLAMP) }));
  const armedText = useAnimatedStyle(() => ({ opacity: armed.value }));

  return (
    <Animated.View style={[styles.action, armStyle]}>
      <Pressable accessibilityLabel="Eliminar chat" accessibilityRole="button" onPress={onPress} style={styles.actionPress}>
        <View style={[styles.actionInner, { width: rowWidth ? Math.min(ACTION_WIDTH, rowWidth) : ACTION_WIDTH }]}>
          <Animated.View style={iconStyle}>
            <MaterialCommunityIcons color="#fff" name="trash-can-outline" size={24} />
          </Animated.View>
          <View>
            <Animated.Text style={[styles.actionText, idleText]}>Eliminar</Animated.Text>
            <Animated.Text style={[styles.actionText, styles.actionTextOver, armedText]}>Suelta</Animated.Text>
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

/**
 * Fila deslizable hacia la izquierda para eliminar: deslizar y tocar el boton, o
 * deslizar a fondo y soltar. Solo una fila abierta a la vez (ver `openRowRef`).
 */
export default function SwipeToDelete({ children, enabled = true, onDelete, openRowRef }) {
  const theme = useTheme();
  const ref = React.useRef(null);
  const [rowWidth, setRowWidth] = React.useState(0);
  const armed = useSharedValue(0);
  const armedRef = React.useRef(false);
  const done = React.useRef(false);

  const fire = React.useCallback(() => {
    if (done.current) return;
    done.current = true;
    haptic("delete");
    onDelete?.();
  }, [onDelete]);

  const setArmed = React.useCallback((value) => {
    armedRef.current = value;
    if (value) haptic("arm");
  }, []);

  const renderRightActions = (progress, translation) => (
    <ArmWatcher armed={armed} onArm={setArmed} rowWidth={rowWidth} translation={translation}>
      <DeleteAction armed={armed} onPress={fire} progress={progress} rowWidth={rowWidth} translation={translation} />
    </ArmWatcher>
  );

  return (
    <View onLayout={(e) => setRowWidth(e.nativeEvent.layout.width)}>
      <ReanimatedSwipeable
        childrenContainerStyle={{ backgroundColor: theme.colors.background }}
        enabled={enabled}
        friction={1.6}
        onSwipeableOpen={() => {
          if (armedRef.current) fire();
        }}
        onSwipeableWillOpen={() => {
          if (openRowRef?.current && openRowRef.current !== ref.current) openRowRef.current.close();
          if (openRowRef) openRowRef.current = ref.current;
        }}
        overshootFriction={1}
        overshootRight
        ref={ref}
        renderRightActions={renderRightActions}
        rightThreshold={ACTION_WIDTH * 0.45}
      >
        {children}
      </ReanimatedSwipeable>
    </View>
  );
}

// Observa la traslacion en el hilo de UI y avisa a JS solo al cruzar el umbral.
function ArmWatcher({ armed, children, onArm, rowWidth, translation }) {
  useAnimatedReaction(
    () => rowWidth > 0 && -translation.value > rowWidth * ARM_RATIO,
    (now, prev) => {
      if (now === prev) return;
      armed.value = withTiming(now ? 1 : 0, TIMING);
      scheduleOnRN(onArm, now);
    },
    [rowWidth]
  );
  return children;
}

const styles = StyleSheet.create({
  action: { alignItems: "flex-end", borderBottomLeftRadius: 18, borderTopLeftRadius: 18, height: "100%", justifyContent: "center", overflow: "hidden" },
  actionInner: { alignItems: "center", gap: 4, justifyContent: "center" },
  actionPress: { flex: 1, justifyContent: "center" },
  actionText: { color: "#fff", fontSize: 11, fontWeight: "800", letterSpacing: 0.3, textAlign: "center" },
  actionTextOver: { left: 0, position: "absolute", right: 0, top: 0 },
});
