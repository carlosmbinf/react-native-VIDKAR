import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { LinearGradient } from "expo-linear-gradient";
import { StatusBar } from "expo-status-bar";
import React from "react";
import { StyleSheet, View } from "react-native";
import { Text, useTheme } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Glass, GlassIconButton } from "./TodusGlass";
import { PersonAvatar, PressableScale } from "./TodusUi";

const BAR = 44;

/** Alto que ocupa la cabecera flotante (la lista del chat deja ese espacio libre arriba). */
export const useChatHeaderInset = () => useSafeAreaInsets().top + BAR + 14;

/**
 * Cabecera transparente del chat: el chat se ve por detras. Atras, titulo (foto, nombre y
 * estado) y acciones son piezas de cristal sueltas (Liquid Glass en iOS 26+, blur en el
 * resto); solo hay un degradado suave detras para que se lea bien al pasar mensajes.
 */
export default function ChatHeader({ title, status, statusActive, group, jid, avatar, online, onBack, onPressTitle, onVideo, onVoice, onInfo }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const tint = theme.dark ? "dark" : "light";
  const fg = theme.colors.onSurface;
  const scrim = theme.dark ? "6,32,31" : "223,243,238";

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { paddingTop: insets.top + 4 }]}>
      <StatusBar style={theme.dark ? "light" : "dark"} />
      <LinearGradient
        colors={[`rgba(${scrim},0.9)`, `rgba(${scrim},0.5)`, `rgba(${scrim},0)`]}
        locations={[0, 0.6, 1]}
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
      />
      <View pointerEvents="box-none" style={styles.row}>
        <GlassIconButton color={fg} icon="arrow-left" label="Volver" onPress={onBack} tint={tint} />
        <Glass interactive radius={BAR / 2} style={styles.capsule} tint={tint}>
          <PressableScale accessibilityLabel={group ? "Información del grupo" : "Ver perfil"} onPress={onPressTitle} scaleTo={0.98} style={styles.capsuleHit}>
            <PersonAvatar group={group} jid={jid} label={title} online={online} size={32} uri={avatar} />
            <View style={styles.texts}>
              <Text numberOfLines={1} style={[styles.title, { color: fg }]}>{title}</Text>
              {status ? (
                <Text numberOfLines={1} style={[styles.status, { color: statusActive ? "#0d9488" : theme.colors.onSurfaceVariant }]}>{status}</Text>
              ) : null}
            </View>
          </PressableScale>
        </Glass>
        {group ? (
          <GlassIconButton color={fg} icon="information-outline" label="Información del grupo" onPress={onInfo} tint={tint} />
        ) : (
          <Glass interactive radius={BAR / 2} style={styles.actions} tint={tint}>
            <View style={styles.actionsRow}>
              <PressableScale accessibilityLabel="Videollamada" onPress={onVideo} scaleTo={0.85} style={styles.action}>
                <MaterialCommunityIcons color={fg} name="video-outline" size={24} />
              </PressableScale>
              <PressableScale accessibilityLabel="Llamada de voz" onPress={onVoice} scaleTo={0.85} style={styles.action}>
                <MaterialCommunityIcons color={fg} name="phone-outline" size={22} />
              </PressableScale>
            </View>
          </Glass>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  action: { alignItems: "center", height: BAR, justifyContent: "center", width: 46 },
  actions: { height: BAR },
  actionsRow: { flexDirection: "row" },
  capsule: { flex: 1, height: BAR },
  capsuleHit: { alignItems: "center", flexDirection: "row", gap: 9, height: BAR, paddingHorizontal: 6 },
  row: { alignItems: "center", flexDirection: "row", gap: 8, paddingBottom: 10, paddingHorizontal: 10 },
  status: { fontSize: 11.5, marginTop: -1 },
  texts: { flex: 1, minWidth: 0 },
  title: { fontSize: 15.5, fontWeight: "800" },
  wrap: { left: 0, position: "absolute", right: 0, top: 0, zIndex: 30 },
});
