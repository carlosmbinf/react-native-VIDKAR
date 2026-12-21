import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { createAudioPlayer, setAudioModeAsync } from "expo-audio";
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { ActivityIndicator, Image, Linking, Platform, StyleSheet, View } from "react-native";
import { Text, useTheme } from "react-native-paper";
import Animated, { FadeIn, ZoomIn } from "react-native-reanimated";

import { PressableScale, TODUS_GRADIENT } from "./TodusUi";
import { avatarColor, fmtTime } from "./todusFormat";
import { fmtBytes, fmtDuration, mediaUri, saveAndShareMedia } from "./todusMedia";

const MAX_W = 240;

/** Tamaño de una miniatura respetando la proporcion original. */
function fitSize(w, h, max = MAX_W) {
  if (!w || !h) return { width: max, height: max * 0.75 };
  const r = w / h;
  if (r >= 1) return { width: max, height: Math.max(90, max / r) };
  return { width: Math.max(140, (max * 1.25) * r), height: max * 1.25 };
}

function StateIcon({ state, color }) {
  if (state === "pending") return <MaterialCommunityIcons color={color} name="clock-outline" size={13} />;
  if (state === "sent") return <MaterialCommunityIcons color={color} name="check" size={14} />;
  if (state === "read") return <MaterialCommunityIcons color="#7dd3fc" name="check-all" size={15} />;
  return <MaterialCommunityIcons color={color} name="check-all" size={14} />;
}

// ---- reproductor de notas de voz / audio --------------------------------------
// El servidor convierte a AAC/MP4 lo que iOS no reproduce (las notas de voz del APK
// oficial son 3GP/AMR-WB). `?a=2` evita reutilizar respuestas antiguas en cache.
let activePlayer = null; // solo suena uno a la vez
const LOAD_TIMEOUT_MS = 20000;
const RATES = [1, 1.5, 2];

// Forma de onda decorativa y estable por mensaje (toDus no manda las muestras reales).
function waveBars(seed, n) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619) >>> 0;
  const out = [];
  for (let i = 0; i < n; i++) {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    const base = 0.25 + ((h >>> 8) % 1000) / 1000 * 0.75;
    out.push(base * (0.55 + 0.45 * Math.sin((i / n) * Math.PI)));
  }
  return out;
}

// Reproduccion normal por el altavoz: si antes se grabo una nota o hubo una llamada, iOS
// queda en modo grabacion/auricular y el audio sale bajito por el auricular.
const playbackMode = () =>
  setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, shouldRouteThroughEarpiece: false, interruptionMode: "duckOthers" }).catch(() => {});

