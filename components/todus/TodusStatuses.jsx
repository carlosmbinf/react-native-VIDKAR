import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { ActivityIndicator, Image, Modal, ScrollView, StatusBar, StyleSheet, TextInput, View, useWindowDimensions } from "react-native";
import { Text, useTheme } from "react-native-paper";
import Animated, { FadeIn, ZoomIn, cancelAnimation, runOnJS, useAnimatedStyle, useSharedValue, withTiming, Easing } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { avatarUri } from "./todusAvatar";
import { SheetFrame, SheetList, useConfirmSheet } from "./TodusSheets";
import { PersonAvatar, PressableScale, TODUS_GRADIENT, tap } from "./TodusUi";
import { peerLabel } from "./todusFormat";
import { QUICK_REACTIONS, argbToHex, hexToArgb, mediaUri, uploadTodusFile } from "./todusMedia";
import { useAndroidPip } from "./useAndroidPip";
import { callTodus, todusErrorMessage } from "./useTodusAccess";

const { VLCPlayer } = require("react-native-vlc-media-player");

const SHOW_MS = 24 * 3600 * 1000;
const STEP_MS = 5000;
export const STATUS_COLORS = ["#0d9488", "#7c3aed", "#db2777", "#ea580c", "#2563eb", "#16a34a", "#0f172a", "#ca8a04"];
const FONTS = [
  { fontWeight: "800" },
  { fontFamily: "serif", fontWeight: "700" },
  { fontFamily: "monospace", fontWeight: "700" },
  { fontStyle: "italic", fontWeight: "700" },
  { fontWeight: "300" },
];

export function agoLabel(ts) {
  const m = Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 60000));
  if (m < 1) return "ahora";
  if (m < 60) return `hace ${m} min`;
  return `hace ${Math.floor(m / 60)} h`;
}

/** Agrupa los estados vigentes (24 h) por autor: los mios aparte y los no vistos primero. */
export function groupStatuses(statuses) {
  const now = Date.now();
  const live = (statuses || []).filter((s) => now - new Date(s.createdAt).getTime() < SHOW_MS && !s.failed);
  const mine = live.filter((s) => s.mine).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const by = new Map();
  live.filter((s) => !s.mine).forEach((s) => {
    const list = by.get(s.ownerJid) || [];
    list.push(s);
    by.set(s.ownerJid, list);
  });
  const others = [...by.entries()].map(([jid, list]) => {
    list.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    return { jid, list, unseen: list.some((s) => !s.seen), last: list[list.length - 1].createdAt };
  });
  others.sort((a, b) => (a.unseen !== b.unseen ? (a.unseen ? -1 : 1) : new Date(b.last) - new Date(a.last)));
  return { mine, others };
}

/** Anillo segmentado alrededor del avatar (uno por estado). */
function StatusRing({ children, count, unseen, size }) {
  return (
    <View style={{ alignItems: "center", height: size + 8, justifyContent: "center", width: size + 8 }}>
      {count ? (
        unseen ? (
          <LinearGradient colors={["#f59e0b", "#db2777", "#7c3aed"]} end={{ x: 1, y: 1 }} start={{ x: 0, y: 0 }} style={[StyleSheet.absoluteFill, { borderRadius: (size + 8) / 2 }]} />
        ) : (
          <View style={[StyleSheet.absoluteFill, { borderColor: "#94a3b8", borderRadius: (size + 8) / 2, borderWidth: 2 }]} />
        )
      ) : null}
      <View style={{ backgroundColor: "transparent", borderRadius: (size + 4) / 2, padding: 2 }}>{children}</View>
    </View>
  );
}

// ---- visor ------------------------------------------------------------------------------

function ProgressBars({ count, index, progress }) {
  const fill = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));
  return (
    <View style={styles.bars}>
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={styles.bar}>
          {i < index ? <View style={[styles.barFill, { width: "100%" }]} /> : i === index ? <Animated.View style={[styles.barFill, fill]} /> : null}
        </View>
      ))}
    </View>
  );
}

