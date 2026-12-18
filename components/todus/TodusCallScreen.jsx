import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { Modal, StatusBar, StyleSheet, View } from "react-native";
import { Text } from "react-native-paper";
import Animated, {
  Easing,
  FadeIn,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  ZoomIn,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  acceptCall,
  flipCamera,
  hangup,
  rejectCall,
  RTCView,
  toggleCamera,
  toggleMic,
  toggleSpeaker,
} from "./todusCallEngine";
import { avatarUri } from "./todusAvatar";
import { PersonAvatar, PressableScale } from "./TodusUi";
import { peerLabel } from "./todusFormat";
import { useCallState } from "./useTodusCalls";

const fmtDuration = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

function useTicker(active) {
  const [, setN] = React.useState(0);
  React.useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => setN((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [active]);
}

// Ondas que se expanden alrededor del avatar mientras suena (sin rebote).
function RingWaves({ size }) {
  const reduce = useReducedMotion();
  const p = useSharedValue(0);
  React.useEffect(() => {
    if (!reduce) p.value = withRepeat(withTiming(1, { duration: 1800, easing: Easing.out(Easing.quad) }), -1, false);
  }, [p, reduce]);
  const w1 = useAnimatedStyle(() => ({ opacity: 0.5 * (1 - p.value), transform: [{ scale: 1 + p.value * 0.7 }] }));
  const w2 = useAnimatedStyle(() => {
    const q = (p.value + 0.5) % 1;
    return { opacity: 0.5 * (1 - q), transform: [{ scale: 1 + q * 0.7 }] };
  });
  const base = { borderRadius: size / 2, height: size, width: size };
  return (
    <>
      <Animated.View pointerEvents="none" style={[styles.wave, base, w1]} />
      <Animated.View pointerEvents="none" style={[styles.wave, base, w2]} />
    </>
  );
}

function RoundButton({ icon, label, onPress, color = "rgba(255,255,255,0.18)", iconColor = "#fff", size = 64, active, delay = 0 }) {
  return (
    <Animated.View entering={ZoomIn.delay(delay).duration(240)} style={styles.btnWrap}>
      <PressableScale accessibilityLabel={label} onPress={onPress} scaleTo={0.9}>
        <View style={[styles.round, { backgroundColor: active ? "#fff" : color, borderRadius: size / 2, height: size, width: size }]}>
          <MaterialCommunityIcons color={active ? "#0f172a" : iconColor} name={icon} size={size * 0.42} />
        </View>
      </PressableScale>
      {label ? <Text style={styles.btnLabel}>{label}</Text> : null}
    </Animated.View>
  );
}

export default function TodusCallScreen({ contacts = [] }) {
  const call = useCallState();
  const insets = useSafeAreaInsets();
  const visible = call.phase !== "idle";
  useTicker(call.phase === "active");
  if (!visible) return null;

  const contact = contacts.find((c) => c.jid === call.peerJid);
  const name = contact?.alias || contact?.name || peerLabel(undefined, call.peerJid || "");
  const View_ = RTCView();
  const showRemoteVideo = call.video && call.remoteStream && call.remoteCamOn && View_;
  const showLocalVideo = call.video && call.localStream && call.camOn && View_;

  const status = {
    outgoing: call.video ? "Videollamada · llamando…" : "Llamando…",
    incoming: call.video ? "Videollamada entrante" : "Llamada entrante",
    connecting: "Conectando…",
    active: call.startedAt ? fmtDuration(Date.now() - call.startedAt) : "En llamada",
    ended: call.reason || "Llamada finalizada",
  }[call.phase];

  return (
    <Modal animationType="fade" onRequestClose={() => hangup()} statusBarTranslucent transparent visible>
      <StatusBar barStyle="light-content" />
      <View style={styles.root}>
        {showRemoteVideo ? (
          <View_ mirror={false} objectFit="cover" streamURL={call.remoteStream.toURL()} style={StyleSheet.absoluteFill} zOrder={0} />
        ) : (
          <>
            <LinearGradient colors={["#042f2e", "#0f766e", "#0b1220"]} end={{ x: 0.8, y: 1 }} start={{ x: 0.2, y: 0 }} style={StyleSheet.absoluteFill} />
            {avatarUri(contact) ? null : <BlurView intensity={30} style={StyleSheet.absoluteFill} tint="dark" />}
          </>
        )}
        <LinearGradient colors={["rgba(0,0,0,0.55)", "transparent", "transparent", "rgba(0,0,0,0.65)"]} locations={[0, 0.3, 0.65, 1]} pointerEvents="none" style={StyleSheet.absoluteFill} />

        <View style={[styles.top, { paddingTop: insets.top + 24 }]}>
          {!showRemoteVideo ? (
            <Animated.View entering={ZoomIn.duration(280)} style={styles.avatarBox}>
              {call.phase === "incoming" || call.phase === "outgoing" ? <RingWaves size={132} /> : null}
              <PersonAvatar jid={call.peerJid || ""} label={name} size={132} uri={avatarUri(contact)} />
            </Animated.View>
          ) : null}
          <Animated.Text entering={FadeIn.delay(120)} numberOfLines={1} style={styles.name}>{name}</Animated.Text>
          <Animated.View entering={FadeIn.delay(200)} style={styles.statusRow}>
            <MaterialCommunityIcons color="rgba(255,255,255,0.85)" name="lock-outline" size={13} />
            <Text style={styles.status}>{status}</Text>
          </Animated.View>
          {call.phase === "active" && !call.remoteMicOn ? (
            <View style={styles.badge}>
              <MaterialCommunityIcons color="#fff" name="microphone-off" size={14} />
              <Text style={styles.badgeText}>Micrófono desactivado</Text>
            </View>
          ) : null}
        </View>

        {showLocalVideo ? (
          <Animated.View entering={ZoomIn.duration(260)} style={[styles.localBox, { top: insets.top + 16 }]}>
            <View_ mirror={call.frontCamera} objectFit="cover" streamURL={call.localStream.toURL()} style={StyleSheet.absoluteFill} zOrder={1} />
          </Animated.View>
        ) : null}

        <View style={[styles.bottom, { paddingBottom: insets.bottom + 28 }]}>
          {call.phase === "incoming" ? (
            <View style={styles.incomingRow}>
              <RoundButton color="#dc2626" delay={60} icon="phone-hangup" label="Rechazar" onPress={rejectCall} size={72} />
              <RoundButton color="#16a34a" delay={120} icon={call.video ? "video" : "phone"} label="Contestar" onPress={acceptCall} size={72} />
            </View>
          ) : call.phase === "ended" ? (
            <Animated.View entering={ZoomIn.duration(220)} style={styles.endedPill}>
              <MaterialCommunityIcons color="#fff" name="phone-off" size={18} />
              <Text style={styles.endedText}>{call.reason || "Llamada finalizada"}</Text>
            </Animated.View>
          ) : (
            <BlurView intensity={40} style={styles.controls} tint="dark">
              <RoundButton active={!call.micOn} delay={40} icon={call.micOn ? "microphone" : "microphone-off"} label={call.micOn ? "Silenciar" : "Activar"} onPress={toggleMic} size={56} />
              <RoundButton active={call.speakerOn} delay={60} icon={call.speakerOn ? "volume-high" : "phone-in-talk"} label="Altavoz" onPress={toggleSpeaker} size={56} />
              {call.video ? (
                <>
                  <RoundButton active={!call.camOn} delay={80} icon={call.camOn ? "video" : "video-off"} label="Cámara" onPress={toggleCamera} size={56} />
                  <RoundButton delay={120} icon="camera-flip-outline" label="Girar" onPress={flipCamera} size={56} />
                </>
              ) : null}
              <RoundButton color="#dc2626" delay={160} icon="phone-hangup" label="Colgar" onPress={() => hangup()} size={56} />
            </BlurView>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  avatarBox: { alignItems: "center", height: 170, justifyContent: "center", width: 170 },
  badge: { alignItems: "center", backgroundColor: "rgba(0,0,0,0.35)", borderRadius: 12, flexDirection: "row", gap: 6, marginTop: 8, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { color: "#fff", fontSize: 12, fontWeight: "600" },
  bottom: { alignItems: "center", bottom: 0, left: 0, position: "absolute", right: 0 },
  btnLabel: { color: "rgba(255,255,255,0.9)", fontSize: 12, fontWeight: "600", marginTop: 6 },
  btnWrap: { alignItems: "center", minWidth: 70 },
  controls: { borderRadius: 32, flexDirection: "row", gap: 6, overflow: "hidden", paddingHorizontal: 14, paddingVertical: 14 },
  endedPill: { alignItems: "center", backgroundColor: "rgba(220,38,38,0.85)", borderRadius: 22, flexDirection: "row", gap: 8, paddingHorizontal: 18, paddingVertical: 10 },
  endedText: { color: "#fff", fontWeight: "700" },
  incomingRow: { flexDirection: "row", justifyContent: "space-around", width: "80%" },
  localBox: { borderColor: "rgba(255,255,255,0.6)", borderRadius: 18, borderWidth: 1.5, height: 168, overflow: "hidden", position: "absolute", right: 16, width: 112 },
  name: { color: "#fff", fontSize: 28, fontWeight: "800", letterSpacing: -0.5, marginTop: 18, paddingHorizontal: 24 },
  root: { backgroundColor: "#020617", flex: 1 },
  round: { alignItems: "center", justifyContent: "center" },
  status: { color: "rgba(255,255,255,0.85)", fontSize: 15, fontVariant: ["tabular-nums"] },
  statusRow: { alignItems: "center", flexDirection: "row", gap: 6, marginTop: 6 },
  top: { alignItems: "center" },
  wave: { backgroundColor: "rgba(94,234,212,0.35)", position: "absolute" },
});
