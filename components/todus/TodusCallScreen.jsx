import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { BackHandler, Modal, Platform, Pressable, StatusBar, StyleSheet, View, useWindowDimensions } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import { Text, useTheme } from "react-native-paper";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  acceptCall,
  callStore,
  expandCall,
  flipCamera,
  hangup,
  rejectCall,
  RTCRemoteView,
  RTCView,
  setBubble,
  setMinimized,
  toggleCamera,
  toggleMic,
  toggleSpeaker,
} from "./todusCallEngine";
import { avatarUri } from "./todusAvatar";
import { useAndroidPip } from "./useAndroidPip";
import { Glass } from "./TodusGlass";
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

// La hora es estado (no `Date.now()` en el render): con React Compiler el valor calculado en el
// render queda memorizado y el contador de la llamada no avanzaba.
// Mientras conecta ya hay stream pero sin imagen: se veria en negro.
const canShowRemoteVideo = (call) =>
  Boolean(call.phase === "active" && call.video && call.remoteStream && call.remoteCamOn && RTCRemoteView());

function useNow(active) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

const clamp = (v, lo, hi) => {
  "worklet";
  return Math.min(hi, Math.max(lo, v));
};

/**
 * Arrastre natural de una ventana flotante (como WhatsApp): sigue al dedo, al soltarla se
 * acerca a la esquina mas cercana teniendo en cuenta la velocidad del gesto, y un toque
 * dispara `onTap`. Sin rebotes: solo desplazamiento con curva suave.
 */
function useCornerDrag({ width, height, bounds, initial, onTap }) {
  const [corner, setCorner] = React.useState(initial);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const sx = useSharedValue(0);
  const sy = useSharedValue(0);
  const scale = useSharedValue(1);
  const placed = React.useRef(false);
  const { left, right, top, bottom } = bounds;
  const targetX = corner.h === "r" ? right - width : left;
  const targetY = corner.v === "b" ? bottom - height : top;

  React.useEffect(() => {
    if (!placed.current) {
      placed.current = true;
      x.value = targetX;
      y.value = targetY;
      return;
    }
    x.value = withTiming(targetX, { duration: 240, easing: Easing.out(Easing.cubic) });
    y.value = withTiming(targetY, { duration: 240, easing: Easing.out(Easing.cubic) });
  }, [targetX, targetY, x, y]);

  const pan = Gesture.Pan()
    .minDistance(4)
    .onBegin(() => {
      sx.value = x.value;
      sy.value = y.value;
      scale.value = withTiming(1.05, { duration: 120 });
    })
    .onUpdate((e) => {
      x.value = clamp(sx.value + e.translationX, left - 12, right - width + 12);
      y.value = clamp(sy.value + e.translationY, top - 12, bottom - height + 12);
    })
    .onEnd((e) => {
      const cx = x.value + width / 2 + e.velocityX * 0.1;
      const cy = y.value + height / 2 + e.velocityY * 0.1;
      const h = cx > (left + right) / 2 ? "r" : "l";
      const v = cy > (top + bottom) / 2 ? "b" : "t";
      x.value = withTiming(h === "r" ? right - width : left, { duration: 240, easing: Easing.out(Easing.cubic) });
      y.value = withTiming(v === "b" ? bottom - height : top, { duration: 240, easing: Easing.out(Easing.cubic) });
      runOnJS(setCorner)({ h, v });
    })
    .onFinalize(() => {
      scale.value = withTiming(1, { duration: 140 });
    });

  const tap = Gesture.Tap()
    .maxDistance(8)
    .onEnd((_e, ok) => {
      if (ok && onTap) runOnJS(onTap)();
    });

  const gesture = Gesture.Exclusive(pan, tap);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }],
  }));
  return { gesture, style };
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

// tone "dark": sobre video o fondo oscuro (blanco); "light": modo claro sin video (texto oscuro).
const TONES = {
  dark: { active: "#fff", activeIcon: "#0f172a", idle: "rgba(255,255,255,0.16)", idleIcon: "#fff", label: "rgba(255,255,255,0.92)" },
  light: { active: "#0f172a", activeIcon: "#fff", idle: "rgba(15,23,42,0.08)", idleIcon: "#0f172a", label: "#334155" },
};