function StatusBody({ status, onReady }) {
  const { width, height } = useWindowDimensions();
  if (status.kind === "text") {
    return (
      <View style={[styles.textStatus, { backgroundColor: argbToHex(status.backgroundColor ?? hexToArgb(STATUS_COLORS[0])) }]}>
        <Text style={[styles.textStatusText, FONTS[status.fontType || 0] || FONTS[0]]}>{status.text}</Text>
      </View>
    );
  }
  const uri = mediaUri(status.mediaKey);
  if (status.kind === "video") {
    if (status.processing || !uri) {
      return (
        <View style={styles.center}>
          {status.thumbKey ? <Image blurRadius={8} source={{ uri: mediaUri(status.thumbKey) }} style={StyleSheet.absoluteFill} /> : null}
          <ActivityIndicator color="#fff" />
          <Text style={{ color: "#fff", marginTop: 10 }}>toDus está procesando el vídeo…</Text>
        </View>
      );
    }
    return <VLCPlayer autoplay onPlaying={onReady} resizeMode="contain" source={{ uri, initType: 2 }} style={{ width, height }} />;
  }
  return (
    <View style={styles.center}>
      {status.thumbKey ? <Image blurRadius={10} source={{ uri: mediaUri(status.thumbKey) }} style={StyleSheet.absoluteFill} /> : null}
      {uri ? <Image onLoadEnd={onReady} resizeMode="contain" source={{ uri }} style={{ width, height }} /> : null}
    </View>
  );
}

/**
 * Visor de estados a pantalla completa. `groups` = [{ jid, list }]; avanza solo,
 * toque a izquierda/derecha para navegar y mantener pulsado para pausar.
 */