function AudioBubble({ uri, duration, mine, voice, seed = "" }) {
  const theme = useTheme();
  const [status, setStatus] = React.useState("idle"); // idle | loading | playing | paused | error
  const [pos, setPos] = React.useState(0);
  const [total, setTotal] = React.useState(Number(duration) || 0);
  const [barW, setBarW] = React.useState(0);
  const [rate, setRate] = React.useState(1);
  const playerRef = React.useRef(null);
  const timeoutRef = React.useRef(null);
  const wantRef = React.useRef(false); // el usuario pidio reproducir
  const wasPlayingRef = React.useRef(false);
  const src = uri ? `${uri}?a=2` : undefined;

  const release = React.useCallback(() => {
    clearTimeout(timeoutRef.current);
    const p = playerRef.current;
    playerRef.current = null;
    if (!p) return;
    if (activePlayer === p) activePlayer = null;
    try {
      p.remove();
    } catch {
      // ya liberado
    }
  }, []);

  React.useEffect(() => release, [release]);

  const ensurePlayer = () => {
    if (playerRef.current) return playerRef.current;
    const p = createAudioPlayer({ uri: src }, { updateInterval: 200 });
    playerRef.current = p;
    p.addListener("playbackStatusUpdate", (st) => {
      if (playerRef.current !== p) return;
      if (st.isLoaded) clearTimeout(timeoutRef.current);
      const d = st.duration > 0 ? st.duration : 0;
      if (d) setTotal(d);
      const t = st.currentTime || 0;
      setPos(t);
      if (st.didJustFinish) {
        wantRef.current = false;
        wasPlayingRef.current = false;
        p.pause();
        p.seekTo(0);
        setPos(0);
        setStatus("paused");
        return;
      }
      if (st.isLoaded && st.playing) {
        wasPlayingRef.current = true;
        setStatus(st.isBuffering ? "loading" : "playing");
      } else if (st.isLoaded && (!wantRef.current || wasPlayingRef.current)) {
        // Pausa del usuario o del sistema (otra app, llamada): queda en pausa, no "cargando".
        wantRef.current = false;
        wasPlayingRef.current = false;
        setStatus("paused");
      }
    });
    return p;
  };

  const toggle = async () => {
    if (!src) return;
    if (status === "playing" || status === "loading") {
      const p = playerRef.current;
      wantRef.current = false;
      wasPlayingRef.current = false;
      p?.pause();
      clearTimeout(timeoutRef.current);
      setStatus("paused");
      return;
    }
    if (status === "error") release();
    await playbackMode();
    const p = ensurePlayer();
    if (activePlayer && activePlayer !== p) {
      try {
        activePlayer.pause();
      } catch {
        // liberado
      }
    }
    activePlayer = p;
    wantRef.current = true;
    wasPlayingRef.current = false;
    if (rate !== 1) {
      try {
        p.setPlaybackRate(rate);
      } catch {
        // se reintenta al siguiente cambio
      }
    }
    if (!p.isLoaded) {
      setStatus("loading");
      clearTimeout(timeoutRef.current);
      // Si no carga (red caida o formato no soportado) no se queda "pausado" en 0:00.
      timeoutRef.current = setTimeout(() => {
        if (playerRef.current === p && !p.isLoaded) {
          release();
          setStatus("error");
        }
      }, LOAD_TIMEOUT_MS);
    }
    p.play();
  };

  const seek = (e) => {
    const p = playerRef.current;
    if (!p || !total || !barW) return;
    const ratio = Math.max(0, Math.min(1, e.nativeEvent.locationX / barW));
    p.seekTo(ratio * total);
    setPos(ratio * total);
  };

  const cycleRate = () => {
    const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
    setRate(next);
    try {
      playerRef.current?.setPlaybackRate(next);
    } catch {
      // aun no cargado: se aplica al reproducir
    }
  };

  const fg = mine ? "#fff" : theme.colors.onSurface;
  const accent = mine ? "#fff" : "#0d9488";
  const dim = mine ? "rgba(255,255,255,0.4)" : theme.colors.outlineVariant;
  const playing = status === "playing";
  const icon = status === "error" ? "reload" : playing ? "pause" : "play";
  const label = status === "error" ? "No se pudo reproducir. Toca para reintentar" : playing ? "Pausar" : "Reproducir";
  const ratio = total ? Math.min(1, pos / total) : 0;
  const bars = React.useMemo(() => waveBars(seed, 30), [seed]);
  const started = playing || pos > 0.05;
  return (
    <View style={styles.audio}>
      <PressableScale accessibilityLabel={label} onPress={toggle} scaleTo={0.88}>
        <View style={[styles.playBtn, { backgroundColor: mine ? "rgba(255,255,255,0.24)" : "#0d948824" }]}>
          {status === "loading" ? <ActivityIndicator color={accent} size="small" /> : <MaterialCommunityIcons color={status === "error" ? "#dc2626" : accent} name={icon} size={26} />}
        </View>
      </PressableScale>
      <View style={styles.audioBody}>
        <View
          onLayout={(e) => setBarW(e.nativeEvent.layout.width)}
          onResponderRelease={seek}
          onStartShouldSetResponder={() => !!playerRef.current?.isLoaded}
          style={styles.wave}
        >
          {bars.map((h, i) => (
            <View key={i} style={[styles.waveBar, { backgroundColor: (i + 0.5) / bars.length <= ratio ? accent : dim, height: 4 + h * 20 }]} />
          ))}
        </View>
        <View style={styles.audioMeta}>
          <Text style={{ color: status === "error" ? "#dc2626" : fg, fontSize: 11, fontVariant: ["tabular-nums"], opacity: 0.85 }}>
            {status === "error" ? "No se pudo reproducir" : fmtDuration(started ? pos : total)}
          </Text>
          {started && status !== "error" ? (
            <PressableScale accessibilityLabel="Velocidad de reproducción" onPress={cycleRate} scaleTo={0.9}>
              <View style={[styles.rateChip, { backgroundColor: mine ? "rgba(255,255,255,0.24)" : "#0d948822" }]}>
                <Text style={{ color: fg, fontSize: 10, fontWeight: "800" }}>{rate}×</Text>
              </View>
            </PressableScale>
          ) : (
            <MaterialCommunityIcons color={fg} name={voice ? "microphone" : "music-note"} size={12} style={{ opacity: 0.6 }} />
          )}
        </View>
      </View>
    </View>
  );
}

