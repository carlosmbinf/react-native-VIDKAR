import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import React from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, View } from "react-native";
import { Button, IconButton, Snackbar, Text, useTheme } from "react-native-paper";
import Animated, { FadeIn, ZoomIn } from "react-native-reanimated";

import AppHeader from "../Header/AppHeader";
import ChatComposer from "./ChatComposer";
import { ForwardSheet, MessageActionsSheet } from "./ChatSheets";
import GroupInfoSheet from "./GroupInfoSheet";
import MediaViewer from "./MediaViewer";
import MessageBubble, { UploadingBubble } from "./MessageBubble";
import { startCall } from "./todusCallEngine";
import { avatarUri } from "./todusAvatar";
import { useConfirmSheet } from "./TodusSheets";
import { PersonAvatar, PressableScale, TypingBubble } from "./TodusUi";
import { fmtDayLabel, fmtLastSeen, isOnline, peerLabel, presenceLabel, sameDay } from "./todusFormat";
import { callTodus, todusErrorMessage } from "./useTodusAccess";
import { useTodusMessages } from "./useTodusData";

const PAGE = 60;
const isGroupJid = (jid) => /@muclight\./.test(jid || "");
const PREVIEW = { image: "📷 Foto", video: "🎬 Vídeo", voice: "🎤 Nota de voz", audio: "🎵 Audio", file: "📄 Archivo", gif: "GIF", sticker: "Sticker", location: "📍 Ubicación", contact: "👤 Contacto" };