export function StatusViewer({ groups, start, onClose, nameOf, avatarOf, myJid }) {
  const inPip = useAndroidPip();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [pos, setPos] = React.useState(start || { g: 0, i: 0 });
  const [ready, setReady] = React.useState(false);
  const [viewsOpen, setViewsOpen] = React.useState(false);
  const [sent, setSent] = React.useState("");
  const [following, setFollowing] = React.useState(true);
  const [confirm, confirmNode] = useConfirmSheet();
  const progress = useSharedValue(0);
  const remaining = React.useRef(STEP_MS);
  const visible = !!groups?.length && !!start;

  React.useEffect(() => {
    if (start) setPos(start);
  }, [start]);

  const group = groups?.[pos.g];
  const status = group?.list?.[pos.i];
  const mine = status?.mine;
  const duration = status?.kind === "video" ? Math.max(STEP_MS, (status.duration || 15) * 1000) : STEP_MS;

  const next = React.useCallback(() => {
    setPos((p) => {
      const g = groups?.[p.g];
      if (g && p.i < g.list.length - 1) return { g: p.g, i: p.i + 1 };
      if (groups && p.g < groups.length - 1) return { g: p.g + 1, i: 0 };
      setTimeout(onClose, 0);
      return p;
    });
  }, [groups, onClose]);

  const prev = () =>
    setPos((p) => {
      if (p.i > 0) return { g: p.g, i: p.i - 1 };
      if (p.g > 0) return { g: p.g - 1, i: groups[p.g - 1].list.length - 1 };
      return p;
    });

  const run = React.useCallback(
    (ms) => {
      progress.value = withTiming(1, { duration: ms, easing: Easing.linear }, (done) => {
        if (done) runOnJS(next)();
      });
    },
    [next, progress]
  );

  // Arranca la barra al mostrar cada estado (texto: al instante; medios: al cargar).
  React.useEffect(() => {
    if (!status) return;
    cancelAnimation(progress);
    progress.value = 0;
    remaining.current = duration;
    setSent("");
    setReady(status.kind === "text" || status.processing);
    if (!mine && !status.seen) callTodus("todus.status.seen", status.statusId, "").catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status?.statusId]);

  React.useEffect(() => {
    if (status && ready && !viewsOpen) run(remaining.current);
    return () => cancelAnimation(progress);
  }, [ready, viewsOpen, status, run, progress]);

  React.useEffect(() => {
    if (!group || mine) return;
    callTodus("todus.status.followInfo", group.jid)
      .then((r) => setFollowing(r?.following !== false))
      .catch(() => {});
  }, [group, mine]);

  const pause = () => {
    cancelAnimation(progress);
    remaining.current = Math.max(300, duration * (1 - progress.value));
  };
  const resume = () => run(remaining.current);

  const react = (emoji) => {
    tap();
    setSent(emoji);
    callTodus("todus.status.seen", status.statusId, emoji).catch(() => {});
  };

  const remove = () => {
    pause();
    confirm({
      confirmLabel: "Eliminar",
      destructive: true,
      icon: "delete-outline",
      message: "El estado dejará de verse para todos.",
      onCancel: resume,
      onConfirm: async () => {
        await callTodus("todus.status.delete", status.statusId).catch(() => {});
        next();
      },
      title: "Eliminar estado",
    });
  };

  const toggleFollow = async () => {
    const nextVal = !following;
    setFollowing(nextVal);
    try {
      await callTodus("todus.status.follow", group.jid, nextVal);
    } catch {
      setFollowing(!nextVal);
    }
  };

  if (!visible || !status) return null;
  const ownerJid = mine ? myJid : group.jid;
  return (
    <Modal animationType="fade" onRequestClose={onClose} statusBarTranslucent transparent visible={!inPip}>
      <StatusBar barStyle="light-content" />
      <View style={styles.viewer}>
        <Animated.View entering={ZoomIn.duration(200)} key={status.statusId} style={StyleSheet.absoluteFill}>
          <StatusBody onReady={() => setReady(true)} status={status} />
        </Animated.View>
        {/* zonas de toque */}
        <View style={styles.touchRow}>
          <PressableScale haptic={false} onLongPress={pause} onPress={prev} scaleTo={1} style={{ height: "100%", width: width * 0.33 }}>
            <View style={styles.flex} />
          </PressableScale>
          <PressableScale haptic={false} onLongPress={pause} onPress={() => (progress.value < 1 ? next() : null)} scaleTo={1} style={{ height: "100%", width: width * 0.67 }}>
            <View style={styles.flex} />
          </PressableScale>
        </View>
        <LinearGradient colors={["rgba(0,0,0,0.55)", "transparent"]} pointerEvents="box-none" style={[styles.top, { paddingTop: insets.top + 6 }]}>
          <ProgressBars count={group.list.length} index={pos.i} progress={progress} />
          <View style={styles.topRow}>
            <PersonAvatar jid={ownerJid} label={mine ? "Tú" : nameOf(ownerJid)} size={36} uri={avatarOf(ownerJid)} />
            <View style={styles.flex}>
              <Text numberOfLines={1} style={styles.owner}>{mine ? "Mi estado" : nameOf(ownerJid)}</Text>
              <Text style={styles.ago}>{agoLabel(status.createdAt)}</Text>
            </View>
            {!mine ? (
              <PressableScale onPress={toggleFollow} scaleTo={0.9}>
                <View style={styles.followBtn}>
                  <Text style={styles.followText}>{following ? "Siguiendo" : "Seguir"}</Text>
                </View>
              </PressableScale>
            ) : (
              <PressableScale accessibilityLabel="Eliminar estado" onPress={remove} scaleTo={0.85}>
                <View style={styles.iconBtn}>
                  <MaterialCommunityIcons color="#fff" name="delete-outline" size={22} />
                </View>
              </PressableScale>
            )}
            <PressableScale accessibilityLabel="Cerrar" onPress={onClose} scaleTo={0.85}>
              <View style={styles.iconBtn}>
                <MaterialCommunityIcons color="#fff" name="close" size={24} />
              </View>
            </PressableScale>
          </View>
        </LinearGradient>
        <LinearGradient colors={["transparent", "rgba(0,0,0,0.65)"]} pointerEvents="box-none" style={[styles.bottom, { paddingBottom: insets.bottom + 14 }]}>
          {status.kind !== "text" && status.text ? <Text style={styles.caption}>{status.text}</Text> : null}
          {mine ? (
            <PressableScale
              onPress={() => {
                pause();
                setViewsOpen(true);
              }}
              scaleTo={0.95}
            >
              <View style={styles.viewsPill}>
                <MaterialCommunityIcons color="#fff" name="eye-outline" size={18} />
                <Text style={styles.viewsText}>{status.views?.length || 0} {status.views?.length === 1 ? "vista" : "vistas"}</Text>
              </View>
            </PressableScale>
          ) : (
            <View style={styles.reactRow}>
              {QUICK_REACTIONS.map((e) => (
                <PressableScale key={e} onPress={() => react(e)} scaleTo={0.8}>
                  <View style={[styles.reactBtn, (sent || status.myReaction) === e && styles.reactOn]}>
                    <Text style={styles.reactEmoji}>{e}</Text>
                  </View>
                </PressableScale>
              ))}
            </View>
          )}
          {sent ? <Animated.Text entering={FadeIn.duration(160)} style={styles.sentText}>Reacción enviada</Animated.Text> : null}
        </LinearGradient>
      </View>
      <SheetFrame
        onClose={() => {
          setViewsOpen(false);
          resume();
        }}
        title={`Vistas · ${status.views?.length || 0}`}
        visible={viewsOpen}
      >
        <SheetList
          data={[...(status.views || [])].reverse()}
          keyExtractor={(v) => v.jid}
          ListEmptyComponent={<Text style={styles.emptyViews}>Nadie lo ha visto todavía.</Text>}
          renderItem={({ item }) => (
            <View style={styles.viewRow}>
              <PersonAvatar jid={item.jid} label={nameOf(item.jid)} size={40} uri={avatarOf(item.jid)} />
              <View style={styles.flex}>
                <Text numberOfLines={1} style={{ fontWeight: "700" }}>{nameOf(item.jid)}</Text>
                <Text style={{ opacity: 0.6 }} variant="bodySmall">{agoLabel(item.at)}</Text>
              </View>
              {item.emoji ? <Text style={{ fontSize: 22 }}>{item.emoji}</Text> : null}
            </View>
          )}
          style={{ maxHeight: 420 }}
        />
      </SheetFrame>
      {confirmNode}
    </Modal>
  );
}

