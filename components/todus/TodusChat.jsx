import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { Keyboard, KeyboardAvoidingView, Platform, StyleSheet, View } from "react-native";
import { Button, IconButton, Snackbar, Text, useTheme } from "react-native-paper";
import Animated, { FadeIn, ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { getVidkarDropView } from "../../modules/vidkar-drop/src";
import ChatComposer from "./ChatComposer";
import ChatHeader, { useChatHeaderInset } from "./ChatHeader";
import { ForwardSheet, MessageActionsSheet } from "./ChatSheets";
import GroupInfoSheet from "./GroupInfoSheet";
import MediaViewer from "./MediaViewer";
import MessageBubble, { UploadingBubble } from "./MessageBubble";
import { startCall } from "./todusCallEngine";
import { avatarUri } from "./todusAvatar";
import { Glass } from "./TodusGlass";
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

// Fondo del chat: degradado suave con halos de color (el cristal de la cabecera y del
// compositor lo desenfoca al pasar por debajo).
function ChatWallpaper({ dark, onWidth }) {
  const colors = dark ? ["#06201f", "#0a1a1f", "#0b1220"] : ["#dff3ee", "#e8f1f7", "#eef2f9"];
  return (
    <View onLayout={onWidth ? (e) => onWidth(Math.round(e.nativeEvent.layout.width)) : undefined} pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient colors={colors} end={{ x: 0.8, y: 1 }} start={{ x: 0.1, y: 0 }} style={StyleSheet.absoluteFill} />
      <View style={[styles.halo, { backgroundColor: dark ? "rgba(20,184,166,0.16)" : "rgba(20,184,166,0.20)", right: -90, top: 120 }]} />
      <View style={[styles.halo, { backgroundColor: dark ? "rgba(59,130,246,0.12)" : "rgba(59,130,246,0.14)", bottom: 140, left: -120 }]} />
    </View>
  );
}

export default function TodusChat({ contact, contacts, conversations, myJid, onBack, onOpenProfile, peerJid, room, rooms }) {
  const theme = useTheme();
  const group = isGroupJid(peerJid);
  const [limit, setLimit] = React.useState(PAGE);
  const [error, setError] = React.useState("");
  const [infoOpen, setInfoOpen] = React.useState(false);
  const [actionFor, setActionFor] = React.useState(null);
  const [forwarding, setForwarding] = React.useState(null);
  const [replyTo, setReplyTo] = React.useState(null);
  const [editing, setEditing] = React.useState(null);
  const [viewing, setViewing] = React.useState(null); // { items, index } de la galeria abierta
  const [showJump, setShowJump] = React.useState(false);
  const [dropping, setDropping] = React.useState(false);
  const sendFilesRef = React.useRef(null);
  const DropView = React.useMemo(() => getVidkarDropView(), []);
  const headerInset = useChatHeaderInset();
  const insets = useSafeAreaInsets();
  // El compositor flota sobre la lista: se mide su alto para dejar ese hueco al final del chat.
  const [composerH, setComposerH] = React.useState(76);
  // Ancho del panel del chat: en pantallas grandes (o con la lista al lado) las burbujas no
  // deben estirarse a todo el ancho.
  const [paneW, setPaneW] = React.useState(0);
  const bubbleMax = paneW > 700 ? Math.min(Math.round(paneW * 0.65), 640) : undefined;
  const [kbOpen, setKbOpen] = React.useState(false);
  React.useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", () => setKbOpen(true));
    const hide = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () => setKbOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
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

  // Galeria del chat (fotos, GIF y videos en orden cronologico) para pasar de uno a otro.
  const openMedia = (item) => {
    const items = messages.filter((m) => !m.deleted && m.mediaKey && ["image", "gif", "video"].includes(m.kind)).reverse();
    const index = Math.max(0, items.findIndex((m) => m._id === item._id));
    setViewing({ index, items: items.length ? items : [item] });
  };

  // Archivos soltados sobre el chat (desde Fotos, Archivos u otra app): se confirma y se envian.
  const onDropped = (event) => {
    const files = event?.nativeEvent?.files || [];
    if (!files.length) return;
    const names = files.slice(0, 4).map((f) => f.name).join(", ") + (files.length > 4 ? `… (+${files.length - 4})` : "");
    confirm({
      confirmLabel: "Enviar",
      icon: "send-outline",
      message: `${names}`,
      onConfirm: () => sendFilesRef.current?.(files),
      title: files.length === 1 ? `Enviar archivo a ${title}` : `Enviar ${files.length} archivos a ${title}`,
    });
  };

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
              <Glass intensity={30} radius={12} tint={theme.dark ? "dark" : "light"}>
                <Text style={[styles.dayText, { color: theme.colors.onSurfaceVariant }]}>{fmtDayLabel(item.timestamp)}</Text>
              </Glass>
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
            <Glass intensity={30} radius={12} tint={theme.dark ? "dark" : "light"}>
              <Text style={[styles.dayText, { color: theme.colors.onSurfaceVariant }]}>{fmtDayLabel(item.timestamp)}</Text>
            </Glass>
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
            maxWidth={bubbleMax}
            lastOfRun={lastOfRun}
            mine={mine}
            nameOf={nameOf}
            onLongPress={(m) => setActionFor(m)}
            onOpenMedia={openMedia}
            onPressReply={jumpTo}
            senderName={nameOf(item.senderJid)}
            showName={showName}
          />
        </Animated.View>
      </View>
    );
  };

  const Root = DropView || View;
  const rootProps = DropView
    ? {
        enabled: !editing,
        onDragStateChange: (e) => setDropping(!!e?.nativeEvent?.active),
        onDropError: (e) => setError(e?.nativeEvent?.message || "No se pudo leer el archivo soltado"),
        onFilesDropped: onDropped,
      }
    : null;

  return (
    <Root style={styles.flex} {...rootProps}>
      <ChatWallpaper dark={theme.dark} onWidth={setPaneW} />
      <ChatHeader
        avatar={avatarUri(group ? room : contact)}
        group={group}
        jid={peerJid}
        onBack={onBack}
        onInfo={() => setInfoOpen(true)}
        onPressTitle={group ? () => setInfoOpen(true) : onOpenProfile}
        onVideo={() => startCall(peerJid, true)}
        onVoice={() => startCall(peerJid, false)}
        online={online}
        status={status}
        statusActive={!!typingFrom || online}
        title={title}
      />
      {pinnedId ? (
        <View style={[styles.pinWrap, { top: headerInset }]}>
        <Glass intensity={40} radius={16} tint={theme.dark ? "dark" : "light"} style={styles.pinBar}>
          <PressableScale accessibilityLabel="Ir al mensaje fijado" onPress={() => jumpTo(pinnedId)} scaleTo={0.98} style={styles.pinMain}>
            <MaterialCommunityIcons color="#0d9488" name="pin" size={18} />
            <View style={styles.flex}>
              <Text style={{ color: "#0d9488", fontSize: 12, fontWeight: "800" }}>Mensaje fijado</Text>
              <Text numberOfLines={1} style={{ color: theme.colors.onSurfaceVariant }}>{room?.pinnedMsg || "Toca para verlo"}</Text>
            </View>
          </PressableScale>
          {isAdmin ? <IconButton accessibilityLabel="Desfijar" icon="close" onPress={unpin} size={18} /> : null}
        </Glass>
        </View>
      ) : null}
      {/* Android de borde a borde no redimensiona la ventana: tambien necesita el relleno. */}
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <View style={[styles.flex, { marginBottom: -composerH }]}>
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
          ListFooterComponent={
            <View style={{ paddingTop: headerInset + (pinnedId ? 62 : 6) }}>
              {messages.length >= limit ? <Button compact onPress={() => setLimit((l) => l + PAGE)}>Cargar anteriores</Button> : null}
            </View>
          }
          ListHeaderComponent={
            <View style={{ paddingBottom: composerH + 8 }}>
              {uploads.map((u) => (
                <View key={u.id} style={[styles.bubbleRow, styles.mine, { marginTop: 8 }]}>
                  <UploadingBubble kind={u.kind} label={u.label} />
                </View>
              ))}
              {typingFrom ? <TypingBubble name={group ? nameOf(typingFrom).split(" ")[0] : undefined} /> : null}
            </View>
          }
          onScroll={(e) => {
            const far = e.nativeEvent.contentOffset.y > 420;
            setShowJump((v) => (v === far ? v : far));
          }}
          onScrollToIndexFailed={() => {}}
          scrollEventThrottle={64}
          ref={listRef}
          renderItem={renderMessage}
        />
        {showJump ? (
          <View style={[styles.jumpWrap, { bottom: composerH + 12 }]}>
            <Glass interactive intensity={45} radius={22} tint={theme.dark ? "dark" : "light"} style={styles.jump}>
              <PressableScale accessibilityLabel="Ir al último mensaje" onPress={() => listRef.current?.scrollToOffset({ animated: true, offset: 0 })} scaleTo={0.88} style={styles.jumpHit}>
                <MaterialCommunityIcons color={theme.colors.onSurface} name="chevron-down" size={26} />
              </PressableScale>
            </Glass>
          </View>
        ) : null}
        </View>
        <View onLayout={(e) => setComposerH(Math.round(e.nativeEvent.layout.height))} style={[styles.dock, { paddingBottom: kbOpen ? 0 : insets.bottom }]}>
        <LinearGradient
          colors={theme.dark ? ["rgba(11,18,32,0)", "rgba(11,18,32,0.72)"] : ["rgba(238,242,249,0)", "rgba(238,242,249,0.8)"]}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />
        <ChatComposer
          editing={editing}
          sendFilesRef={sendFilesRef}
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
        </View>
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
      <MediaViewer
        index={viewing?.index || 0}
        items={viewing?.items}
        onClose={() => setViewing(null)}
        titleOf={(m) => (m ? nameOf(m.direction === "out" ? myJid : m.senderJid || peerJid) : "")}
      />
      {group ? <GroupInfoSheet contacts={contacts} myJid={myJid} onClose={() => setInfoOpen(false)} onLeft={onBack} room={room} visible={infoOpen} /> : null}
      <Snackbar duration={4000} onDismiss={() => setError("")} style={styles.snack} visible={!!error}>
        {error}
      </Snackbar>
      {confirmNode}
      {dropping ? (
        <View pointerEvents="none" style={styles.dropWrap}>
          <Glass intensity={60} radius={22} style={styles.dropBox} tint={theme.dark ? "dark" : "light"}>
            <View style={styles.dropInner}>
              <MaterialCommunityIcons color="#0d9488" name="tray-arrow-down" size={54} />
              <Text style={{ color: theme.colors.onSurface, fontSize: 18, fontWeight: "800" }}>Suelta para enviar</Text>
              <Text numberOfLines={1} style={{ color: theme.colors.onSurfaceVariant }}>a {title}</Text>
            </View>
          </Glass>
        </View>
      ) : null}
    </Root>
  );
}

