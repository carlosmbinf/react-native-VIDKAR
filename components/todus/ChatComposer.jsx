import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import * as Contacts from "expo-contacts/legacy";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { Platform, TextInput as RNTextInput, StyleSheet, View } from "react-native";
import { Text, useTheme } from "react-native-paper";
import Animated, { ZoomIn, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from "react-native-reanimated";

import { AttachSheet, StickerSheet } from "./ChatSheets";
import { Glass, hasLiquidGlass } from "./TodusGlass";
import { PersonAvatar, PressableScale, TODUS_GRADIENT, tap } from "./TodusUi";
import { avatarColor } from "./todusFormat";
import { avatarUri } from "./todusAvatar";
import { fmtDuration, kindForMime, uploadTodusFile } from "./todusMedia";
import { callTodus, todusErrorMessage } from "./useTodusAccess";

const TYPING_EVERY_MS = 4000;

function RecordingDot() {
  const o = useSharedValue(1);
  React.useEffect(() => {
    o.value = withRepeat(withSequence(withTiming(0.25, { duration: 500 }), withTiming(1, { duration: 500 })), -1);
  }, [o]);
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[styles.recDot, style]} />;
}

/**
 * Compositor del chat de Todus. Gestiona texto (con menciones en grupos), respuesta,
 * edicion, adjuntos, stickers, notas de voz y el aviso "escribiendo…".
 */