// ---- compositor ------------------------------------------------------------------------

/** Estado de texto (color y fuente) o de foto/video con pie. `media` = asset elegido. */
export function StatusComposer({ mode, media, onClose, onError }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [text, setText] = React.useState("");
  const [color, setColor] = React.useState(0);
  const [font, setFont] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const visible = mode === "text" || (mode === "media" && !!media);

  React.useEffect(() => {
    if (visible) {
      setText("");
      setBusy(false);
    }
  }, [visible]);

  const publish = async () => {
    if (busy) return;
    if (mode === "text" && !text.trim()) return;
    setBusy(true);
    try {
      if (mode === "text") {
        await callTodus("todus.status.publishText", text.trim(), hexToArgb(STATUS_COLORS[color]), font);
      } else {
        const kind = media.type === "video" ? "video" : "image";
        await uploadTodusFile(
          "todus.status.mediaTicket",
          [kind, { name: media.fileName || undefined, duration: media.duration ? Math.round(media.duration / 1000) : undefined, caption: text.trim() || undefined }],
          media.uri
        );
      }
      onClose(true);
    } catch (e) {
      onError(todusErrorMessage(e));
      setBusy(false);
    }
  };

  if (!visible) return null;
  return (
    <Modal animationType="fade" onRequestClose={() => onClose(false)} statusBarTranslucent transparent visible>
      <StatusBar barStyle="light-content" />
      <View style={[styles.viewer, mode === "text" && { backgroundColor: STATUS_COLORS[color] }]}>
        {mode === "media" ? <Image resizeMode="contain" source={{ uri: media.uri }} style={{ width, height }} /> : null}
        {mode === "media" && media.type === "video" ? (
          <View style={styles.videoBadge}>
            <MaterialCommunityIcons color="#fff" name="video-outline" size={18} />
          </View>
        ) : null}
        {mode === "text" ? (
          <View style={[StyleSheet.absoluteFill, styles.center, { paddingHorizontal: 28 }]}>
            <TextInput
              autoFocus
              maxLength={700}
              multiline
              onChangeText={setText}
              placeholder="Escribe un estado"
              placeholderTextColor="rgba(255,255,255,0.6)"
              style={[styles.textInput, FONTS[font]]}
              value={text}
            />
          </View>
        ) : null}
        <View style={[styles.topRow, styles.composerTop, { paddingTop: insets.top + 8 }]}>
          <PressableScale accessibilityLabel="Cerrar" onPress={() => onClose(false)} scaleTo={0.85}>
            <View style={styles.iconBtn}>
              <MaterialCommunityIcons color="#fff" name="close" size={24} />
            </View>
          </PressableScale>
          <View style={styles.flex} />
          {mode === "text" ? (
            <>
              <PressableScale accessibilityLabel="Cambiar fuente" onPress={() => setFont((f) => (f + 1) % FONTS.length)} scaleTo={0.85}>
                <View style={styles.iconBtn}>
                  <Text style={[{ color: "#fff", fontSize: 18 }, FONTS[font]]}>Aa</Text>
                </View>
              </PressableScale>
              <PressableScale accessibilityLabel="Cambiar color" onPress={() => setColor((c) => (c + 1) % STATUS_COLORS.length)} scaleTo={0.85}>
                <View style={styles.iconBtn}>
                  <MaterialCommunityIcons color="#fff" name="palette-outline" size={22} />
                </View>
              </PressableScale>
            </>
          ) : null}
        </View>
        <View style={[styles.composerBottom, { paddingBottom: insets.bottom + 12 }]}>
          {mode === "media" ? (
            <TextInput
              maxLength={700}
              onChangeText={setText}
              placeholder="Añade un pie…"
              placeholderTextColor="rgba(255,255,255,0.7)"
              style={styles.captionInput}
              value={text}
            />
          ) : (
            <View style={styles.flex} />
          )}
          <PressableScale accessibilityLabel="Publicar estado" disabled={busy} onPress={publish} scaleTo={0.88}>
            <LinearGradient colors={TODUS_GRADIENT} style={styles.publishBtn}>
              {busy ? <ActivityIndicator color="#fff" /> : <MaterialCommunityIcons color="#fff" name="send" size={22} />}
            </LinearGradient>
          </PressableScale>
        </View>
      </View>
    </Modal>
  );
}