function RoundButton({ icon, label, onPress, color, size = 64, active, tone = "dark" }) {
  const t = TONES[tone];
  const bg = color || (active ? t.active : t.idle);
  const fg = color ? "#fff" : active ? t.activeIcon : t.idleIcon;
  return (
    <View style={styles.btnWrap}>
      <PressableScale accessibilityLabel={label} onPress={onPress} scaleTo={0.9}>
        <View style={[styles.round, { backgroundColor: bg, borderRadius: size / 2, height: size, width: size }]}>
          <MaterialCommunityIcons color={fg} name={icon} size={size * 0.42} />
        </View>
      </PressableScale>
      {label ? <Text style={[styles.btnLabel, { color: t.label }]}>{label}</Text> : null}
    </View>
  );
}

// Video (local o remoto) a pantalla completa o en ventana; null si no hay modulo nativo.
function VideoLayer({ stream, mirror, z, remote, style }) {
  const Remote = RTCRemoteView();
  const Local = RTCView();
  const View_ = remote ? Remote : Local;
  if (!View_ || !stream) return null;
  const extra =
    remote && Platform.OS === "ios"
      ? { iosPIP: { enabled: true, startAutomatically: true, preferredSize: { width: 480, height: 640 } } }
      : null;
  return <View_ mirror={mirror} objectFit="cover" streamURL={stream.toURL()} style={style} zOrder={z} {...extra} />;
}

function useCallPeer(call, contacts) {
  const contact = contacts.find((c) => c.jid === call.peerJid);
  const name = contact?.alias || contact?.name || peerLabel(undefined, call.peerJid || "");
  return { contact, name };
}

// ---- pantalla completa ----------------------------------------------------------------