// Ultima conexion bajo demanda (el servidor cachea 60 s). Oculta => hidden=true.
function useLastSeen(jid, enabled) {
  const [info, setInfo] = React.useState(null);
  React.useEffect(() => {
    setInfo(null);
    if (!enabled || !jid) return undefined;
    let cancelled = false;
    callTodus("todus.contacts.lastSeen", jid)
      .then((res) => {
        if (!cancelled) setInfo(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [jid, enabled]);
  return info;
}

export default function TodusChat({ contact, contacts, conversations, headerColor, myJid, onBack, onOpenProfile, peerJid, room, rooms }) {
  const theme = useTheme();
  const group = isGroupJid(peerJid);
  const [limit, setLimit] = React.useState(PAGE);
  const [error, setError] = React.useState("");
  const [infoOpen, setInfoOpen] = React.useState(false);
  const [actionFor, setActionFor] = React.useState(null);
  const [forwarding, setForwarding] = React.useState(null);
  const [replyTo, setReplyTo] = React.useState(null);
  const [editing, setEditing] = React.useState(null);
  const [viewing, setViewing] = React.useState(null);
  const [uploads, setUploads] = React.useState([]);
  const [highlight, setHighlight] = React.useState(null);
  const listRef = React.useRef(null);
  const mountedAt = React.useRef(Date.now()).current;
  const [confirm, confirmNode] = useConfirmSheet();

  const { messages, typingFrom } = useTodusMessages(peerJid, limit);

  React.useEffect(() => {
    callTodus("todus.chat.markRead", peerJid).catch(() => {});
    callTodus("todus.chat.history", peerJid).catch(() => {});
    // Grupo sin miembros cargados: se piden para mostrar nombres y fotos de quien escribe.
    if (group && !room?.members?.length) callTodus("todus.groups.reload", peerJid).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peerJid]);

  // Al llegar mensajes con el chat abierto se marcan como leidos (envia los <dd> de toDus).
  const lastIncoming = messages.find((m) => m.direction === "in")?._id;
  React.useEffect(() => {
    if (lastIncoming) callTodus("todus.chat.markRead", peerJid).catch(() => {});
  }, [lastIncoming, peerJid]);

  const online = !group && isOnline(contact?.presence);
  const lastSeen = useLastSeen(peerJid, !group && !online);
  const title = group ? room?.name || "Grupo" : peerLabel(contact?.name, peerJid);
  // En grupos: nombre y foto de quien escribe (agenda > alias de toDus > numero).
  const memberByJid = React.useMemo(() => new Map((room?.members || []).map((m) => [m.jid, m])), [room?.members]);
  const contactByJid = React.useMemo(() => new Map((contacts || []).map((c) => [c.jid, c])), [contacts]);
  const nameOf = React.useCallback(
    (jid) => (jid === myJid ? "Tú" : peerLabel(contactByJid.get(jid)?.name || memberByJid.get(jid)?.alias, jid)),
    [contactByJid, memberByJid, myJid]
  );
  const senderAvatar = (jid) => {
    const c = contactByJid.get(jid);
    return avatarUri(c?.avatarKey ? c : memberByJid.get(jid));
  };

  let status = "";
  if (typingFrom) {
    status = group ? `${nameOf(typingFrom).split(" ")[0]} está escribiendo…` : "escribiendo…";
  } else if (group) {
    status = room?.memberCount ? `${room.memberCount} miembros` : "";
  } else if (online) {
    status = presenceLabel(contact.presence) || "en línea";
  } else {
    const seen = lastSeen?.lastSeen || contact?.lastSeenAt;
    status = seen ? fmtLastSeen(seen) : "";
  }

  const react = async (msg, emoji) => {
    try {
      await callTodus("todus.chat.react", peerJid, msg.stanzaId, emoji);
    } catch (e) {
      setError(todusErrorMessage(e));
    }
  };

  const remove = (msg, forAll) =>
    confirm({
      confirmLabel: forAll ? "Eliminar para todos" : "Eliminar",
      destructive: true,
      icon: forAll ? "delete-sweep-outline" : "delete-outline",
      message: forAll ? "El mensaje se borrará también en el teléfono de los demás." : "El mensaje solo se borrará en VIDKAR.",
      onConfirm: async () => {
        try {
          await callTodus("todus.chat.deleteMessages", peerJid, [msg.stanzaId], forAll);
        } catch (e) {
          setError(todusErrorMessage(e));
        }
      },
      title: "Eliminar mensaje",
    });

  const jumpTo = (stanzaId) => {
    const index = messages.findIndex((m) => m.stanzaId === stanzaId);
    if (index < 0) {
      // Mensaje mas antiguo que la pagina cargada: se cargan mas para poder llegar a el.
      setLimit((l) => l + PAGE);
      setError("El mensaje es antiguo: cargando mensajes anteriores, vuelve a tocar para ir a él.");
      return;
    }
    listRef.current?.scrollToIndex({ animated: true, index, viewPosition: 0.5 });
    setHighlight(stanzaId);
    setTimeout(() => setHighlight(null), 1400);
  };

  const isAdmin = group && ["owner", "admin"].includes(room?.myAffiliation);
  const pinnedId = group ? room?.pinnedMsgId || "" : "";
  const pin = async (msg, on) => {
    try {
      await callTodus("todus.groups.pin", peerJid, on ? msg.stanzaId : null);
    } catch (e) {
      setError(todusErrorMessage(e));
    }
  };
  const unpin = () =>
    confirm({
      confirmLabel: "Desfijar",
      icon: "pin-off-outline",
      message: "El mensaje dejará de estar fijado para todos los miembros.",
      onConfirm: () => pin(null, false),
      title: "Desfijar mensaje",
    });

  const withPreview = (m) => (m ? { ...m, lastPreview: m.body || PREVIEW[m.kind] || "" } : m);

  const renderMessage = ({ item, index }) => {
    const mine = item.direction === "out";
    const older = messages[index + 1]; // la lista esta invertida
    const newer = messages[index - 1];
    const newDay = !older || !sameDay(older.timestamp, item.timestamp);
    const sameSenderAbove = older && !newDay && older.direction === item.direction && older.senderJid === item.senderJid;
    const lastOfRun = !newer || newer.direction !== item.direction || newer.senderJid !== item.senderJid;
    const fresh = new Date(item.timestamp).getTime() > mountedAt - 1000;
    const showName = group && !mine && item.senderJid && !sameSenderAbove;
    // Aviso del grupo (nombre, foto, miembros, admins, mensaje fijado): centrado, sin acciones.
    if (item.kind === "system") {
      return (
        <View>
          {newDay ? (
            <View style={styles.dayWrap}>
              <View style={[styles.dayChip, { backgroundColor: theme.dark ? "rgba(148,163,184,0.18)" : "rgba(15,118,110,0.10)" }]}>
                <Text style={{ color: theme.colors.onSurfaceVariant, fontSize: 11, fontWeight: "700" }}>{fmtDayLabel(item.timestamp)}</Text>
              </View>
            </View>
          ) : null}
          <Animated.View entering={fresh ? FadeIn.duration(220) : undefined} style={styles.noticeWrap}>
            <View style={[styles.notice, { backgroundColor: theme.dark ? "rgba(148,163,184,0.14)" : "rgba(15,23,42,0.06)" }]}>
              <Text style={{ color: theme.colors.onSurfaceVariant, fontSize: 12, textAlign: "center" }}>{item.body}</Text>
            </View>
          </Animated.View>
        </View>
      );
    }
    const msg = item.reactions?.length ? { ...item, reactions: item.reactions.map((r) => ({ ...r, mine: r.jid === myJid })) } : item;
    return (
      <View>
        {newDay ? (
          <View style={styles.dayWrap}>
            <View style={[styles.dayChip, { backgroundColor: theme.dark ? "rgba(148,163,184,0.18)" : "rgba(15,118,110,0.10)" }]}>
              <Text style={{ color: theme.colors.onSurfaceVariant, fontSize: 11, fontWeight: "700" }}>{fmtDayLabel(item.timestamp)}</Text>
            </View>
          </View>
        ) : null}
        <Animated.View
          entering={fresh ? ZoomIn.duration(220) : undefined}
          style={[styles.bubbleRow, mine ? styles.mine : styles.theirs, { marginTop: sameSenderAbove ? 2 : 8 }]}
        >
          {group && !mine ? (
            <View style={styles.groupAvatarSlot}>
              {lastOfRun ? <PersonAvatar jid={item.senderJid} label={nameOf(item.senderJid)} size={28} uri={senderAvatar(item.senderJid)} /> : null}
            </View>
          ) : null}
          <MessageBubble
            highlighted={highlight === item.stanzaId}
            item={msg}
            lastOfRun={lastOfRun}
            mine={mine}
            nameOf={nameOf}
            onLongPress={(m) => setActionFor(m)}
            onOpenMedia={setViewing}
            onPressReply={jumpTo}
            senderName={nameOf(item.senderJid)}
            showName={showName}
          />
        </Animated.View>
      </View>
    );
  };

  return (
    <View style={styles.flex}>
      <AppHeader
        actions={
          group ? (
            <IconButton icon="information-outline" iconColor="#fff" onPress={() => setInfoOpen(true)} />
          ) : (
            <View style={styles.headerActions}>
              <IconButton accessibilityLabel="Videollamada" icon="video-outline" iconColor="#fff" onPress={() => startCall(peerJid, true)} />
              <IconButton accessibilityLabel="Llamada de voz" icon="phone-outline" iconColor="#fff" onPress={() => startCall(peerJid, false)} />
            </View>
          )
        }
        backgroundColor={headerColor}
        left={
          <View style={styles.headerLeft}>
            <IconButton icon="arrow-left" iconColor="#fff" onPress={onBack} />
            <PressableScale onPress={group ? () => setInfoOpen(true) : onOpenProfile} scaleTo={0.9}>
              <PersonAvatar group={group} jid={peerJid} label={title} online={online} size={36} uri={avatarUri(group ? room : contact)} />
            </PressableScale>
          </View>
        }
        subtitle={status}
        title={title}
      />
      {pinnedId ? (
        <Animated.View entering={FadeIn.duration(200)} style={[styles.pinBar, { backgroundColor: theme.colors.elevation?.level2 || theme.colors.surface, borderBottomColor: theme.colors.outlineVariant }]}>
          <PressableScale accessibilityLabel="Ir al mensaje fijado" onPress={() => jumpTo(pinnedId)} scaleTo={0.98} style={styles.pinMain}>
            <MaterialCommunityIcons color="#0d9488" name="pin" size={18} />
            <View style={styles.flex}>
              <Text style={{ color: "#0d9488", fontSize: 12, fontWeight: "800" }}>Mensaje fijado</Text>
              <Text numberOfLines={1} style={{ color: theme.colors.onSurfaceVariant }}>{room?.pinnedMsg || "Toca para verlo"}</Text>
            </View>
          </PressableScale>
          {isAdmin ? <IconButton accessibilityLabel="Desfijar" icon="close" onPress={unpin} size={18} /> : null}
        </Animated.View>
      ) : null}
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.flex}>
        <Animated.FlatList
          contentContainerStyle={styles.listContent}
          data={messages}
          inverted
          keyboardShouldPersistTaps="handled"
          keyExtractor={(m) => m._id}
          ListEmptyComponent={
            <Animated.View entering={FadeIn.delay(200)} style={styles.emptyChat}>
              <Text style={{ fontSize: 40 }}>👋</Text>
              <Text style={{ color: theme.colors.onSurfaceVariant }}>Escribe el primer mensaje</Text>
            </Animated.View>
          }
          ListFooterComponent={messages.length >= limit ? <Button compact onPress={() => setLimit((l) => l + PAGE)}>Cargar anteriores</Button> : null}
          ListHeaderComponent={
            <View>
              {uploads.map((u) => (
                <View key={u.id} style={[styles.bubbleRow, styles.mine, { marginTop: 8 }]}>
                  <UploadingBubble kind={u.kind} label={u.label} />
                </View>
              ))}
              {typingFrom ? <TypingBubble name={group ? nameOf(typingFrom).split(" ")[0] : undefined} /> : null}
            </View>
          }
          onScrollToIndexFailed={() => {}}
          ref={listRef}
          renderItem={renderMessage}
        />
        <ChatComposer
          editing={editing}
          group={group}
          members={(room?.members || []).filter((m) => m.jid !== myJid)}
          nameOf={nameOf}
          onCancelContext={() => {
            setReplyTo(null);
            setEditing(null);
          }}
          onError={setError}
          onUploading={setUploads}
          peerJid={peerJid}
          replyTo={withPreview(replyTo)}
        />
      </KeyboardAvoidingView>
      <MessageActionsSheet
        message={actionFor}
        mine={actionFor?.direction === "out"}
        onClose={() => setActionFor(null)}
        onDelete={remove}
        onEdit={(m) => {
          setReplyTo(null);
          setEditing(m);
        }}
        onForward={setForwarding}
        onPin={isAdmin ? pin : undefined}
        onReact={react}
        onReply={(m) => {
          setEditing(null);
          setReplyTo(m);
        }}
        pinned={!!actionFor && actionFor.stanzaId === pinnedId}
      />
      <ForwardSheet contacts={contacts} conversations={conversations} fromPeer={peerJid} message={forwarding} onClose={() => setForwarding(null)} rooms={rooms} />
      <MediaViewer item={viewing} onClose={() => setViewing(null)} title={viewing ? nameOf(viewing.direction === "out" ? myJid : viewing.senderJid || peerJid) : ""} />
      {group ? <GroupInfoSheet contacts={contacts} myJid={myJid} onClose={() => setInfoOpen(false)} onLeft={onBack} room={room} visible={infoOpen} /> : null}
      <Snackbar duration={4000} onDismiss={() => setError("")} style={styles.snack} visible={!!error}>
        {error}
      </Snackbar>
      {confirmNode}
    </View>
  );
}

const styles = StyleSheet.create({
  bubbleRow: { alignItems: "flex-end", flexDirection: "row", gap: 6 },
  dayChip: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4 },
  dayWrap: { alignItems: "center", marginVertical: 10 },
  emptyChat: { alignItems: "center", gap: 6, padding: 40, transform: [{ scaleY: -1 }] },
  flex: { flex: 1 },
  groupAvatarSlot: { height: 28, width: 28 },
  headerActions: { flexDirection: "row" },
  headerLeft: { alignItems: "center", flexDirection: "row" },
  listContent: { paddingHorizontal: 12, paddingVertical: 8 },
  mine: { justifyContent: "flex-end" },
  notice: { borderRadius: 12, maxWidth: "85%", paddingHorizontal: 12, paddingVertical: 6 },
  noticeWrap: { alignItems: "center", marginVertical: 6 },
  pinBar: { alignItems: "center", borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", paddingLeft: 14 },
  pinMain: { alignItems: "center", flexDirection: "row", flexGrow: 1, flexShrink: 1, gap: 10, paddingVertical: 8 },
  snack: { borderRadius: 14, marginBottom: 80 },
  theirs: { justifyContent: "flex-start" },
});