// ---- seguidores / seguidos ------------------------------------------------------------

export function FollowSheet({ which, onClose, nameOf, avatarOf }) {
  const theme = useTheme();
  const [people, setPeople] = React.useState(null);
  const [error, setError] = React.useState("");
  const load = React.useCallback(() => {
    setPeople(null);
    setError("");
    callTodus("todus.status.followList", which, null, 0)
      .then((r) => setPeople(r?.people || []))
      .catch((e) => setError(todusErrorMessage(e)));
  }, [which]);
  React.useEffect(() => {
    if (which) load();
  }, [which, load]);
  const unfollow = async (jid) => {
    setPeople((p) => p.filter((x) => x.jid !== jid));
    await callTodus("todus.status.follow", jid, false).catch((e) => setError(todusErrorMessage(e)));
  };
  return (
    <SheetFrame onClose={onClose} subtitle={error || undefined} title={which === "followers" ? "Seguidores" : "Siguiendo"} visible={!!which}>
      {!people && !error ? <ActivityIndicator style={{ margin: 24 }} /> : null}
      <SheetList
        data={people || []}
        keyExtractor={(p) => p.jid}
        ListEmptyComponent={people ? <Text style={[styles.emptyViews, { color: theme.colors.onSurfaceVariant }]}>{which === "followers" ? "Aún no te sigue nadie." : "No sigues a nadie."}</Text> : null}
        renderItem={({ item }) => (
          <View style={styles.viewRow}>
            <PersonAvatar jid={item.jid} label={item.name || nameOf(item.jid)} size={40} uri={avatarUri(item) || avatarOf(item.jid)} />
            <Text numberOfLines={1} style={[styles.flex, { fontWeight: "700" }]}>{item.name || nameOf(item.jid)}</Text>
            {which === "following" ? (
              <PressableScale onPress={() => unfollow(item.jid)} scaleTo={0.9}>
                <View style={[styles.smallBtn, { backgroundColor: theme.colors.surfaceVariant }]}>
                  <Text style={{ fontSize: 12, fontWeight: "700" }}>Dejar de seguir</Text>
                </View>
              </PressableScale>
            ) : null}
          </View>
        )}
        style={{ maxHeight: 460 }}
      />
    </SheetFrame>
  );
}