export default function ChatComposer({ peerJid, group, members, nameOf, replyTo, editing, onCancelContext, onUploading, onError, sendFilesRef }) {
  const theme = useTheme();
  const [text, setText] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [mentions, setMentions] = React.useState([]); // [{ user, label }]
  const [mentionQuery, setMentionQuery] = React.useState(null);
  const [sheet, setSheet] = React.useState(null); // 'attach' | 'sticker'
  const lastTyping = React.useRef(0);
  const typingStop = React.useRef(null);

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recState = useAudioRecorderState(recorder, 250);
  const [recording, setRecording] = React.useState(false);

  // Editar: precarga el texto del mensaje.
  React.useEffect(() => {
    if (editing) setText(editing.body || "");
  }, [editing]);

  React.useEffect(() => () => {
    clearTimeout(typingStop.current);
    if (lastTyping.current) callTodus("todus.chat.typing", peerJid, false).catch(() => {});
  }, [peerJid]);

  const signalTyping = (value) => {
    if (!value.trim()) return;
    const now = Date.now();
    if (now - lastTyping.current > TYPING_EVERY_MS) {
      lastTyping.current = now;
      callTodus("todus.chat.typing", peerJid, true).catch(() => {});
    }
    clearTimeout(typingStop.current);
    typingStop.current = setTimeout(() => {
      lastTyping.current = 0;
      callTodus("todus.chat.typing", peerJid, false).catch(() => {});
    }, 5000);
  };

  const onChange = (value) => {
    setText(value);
    signalTyping(value);
    // "@nombre" al final del texto: sugerencias de miembros.
    const m = group ? value.match(/(?:^|\s)@([^\s@]{0,30})$/) : null;
    setMentionQuery(m ? m[1].toLowerCase() : null);
    setMentions((list) => list.filter((x) => value.includes(`@${x.label}`)));
  };

  const pickMention = (member) => {
    const label = nameOf(member.jid).split(" ")[0];
    setText((t) => t.replace(/@([^\s@]{0,30})$/, `@${label} `));
    setMentions((list) => [...list.filter((x) => x.user !== member.jid), { user: member.jid, label }]);
    setMentionQuery(null);
  };

  const suggestions =
    mentionQuery === null
      ? []
      : (members || []).filter((m) => nameOf(m.jid).toLowerCase().includes(mentionQuery) || m.jid.includes(mentionQuery)).slice(0, 6);

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    onError("");
    clearTimeout(typingStop.current);
    lastTyping.current = 0;
    try {
      if (editing) {
        await callTodus("todus.chat.edit", peerJid, editing.stanzaId, body);
      } else {
        const ments = mentions
          .map((m) => ({ user: m.user, offset: body.indexOf(`@${m.label}`), length: m.label.length + 1 }))
          .filter((m) => m.offset >= 0);
        await callTodus("todus.chat.send", peerJid, body, { replyTo: replyTo?.stanzaId || undefined, mentions: ments });
      }
      setText("");
      setMentions([]);
      onCancelContext();
    } catch (e) {
      onError(todusErrorMessage(e));
    } finally {
      setSending(false);
    }
  };

  // ---- adjuntos ------------------------------------------------------------------
  const upload = async (kind, fileUri, meta = {}) => {
    const label = { image: "Enviando foto…", video: "Enviando vídeo…", voice: "Enviando nota de voz…", audio: "Enviando audio…", gif: "Enviando GIF…" }[kind] || "Enviando archivo…";
    const id = `${Date.now()}`;
    onUploading((list) => [...list, { id, label, kind }]);
    try {
      await uploadTodusFile("todus.media.ticket", [peerJid, kind, { ...meta, replyTo: replyTo?.stanzaId || undefined }], fileUri);
      onCancelContext();
    } catch (e) {
      onError(todusErrorMessage(e));
    } finally {
      onUploading((list) => list.filter((x) => x.id !== id));
    }
  };

  const fromAssets = async (assets) => {
    for (const a of assets || []) {
      const kind = a.type === "video" ? "video" : kindForMime(a.mimeType, a.fileName || a.uri);
      await upload(kind, a.uri, {
        name: a.fileName || undefined,
        width: a.width || undefined,
        height: a.height || undefined,
        duration: a.duration ? Math.round(a.duration / 1000) : undefined,
      });
    }
  };

  // Archivos soltados desde otras apps (zona nativa del chat): se envian uno a uno.
  const sendDropped = async (files) => {
    for (const f of files || []) {
      const kind = kindForMime(f.mimeType, f.name);
      await upload(kind, f.uri, { name: f.name });
    }
  };
  if (sendFilesRef) sendFilesRef.current = sendDropped;

  const onPick = async (key) => {
    try {
      if (key === "gallery") {
        const res = await ImagePicker.launchImageLibraryAsync({ allowsMultipleSelection: true, mediaTypes: ["images", "videos"], quality: 0.85, selectionLimit: 10 });
        if (!res.canceled) await fromAssets(res.assets);
      } else if (key === "camera") {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return onError("Necesitas permitir el acceso a la cámara");
        const res = await ImagePicker.launchCameraAsync({ mediaTypes: ["images", "videos"], quality: 0.85 });
        if (!res.canceled) await fromAssets(res.assets);
      } else if (key === "document" || key === "audio") {
        const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: true, type: key === "audio" ? "audio/*" : "*/*" });
        if (!res.canceled) {
          for (const f of res.assets.slice(0, 10)) {
            await upload(key === "audio" ? "audio" : kindForMime(f.mimeType, f.name) === "image" ? "image" : "file", f.uri, { name: f.name });
          }
        }
      } else if (key === "location") {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (!perm.granted) return onError("Necesitas permitir el acceso a la ubicación");
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        await callTodus("todus.chat.sendLocation", peerJid, pos.coords.latitude, pos.coords.longitude);
      } else if (key === "contact") {
        const perm = await Contacts.requestPermissionsAsync();
        if (!perm.granted) return onError("Necesitas permitir el acceso a la agenda");
        const c = await Contacts.presentContactPickerAsync();
        const number = c?.phoneNumbers?.[0]?.number;
        if (c && number) await callTodus("todus.chat.sendContact", peerJid, c.name || number, number);
        else if (c) onError("Ese contacto no tiene número");
      } else if (key === "sticker") {
        setSheet("sticker");
      }
    } catch (e) {
      onError(todusErrorMessage(e));
    }
    return undefined;
  };

  // ---- notas de voz ----------------------------------------------------------------
  const startRecording = async () => {
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) return onError("Necesitas permitir el micrófono para grabar notas de voz");
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      tap();
      setRecording(true);
      callTodus("todus.chat.typing", peerJid, true).catch(() => {});
    } catch (e) {
      onError(todusErrorMessage(e));
    }
    return undefined;
  };

  const stopRecording = async (sendIt) => {
    const seconds = Math.round((recState.durationMillis || 0) / 1000);
    try {
      await recorder.stop();
    } catch {
      // ya parado
    }
    setRecording(false);
    await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    callTodus("todus.chat.typing", peerJid, false).catch(() => {});
    // El APK solo envia notas de mas de 1 s.
    if (sendIt && recorder.uri && seconds >= 1) await upload("voice", recorder.uri, { duration: seconds, name: `voz_${Date.now()}.m4a` });
  };

  const hasText = !!text.trim();
  const context = editing || replyTo;
  const glassy = hasLiquidGlass();
  const sendIcon = (
    <Animated.View entering={ZoomIn.duration(160)} key={recording ? "r" : hasText || editing ? "s" : "m"}>
      <MaterialCommunityIcons color="#fff" name={recording || hasText || editing ? (editing ? "check" : "send") : "microphone"} size={21} />
    </Animated.View>
  );
  return (
    <View>
      {suggestions.length ? (
        <View style={styles.suggest}>
          <Glass intensity={55} radius={16} tint={theme.dark ? "dark" : "light"}>
          {suggestions.map((m) => (
            <PressableScale key={m.jid} onPress={() => pickMention(m)} scaleTo={0.98}>
              <View style={styles.suggestRow}>
                <PersonAvatar jid={m.jid} label={nameOf(m.jid)} size={30} uri={avatarUri(m)} />
                <Text numberOfLines={1} style={{ color: theme.colors.onSurface, flex: 1, fontWeight: "600" }}>{nameOf(m.jid)}</Text>
              </View>
            </PressableScale>
          ))}
          </Glass>
        </View>
      ) : null}
      {context ? (
        <View style={styles.context}>
          <Glass intensity={55} radius={16} style={styles.contextGlass} tint={theme.dark ? "dark" : "light"}>
          <MaterialCommunityIcons color="#0d9488" name={editing ? "pencil-outline" : "reply-outline"} size={20} />
          <View style={[styles.contextBar, { borderLeftColor: editing ? "#0d9488" : avatarColor(context.senderJid) }]}>
            <Text style={{ color: "#0d9488", fontSize: 12, fontWeight: "800" }}>
              {editing ? "Editando mensaje" : `Respondiendo a ${context.direction === "out" ? "ti" : nameOf(context.senderJid)}`}
            </Text>
            <Text numberOfLines={1} style={{ color: theme.colors.onSurfaceVariant, fontSize: 13 }}>{context.body || context.lastPreview || "Adjunto"}</Text>
          </View>
          <PressableScale
            accessibilityLabel="Cancelar"
            onPress={() => {
              if (editing) setText("");
              onCancelContext();
            }}
            scaleTo={0.85}
          >
            <MaterialCommunityIcons color={theme.colors.onSurfaceVariant} name="close" size={20} />
          </PressableScale>
          </Glass>
        </View>
      ) : null}
      <View style={styles.wrap}>
        {recording ? (
          <View style={styles.grow}>
          <Glass intensity={55} radius={24} style={styles.recBar} tint={theme.dark ? "dark" : "light"}>
            <PressableScale accessibilityLabel="Descartar nota de voz" onPress={() => stopRecording(false)} scaleTo={0.85}>
              <MaterialCommunityIcons color="#dc2626" name="delete-outline" size={24} />
            </PressableScale>
            <RecordingDot />
            <Text style={{ color: theme.colors.onSurface, fontVariant: ["tabular-nums"], fontWeight: "700" }}>{fmtDuration((recState.durationMillis || 0) / 1000)}</Text>
            <Text style={{ color: theme.colors.onSurfaceVariant, flex: 1, fontSize: 12 }}>Grabando nota de voz…</Text>
          </Glass>
          </View>
        ) : (
          <Glass intensity={55} radius={24} style={styles.grow} tint={theme.dark ? "dark" : "light"}>
          <View style={styles.composer}>
            {!editing ? (
              <PressableScale accessibilityLabel="Adjuntar" onPress={() => setSheet("attach")} scaleTo={0.85}>
                <MaterialCommunityIcons color={theme.colors.onSurfaceVariant} name="paperclip" size={22} style={styles.attachIcon} />
              </PressableScale>
            ) : null}
            <RNTextInput
              maxLength={16000}
              multiline
              onChangeText={onChange}
              placeholder={editing ? "Edita el mensaje" : "Escribe un mensaje"}
              placeholderTextColor={theme.colors.outline}
              style={[styles.input, { color: theme.colors.onSurface }]}
              value={text}
            />
            {!editing && !hasText ? (
              <PressableScale accessibilityLabel="Cámara" onPress={() => onPick("camera")} scaleTo={0.85}>
                <MaterialCommunityIcons color={theme.colors.onSurfaceVariant} name="camera-outline" size={23} style={styles.camIcon} />
              </PressableScale>
            ) : null}
          </View>
          </Glass>
        )}
        <PressableScale
          accessibilityLabel={recording ? "Enviar nota de voz" : hasText || editing ? "Enviar" : "Grabar nota de voz"}
          haptic={false}
          onPress={() => {
            if (recording) stopRecording(true);
            else if (hasText || editing) send();
            else startRecording();
          }}
          scaleTo={0.88}
        >
          {glassy ? (
            <Glass interactive radius={23} style={[styles.send, sending && { opacity: 0.6 }]} tint="dark" tintColor="rgba(13,148,136,0.85)">
              <View style={styles.sendIn}>{sendIcon}</View>
            </Glass>
          ) : (
            <LinearGradient colors={TODUS_GRADIENT} style={[styles.send, sending && { opacity: 0.6 }]}>
              {sendIcon}
            </LinearGradient>
          )}
        </PressableScale>
      </View>
      <AttachSheet onClose={() => setSheet(null)} onPick={onPick} visible={sheet === "attach"} />
      <StickerSheet
        onClose={() => setSheet(null)}
        onSend={(pack, file) => callTodus("todus.chat.sendSticker", peerJid, pack, file).catch((e) => onError(todusErrorMessage(e)))}
        visible={sheet === "sticker"}
      />
    </View>
  );
}


