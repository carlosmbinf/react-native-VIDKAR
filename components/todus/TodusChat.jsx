import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, TextInput as RNTextInput, View } from "react-native";
import { Button, IconButton, Text, useTheme } from "react-native-paper";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import Animated, {
  FadeIn,
  ZoomIn,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import AppHeader from "../Header/AppHeader";
import GroupInfoSheet from "./GroupInfoSheet";
import { startCall } from "./todusCallEngine";
import { avatarUri } from "./todusAvatar";
import { PersonAvatar, PressableScale, TODUS_GRADIENT, TypingBubble, tap } from "./TodusUi";
import { avatarColor, fmtDayLabel, fmtLastSeen, fmtTime, isOnline, peerLabel, presenceLabel, sameDay } from "./todusFormat";
import { callTodus, todusErrorMessage } from "./useTodusAccess";
import { useTodusMessages } from "./useTodusData";

const PAGE = 60;
const isGroupJid = (jid) => /@muclight\./.test(jid || "");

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

function SendButton({ enabled, onPress, busy }) {
  const s = useSharedValue(enabled ? 1 : 0.85);
  React.useEffect(() => {
    s.value = withTiming(enabled ? 1 : 0.85, { duration: 160 });
  }, [enabled, s]);
  const style = useAnimatedStyle(() => ({ opacity: 0.45 + 0.55 * (s.value - 0.85) / 0.15, transform: [{ scale: s.value }] }));
  const pop = useSharedValue(1);
  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  return (
    <Animated.View style={[style]}>
      <Animated.View style={popStyle}>
        <PressableScale
          haptic={false}
          onPress={() => {
            if (!enabled || busy) return;
            tap();
            pop.value = withSequence(withTiming(0.8, { duration: 80 }), withTiming(1, { duration: 120 }));
            onPress();
          }}
        >
          <LinearGradient colors={TODUS_GRADIENT} style={styles.send}>
            <MaterialCommunityIcons color="#fff" name="send" size={20} />
          </LinearGradient>
        </PressableScale>
      </Animated.View>
    </Animated.View>
  );
}

export default function TodusChat({ contact, contacts, headerColor, myJid, onBack, onOpenProfile, peerJid, room }) {
  const theme = useTheme();
  const group = isGroupJid(peerJid);
  const [limit, setLimit] = React.useState(PAGE);
  const [text, setText] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState("");
  const [infoOpen, setInfoOpen] = React.useState(false);
  const mountedAt = React.useRef(Date.now()).current;

  const { messages, typingFrom } = useTodusMessages(peerJid, limit);

  React.useEffect(() => {
    callTodus("todus.chat.markRead", peerJid).catch(() => {});
    callTodus("todus.chat.history", peerJid).catch(() => {});
    // Grupo sin miembros cargados: se piden para mostrar nombres y fotos de quien escribe.
    if (group && !room?.members?.length) callTodus("todus.groups.reload", peerJid).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peerJid]);

  React.useEffect(() => {
    if (messages.length) callTodus("todus.chat.markRead", peerJid).catch(() => {});
  }, [messages.length, peerJid]);

  const online = !group && isOnline(contact?.presence);
  const lastSeen = useLastSeen(peerJid, !group && !online);
  const title = group ? room?.name || "Grupo" : peerLabel(contact?.name, peerJid);
  // En grupos: nombre y foto de quien escribe (agenda > alias de toDus > numero).
  const memberByJid = new Map((room?.members || []).map((m) => [m.jid, m]));
  const contactOf = (jid) => contacts?.find((c) => c.jid === jid);
  const senderName = (jid) => peerLabel(contactOf(jid)?.name || memberByJid.get(jid)?.alias, jid);
  const senderAvatar = (jid) => {
    const c = contactOf(jid);
    return avatarUri(c?.avatarKey ? c : memberByJid.get(jid));
  };

  let status = "";
  if (typingFrom) {
    status = group ? `${senderName(typingFrom).split(" ")[0]} está escribiendo…` : "escribiendo…";
  } else if (group) {
    status = room?.memberCount ? `${room.memberCount} miembros` : "";
  } else if (online) {
    status = presenceLabel(contact.presence) || "en línea";
  } else {
    const seen = lastSeen?.lastSeen || contact?.lastSeenAt;
    status = seen ? fmtLastSeen(seen) : "";
  }

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError("");
    setText("");
    try {
      await callTodus("todus.chat.send", peerJid, body);
    } catch (e) {
      setText(body);
      setError(todusErrorMessage(e));
    } finally {
      setSending(false);
    }
  };

  const renderMessage = ({ item, index }) => {
    const mine = item.direction === "out";
    const older = messages[index + 1]; // la lista esta invertida
    const newer = messages[index - 1];
    const newDay = !older || !sameDay(older.timestamp, item.timestamp);
    const sameSenderAbove = older && !newDay && older.direction === item.direction && older.senderJid === item.senderJid;
    const lastOfRun = !newer || newer.direction !== item.direction || newer.senderJid !== item.senderJid;
    const fresh = new Date(item.timestamp).getTime() > mountedAt - 1000;
    const showName = group && !mine && item.senderJid && !sameSenderAbove;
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
              {lastOfRun ? <PersonAvatar jid={item.senderJid} label={senderName(item.senderJid)} size={28} uri={senderAvatar(item.senderJid)} /> : null}
            </View>
          ) : null}
          {mine ? (
            <LinearGradient
              colors={TODUS_GRADIENT}
              end={{ x: 1, y: 1 }}
              start={{ x: 0, y: 0 }}
              style={[styles.bubble, styles.bubbleMine, lastOfRun && styles.tailMine]}
            >
              <Text style={styles.bodyMine}>{item.body}</Text>
              <View style={styles.meta}>
                <Text style={styles.timeMine}>{fmtTime(item.timestamp)}</Text>
                <MaterialCommunityIcons color="rgba(255,255,255,0.85)" name={item.state === "sent" ? "check" : "check-all"} size={14} />
              </View>
            </LinearGradient>
          ) : (
            <View style={[styles.bubble, { backgroundColor: theme.colors.surfaceVariant }, lastOfRun && styles.tailTheirs]}>
              {showName ? (
                <Text style={{ color: avatarColor(item.senderJid), fontSize: 12, fontWeight: "800" }}>{senderName(item.senderJid)}</Text>
              ) : null}
              <Text style={{ color: theme.colors.onSurface }}>{item.body}</Text>
              <Text style={[styles.timeTheirs, { color: theme.colors.outline }]}>{fmtTime(item.timestamp)}</Text>
            </View>
          )}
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
          ListHeaderComponent={typingFrom ? <TypingBubble name={group ? senderName(typingFrom).split(" ")[0] : undefined} /> : null}
          renderItem={renderMessage}
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Animated.View entering={ZoomIn.duration(260)} style={styles.composerWrap}>
          <View style={[styles.composer, { backgroundColor: theme.colors.surfaceVariant }]}>
            <RNTextInput
              maxLength={4000}
              multiline
              onChangeText={setText}
              placeholder="Escribe un mensaje"
              placeholderTextColor={theme.colors.outline}
              style={[styles.input, { color: theme.colors.onSurface }]}
              value={text}
            />
          </View>
          <SendButton busy={sending} enabled={!!text.trim()} onPress={send} />
        </Animated.View>
      </KeyboardAvoidingView>
      {group ? <GroupInfoSheet contacts={contacts} myJid={myJid} onClose={() => setInfoOpen(false)} onLeft={onBack} room={room} visible={infoOpen} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  headerActions: { flexDirection: "row" },
  bodyMine: { color: "#fff" },
  bubble: { borderRadius: 18, maxWidth: "80%", paddingHorizontal: 13, paddingVertical: 8 },
  bubbleMine: { alignSelf: "flex-end" },
  bubbleRow: { alignItems: "flex-end", flexDirection: "row", gap: 6 },
  composer: { borderRadius: 24, flex: 1, minHeight: 46, justifyContent: "center", paddingHorizontal: 16 },
  composerWrap: { alignItems: "flex-end", flexDirection: "row", gap: 8, paddingBottom: 10, paddingHorizontal: 10, paddingTop: 4 },
  dayChip: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4 },
  dayWrap: { alignItems: "center", marginVertical: 10 },
  emptyChat: { alignItems: "center", gap: 6, padding: 40, transform: [{ scaleY: -1 }] },
  error: { color: "#dc2626", paddingHorizontal: 16 },
  flex: { flex: 1 },
  groupAvatarSlot: { height: 28, width: 28 },
  headerLeft: { alignItems: "center", flexDirection: "row" },
  input: { fontSize: 16, maxHeight: 120, paddingVertical: Platform.OS === "ios" ? 10 : 6 },
  listContent: { paddingHorizontal: 12, paddingVertical: 8 },
  meta: { alignItems: "center", alignSelf: "flex-end", flexDirection: "row", gap: 4 },
  mine: { justifyContent: "flex-end" },
  send: { alignItems: "center", borderRadius: 23, height: 46, justifyContent: "center", width: 46 },
  tailMine: { borderBottomRightRadius: 5 },
  tailTheirs: { borderBottomLeftRadius: 5 },
  theirs: { justifyContent: "flex-start" },
  timeMine: { color: "rgba(255,255,255,0.8)", fontSize: 10 },
  timeTheirs: { alignSelf: "flex-end", fontSize: 10 },
});
