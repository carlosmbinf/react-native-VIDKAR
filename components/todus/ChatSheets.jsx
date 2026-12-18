import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import * as Clipboard from "expo-clipboard";
import React from "react";
import { ActivityIndicator, Image, ScrollView, StyleSheet, View } from "react-native";
import { Searchbar, Text, useTheme } from "react-native-paper";
import Animated, { ZoomIn } from "react-native-reanimated";

import { avatarUri } from "./todusAvatar";
import { PersonAvatar, PressableScale, tap } from "./TodusUi";
import { SheetFrame, SheetList } from "./TodusSheets";
import { peerLabel } from "./todusFormat";
import { QUICK_REACTIONS, stickerUri } from "./todusMedia";
import { callTodus, todusErrorMessage } from "./useTodusAccess";

const isGroupJid = (jid) => /@muclight\./.test(jid || "");

function ActionRow({ icon, label, onPress, color, disabled }) {
  const theme = useTheme();
  return (
    <PressableScale disabled={disabled} onPress={onPress} scaleTo={0.98}>
      <View style={[styles.action, { opacity: disabled ? 0.4 : 1 }]}>
        <View style={[styles.actionIcon, { backgroundColor: `${color || "#0d9488"}1a` }]}>
          <MaterialCommunityIcons color={color || "#0d9488"} name={icon} size={21} />
        </View>
        <Text style={{ color: color || theme.colors.onSurface, fontSize: 15, fontWeight: "600" }}>{label}</Text>
      </View>
    </PressableScale>
  );
}

/** Pulsacion larga sobre un mensaje: reacciones y acciones. */
export function MessageActionsSheet({ message, mine, onClose, onReply, onForward, onEdit, onDelete, onReact, onPin, pinned }) {
  const visible = !!message;
  const my = message?.reactions?.find((r) => r.mine)?.emoji;
  const canEdit = mine && !message?.deleted && (!message?.kind || message.kind === "text") && Date.now() - new Date(message?.timestamp || 0).getTime() < 24 * 3600 * 1000;
  const copyable = !!message?.body && !message?.deleted;
  const run = (fn) => () => {
    onClose();
    setTimeout(fn, 180);
  };
  return (
    <SheetFrame onClose={onClose} title="Mensaje" visible={visible}>
      {message && !message.deleted ? (
        <View style={styles.reactRow}>
          {QUICK_REACTIONS.map((e, i) => (
            <Animated.View entering={ZoomIn.delay(i * 35).duration(200)} key={e}>
              <PressableScale
                onPress={() => {
                  tap();
                  onClose();
                  onReact(message, my === e ? "" : e);
                }}
                scaleTo={0.8}
              >
                <View style={[styles.reactBtn, my === e && styles.reactBtnOn]}>
                  <Text style={styles.reactEmoji}>{e}</Text>
                </View>
              </PressableScale>
            </Animated.View>
          ))}
        </View>
      ) : null}
      {message && !message.deleted ? <ActionRow icon="reply-outline" label="Responder" onPress={run(() => onReply(message))} /> : null}
      {message && !message.deleted ? <ActionRow icon="share-outline" label="Reenviar" onPress={run(() => onForward(message))} /> : null}
      {onPin && message && !message.deleted ? (
        <ActionRow icon={pinned ? "pin-off-outline" : "pin-outline"} label={pinned ? "Desfijar mensaje" : "Fijar mensaje"} onPress={run(() => onPin(message, !pinned))} />
      ) : null}
      {copyable ? <ActionRow icon="content-copy" label="Copiar texto" onPress={run(() => Clipboard.setStringAsync(message.body))} /> : null}
      {canEdit ? <ActionRow icon="pencil-outline" label="Editar" onPress={run(() => onEdit(message))} /> : null}
      {mine && !message?.deleted ? <ActionRow color="#dc2626" icon="delete-sweep-outline" label="Eliminar para todos" onPress={run(() => onDelete(message, true))} /> : null}
      <ActionRow color="#dc2626" icon="delete-outline" label="Eliminar para mí" onPress={run(() => onDelete(message, false))} />
    </SheetFrame>
  );
}

const ATTACH = [
  { key: "gallery", icon: "image-multiple-outline", label: "Galería", color: "#7c3aed" },
  { key: "camera", icon: "camera-outline", label: "Cámara", color: "#db2777" },
  { key: "document", icon: "file-document-outline", label: "Documento", color: "#2563eb" },
  { key: "audio", icon: "music-note-outline", label: "Audio", color: "#ea580c" },
  { key: "location", icon: "map-marker-outline", label: "Ubicación", color: "#16a34a" },
  { key: "contact", icon: "account-box-outline", label: "Contacto", color: "#0891b2" },
  { key: "sticker", icon: "sticker-emoji", label: "Sticker", color: "#ca8a04" },
];