// ---- contenido segun el tipo ----------------------------------------------------
/** Archivo: se descarga con su nombre real y se abre el menu para guardarlo o abrirlo. */
function FileBubble({ item, mine, fg }) {
  const theme = useTheme();
  const m = item.media || {};
  const [state, setState] = React.useState("idle"); // idle | loading | error
  const open = async () => {
    if (state === "loading") return;
    setState("loading");
    try {
      await saveAndShareMedia(item);
      setState("idle");
    } catch {
      setState("error");
    }
  };
  let hint = fmtBytes(m.size) || "Toca para guardar o abrir";
  if (state === "loading") hint = "Descargando…";
  if (state === "error") hint = "No se pudo descargar. Toca para reintentar";
  return (
    <PressableScale onPress={open} scaleTo={0.97}>
      <View style={[styles.file, { backgroundColor: mine ? "rgba(255,255,255,0.16)" : theme.dark ? "#0f172a55" : "#ffffffaa" }]}>
        <View style={styles.fileIcon}>
          <MaterialCommunityIcons color="#fff" name="file-document-outline" size={22} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={2} style={{ color: fg, fontWeight: "700" }}>{m.name || "Archivo"}</Text>
          <Text style={{ color: state === "error" ? "#dc2626" : fg, fontSize: 11, opacity: 0.75 }}>{hint}</Text>
        </View>
        {state === "loading" ? <ActivityIndicator color={fg} size="small" /> : <MaterialCommunityIcons color={fg} name="download-outline" size={20} />}
      </View>
    </PressableScale>
  );
}