/** Elegir contactos a los que seguir (para ver sus estados). */
function FollowPickSheet({ visible, contacts, nameOf, onClose, onError }) {
  const theme = useTheme();
  const [done, setDone] = React.useState({});
  const [q, setQ] = React.useState("");
  React.useEffect(() => {
    if (visible) {
      setDone({});
      setQ("");
    }
  }, [visible]);
  const needle = q.trim().toLowerCase();
  const data = (contacts || []).filter((c) => !needle || nameOf(c.jid).toLowerCase().includes(needle)).sort((a, b) => nameOf(a.jid).localeCompare(nameOf(b.jid), "es"));
  const follow = async (jid) => {
    setDone((d) => ({ ...d, [jid]: "busy" }));
    try {
      await callTodus("todus.status.follow", jid, true);
      setDone((d) => ({ ...d, [jid]: "ok" }));
    } catch (e) {
      setDone((d) => ({ ...d, [jid]: undefined }));
      onError(todusErrorMessage(e));
    }
  };
  return (
    <SheetFrame onClose={onClose} title="Seguir estados" visible={visible}>
      <TextInput
        onChangeText={setQ}
        placeholder="Buscar contacto"
        placeholderTextColor={theme.colors.outline}
        style={[styles.search, { backgroundColor: theme.colors.surfaceVariant, color: theme.colors.onSurface }]}
        value={q}
      />
      <SheetList
        data={data}
        keyExtractor={(c) => c.jid}
        renderItem={({ item }) => {
          const st = done[item.jid];
          return (
            <View style={styles.viewRow}>
              <PersonAvatar jid={item.jid} label={nameOf(item.jid)} size={40} uri={avatarUri(item)} />
              <Text numberOfLines={1} style={[styles.flex, { fontWeight: "700" }]}>{nameOf(item.jid)}</Text>
              <PressableScale disabled={!!st} onPress={() => follow(item.jid)} scaleTo={0.9}>
                <View style={[styles.smallBtn, { backgroundColor: st === "ok" ? theme.colors.surfaceVariant : "#0d9488" }]}>
                  {st === "busy" ? <ActivityIndicator color="#fff" size="small" /> : <Text style={{ color: st === "ok" ? theme.colors.onSurface : "#fff", fontSize: 12, fontWeight: "700" }}>{st === "ok" ? "Siguiendo" : "Seguir"}</Text>}
                </View>
              </PressableScale>
            </View>
          );
        }}
        style={{ maxHeight: 460 }}
      />
    </SheetFrame>
  );
}

// ---- panel de la pestaña "Estados" -----------------------------------------------------