/** Hoja de adjuntos (cuadricula animada). */
export function AttachSheet({ visible, onClose, onPick }) {
  const theme = useTheme();
  return (
    <SheetFrame onClose={onClose} title="Adjuntar" visible={visible}>
      <View style={styles.grid}>
        {ATTACH.map((a, i) => (
          <Animated.View entering={visible ? ZoomIn.delay(i * 30).duration(220) : undefined} key={a.key} style={styles.gridCell}>
            <PressableScale
              onPress={() => {
                onClose();
                setTimeout(() => onPick(a.key), 200);
              }}
              scaleTo={0.88}
            >
              <View style={styles.gridInner}>
                <View style={[styles.gridIcon, { backgroundColor: a.color }]}>
                  <MaterialCommunityIcons color="#fff" name={a.icon} size={26} />
                </View>
                <Text style={{ color: theme.colors.onSurface, fontSize: 12, fontWeight: "600" }}>{a.label}</Text>
              </View>
            </PressableScale>
          </Animated.View>
        ))}
      </View>
    </SheetFrame>
  );
}

/** Reenviar a uno o varios chats (max. 10). */
export function ForwardSheet({ message, onClose, conversations, contacts, rooms, fromPeer }) {
  const theme = useTheme();
  const [selected, setSelected] = React.useState([]);
  const [q, setQ] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    setSelected([]);
    setQ("");
    setError("");
  }, [message?._id]);
  const contactBy = new Map((contacts || []).map((c) => [c.jid, c]));
  const roomBy = new Map((rooms || []).map((r) => [r.jid, r]));
  const seen = new Set();
  const items = [];
  (conversations || []).forEach((c) => {
    seen.add(c.peerJid);
    items.push(c.peerJid);
  });
  (contacts || []).forEach((c) => !seen.has(c.jid) && items.push(c.jid));
  const label = (jid) => (isGroupJid(jid) ? roomBy.get(jid)?.name || "Grupo" : peerLabel(contactBy.get(jid)?.name, jid));
  const needle = q.trim().toLowerCase();
  const data = items.filter((j) => !needle || label(j).toLowerCase().includes(needle) || j.includes(needle)).slice(0, 200);
  const toggle = (jid) =>
    setSelected((s) => (s.includes(jid) ? s.filter((x) => x !== jid) : s.length >= 10 ? s : [...s, jid]));
  const send = async () => {
    if (!selected.length || busy) return;
    setBusy(true);
    setError("");
    try {
      await callTodus("todus.chat.forward", fromPeer, message.stanzaId, selected);
      onClose();
    } catch (e) {
      setError(todusErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <SheetFrame
      footer={
        <PressableScale disabled={!selected.length || busy} onPress={send} style={[styles.primary, { opacity: selected.length ? 1 : 0.5 }]}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>{selected.length ? `Reenviar a ${selected.length}` : "Elige chats"}</Text>}
        </PressableScale>
      }
      onClose={onClose}
      subtitle={error || undefined}
      title="Reenviar"
      visible={!!message}
    >
      <Searchbar elevation={0} onChangeText={setQ} placeholder="Buscar" style={styles.search} value={q} />
      <SheetList
        data={data}
        keyExtractor={(j) => j}
        renderItem={({ item: jid }) => {
          const on = selected.includes(jid);
          const group = isGroupJid(jid);
          return (
            <PressableScale onPress={() => toggle(jid)} scaleTo={0.98}>
              <View style={styles.pickRow}>
                <PersonAvatar group={group} jid={jid} label={label(jid)} size={42} uri={avatarUri(group ? roomBy.get(jid) : contactBy.get(jid))} />
                <Text numberOfLines={1} style={{ color: theme.colors.onSurface, flex: 1, fontWeight: "600" }}>{label(jid)}</Text>
                <MaterialCommunityIcons color={on ? "#0d9488" : theme.colors.outline} name={on ? "checkbox-marked-circle" : "checkbox-blank-circle-outline"} size={24} />
              </View>
            </PressableScale>
          );
        }}
        style={styles.list}
      />
    </SheetFrame>
  );
}