function MediaContent({ item, mine, onOpenMedia }) {
  const theme = useTheme();
  const m = item.media || {};
  const uri = mediaUri(item.mediaKey);
  const fg = mine ? "#fff" : theme.colors.onSurface;
  switch (item.kind) {
    case "image":
    case "gif": {
      const size = fitSize(m.width, m.height);
      return (
        <PressableScale onPress={() => onOpenMedia?.(item)} scaleTo={0.98}>
          <View style={[styles.mediaBox, size, { backgroundColor: theme.dark ? "#1f2937" : "#e2e8f0" }]}>
            {uri ? <Image resizeMode="cover" source={{ uri }} style={StyleSheet.absoluteFill} /> : null}
            {item.kind === "gif" ? (
              <View style={styles.gifTag}>
                <Text style={styles.gifText}>GIF</Text>
              </View>
            ) : null}
          </View>
        </PressableScale>
      );
    }
    case "video": {
      const size = fitSize(m.width, m.height);
      // Poster: primer fotograma generado por el servidor (ffmpeg) para tener miniatura real.
      const poster = uri ? `${uri}?poster=1` : undefined;
      return (
        <PressableScale onPress={() => onOpenMedia?.(item)} scaleTo={0.98}>
          <View style={[styles.mediaBox, size, { backgroundColor: "#0f172a" }]}>
            {poster ? <Image resizeMode="cover" source={{ uri: poster }} style={StyleSheet.absoluteFill} /> : null}
            <LinearGradient colors={["transparent", "rgba(0,0,0,0.5)"]} pointerEvents="none" style={styles.videoShade} />
            <View style={styles.playOverlay}>
              <MaterialCommunityIcons color="#fff" name="play" size={34} style={{ marginLeft: 3 }} />
            </View>
            <View style={styles.videoInfo}>
              <MaterialCommunityIcons color="#fff" name="video-outline" size={14} />
              <Text style={styles.videoText}>{m.duration ? fmtDuration(m.duration) : fmtBytes(m.size)}</Text>
            </View>
          </View>
        </PressableScale>
      );
    }
    case "voice":
    case "audio":
      return <AudioBubble duration={m.duration} mine={mine} seed={String(item.mediaKey || item._id || "")} uri={uri} voice={item.kind === "voice"} />;
    case "sticker":
      // Los stickers animados (Lottie .tgs/.json) necesitan un reproductor propio: se avisa.
      if (/\.(tgs|json)$/i.test(m.name || "")) {
        return (
          <View style={styles.animSticker}>
            <Text style={{ fontSize: 34 }}>✨</Text>
            <Text style={{ color: fg, fontSize: 12, opacity: 0.8 }}>Sticker animado</Text>
          </View>
        );
      }
      return uri ? <Image resizeMode="contain" source={{ uri }} style={styles.sticker} /> : <Text style={{ color: fg }}>Sticker</Text>;
    case "file":
      return <FileBubble fg={fg} item={item} mine={mine} />;
    case "location": {
      const map = mediaUri(item.mapKey);
      const { lat, lon } = item.location || {};
      const open = () =>
        Linking.openURL(Platform.OS === "ios" ? `http://maps.apple.com/?ll=${lat},${lon}` : `geo:${lat},${lon}?q=${lat},${lon}`).catch(() =>
          Linking.openURL(`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=16/${lat}/${lon}`)
        );
      return (
        <PressableScale onPress={open} scaleTo={0.98}>
          <View style={[styles.mediaBox, { width: MAX_W, height: 150, backgroundColor: theme.dark ? "#1f2937" : "#e2e8f0" }]}>
            {map ? <Image resizeMode="cover" source={{ uri: map }} style={StyleSheet.absoluteFill} /> : null}
            <View style={styles.pin}>
              <MaterialCommunityIcons color="#dc2626" name="map-marker" size={34} />
            </View>
          </View>
          <Text style={{ color: fg, fontSize: 12, marginTop: 4, opacity: 0.85 }}>📍 Ubicación compartida</Text>
        </PressableScale>
      );
    }
    case "contact": {
      const c = item.contactCard || {};
      return (
        <View style={[styles.file, { backgroundColor: mine ? "rgba(255,255,255,0.16)" : theme.dark ? "#0f172a55" : "#ffffffaa" }]}>
          <View style={[styles.fileIcon, { backgroundColor: avatarColor(c.number) }]}>
            <MaterialCommunityIcons color="#fff" name="account" size={22} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ color: fg, fontWeight: "700" }}>{c.name || c.number}</Text>
            <Text style={{ color: fg, fontSize: 12, opacity: 0.8 }}>{c.number}</Text>
          </View>
          <PressableScale onPress={() => Linking.openURL(`tel:${c.number}`)} scaleTo={0.85}>
            <MaterialCommunityIcons color={fg} name="phone-outline" size={20} />
          </PressableScale>
        </View>
      );
    }
    default:
      return null;
  }
}