function FullCall({ call, contacts }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { contact, name } = useCallPeer(call, contacts);
  const [controls, setControls] = React.useState(true);
  const [bump, setBump] = React.useState(0);
  const [swapped, setSwapped] = React.useState(false);
  const [box, setBox] = React.useState(null);
  const ctrl = useSharedValue(1);
  const now = useNow(call.phase === "active");

  // Se mide la vista real: tras volver de PiP las dimensiones de ventana pueden quedarse
  // pequeñas y la pantalla salia sin cabecera ni botones. (El PiP de Android va aparte.)
  const viewW = box?.width || width;
  const viewH = box?.height || height;
  const compact = Math.min(viewW, viewH) < 300;
  const live = call.phase === "connecting" || call.phase === "active";
  const canMinimize = call.phase === "outgoing" || live;
  const autoHides = call.video && call.phase === "active";
  const showControls = compact ? false : controls || !autoHides;

  React.useEffect(() => {
    ctrl.value = withTiming(showControls ? 1 : 0, { duration: 220, easing: Easing.out(Easing.quad) });
  }, [showControls, ctrl]);

  React.useEffect(() => {
    if (!autoHides || !controls) return undefined;
    const t = setTimeout(() => setControls(false), 6000);
    return () => clearTimeout(t);
  }, [autoHides, controls, bump]);

  // Al cambiar de fase (p. ej. al conectar) los botones vuelven a verse.
  React.useEffect(() => {
    setControls(true);
  }, [call.phase]);

  const hasRemoteVideo = canShowRemoteVideo(call);
  const hasLocalVideo = Boolean(call.video && call.localStream && call.camOn && RTCView());
  // Mientras suena una videollamada saliente se ve la propia camara a pantalla completa.
  const selfPreview = call.video && !hasRemoteVideo && hasLocalVideo && (call.phase === "outgoing" || call.phase === "connecting");
  const bigIsLocal = selfPreview || (swapped && hasLocalVideo && hasRemoteVideo);
  const bigIsRemote = !bigIsLocal && hasRemoteVideo;
  const bigIsVideo = bigIsLocal || bigIsRemote;
  // Sobre video siempre blanco; sin video, la pantalla sigue el tema (modo claro = textos oscuros).
  const tone = bigIsVideo || theme.dark ? "dark" : "light";
  const fg = tone === "dark" ? "#fff" : "#0f172a";
  const fgSoft = tone === "dark" ? "rgba(255,255,255,0.85)" : "#475569";
  const showTile = !compact && call.video && live && !selfPreview;

  const status = {
    outgoing: call.video ? "Videollamada · llamando…" : "Llamando…",
    incoming: call.video ? "Videollamada entrante" : "Llamada entrante",
    connecting: "Conectando…",
    active: call.startedAt ? fmtDuration(now - call.startedAt) : "En llamada",
    ended: call.reason || "Llamada finalizada",
  }[call.phase];

  const TILE_W = 112;
  const TILE_H = 160;
  const bounds = {
    left: 14 + insets.left,
    right: viewW - 14 - insets.right,
    top: insets.top + 74,
    bottom: viewH - insets.bottom - (showControls ? 150 : 22),
  };
  const drag = useCornerDrag({
    bounds,
    height: TILE_H,
    initial: { h: "r", v: "t" },
    onTap: () => setSwapped((v) => !v),
    width: TILE_W,
  });

  const toggleBars = () => {
    if (!autoHides) return;
    setControls((c) => !c);
    setBump((n) => n + 1);
  };

  const barsStyle = useAnimatedStyle(() => ({ opacity: ctrl.value }));
  const topShift = useAnimatedStyle(() => ({ transform: [{ translateY: (ctrl.value - 1) * 24 }] }));
  const bottomShift = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - ctrl.value) * 36 }] }));

  const tileStream = swapped ? call.remoteStream : call.localStream;
  const tileHasVideo = swapped ? hasRemoteVideo : hasLocalVideo;

  return (
    <View style={styles.fill}>
      <StatusBar barStyle={tone === "dark" ? "light-content" : "dark-content"} />
      <View
        onLayout={(e) => {
          const { width: w, height: h } = e.nativeEvent.layout;
          setBox((b) => (b?.width === w && b?.height === h ? b : { width: w, height: h }));
        }}
        style={[styles.root, tone === "light" && { backgroundColor: "#eef2f9" }]}
      >
        {/* fondo: video grande o degradado */}
        {bigIsVideo ? (
          <VideoLayer
            mirror={bigIsLocal ? call.frontCamera : false}
            remote={bigIsRemote}
            stream={bigIsLocal ? call.localStream : call.remoteStream}
            style={StyleSheet.absoluteFill}
            z={0}
          />
        ) : (
          <LinearGradient
            colors={tone === "dark" ? ["#042f2e", "#0f766e", "#0b1220"] : ["#dff3ee", "#e8f1f7", "#eef2f9"]}
            end={{ x: 0.8, y: 1 }}
            start={{ x: 0.2, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
        )}
        {/* tocar el fondo muestra/oculta los botones */}
        <Pressable accessibilityLabel="Mostrar u ocultar controles" onPress={toggleBars} style={StyleSheet.absoluteFill} />
        {bigIsVideo ? (
          <LinearGradient colors={["rgba(0,0,0,0.5)", "transparent", "transparent", "rgba(0,0,0,0.6)"]} locations={[0, 0.25, 0.7, 1]} pointerEvents="none" style={StyleSheet.absoluteFill} />
        ) : null}

        {/* cabecera */}
        {!compact ? (
          <Animated.View pointerEvents={showControls ? "box-none" : "none"} style={[styles.topBar, { paddingTop: insets.top + 8 }, barsStyle, topShift]}>
            {canMinimize ? (
              <Glass interactive intensity={40} radius={22} style={styles.minBtn} tint={tone}>
                <PressableScale accessibilityLabel="Minimizar llamada" onPress={() => setMinimized(true)} scaleTo={0.88} style={styles.minHit}>
                  <MaterialCommunityIcons color={fg} name="chevron-down" size={28} />
                </PressableScale>
              </Glass>
            ) : (
              <View style={styles.minBtn} />
            )}
            <View style={styles.titleBox}>
              <Text numberOfLines={1} style={[styles.titleName, { color: fg }]}>{name}</Text>
              <View style={styles.statusRow}>
                <MaterialCommunityIcons color={fgSoft} name="lock-outline" size={12} />
                <Text style={[styles.status, { color: fgSoft }]}>{status}</Text>
              </View>
            </View>
            <View style={styles.minBtn} />
          </Animated.View>
        ) : null}

        {/* avatar cuando no hay video grande */}
        {!bigIsVideo ? (
          <View style={[styles.avatarArea, { paddingTop: insets.top + 90 }]} pointerEvents="none">
            <View style={styles.avatarBox}>
              {call.phase === "incoming" || call.phase === "outgoing" ? <RingWaves size={132} /> : null}
              <PersonAvatar jid={call.peerJid || ""} label={name} size={132} uri={avatarUri(contact)} />
            </View>
            {call.phase === "incoming" ? (
              <>
                <Text style={[styles.bigName, { color: fg }]}>{name}</Text>
                <Text style={[styles.bigStatus, { color: fgSoft }]}>{status}</Text>
              </>
            ) : null}
            {call.phase === "active" && !call.remoteMicOn ? (
              <View style={[styles.badge, tone === "light" && styles.badgeLight]}>
                <MaterialCommunityIcons color={fg} name="microphone-off" size={14} />
                <Text style={[styles.badgeText, { color: fg }]}>Micrófono desactivado</Text>
              </View>
            ) : null}
            {call.video && call.phase === "active" && !call.remoteCamOn ? (
              <View style={[styles.badge, tone === "light" && styles.badgeLight]}>
                <MaterialCommunityIcons color={fg} name="video-off" size={14} />
                <Text style={[styles.badgeText, { color: fg }]}>Cámara desactivada</Text>
              </View>
            ) : null}
          </View>
        ) : call.phase === "active" && !call.remoteMicOn ? (
          <View pointerEvents="none" style={[styles.micOff, { top: insets.top + 78 }]}>
            <MaterialCommunityIcons color="#fff" name="microphone-off" size={14} />
          </View>
        ) : null}

        {/* ventana pequeña arrastrable (la propia camara o, intercambiada, la del otro) */}
        {showTile ? (
          <GestureDetector gesture={drag.gesture}>
            <Animated.View collapsable={false} style={[styles.tile, { height: TILE_H, width: TILE_W }, drag.style]}>
              {tileHasVideo && tileStream ? (
                <VideoLayer mirror={swapped ? false : call.frontCamera} remote={swapped} stream={tileStream} style={StyleSheet.absoluteFill} z={1} />
              ) : (
                <View style={styles.tileOff}>
                  {swapped ? <PersonAvatar jid={call.peerJid || ""} label={name} size={52} uri={avatarUri(contact)} /> : <MaterialCommunityIcons color="rgba(255,255,255,0.8)" name="video-off-outline" size={30} />}
                </View>
              )}
            </Animated.View>
          </GestureDetector>
        ) : null}

        {/* controles */}
        {!compact ? (
          <Animated.View onTouchStart={() => setBump((n) => n + 1)} pointerEvents={showControls ? "box-none" : "none"} style={[styles.bottom, { paddingBottom: insets.bottom + 24 }, barsStyle, bottomShift]}>
            {call.phase === "incoming" ? (
              <View style={styles.incomingRow}>
                <RoundButton color="#dc2626" icon="phone-hangup" label="Rechazar" onPress={rejectCall} size={72} tone={tone} />
                <RoundButton color="#16a34a" tone={tone} icon={call.video ? "video" : "phone"} label="Contestar" onPress={acceptCall} size={72} />
              </View>
            ) : call.phase === "ended" ? (
              <View style={styles.endedPill}>
                <MaterialCommunityIcons color="#fff" name="phone-off" size={18} />
                <Text style={styles.endedText}>{call.reason || "Llamada finalizada"}</Text>
              </View>
            ) : (
              <Glass intensity={45} radius={36} style={styles.controls} tint={tone}>
                <View style={styles.controlsRow}>
                  <RoundButton active={!call.micOn} tone={tone} icon={call.micOn ? "microphone" : "microphone-off"} label={call.micOn ? "Silenciar" : "Activar"} onPress={toggleMic} size={54} />
                  <RoundButton active={call.speakerOn} tone={tone} icon={call.speakerOn ? "volume-high" : "phone-in-talk"} label="Altavoz" onPress={toggleSpeaker} size={54} />
                  {call.video ? (
                    <>
                      <RoundButton active={!call.camOn} tone={tone} icon={call.camOn ? "video" : "video-off"} label="Cámara" onPress={toggleCamera} size={54} />
                      <RoundButton icon="camera-flip-outline" tone={tone} label="Girar" onPress={flipCamera} size={54} />
                    </>
                  ) : null}
                  <RoundButton color="#dc2626" icon="phone-hangup" label="Colgar" tone={tone} onPress={() => hangup()} size={54} />
                </View>
              </Glass>
            )}
          </Animated.View>
        ) : null}
      </View>
    </View>
  );
}

// ---- ventana flotante (llamada minimizada) -------------------------------------------
//
// La llamada nunca desaparece al navegar por VIDKAR: queda por encima de todo, siempre con
// Colgar y Silenciar a la vista, y se puede arrastrar a cualquier esquina.
//  - videollamada: ventana con el video del otro (mientras suena o conecta, tu camara);
//    tocar el video la amplia a pantalla completa.
//  - burbuja (llamada de voz, o si se reduce la ventana): foto, nombre, tiempo, silenciar
//    y colgar. Tocarla tambien la amplia.
// Los botones son hermanos de la zona de arrastre (no hijos) para que toque y arrastre nunca
// compitan entre si. Sin animaciones de entrada: si una no termina, la vista queda invisible.

const PILL_W = 262;
const PILL_H = 62;
const WIN_W = 132;
const WIN_H = 196;

function MiniCall({ call, contacts }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { contact, name } = useCallPeer(call, contacts);
  const now = useNow(call.phase === "active");
  const ended = call.phase === "ended";
  const hasRemote = canShowRemoteVideo(call);
  const hasSelf = Boolean(call.video && call.localStream && call.camOn && RTCView());
  const showWindow = Boolean(call.video) && !call.bubble && !ended;
  const W = showWindow ? WIN_W : PILL_W;
  const H = showWindow ? WIN_H : PILL_H;
  const tint = theme.dark ? "dark" : "light";
  const fg = theme.dark ? "#fff" : "#0f172a";
  const fgSoft = theme.dark ? "rgba(255,255,255,0.78)" : "#475569";
  const chipBg = theme.dark ? "rgba(255,255,255,0.16)" : "rgba(15,23,42,0.08)";

  // Por debajo de las cabeceras de VIDKAR y por encima de la barra inferior.
  const drag = useCornerDrag({
    bounds: { bottom: height - insets.bottom - 84, left: 10 + insets.left, right: width - 10 - insets.right, top: insets.top + 64 },
    height: H,
    initial: { h: "r", v: "t" },
    onTap: expandCall,
    width: W,
  });

  const label = ended
    ? call.reason || "Llamada finalizada"
    : call.phase === "active" && call.startedAt
      ? fmtDuration(now - call.startedAt)
      : call.phase === "outgoing"
        ? "Llamando…"
        : "Conectando…";

  return (
    <View pointerEvents="box-none" style={styles.overlay}>
      <Animated.View pointerEvents="box-none" style={[styles.miniBox, { height: H, width: W }, drag.style]}>
        <GestureDetector gesture={drag.gesture}>
          <View collapsable={false} style={[styles.miniBody, showWindow && styles.miniBodyVideo]}>
            <Pressable accessibilityLabel="Ampliar llamada" onPress={expandCall} style={StyleSheet.absoluteFill} />
            {showWindow ? (
              <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                {hasRemote ? (
                  <VideoLayer mirror={false} remote stream={call.remoteStream} style={StyleSheet.absoluteFill} z={1} />
                ) : hasSelf ? (
                  <VideoLayer mirror={call.frontCamera} remote={false} stream={call.localStream} style={StyleSheet.absoluteFill} z={1} />
                ) : (
                  <View style={styles.miniNoVideo}>
                    <PersonAvatar jid={call.peerJid || ""} label={name} size={56} uri={avatarUri(contact)} />
                  </View>
                )}
                <LinearGradient colors={["rgba(0,0,0,0.45)", "transparent", "rgba(0,0,0,0.65)"]} locations={[0, 0.35, 1]} pointerEvents="none" style={StyleSheet.absoluteFill} />
                {hasRemote && hasSelf ? (
                  <View style={styles.miniSelf}>
                    <VideoLayer mirror={call.frontCamera} remote={false} stream={call.localStream} style={StyleSheet.absoluteFill} z={2} />
                  </View>
                ) : null}
                <Text numberOfLines={1} style={styles.miniName}>{name}</Text>
                <Text style={styles.miniTime}>{label}</Text>
              </View>
            ) : (
              <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Glass intensity={60} radius={PILL_H / 2} style={StyleSheet.absoluteFill} tint={tint}>
                <View style={[styles.pill, ended && { paddingRight: 14 }]}>
                  <PersonAvatar jid={call.peerJid || ""} label={name} size={42} uri={avatarUri(contact)} />
                  <View style={styles.pillTexts}>
                    <Text numberOfLines={1} style={[styles.pillName, { color: fg }]}>{name}</Text>
                    <Text numberOfLines={1} style={[styles.pillTime, { color: fgSoft }]}>{label}</Text>
                  </View>
                </View>
              </Glass>
              </View>
            )}
          </View>
        </GestureDetector>

        {/* botones siempre visibles (hermanos de la zona de arrastre) */}
        {!ended && !showWindow ? (
          <View pointerEvents="box-none" style={styles.pillActions}>
            {call.video ? (
              <PressableScale accessibilityLabel="Ver video" onPress={() => setBubble(false)} scaleTo={0.85}>
                <View style={[styles.pillBtn, { backgroundColor: chipBg }]}>
                  <MaterialCommunityIcons color={fg} name="video-outline" size={18} />
                </View>
              </PressableScale>
            ) : null}
            <PressableScale accessibilityLabel={call.micOn ? "Silenciar" : "Activar micrófono"} onPress={toggleMic} scaleTo={0.85}>
              <View style={[styles.pillBtn, { backgroundColor: !call.micOn ? fg : chipBg }]}>
                <MaterialCommunityIcons color={!call.micOn ? (theme.dark ? "#0f172a" : "#fff") : fg} name={call.micOn ? "microphone" : "microphone-off"} size={18} />
              </View>
            </PressableScale>
            <PressableScale accessibilityLabel="Colgar" onPress={() => hangup()} scaleTo={0.85}>
              <View style={[styles.pillBtn, styles.pillHang]}>
                <MaterialCommunityIcons color="#fff" name="phone-hangup" size={19} />
              </View>
            </PressableScale>
          </View>
        ) : null}
        {showWindow ? (
          <>
            <View pointerEvents="box-none" style={styles.winTop}>
              <PressableScale accessibilityLabel="Reducir a burbuja" onPress={() => setBubble(true)} scaleTo={0.85}>
                <View style={styles.winBtn}>
                  <MaterialCommunityIcons color="#fff" name="arrow-collapse" size={15} />
                </View>
              </PressableScale>
            </View>
            <View pointerEvents="box-none" style={styles.winBottom}>
              <PressableScale accessibilityLabel={call.micOn ? "Silenciar" : "Activar micrófono"} onPress={toggleMic} scaleTo={0.85}>
                <View style={[styles.winBtn, !call.micOn && styles.winBtnOn]}>
                  <MaterialCommunityIcons color={call.micOn ? "#fff" : "#0f172a"} name={call.micOn ? "microphone" : "microphone-off"} size={17} />
                </View>
              </PressableScale>
              <PressableScale accessibilityLabel="Colgar" onPress={() => hangup()} scaleTo={0.85}>
                <View style={[styles.winHang, styles.pillHang]}>
                  <MaterialCommunityIcons color="#fff" name="phone-hangup" size={22} />
                </View>
              </PressableScale>
              <PressableScale accessibilityLabel="Ampliar llamada" onPress={expandCall} scaleTo={0.85}>
                <View style={styles.winBtn}>
                  <MaterialCommunityIcons color="#fff" name="arrow-expand" size={17} />
                </View>
              </PressableScale>
            </View>
          </>
        ) : null}
      </Animated.View>
    </View>
  );
}

// Si la pantalla completa falla al dibujarse (p. ej. el modulo de video), no se pierde la
// llamada: se muestra una version minima, solo con foto, estado y botones.
class FullBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.warn("[todus] pantalla de llamada, modo seguro:", error?.message || error);
  }

  componentDidUpdate(prev) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    return this.state.failed ? <SafeCall call={this.props.call} contacts={this.props.contacts} /> : this.props.children;
  }
}

