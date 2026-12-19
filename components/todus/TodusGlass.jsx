import { BlurView } from "expo-blur";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import React from "react";
import { Platform, StyleSheet, View } from "react-native";

// Superficie de cristal del chat/llamadas de Todus: Liquid Glass real en iOS 26+, y en el
// resto un blur con velo y borde fino (que se parece mucho y funciona en Android).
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

/**
 * @param {{ intensity?: number, tint?: 'dark'|'light', tintColor?: string, radius?: number,
 *   interactive?: boolean, style?: any, children?: any }} props
 */
export function Glass({ children, intensity = 50, tint = "dark", tintColor, radius = 24, interactive = false, style }) {
  const border = tint === "dark" ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.55)";
  const veil = tintColor || (tint === "dark" ? "rgba(15,23,42,0.38)" : "rgba(255,255,255,0.45)");
  if (hasLiquidGlass()) {
    return (
      <GlassView glassEffectStyle="regular" isInteractive={interactive} style={[{ borderRadius: radius, overflow: "hidden" }, style]} tintColor={tintColor}>
        {children}
      </GlassView>
    );
  }
  return (
    <View style={[{ borderRadius: radius, overflow: "hidden" }, style]}>
      <BlurView intensity={intensity} style={StyleSheet.absoluteFill} tint={tint === "dark" ? "dark" : "light"} />
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: veil, borderColor: border, borderRadius: radius, borderWidth: StyleSheet.hairlineWidth * 2 }]} />
      {children}
    </View>
  );
}