function LinkCard({ link, mine }) {
  const theme = useTheme();
  if (!link || !(link.title || link.description)) return null;
  const fg = mine ? "#fff" : theme.colors.onSurface;
  return (
    <PressableScale onPress={() => link.url && Linking.openURL(link.url)} scaleTo={0.98}>
      <View style={[styles.link, { borderLeftColor: mine ? "#fff" : "#0d9488", backgroundColor: mine ? "rgba(255,255,255,0.14)" : theme.dark ? "#0f172a55" : "#ffffffaa" }]}>
        {link.site_name ? <Text style={{ color: fg, fontSize: 11, fontWeight: "800", opacity: 0.8 }}>{link.site_name}</Text> : null}
        {link.title ? <Text numberOfLines={2} style={{ color: fg, fontWeight: "700" }}>{link.title}</Text> : null}
        {link.description ? <Text numberOfLines={3} style={{ color: fg, fontSize: 12, opacity: 0.85 }}>{link.description}</Text> : null}
      </View>
    </PressableScale>
  );
}

/** Texto con menciones resaltadas. */
function RichText({ body, mentions, color, nameOf }) {
  if (!mentions?.length) return <Text style={{ color, fontSize: 15 }}>{body}</Text>;
  const parts = [];
  let cursor = 0;
  [...mentions].sort((a, b) => a.offset - b.offset).forEach((m, i) => {
    if (m.offset < cursor) return;
    if (m.offset > cursor) parts.push(<Text key={`t${i}`}>{body.slice(cursor, m.offset)}</Text>);
    parts.push(
      <Text key={`m${i}`} style={{ fontWeight: "800", textDecorationLine: "underline" }}>
        {body.slice(m.offset, m.offset + m.length) || `@${nameOf?.(m.user) || ""}`}
      </Text>
    );
    cursor = m.offset + m.length;
  });
  if (cursor < body.length) parts.push(<Text key="end">{body.slice(cursor)}</Text>);
  return <Text style={{ color, fontSize: 15 }}>{parts}</Text>;
}

export function ReactionsRow({ reactions, mine, onPress }) {
  const theme = useTheme();
  if (!reactions?.length) return null;
  const counts = new Map();
  reactions.forEach((r) => counts.set(r.emoji, (counts.get(r.emoji) || 0) + 1));
  return (
    <Animated.View entering={ZoomIn.duration(200)} style={[styles.reactions, mine ? styles.reactionsMine : styles.reactionsTheirs]}>
      <PressableScale onPress={onPress} scaleTo={0.9}>
        <View style={[styles.reactionPill, { backgroundColor: theme.colors.elevation.level3, borderColor: theme.colors.background }]}>
          {[...counts.entries()].slice(0, 4).map(([emoji, n]) => (
            <Text key={emoji} style={styles.reactionText}>
              {emoji}
              {n > 1 ? <Text style={{ color: theme.colors.onSurfaceVariant, fontSize: 11 }}> {n}</Text> : null}
            </Text>
          ))}
        </View>
      </PressableScale>
    </Animated.View>
  );
}

/**
 * Burbuja de un mensaje de toDus: texto, adjuntos, cita, reenviado, editado, borrado,
 * reacciones y estado (pendiente / enviado / entregado / leido).
 */