const styles = StyleSheet.create({
  attachIcon: { marginRight: 6 },
  camIcon: { marginLeft: 6 },
  composer: { alignItems: "center", flexDirection: "row", minHeight: 46, paddingHorizontal: 12 },
  context: { marginHorizontal: 10, marginTop: 4 },
  contextGlass: { alignItems: "center", flexDirection: "row", gap: 10, paddingHorizontal: 12, paddingVertical: 8 },
  grow: { flex: 1 },
  contextBar: { borderLeftWidth: 3, flex: 1, paddingLeft: 8 },
  input: { flex: 1, fontSize: 16, maxHeight: 120, paddingVertical: Platform.OS === "ios" ? 10 : 6 },
  recBar: { alignItems: "center", flexDirection: "row", gap: 10, minHeight: 46, paddingHorizontal: 14 },
  recDot: { backgroundColor: "#dc2626", borderRadius: 5, height: 10, width: 10 },
  send: { alignItems: "center", borderRadius: 23, height: 46, justifyContent: "center", width: 46 },
  sendIn: { alignItems: "center", height: 46, justifyContent: "center", width: 46 },
  suggest: { marginHorizontal: 10, marginTop: 4 },
  suggestRow: { alignItems: "center", flexDirection: "row", gap: 10, paddingHorizontal: 12, paddingVertical: 6 },
  wrap: { alignItems: "flex-end", flexDirection: "row", gap: 8, paddingBottom: 10, paddingHorizontal: 10, paddingTop: 4 },
});