function SafeCall({ call, contacts }) {
  const insets = useSafeAreaInsets();
  const { contact, name } = useCallPeer(call, contacts);
  const now = useNow(call.phase === "active");
  const status =
    call.phase === "active" && call.startedAt ? fmtDuration(now - call.startedAt) : call.phase === "incoming" ? "Llamada entrante" : call.phase === "ended" ? call.reason || "Llamada finalizada" : "Conectando…";
  return (
    <View style={styles.fill}>
      <View style={[styles.root, { alignItems: "center", paddingBottom: insets.bottom + 24, paddingTop: insets.top + 60 }]}>
        <PersonAvatar jid={call.peerJid || ""} label={name} size={120} uri={avatarUri(contact)} />
        <Text style={styles.bigName}>{name}</Text>
        <Text style={styles.bigStatus}>{status}</Text>
        <View style={{ flex: 1 }} />
        {call.phase === "incoming" ? (
          <View style={styles.incomingRow}>
            <RoundButton color="#dc2626" icon="phone-hangup" label="Rechazar" onPress={rejectCall} size={72} />
            <RoundButton color="#16a34a" icon={call.video ? "video" : "phone"} label="Contestar" onPress={acceptCall} size={72} />
          </View>
        ) : call.phase !== "ended" ? (
          <View style={styles.incomingRow}>
            <RoundButton icon="chevron-down" label="Minimizar" onPress={() => setMinimized(true)} size={64} />
            <RoundButton active={!call.micOn} icon={call.micOn ? "microphone" : "microphone-off"} label="Silenciar" onPress={toggleMic} size={64} />
            <RoundButton color="#dc2626" icon="phone-hangup" label="Colgar" onPress={() => hangup()} size={64} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

// Atras (Android) en la pantalla completa: minimiza la llamada en vez de colgarla; mientras
// suena no hace nada (hay que contestar o rechazar). Solo "Colgar" termina la llamada.
function onBackInFullCall() {
  const { phase } = callStore.getSnapshot();
  if (phase === "outgoing" || phase === "connecting" || phase === "active") setMinimized(true);
}

// En Picture in Picture de Android el video se pinta en la vista de la actividad, sin Modal.
function PipCall({ call, contacts }) {
  const { contact, name } = useCallPeer(call, contacts);
  const hasRemote = canShowRemoteVideo(call);
  return (
    <View style={[StyleSheet.absoluteFill, styles.pip]}>
      {hasRemote ? (
        <VideoLayer mirror={false} remote stream={call.remoteStream} style={StyleSheet.absoluteFill} z={1} />
      ) : call.phase !== "active" && call.localStream && call.camOn && RTCView() ? (
        <VideoLayer mirror={call.frontCamera} remote={false} stream={call.localStream} style={StyleSheet.absoluteFill} z={1} />
      ) : (
        <PersonAvatar jid={call.peerJid || ""} label={name} size={64} uri={avatarUri(contact)} />
      )}
    </View>
  );
}

export default function TodusCallScreen({ contacts = [] }) {
  const call = useCallState();
  const inPip = useAndroidPip();
  const { height: windowHeight } = useWindowDimensions();
  // Minimizada: la llamada sigue y se puede navegar por VIDKAR; solo Colgar la termina.
  const full = call.phase !== "idle" && (!call.minimized || call.phase === "incoming");

  // Respaldo de Atras (Android) por si tras PiP el foco queda en la Activity y no en el Modal.
  React.useEffect(() => {
    if (!full) return undefined;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onBackInFullCall();
      return true;
    });
    return () => sub.remove();
  }, [full]);

  if (call.phase === "idle") return null;
  if (inPip && full) return <PipCall call={call} contacts={contacts} />;
  return (
    <>
      {!full ? <MiniCall call={call} contacts={contacts} /> : null}
      {/* La pantalla completa va en un Modal nativo: tiene su propia ventana, siempre ocupa
          toda la pantalla y queda por encima de cualquier pantalla, cabecera de cristal u hoja
          de VIDKAR. Dentro de la capa raiz se pintaba solo a medias (sin fondo ni botones). */}
      <Modal
        animationType="fade"
        hardwareAccelerated
        navigationBarTranslucent
        onRequestClose={onBackInFullCall}
        statusBarTranslucent
        supportedOrientations={["portrait", "portrait-upside-down", "landscape", "landscape-left", "landscape-right"]}
        transparent
        visible={full}
      >
        {full ? (
          // Android: el Modal a veces se queda con la medida inicial, sin las barras del sistema,
          // y se veia la app por debajo de la llamada.
          <GestureHandlerRootView style={[styles.fill, Platform.OS === "android" && { minHeight: windowHeight }]}>
            <FullBoundary call={call} contacts={contacts} resetKey={`${call.phase}-${call.video}`}>
              <FullCall call={call} contacts={contacts} />
            </FullBoundary>
          </GestureHandlerRootView>
        ) : null}
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  avatarArea: { alignItems: "center", left: 0, position: "absolute", right: 0, top: 0 },
  avatarBox: { alignItems: "center", height: 170, justifyContent: "center", width: 170 },
  badgeLight: { backgroundColor: "rgba(15,23,42,0.08)" },
  badge: { alignItems: "center", backgroundColor: "rgba(0,0,0,0.35)", borderRadius: 12, flexDirection: "row", gap: 6, marginTop: 10, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { color: "#fff", fontSize: 12, fontWeight: "600" },
  bigName: { color: "#fff", fontSize: 28, fontWeight: "800", letterSpacing: -0.5, marginTop: 18, paddingHorizontal: 24 },
  bigStatus: { color: "rgba(255,255,255,0.85)", fontSize: 15, marginTop: 6 },
  bottom: { alignItems: "center", bottom: 0, left: 0, position: "absolute", right: 0 },
  btnLabel: { color: "rgba(255,255,255,0.92)", fontSize: 11, fontWeight: "600", marginTop: 5 },
  btnWrap: { alignItems: "center", minWidth: 62 },
  controls: { paddingHorizontal: 10, paddingVertical: 12 },
  controlsRow: { flexDirection: "row", gap: 4 },
  endedPill: { alignItems: "center", backgroundColor: "rgba(220,38,38,0.85)", borderRadius: 22, flexDirection: "row", gap: 8, paddingHorizontal: 18, paddingVertical: 10 },
  endedText: { color: "#fff", fontWeight: "700" },
  fill: { flex: 1 },
  incomingRow: { flexDirection: "row", justifyContent: "space-around", width: "80%" },
  micOff: { alignItems: "center", backgroundColor: "rgba(0,0,0,0.45)", borderRadius: 14, height: 28, justifyContent: "center", left: 16, position: "absolute", width: 28 },
  miniBody: { borderRadius: PILL_H / 2, flex: 1, overflow: "hidden" },
  miniBodyVideo: { backgroundColor: "#0f172a", borderColor: "rgba(255,255,255,0.45)", borderRadius: 22, borderWidth: 1.5 },
  miniBox: { elevation: 8, left: 0, position: "absolute", shadowColor: "#000", shadowOffset: { height: 6, width: 0 }, shadowOpacity: 0.28, shadowRadius: 14, top: 0 },
  miniName: { color: "#fff", fontSize: 12, fontWeight: "800", left: 10, position: "absolute", right: 40, top: 12 },
  miniSelf: { backgroundColor: "#0f172a", borderColor: "rgba(255,255,255,0.7)", borderRadius: 10, borderWidth: 1.5, bottom: 56, height: 62, overflow: "hidden", position: "absolute", right: 6, width: 44 },
  miniNoVideo: { alignItems: "center", flex: 1, justifyContent: "center" },
  miniTime: { bottom: 62, color: "#fff", fontSize: 12, fontVariant: ["tabular-nums"], fontWeight: "700", left: 10, position: "absolute" },
  pill: { alignItems: "center", flex: 1, flexDirection: "row", gap: 9, paddingLeft: 10, paddingRight: 96 },
  pillActions: { alignItems: "center", bottom: 0, flexDirection: "row", gap: 6, justifyContent: "flex-end", paddingRight: 10, position: "absolute", right: 0, top: 0 },
  pillBtn: { alignItems: "center", borderRadius: 18, height: 36, justifyContent: "center", width: 36 },
  pillHang: { backgroundColor: "#dc2626" },
  pillName: { fontSize: 14, fontWeight: "800" },
  pillTexts: { flex: 1, minWidth: 0 },
  pillTime: { fontSize: 12, fontVariant: ["tabular-nums"], marginTop: 1 },
  winBottom: { alignItems: "center", bottom: 8, flexDirection: "row", gap: 8, justifyContent: "center", left: 0, position: "absolute", right: 0 },
  winBtn: { alignItems: "center", backgroundColor: "rgba(0,0,0,0.5)", borderRadius: 16, height: 32, justifyContent: "center", width: 32 },
  winBtnOn: { backgroundColor: "#fff" },
  winHang: { alignItems: "center", borderRadius: 23, height: 46, justifyContent: "center", width: 46 },
  winTop: { alignItems: "flex-end", position: "absolute", right: 6, top: 6 },
  minBtn: { height: 44, width: 44 },
  minHit: { alignItems: "center", height: 44, justifyContent: "center", width: 44 },
  pip: { alignItems: "center", backgroundColor: "#0b1220", justifyContent: "center" },
  overlay: { ...StyleSheet.absoluteFillObject, elevation: 9999, zIndex: 9999 },
  root: { backgroundColor: "#020617", flex: 1 },
  round: { alignItems: "center", justifyContent: "center" },
  status: { color: "rgba(255,255,255,0.85)", fontSize: 13, fontVariant: ["tabular-nums"] },
  statusRow: { alignItems: "center", flexDirection: "row", gap: 5, marginTop: 2 },
  tile: { backgroundColor: "#0f172a", borderColor: "rgba(255,255,255,0.55)", borderRadius: 18, borderWidth: 1.5, left: 0, overflow: "hidden", position: "absolute", top: 0 },
  tileOff: { alignItems: "center", flex: 1, justifyContent: "center" },
  titleBox: { alignItems: "center", flex: 1, paddingHorizontal: 8 },
  titleName: { color: "#fff", fontSize: 18, fontWeight: "800" },
  topBar: { alignItems: "center", flexDirection: "row", left: 0, paddingHorizontal: 12, position: "absolute", right: 0, top: 0 },
  wave: { backgroundColor: "rgba(94,234,212,0.35)", position: "absolute" },
});