export default function MessageBubble({ item, mine, lastOfRun, showName, senderName, nameOf, onLongPress, onOpenMedia, onPressReply, highlighted, maxWidth }) {
  const theme = useTheme();
  const fg = mine ? "#fff" : theme.colors.onSurface;
  const sticker = item.kind === "sticker";
  const mediaOnly = !item.body && ["image", "gif", "video", "sticker"].includes(item.kind);
  const time = (
    <View style={[styles.meta, mediaOnly && styles.metaOverlay]}>
      {item.edited && !item.deleted ? <Text style={[styles.time, { color: mine || mediaOnly ? "rgba(255,255,255,0.85)" : theme.colors.outline }]}>editado</Text> : null}
      <Text style={[styles.time, { color: mine || mediaOnly ? "rgba(255,255,255,0.85)" : theme.colors.outline }]}>{fmtTime(item.timestamp)}</Text>
      {mine ? <StateIcon color="rgba(255,255,255,0.9)" state={item.state} /> : null}
    </View>
  );

  const inner = item.deleted ? (
    <View style={styles.deletedRow}>
      <MaterialCommunityIcons color={fg} name="cancel" size={14} style={{ opacity: 0.7 }} />
      <Text style={{ color: fg, fontStyle: "italic", opacity: 0.75 }}>Mensaje eliminado</Text>
      {time}
    </View>
  ) : (
    <>
      {showName ? <Text style={{ color: avatarColor(item.senderJid), fontSize: 12, fontWeight: "800", marginBottom: 2 }}>{senderName}</Text> : null}
      {item.forwardedFrom ? (
        <View style={styles.forwarded}>
          <MaterialCommunityIcons color={fg} name="share-outline" size={13} style={{ opacity: 0.75 }} />
          <Text style={{ color: fg, fontSize: 11, fontStyle: "italic", opacity: 0.75 }}>Reenviado</Text>
        </View>
      ) : null}
      {item.replyTo ? (
        <PressableScale onPress={() => onPressReply?.(item.replyTo.id)} scaleTo={0.98}>
          <View style={[styles.quote, { borderLeftColor: mine ? "#fff" : avatarColor(item.replyTo.senderJid), backgroundColor: mine ? "rgba(255,255,255,0.16)" : theme.dark ? "#0f172a55" : "#0f766e12" }]}>
            <Text numberOfLines={1} style={{ color: mine ? "#fff" : avatarColor(item.replyTo.senderJid), fontSize: 12, fontWeight: "800" }}>
              {nameOf?.(item.replyTo.senderJid) || "Mensaje"}
            </Text>
            <Text numberOfLines={2} style={{ color: fg, fontSize: 13, opacity: 0.85 }}>{item.replyTo.body || "…"}</Text>
          </View>
        </PressableScale>
      ) : null}
      {item.kind && item.kind !== "text" ? <MediaContent item={item} mine={mine} onOpenMedia={onOpenMedia} /> : null}
      {item.body ? <RichText body={item.body} color={fg} mentions={item.mentions} nameOf={nameOf} /> : null}
      {item.link ? <LinkCard link={item.link} mine={mine} /> : null}
      {time}
    </>
  );

  const bubbleStyle = [
    styles.bubble,
    mediaOnly && styles.bubbleMedia,
    lastOfRun && (mine ? styles.tailMine : styles.tailTheirs),
    highlighted && styles.highlight,
  ];
  return (
    <View style={{ alignItems: mine ? "flex-end" : "flex-start", maxWidth: maxWidth || "82%" }}>
      <PressableScale haptic={false} onLongPress={() => onLongPress?.(item)} onPress={() => {}} scaleTo={0.985}>
        {sticker && !item.deleted ? (
          <View style={styles.stickerWrap}>
            {inner}
          </View>
        ) : mine ? (
          <LinearGradient colors={TODUS_GRADIENT} end={{ x: 1, y: 1 }} start={{ x: 0, y: 0 }} style={bubbleStyle}>
            {inner}
          </LinearGradient>
        ) : (
          <View style={[...bubbleStyle, { backgroundColor: theme.colors.surfaceVariant }]}>{inner}</View>
        )}
      </PressableScale>
      <ReactionsRow mine={mine} onPress={() => onLongPress?.(item)} reactions={item.reactions} />
    </View>
  );
}

