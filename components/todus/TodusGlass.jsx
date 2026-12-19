import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { BlurView } from "expo-blur";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import React from "react";
import { AppState, Platform, StyleSheet, View } from "react-native";

import { PressableScale } from "./TodusUi";

// Superficie de cristal del chat/llamadas de Todus: Liquid Glass real en iOS 26+ (se detecta
// solo), y en el resto un blur con velo y borde fino que se parece mucho y funciona en Android.
let liquid;
export const hasLiquidGlass = () => {
  if (liquid === undefined) {
    try {
      liquid = Platform.OS === "ios" && isLiquidGlassAvailable();
    } catch {
      liquid = false;
    }
  }
  return liquid;
};

// UIGlassEffect a veces no se dibuja si la vista nace mientras la pantalla aun hace su
// transicion (o vuelve de segundo plano): se vuelve a crear una vez tras asentarse el layout
// y al reactivar la app. Solo se recrea la capa de cristal, nunca el contenido.
function useGlassEpoch(enabled) {
  const [epoch, setEpoch] = React.useState(0);
  React.useEffect(() => {
    if (!enabled) return undefined;
    const t = setTimeout(() => setEpoch((e) => e + 1), 450);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") setEpoch((e) => e + 1);
    });
    return () => {
      clearTimeout(t);
      sub.remove();
    };
  }, [enabled]);
  return epoch;
}

/**
 * Superficie de cristal. `tint` es el tema de la app (no el del sistema) para que el cristal
 * siempre combine con los textos. Con `interactive` el contenido va dentro del cristal para
 * que iOS 26 anime el toque (botones); sin ella el cristal es una capa de fondo y el contenido
 * (campos de texto, listas) no se recrea nunca.
 *
 * @param {{ intensity?: number, tint?: 'dark'|'light', tintColor?: string, radius?: number,
 *   interactive?: boolean, style?: any, children?: any }} props
 */
export function Glass({ children, intensity = 50, tint = "dark", tintColor, radius = 24, interactive = false, style }) {
  const native = hasLiquidGlass();
  const epoch = useGlassEpoch(native);
  const box = { borderRadius: radius, overflow: "hidden" };

  if (native) {
    if (interactive) {
      return (
        <GlassView colorScheme={tint} glassEffectStyle="regular" isInteractive key={epoch} style={[box, style]} tintColor={tintColor}>
          {children}
        </GlassView>
      );
    }
    return (
      <View style={[box, style]}>
        <GlassView colorScheme={tint} glassEffectStyle="regular" key={epoch} pointerEvents="none" style={StyleSheet.absoluteFill} tintColor={tintColor} />
        {children}
      </View>
    );
  }

  const border = tint === "dark" ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.55)";
  const veil = tintColor || (tint === "dark" ? "rgba(15,23,42,0.38)" : "rgba(255,255,255,0.45)");
  return (
    <View style={[box, style]}>
      <BlurView intensity={intensity} style={StyleSheet.absoluteFill} tint={tint === "dark" ? "dark" : "light"} />
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: veil, borderColor: border, borderRadius: radius, borderWidth: StyleSheet.hairlineWidth * 2 }]} />
      {children}
    </View>
  );
}

/**
 * Boton redondo de cristal (Liquid Glass en iOS 26+, blur en el resto).
 * `tintColor` colorea el cristal (p. ej. el boton de enviar); `color` es el del icono.
 */
export function GlassIconButton({ icon, onPress, label, size = 44, iconSize, color = "#fff", tint = "dark", tintColor, style, disabled }) {
  return (
    <Glass interactive radius={size / 2} style={[{ height: size, width: size }, style]} tint={tint} tintColor={tintColor}>
      <PressableScale
        accessibilityLabel={label}
        disabled={disabled}
        onPress={onPress}
        scaleTo={0.88}
        style={{ alignItems: "center", height: size, justifyContent: "center", width: size }}
      >
        <MaterialCommunityIcons color={color} name={icon} size={iconSize || Math.round(size * 0.5)} />
      </PressableScale>
    </Glass>
  );
}