export function StatusesPanel({ statuses, contacts, me, myJid, onError }) {
  const theme = useTheme();
  const [viewer, setViewer] = React.useState(null); // { groups, start }
  const [composer, setComposer] = React.useState(null); // { mode, media }
  const [follow, setFollow] = React.useState(null);
  const [picking, setPicking] = React.useState(false);
  const { mine, others } = React.useMemo(() => groupStatuses(statuses), [statuses]);
  const contactBy = React.useMemo(() => new Map((contacts || []).map((c) => [c.jid, c])), [contacts]);
  const nameOf = React.useCallback((jid) => (jid === myJid ? "Tú" : peerLabel(contactBy.get(jid)?.name || contactBy.get(jid)?.alias, jid)), [contactBy, myJid]);
  const avatarOf = React.useCallback((jid) => (jid === myJid ? avatarUri(me) : avatarUri(contactBy.get(jid))), [contactBy, me, myJid]);

  const pickMedia = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images", "videos"], quality: 0.9, videoMaxDuration: 60 });
    if (!res.canceled) setComposer({ mode: "media", media: res.assets[0] });
  };

  const openMine = () => (mine.length ? setViewer({ groups: [{ jid: myJid, list: mine }], start: { g: 0, i: 0 } }) : setComposer({ mode: "text" }));
  const openOther = (index) => {
    const g = others[index];
    const firstUnseen = Math.max(0, g.list.findIndex((s) => !s.seen));
    setViewer({ groups: others.map((o) => ({ jid: o.jid, list: o.list })), start: { g: index, i: firstUnseen } });
  };

  const recent = others.filter((o) => o.unseen);
  const viewed = others.filter((o) => !o.unseen);
  const row = (o, i) => {
    const index = others.indexOf(o);
    const last = o.list[o.list.length - 1];
    return (
      <Animated.View entering={ZoomIn.delay(Math.min(i, 8) * 40).duration(240)} key={o.jid}>
        <PressableScale onPress={() => openOther(index)} scaleTo={0.98} style={styles.row}>
          <StatusRing count={o.list.length} size={50} unseen={o.unseen}>
            <PersonAvatar jid={o.jid} label={nameOf(o.jid)} size={50} uri={avatarOf(o.jid)} />
          </StatusRing>
          <View style={styles.flex}>
            <Text numberOfLines={1} style={{ fontWeight: o.unseen ? "800" : "600" }} variant="titleSmall">{nameOf(o.jid)}</Text>
            <Text style={{ color: theme.colors.onSurfaceVariant }} variant="bodySmall">
              {`${o.list.length} ${o.list.length === 1 ? "estado" : "estados"} · ${agoLabel(last.createdAt)}`}
            </Text>
          </View>
        </PressableScale>
      </Animated.View>
    );
  };

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.panel}>
        <Animated.View entering={FadeIn.duration(220)}>
          <PressableScale onPress={openMine} scaleTo={0.98} style={styles.row}>
            <StatusRing count={mine.length} size={56} unseen={false}>
              <PersonAvatar jid={myJid} label={me?.alias || "Yo"} size={56} uri={avatarUri(me)} />
            </StatusRing>
            {!mine.length ? (
              <View style={styles.plusBadge}>
                <MaterialCommunityIcons color="#fff" name="plus" size={14} />
              </View>
            ) : null}
            <View style={styles.flex}>
              <Text style={{ fontWeight: "800" }} variant="titleMedium">Mi estado</Text>
              <Text style={{ color: theme.colors.onSurfaceVariant }} variant="bodySmall">
                {mine.length ? `${mine.length} ${mine.length === 1 ? "estado" : "estados"} · ${mine.reduce((n, s) => n + (s.views?.length || 0), 0)} vistas` : "Toca para publicar · dura 24 h"}
              </Text>
            </View>
            <PressableScale accessibilityLabel="Estado de texto" onPress={() => setComposer({ mode: "text" })} scaleTo={0.85}>
              <View style={[styles.roundBtn, { backgroundColor: theme.colors.surfaceVariant }]}>
                <MaterialCommunityIcons color="#0d9488" name="format-text" size={20} />
              </View>
            </PressableScale>
            <PressableScale accessibilityLabel="Estado con foto o vídeo" onPress={pickMedia} scaleTo={0.85}>
              <View style={[styles.roundBtn, { backgroundColor: theme.colors.surfaceVariant }]}>
                <MaterialCommunityIcons color="#0d9488" name="camera-outline" size={20} />
              </View>
            </PressableScale>
          </PressableScale>
        </Animated.View>
        <View style={styles.chipsRow}>
          <PressableScale onPress={() => setFollow("followers")} scaleTo={0.94}>
            <View style={[styles.chip, { backgroundColor: theme.colors.surfaceVariant }]}>
              <MaterialCommunityIcons color="#0d9488" name="account-heart-outline" size={16} />
              <Text style={styles.chipText}>Seguidores</Text>
            </View>
          </PressableScale>
          <PressableScale onPress={() => setFollow("following")} scaleTo={0.94}>
            <View style={[styles.chip, { backgroundColor: theme.colors.surfaceVariant }]}>
              <MaterialCommunityIcons color="#0d9488" name="account-star-outline" size={16} />
              <Text style={styles.chipText}>Siguiendo</Text>
            </View>
          </PressableScale>
          <PressableScale onPress={() => setPicking(true)} scaleTo={0.94}>
            <View style={[styles.chip, { backgroundColor: theme.colors.surfaceVariant }]}>
              <MaterialCommunityIcons color="#0d9488" name="account-plus-outline" size={16} />
              <Text style={styles.chipText}>Seguir</Text>
            </View>
          </PressableScale>
        </View>
        {recent.length ? <Text style={[styles.section, { color: theme.colors.onSurfaceVariant }]}>RECIENTES</Text> : null}
        {recent.map(row)}
        {viewed.length ? <Text style={[styles.section, { color: theme.colors.onSurfaceVariant }]}>VISTOS</Text> : null}
        {viewed.map(row)}
        {!others.length ? (
          <Animated.View entering={FadeIn.delay(150)} style={styles.empty}>
            <Text style={{ fontSize: 40 }}>✨</Text>
            <Text style={{ color: theme.colors.onSurfaceVariant, textAlign: "center" }}>
              Aquí aparecerán los estados de las personas que sigues. Duran 24 horas.
            </Text>
          </Animated.View>
        ) : null}
      </ScrollView>
      <StatusViewer avatarOf={avatarOf} groups={viewer?.groups} myJid={myJid} nameOf={nameOf} onClose={() => setViewer(null)} start={viewer?.start} />
      <StatusComposer media={composer?.media} mode={composer?.mode} onClose={() => setComposer(null)} onError={onError} />
      <FollowSheet avatarOf={avatarOf} nameOf={nameOf} onClose={() => setFollow(null)} which={follow} />
      <FollowPickSheet contacts={contacts} nameOf={nameOf} onClose={() => setPicking(false)} onError={onError} visible={picking} />
    </View>
  );
}