export function UploadingBubble({ label, kind }) {
  return (
    <Animated.View entering={FadeIn.duration(200)} style={[styles.bubble, styles.uploading]}>
      <MaterialCommunityIcons color="#fff" name={kind === "voice" ? "microphone" : "cloud-upload-outline"} size={16} />
      <Text style={{ color: "#fff", fontSize: 13 }}>{label}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  audio: { alignItems: "center", flexDirection: "row", gap: 10, minWidth: 230, paddingVertical: 2 },
  audioBody: { flex: 1, gap: 2 },
  audioMeta: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  rateChip: { borderRadius: 10, paddingHorizontal: 7, paddingVertical: 1 },
  wave: { alignItems: "center", flexDirection: "row", gap: 2, height: 30, justifyContent: "space-between" },
  waveBar: { borderRadius: 2, width: 3 },
  bubble: { borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8 },
  bubbleMedia: { padding: 4 },
  deletedRow: { alignItems: "center", flexDirection: "row", gap: 6 },
  file: { alignItems: "center", borderRadius: 14, flexDirection: "row", gap: 10, marginBottom: 4, minWidth: 210, padding: 10 },
  fileIcon: { alignItems: "center", backgroundColor: "#0d9488", borderRadius: 12, height: 40, justifyContent: "center", width: 40 },
  forwarded: { alignItems: "center", flexDirection: "row", gap: 4, marginBottom: 2 },
  gifTag: { backgroundColor: "rgba(0,0,0,0.55)", borderRadius: 6, left: 8, paddingHorizontal: 6, paddingVertical: 2, position: "absolute", top: 8 },
  gifText: { color: "#fff", fontSize: 10, fontWeight: "800" },
  highlight: { borderColor: "#fbbf24", borderWidth: 2 },
  link: { borderLeftWidth: 3, borderRadius: 10, gap: 2, marginTop: 6, padding: 8 },
  mediaBox: { alignItems: "center", borderRadius: 14, justifyContent: "center", overflow: "hidden" },
  meta: { alignItems: "center", alignSelf: "flex-end", flexDirection: "row", gap: 4, marginTop: 2 },
  metaOverlay: { backgroundColor: "rgba(0,0,0,0.45)", borderRadius: 10, bottom: 8, paddingHorizontal: 6, paddingVertical: 2, position: "absolute", right: 8 },
  pin: { marginTop: -18 },
  playBtn: { alignItems: "center", borderRadius: 24, height: 46, justifyContent: "center", width: 46 },
  playOverlay: { alignItems: "center", backgroundColor: "rgba(0,0,0,0.42)", borderColor: "rgba(255,255,255,0.5)", borderRadius: 30, borderWidth: 1.5, height: 60, justifyContent: "center", width: 60 },
  animSticker: { alignItems: "center", gap: 4, height: 110, justifyContent: "center", width: 130 },
  videoShade: { bottom: 0, height: 60, left: 0, position: "absolute", right: 0 },
  quote: { borderLeftWidth: 3, borderRadius: 10, marginBottom: 4, paddingHorizontal: 8, paddingVertical: 5 },
  reactionPill: { borderRadius: 14, borderWidth: 2, flexDirection: "row", gap: 2, paddingHorizontal: 6, paddingVertical: 1 },
  reactionText: { fontSize: 14 },
  reactions: { marginTop: -8, zIndex: 2 },
  reactionsMine: { alignSelf: "flex-end", marginRight: 8 },
  reactionsTheirs: { alignSelf: "flex-start", marginLeft: 8 },
  sticker: { height: 140, width: 140 },
  stickerWrap: { padding: 2 },
  tailMine: { borderBottomRightRadius: 5 },
  tailTheirs: { borderBottomLeftRadius: 5 },
  time: { fontSize: 10 },
  uploading: { alignItems: "center", alignSelf: "flex-end", backgroundColor: "#0d9488aa", flexDirection: "row", gap: 8 },
  videoInfo: { alignItems: "center", backgroundColor: "rgba(0,0,0,0.5)", borderRadius: 8, bottom: 8, flexDirection: "row", gap: 4, left: 8, paddingHorizontal: 6, paddingVertical: 2, position: "absolute" },
  videoText: { color: "#fff", fontSize: 11, fontWeight: "700" },
});