const styles = StyleSheet.create({
  bubbleRow: { alignItems: "flex-end", flexDirection: "row", gap: 6 },
  dropBox: { alignSelf: "stretch", flex: 1 },
  dropInner: { alignItems: "center", borderColor: "#0d9488", borderRadius: 22, borderStyle: "dashed", borderWidth: 2, flex: 1, gap: 6, justifyContent: "center" },
  dropWrap: { bottom: 12, left: 12, position: "absolute", right: 12, top: 100, zIndex: 50 },
  dayText: { fontSize: 11, fontWeight: "700", paddingHorizontal: 12, paddingVertical: 4 },
  dayWrap: { alignItems: "center", marginVertical: 10 },
  halo: { borderRadius: 220, height: 380, position: "absolute", width: 380 },
  jump: { height: 44, width: 44 },
  jumpHit: { alignItems: "center", height: 44, justifyContent: "center", width: 44 },
  dock: { zIndex: 5 },
  jumpWrap: { position: "absolute", right: 14 },
  emptyChat: { alignItems: "center", gap: 6, padding: 40, transform: [{ scaleY: -1 }] },
  flex: { flex: 1 },
  groupAvatarSlot: { height: 28, width: 28 },
  listContent: { paddingHorizontal: 12, paddingVertical: 8 },
  mine: { justifyContent: "flex-end" },
  notice: { borderRadius: 12, maxWidth: "85%", paddingHorizontal: 12, paddingVertical: 6 },
  noticeWrap: { alignItems: "center", marginVertical: 6 },
  pinBar: { alignItems: "center", flexDirection: "row", paddingLeft: 14 },
  pinWrap: { left: 10, position: "absolute", right: 10, zIndex: 20 },
  pinMain: { alignItems: "center", flexDirection: "row", flexGrow: 1, flexShrink: 1, gap: 10, paddingVertical: 8 },
  snack: { borderRadius: 14, marginBottom: 80 },
  theirs: { justifyContent: "flex-start" },
});