const styles = StyleSheet.create({
  ago: { color: "rgba(255,255,255,0.8)", fontSize: 12 },
  bar: { backgroundColor: "rgba(255,255,255,0.35)", borderRadius: 2, flex: 1, height: 3, overflow: "hidden" },
  barFill: { backgroundColor: "#fff", height: "100%" },
  bars: { flexDirection: "row", gap: 4, marginBottom: 10 },
  bottom: { bottom: 0, gap: 10, left: 0, paddingHorizontal: 16, paddingTop: 40, position: "absolute", right: 0 },
  caption: { color: "#fff", fontSize: 15, textAlign: "center" },
  captionInput: { backgroundColor: "rgba(255,255,255,0.16)", borderRadius: 22, color: "#fff", flex: 1, fontSize: 15, paddingHorizontal: 16, paddingVertical: 10 },
  center: { alignItems: "center", flex: 1, justifyContent: "center" },
  chip: { alignItems: "center", borderRadius: 16, flexDirection: "row", gap: 6, paddingHorizontal: 12, paddingVertical: 8 },
  chipText: { fontSize: 12, fontWeight: "700" },
  chipsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 6, marginTop: 4 },
  composerBottom: { alignItems: "center", bottom: 0, flexDirection: "row", gap: 10, left: 0, paddingHorizontal: 14, position: "absolute", right: 0 },
  composerTop: { left: 0, paddingHorizontal: 12, position: "absolute", right: 0, top: 0 },
  empty: { alignItems: "center", gap: 8, padding: 30 },
  emptyViews: { padding: 20, textAlign: "center" },
  flex: { flex: 1 },
  followBtn: { borderColor: "rgba(255,255,255,0.7)", borderRadius: 14, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 5 },
  followText: { color: "#fff", fontSize: 12, fontWeight: "700" },
  iconBtn: { alignItems: "center", backgroundColor: "rgba(255,255,255,0.14)", borderRadius: 20, height: 40, justifyContent: "center", width: 40 },
  owner: { color: "#fff", fontSize: 15, fontWeight: "800" },
  panel: { padding: 14, paddingBottom: 120 },
  plusBadge: { alignItems: "center", backgroundColor: "#0d9488", borderColor: "#fff", borderRadius: 11, borderWidth: 2, height: 22, justifyContent: "center", left: 46, position: "absolute", top: 46, width: 22 },
  publishBtn: { alignItems: "center", borderRadius: 26, height: 52, justifyContent: "center", width: 52 },
  reactBtn: { alignItems: "center", borderRadius: 22, height: 44, justifyContent: "center", width: 44 },
  reactEmoji: { fontSize: 26 },
  reactOn: { backgroundColor: "rgba(255,255,255,0.25)" },
  reactRow: { flexDirection: "row", justifyContent: "space-between" },
  roundBtn: { alignItems: "center", borderRadius: 18, height: 36, justifyContent: "center", width: 36 },
  row: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 6 },
  section: { fontSize: 11, fontWeight: "800", letterSpacing: 1, marginBottom: 2, marginTop: 14 },
  search: { borderRadius: 14, fontSize: 15, marginBottom: 6, paddingHorizontal: 14, paddingVertical: 10 },
  sentText: { color: "#fff", fontSize: 12, opacity: 0.85, textAlign: "center" },
  smallBtn: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
  textInput: { color: "#fff", fontSize: 28, maxHeight: "70%", textAlign: "center", width: "100%" },
  textStatus: { alignItems: "center", flex: 1, justifyContent: "center", padding: 30 },
  textStatusText: { color: "#fff", fontSize: 28, textAlign: "center" },
  top: { left: 0, paddingBottom: 24, paddingHorizontal: 12, position: "absolute", right: 0, top: 0 },
  topRow: { alignItems: "center", flexDirection: "row", gap: 10 },
  touchRow: { ...StyleSheet.absoluteFillObject, flexDirection: "row" },
  videoBadge: { backgroundColor: "rgba(0,0,0,0.5)", borderRadius: 12, left: 14, padding: 6, position: "absolute", top: 110 },
  viewRow: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 7 },
  viewer: { backgroundColor: "#000", flex: 1 },
  viewsPill: { alignItems: "center", alignSelf: "center", backgroundColor: "rgba(255,255,255,0.16)", borderRadius: 18, flexDirection: "row", gap: 6, paddingHorizontal: 14, paddingVertical: 8 },
  viewsText: { color: "#fff", fontWeight: "700" },
});