/** Stickers del catalogo de toDus (packs del servidor, archivos 1..count). */
export function StickerSheet({ visible, onClose, onSend }) {
  const theme = useTheme();
  const [catalog, setCatalog] = React.useState(null);
  const [query, setQuery] = React.useState("");
  const [found, setFound] = React.useState(null); // resultados de la busqueda por titulo
  const [searching, setSearching] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    if (!visible || catalog) return;
    callTodus("todus.stickers.packs", "", 0)
      .then((p) => setCatalog(p || []))
      .catch((e) => setError(todusErrorMessage(e)));
  }, [visible, catalog]);
  // Busqueda por titulo (StickerService.packs con ?title=), con espera de 450 ms al escribir.
  React.useEffect(() => {
    const q = query.trim();
    setActive(0);
    if (!q) {
      setFound(null);
      setSearching(false);
      return undefined;
    }
    setSearching(true);
    let cancelled = false;
    const t = setTimeout(() => {
      callTodus("todus.stickers.packs", q, 0)
        .then((p) => {
          if (!cancelled) setFound(p || []);
        })
        .catch((e) => {
          if (!cancelled) setError(todusErrorMessage(e));
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query]);
  const packs = query.trim() ? found : catalog;
  const pack = packs?.[active];
  return (
    <SheetFrame onClose={onClose} subtitle={error || undefined} title="Stickers" visible={visible}>
      <Searchbar
        elevation={0}
        loading={searching}
        onChangeText={setQuery}
        placeholder="Buscar stickers"
        style={[styles.search, { backgroundColor: theme.colors.surfaceVariant }]}
        value={query}
      />
      {!packs && !error ? <ActivityIndicator style={{ margin: 30 }} /> : null}
      {packs?.length ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.packs}>
            {packs.map((p, i) => (
              <PressableScale key={p.name} onPress={() => setActive(i)} scaleTo={0.9}>
                <View style={[styles.packTab, { borderColor: i === active ? "#0d9488" : "transparent", backgroundColor: theme.colors.surfaceVariant }]}>
                  <Image source={{ uri: stickerUri(p.name, p.stickers?.[0]) }} style={styles.packThumb} />
                </View>
              </PressableScale>
            ))}
          </ScrollView>
          {pack ? <Text style={{ color: theme.colors.onSurfaceVariant, fontWeight: "700", marginBottom: 6 }}>{pack.title || pack.name}</Text> : null}
          <SheetList
            data={pack?.stickers || []}
            key={pack?.name}
            keyExtractor={(f) => f}
            numColumns={4}
            renderItem={({ item: file, index }) => (
              <Animated.View entering={ZoomIn.delay(Math.min(index, 12) * 20).duration(180)} style={styles.stickerCell}>
                <PressableScale
                  onPress={() => {
                    onClose();
                    onSend(pack.name, file);
                  }}
                  scaleTo={0.85}
                >
                  <Image resizeMode="contain" source={{ uri: stickerUri(pack.name, file) }} style={styles.stickerImg} />
                </PressableScale>
              </Animated.View>
            )}
            style={styles.list}
          />
        </>
      ) : packs && !packs.length ? (
        <Text style={{ color: theme.colors.onSurfaceVariant, padding: 20, textAlign: "center" }}>{query.trim() ? "No hay stickers con ese nombre." : "No hay stickers disponibles."}</Text>
      ) : null}
    </SheetFrame>
  );
}

const styles = StyleSheet.create({
  action: { alignItems: "center", flexDirection: "row", gap: 14, paddingVertical: 10 },
  actionIcon: { alignItems: "center", borderRadius: 12, height: 38, justifyContent: "center", width: 38 },
  grid: { flexDirection: "row", flexWrap: "wrap", paddingVertical: 6 },
  gridCell: { padding: 6, width: "25%" },
  gridIcon: { alignItems: "center", borderRadius: 18, height: 56, justifyContent: "center", width: 56 },
  gridInner: { alignItems: "center", gap: 6 },
  list: { maxHeight: 420 },
  packTab: { borderRadius: 12, borderWidth: 2, padding: 4 },
  packThumb: { height: 38, width: 38 },
  packs: { gap: 8, paddingBottom: 10 },
  pickRow: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 8 },
  primary: { alignItems: "center", backgroundColor: "#0d9488", borderRadius: 16, paddingVertical: 14 },
  primaryText: { color: "#fff", fontSize: 15, fontWeight: "800" },
  reactBtn: { alignItems: "center", borderRadius: 22, height: 44, justifyContent: "center", width: 44 },
  reactBtnOn: { backgroundColor: "#0d948833" },
  reactEmoji: { fontSize: 26 },
  reactRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 8 },
  search: { borderRadius: 14, marginBottom: 6 },
  stickerCell: { alignItems: "center", padding: 4, width: "25%" },
  stickerImg: { height: 72, width: 72 },
});
