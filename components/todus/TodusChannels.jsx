import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, TextInput as RNTextInput, Share, StyleSheet, Switch, View } from "react-native";
import { Button, IconButton, Snackbar, Text, useTheme } from "react-native-paper";
import Animated, { FadeIn, ZoomIn } from "react-native-reanimated";

import AppHeader from "../Header/AppHeader";
import MediaViewer from "./MediaViewer";
import MessageBubble from "./MessageBubble";
import { avatarUri } from "./todusAvatar";
import { SheetFrame, SheetList, useConfirmSheet } from "./TodusSheets";
import { PersonAvatar, PressableScale, TODUS_GRADIENT, tap } from "./TodusUi";
import { fmtDayLabel, fmtListTime, peerLabel, sameDay } from "./todusFormat";
import { QUICK_REACTIONS, kindForMime, uploadTodusFile } from "./todusMedia";
import { callTodus, todusErrorMessage } from "./useTodusAccess";
import { useTodusChannelPubs } from "./useTodusData";

const PAGE = 40;
export const channelUrl = (link) => (link ? `https://chat.todus.cu/@${link}` : "");
export const canChannel = (ch, right) => ch?.role === "owner" || (ch?.role === "admin" && (ch.rights || []).includes(right));
const RIGHTS = [
  { key: "pm", label: "Publicar" },
  { key: "eom", label: "Editar publicaciones de otros" },
  { key: "dom", label: "Borrar publicaciones de otros" },
  { key: "ci", label: "Cambiar la información" },
  { key: "iwl", label: "Invitar con enlace" },
  { key: "aa", label: "Nombrar administradores" },
];
const LAST = { image: "📷 Foto", video: "🎬 Vídeo", voice: "🎤 Nota de voz", audio: "🎵 Audio", file: "📄 Archivo", gif: "GIF", sticker: "Sticker", location: "📍 Ubicación", contact: "👤 Contacto" };

// ---- lista ----------------------------------------------------------------------------

export function ChannelsPanel({ channels, onOpen, query }) {
  const theme = useTheme();
  const q = (query || "").trim().toLowerCase();
  const data = (channels || []).filter((c) => !q || (c.name || "").toLowerCase().includes(q));
  return (
    <Animated.FlatList
      contentContainerStyle={styles.listContent}
      data={data}
      keyExtractor={(c) => c.jid}
      ListEmptyComponent={
        <Animated.View entering={FadeIn.delay(150)} style={styles.empty}>
          <Text style={{ fontSize: 40 }}>📢</Text>
          <Text style={{ color: theme.colors.onSurfaceVariant, textAlign: "center" }}>
            No sigues ningún canal. Crea uno o únete con un enlace de chat.todus.cu.
          </Text>
        </Animated.View>
      }
      renderItem={({ item, index }) => (
        <Animated.View entering={ZoomIn.delay(Math.min(index, 8) * 45).duration(260)}>
          <PressableScale onPress={() => onOpen(item.jid)} scaleTo={0.98} style={styles.row}>
            <PersonAvatar group jid={item.jid} label={item.name || "Canal"} size={50} uri={avatarUri(item)} />
            <View style={styles.flex}>
              <View style={styles.nameRow}>
                <Text numberOfLines={1} style={[styles.flexShrink, item.unread ? styles.bold : null]} variant="titleSmall">{item.name || "Canal"}</Text>
                {item.role === "owner" || item.role === "admin" ? <MaterialCommunityIcons color="#0d9488" name="shield-crown-outline" size={14} /> : null}
              </View>
              <Text numberOfLines={1} style={{ color: theme.colors.onSurfaceVariant }} variant="bodySmall">
                {item.lastBody ? LAST[item.lastBody] || item.lastBody : `${item.subscribers || 0} suscriptores`}
              </Text>
            </View>
            <View style={styles.meta}>
              {item.lastAt && new Date(item.lastAt).getTime() > 0 ? <Text style={{ color: theme.colors.outline }} variant="labelSmall">{fmtListTime(item.lastAt)}</Text> : null}
              {item.unread ? (
                <View style={styles.unread}>
                  <Text style={styles.unreadText}>{item.unread > 99 ? "99+" : item.unread}</Text>
                </View>
              ) : null}
            </View>
          </PressableScale>
        </Animated.View>
      )}
    />
  );
}

export function CreateChannelSheet({ visible, onClose, onCreated }) {
  const theme = useTheme();
  const [name, setName] = React.useState("");
  const [desc, setDesc] = React.useState("");
  const [isPublic, setPublic] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    if (visible) {
      setName("");
      setDesc("");
      setError("");
    }
  }, [visible]);
  const create = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const { jid } = await callTodus("todus.channels.create", name.trim(), desc.trim(), isPublic);
      onClose();
      onCreated(jid);
    } catch (e) {
      setError(todusErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const field = [styles.field, { backgroundColor: theme.colors.surfaceVariant, color: theme.colors.onSurface }];
  return (
    <SheetFrame
      footer={
        <PressableScale disabled={!name.trim() || busy} onPress={create} style={[styles.primary, (!name.trim() || busy) && styles.disabled]}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Crear canal</Text>}
        </PressableScale>
      }
      onClose={onClose}
      subtitle={error || "Solo los administradores publican; el resto lo sigue."}
      title="Nuevo canal"
      visible={visible}
    >
      <RNTextInput maxLength={60} onChangeText={setName} placeholder="Nombre del canal" placeholderTextColor={theme.colors.outline} style={field} value={name} />
      <RNTextInput maxLength={1000} multiline onChangeText={setDesc} placeholder="Descripción (opcional)" placeholderTextColor={theme.colors.outline} style={[...field, styles.fieldMulti]} value={desc} />
      <View style={styles.switchRow}>
        <View style={styles.flex}>
          <Text style={styles.bold}>Canal público</Text>
          <Text style={{ color: theme.colors.onSurfaceVariant }} variant="bodySmall">Cualquiera con el enlace puede encontrarlo y suscribirse.</Text>
        </View>
        <Switch onValueChange={setPublic} thumbColor="#fff" trackColor={{ true: "#0d9488" }} value={isPublic} />
      </View>
    </SheetFrame>
  );
}

/** Unirse a un grupo o canal pegando su enlace de chat.todus.cu (con vista previa). */
export function JoinLinkSheet({ visible, onClose, onJoined }) {
  const theme = useTheme();
  const [link, setLink] = React.useState("");
  const [preview, setPreview] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    if (!visible) return;
    setLink("");
    setPreview(null);
    setError("");
    // Si el portapapeles ya tiene un enlace de toDus, se precarga (sin teclear).
    Clipboard.getStringAsync()
      .then((t) => {
        if (/chat\.todus\.cu\//i.test(t || "")) setLink(t.trim());
      })
      .catch(() => {});
  }, [visible]);
  const look = async () => {
    setBusy(true);
    setError("");
    setPreview(null);
    try {
      setPreview(await callTodus("todus.invite.preview", link.trim()));
    } catch (e) {
      setError(todusErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const join = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await callTodus("todus.invite.join", link.trim());
      onClose();
      onJoined?.(res.kind, preview?.jid);
    } catch (e) {
      setError(todusErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <SheetFrame
      footer={
        <PressableScale disabled={!link.trim() || busy} onPress={preview ? join : look} style={[styles.primary, (!link.trim() || busy) && styles.disabled]}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>{preview ? (preview.kind === "channel" ? "Suscribirme" : "Unirme al grupo") : "Ver invitación"}</Text>}
        </PressableScale>
      }
      onClose={onClose}
      subtitle={error || "Pega un enlace de grupo o de canal de toDus."}
      title="Unirse con enlace"
      visible={visible}
    >
      <View style={styles.linkRow}>
        <RNTextInput
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={(t) => {
            setLink(t);
            setPreview(null);
          }}
          placeholder="https://chat.todus.cu/…"
          placeholderTextColor={theme.colors.outline}
          style={[styles.field, styles.flex, { backgroundColor: theme.colors.surfaceVariant, color: theme.colors.onSurface }]}
          value={link}
        />
        <PressableScale
          accessibilityLabel="Pegar"
          onPress={async () => {
            const t = await Clipboard.getStringAsync().catch(() => "");
            if (t) {
              setLink(t.trim());
              setPreview(null);
            }
          }}
          scaleTo={0.85}
        >
          <View style={[styles.roundBtn, { backgroundColor: theme.colors.surfaceVariant }]}>
            <MaterialCommunityIcons color="#0d9488" name="content-paste" size={20} />
          </View>
        </PressableScale>
      </View>
      {preview ? (
        <Animated.View entering={ZoomIn.duration(220)} style={[styles.previewCard, { backgroundColor: theme.colors.surfaceVariant }]}>
          <PersonAvatar group jid={preview.jid || preview.code} label={preview.name || "?"} size={56} />
          <View style={styles.flex}>
            <Text style={styles.bold} variant="titleMedium">{preview.name || (preview.kind === "channel" ? "Canal" : "Grupo")}</Text>
            <Text style={{ color: theme.colors.onSurfaceVariant }} variant="bodySmall">
              {preview.kind === "channel" ? "Canal" : "Grupo"} · {preview.members || 0} {preview.kind === "channel" ? "suscriptores" : "miembros"}
            </Text>
            {preview.description ? <Text numberOfLines={3} variant="bodySmall">{preview.description}</Text> : null}
          </View>
        </Animated.View>
      ) : null}
    </SheetFrame>
  );
}

// ---- informacion y administracion ---------------------------------------------------------

function ChannelInfoSheet({ channel, visible, onClose, onLeft, contacts, myJid }) {
  const theme = useTheme();
  const [mode, setMode] = React.useState("info"); // info | edit | members | rights
  const [members, setMembers] = React.useState(null);
  const [target, setTarget] = React.useState(null);
  const [rights, setRights] = React.useState([]);
  const [name, setName] = React.useState("");
  const [desc, setDesc] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [confirm, confirmNode] = useConfirmSheet();
  const contactBy = React.useMemo(() => new Map((contacts || []).map((c) => [c.jid, c])), [contacts]);
  const nameOf = (m) => (m.jid === myJid ? "Tú" : peerLabel(contactBy.get(m.jid)?.name || m.name, m.jid));

  React.useEffect(() => {
    if (visible) {
      setMode("info");
      setError("");
      setMembers(null);
    }
  }, [visible]);

  if (!channel) return null;
  const canInfo = canChannel(channel, "ci");
  const canAdmins = canChannel(channel, "aa");
  const url = channelUrl(channel.link);

  const run = async (fn) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(todusErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const loadMembers = () =>
    run(async () => {
      setMode("members");
      const res = await callTodus("todus.channels.members", channel.jid, 0);
      setMembers(res.members || []);
    });
  const save = () =>
    run(async () => {
      await callTodus("todus.channels.edit", channel.jid, { name: name.trim() || undefined, description: desc.trim() });
      setMode("info");
    });
  const togglePublic = (v) => run(() => callTodus("todus.channels.edit", channel.jid, { isPublic: v }));
  const changePhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ allowsEditing: true, aspect: [1, 1], mediaTypes: ["images"], quality: 0.9 });
    if (!res.canceled) run(() => uploadTodusFile("todus.channels.photoTicket", [channel.jid], res.assets[0].uri));
  };
  const share = () => url && Share.share({ message: `Sigue ${channel.name || "mi canal"} en toDus: ${url}`, url });
  const regenerate = () =>
    confirm({
      confirmLabel: "Cambiar enlace",
      icon: "link-variant-off",
      message: "El enlace actual dejará de funcionar.",
      onConfirm: () => run(() => callTodus("todus.channels.edit", channel.jid, { regenerateLink: true })),
      title: "Nuevo enlace",
    });
  const leave = () =>
    confirm({
      confirmLabel: "Salir",
      destructive: true,
      icon: "exit-to-app",
      message: `Dejarás de seguir ${channel.name || "este canal"}.`,
      onConfirm: () =>
        run(async () => {
          await callTodus("todus.channels.leave", channel.jid);
          onClose();
          onLeft();
        }),
      title: "Salir del canal",
    });
  const openRights = (m) => {
    setTarget(m);
    setRights(m.role === "admin" ? m.rights || [] : ["pm"]);
    setMode("rights");
  };
  const saveRights = (list) =>
    run(async () => {
      await callTodus("todus.channels.setAdmin", channel.jid, target.jid, list);
      setMembers((ms) => ms.map((m) => (m.jid === target.jid ? { ...m, role: list.length ? "admin" : "member", rights: list } : m)));
      setMode("members");
    });
  const removeSub = (m) =>
    confirm({
      confirmLabel: "Expulsar",
      destructive: true,
      icon: "account-remove-outline",
      message: `${nameOf(m)} dejará de estar suscrito al canal.`,
      onConfirm: () =>
        run(async () => {
          await callTodus("todus.channels.removeSubscriber", channel.jid, m.jid);
          setMembers((ms) => ms.filter((x) => x.jid !== m.jid));
        }),
      title: "Expulsar suscriptor",
    });

  const field = [styles.field, { backgroundColor: theme.colors.surfaceVariant, color: theme.colors.onSurface }];
  let footer = null;
  if (mode === "edit") {
    footer = (
      <View style={styles.row2}>
        <PressableScale onPress={() => setMode("info")} style={[styles.btn, { backgroundColor: theme.colors.surfaceVariant }]}>
          <Text style={styles.bold}>Cancelar</Text>
        </PressableScale>
        <PressableScale disabled={busy || !name.trim()} onPress={save} style={[styles.btn, styles.btnPrimary, (busy || !name.trim()) && styles.disabled]}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={[styles.bold, { color: "#fff" }]}>Guardar</Text>}
        </PressableScale>
      </View>
    );
  } else if (mode === "rights") {
    footer = (
      <View style={styles.row2}>
        {target?.role === "admin" ? (
          <PressableScale disabled={busy} onPress={() => saveRights([])} style={[styles.btn, styles.btnDanger]}>
            <Text style={[styles.bold, { color: "#dc2626" }]}>Quitar admin</Text>
          </PressableScale>
        ) : (
          <PressableScale onPress={() => setMode("members")} style={[styles.btn, { backgroundColor: theme.colors.surfaceVariant }]}>
            <Text style={styles.bold}>Volver</Text>
          </PressableScale>
        )}
        <PressableScale disabled={busy || !rights.length} onPress={() => saveRights(rights)} style={[styles.btn, styles.btnPrimary, (busy || !rights.length) && styles.disabled]}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={[styles.bold, { color: "#fff" }]}>Guardar</Text>}
        </PressableScale>
      </View>
    );
  } else if (mode === "members") {
    footer = (
      <PressableScale onPress={() => setMode("info")} style={[styles.btn, { backgroundColor: theme.colors.surfaceVariant }]}>
        <Text style={styles.bold}>Volver</Text>
      </PressableScale>
    );
  } else {
    footer = (
      <PressableScale disabled={busy} onPress={leave} style={[styles.btn, styles.btnDanger]}>
        <MaterialCommunityIcons color="#dc2626" name="exit-to-app" size={18} />
        <Text style={[styles.bold, { color: "#dc2626" }]}>Salir del canal</Text>
      </PressableScale>
    );
  }

  const titles = { info: channel.name || "Canal", edit: "Editar canal", members: "Suscriptores", rights: target ? `Permisos de ${nameOf(target)}` : "Permisos" };
  return (
    <>
      <SheetFrame footer={<>{error ? <Text style={styles.error}>{error}</Text> : null}{footer}</>} onClose={onClose} title={titles[mode]} visible={visible}>
        {mode === "info" ? (
          <Animated.View entering={FadeIn.duration(200)} style={styles.hero}>
            <PressableScale disabled={!canInfo} onPress={changePhoto} scaleTo={0.94}>
              <PersonAvatar group jid={channel.jid} label={channel.name || "Canal"} ring size={88} uri={avatarUri(channel)} />
              {canInfo ? (
                <View style={styles.camBadge}>
                  {busy ? <ActivityIndicator color="#fff" size="small" /> : <MaterialCommunityIcons color="#fff" name="camera-outline" size={16} />}
                </View>
              ) : null}
            </PressableScale>
            <Text style={[styles.bold, { textAlign: "center" }]} variant="titleLarge">{channel.name || "Canal"}</Text>
            {channel.description ? <Text style={{ color: theme.colors.onSurfaceVariant, textAlign: "center" }}>{channel.description}</Text> : null}
            <Text style={{ color: theme.colors.onSurfaceVariant }} variant="bodySmall">
              {channel.subscribers || 0} suscriptores · {channel.isPublic ? "público" : "privado"}
            </Text>
            <View style={styles.quick}>
              {canInfo ? (
                <QuickAction
                  icon="pencil-outline"
                  label="Editar"
                  onPress={() => {
                    setName(channel.name || "");
                    setDesc(channel.description || "");
                    setMode("edit");
                  }}
                />
              ) : null}
              {url ? <QuickAction icon="share-variant-outline" label="Compartir" onPress={share} /> : null}
              {url ? <QuickAction icon="content-copy" label="Copiar enlace" onPress={() => Clipboard.setStringAsync(url)} /> : null}
              {canAdmins || channel.role === "owner" ? <QuickAction icon="account-group-outline" label="Suscriptores" onPress={loadMembers} /> : null}
            </View>
            {canInfo ? (
              <View style={[styles.switchRow, { alignSelf: "stretch" }]}>
                <Text style={[styles.flex, styles.bold]}>Canal público</Text>
                <Switch disabled={busy} onValueChange={togglePublic} thumbColor="#fff" trackColor={{ true: "#0d9488" }} value={!!channel.isPublic} />
              </View>
            ) : null}
            {canInfo && url ? <Button compact onPress={regenerate}>Generar un enlace nuevo</Button> : null}
          </Animated.View>
        ) : null}
        {mode === "edit" ? (
          <View style={styles.form}>
            <RNTextInput maxLength={60} onChangeText={setName} placeholder="Nombre" placeholderTextColor={theme.colors.outline} style={field} value={name} />
            <RNTextInput maxLength={1000} multiline onChangeText={setDesc} placeholder="Descripción" placeholderTextColor={theme.colors.outline} style={[...field, styles.fieldMulti]} value={desc} />
          </View>
        ) : null}
        {mode === "members" ? (
          <SheetList
            data={members || []}
            keyExtractor={(m) => m.jid}
            ListEmptyComponent={members ? <Text style={styles.emptyText}>Sin suscriptores.</Text> : <ActivityIndicator style={{ margin: 20 }} />}
            renderItem={({ item }) => {
              const me = item.jid === myJid;
              return (
                <View style={styles.person}>
                  <PersonAvatar jid={item.jid} label={nameOf(item)} size={42} uri={avatarUri(contactBy.get(item.jid)) || avatarUri(item)} />
                  <View style={styles.flex}>
                    <Text numberOfLines={1} style={styles.bold}>{nameOf(item)}</Text>
                    <Text style={{ color: theme.colors.onSurfaceVariant }} variant="bodySmall">
                      {item.role === "owner" ? "Propietario" : item.role === "admin" ? "Administrador" : "Suscriptor"}
                    </Text>
                  </View>
                  {canAdmins && !me && item.role !== "owner" ? (
                    <PressableScale accessibilityLabel="Permisos de administrador" onPress={() => openRights(item)} scaleTo={0.85} style={styles.iconChip}>
                      <MaterialCommunityIcons color="#0d9488" name={item.role === "admin" ? "shield-edit-outline" : "shield-plus-outline"} size={20} />
                    </PressableScale>
                  ) : null}
                  {canAdmins && !me && item.role !== "owner" ? (
                    <PressableScale accessibilityLabel="Expulsar" onPress={() => removeSub(item)} scaleTo={0.85} style={[styles.iconChip, styles.iconChipDanger]}>
                      <MaterialCommunityIcons color="#dc2626" name="account-remove-outline" size={20} />
                    </PressableScale>
                  ) : null}
                </View>
              );
            }}
            style={{ maxHeight: 420 }}
          />
        ) : null}
        {mode === "rights" ? (
          <View style={styles.form}>
            {RIGHTS.map((r) => (
              <View key={r.key} style={styles.switchRow}>
                <Text style={styles.flex}>{r.label}</Text>
                <Switch
                  onValueChange={(v) => setRights((list) => (v ? [...list, r.key] : list.filter((x) => x !== r.key)))}
                  thumbColor="#fff"
                  trackColor={{ true: "#0d9488" }}
                  value={rights.includes(r.key)}
                />
              </View>
            ))}
          </View>
        ) : null}
      </SheetFrame>
      {confirmNode}
    </>
  );
}

function QuickAction({ icon, label, onPress }) {
  const theme = useTheme();
  return (
    <PressableScale onPress={onPress} scaleTo={0.9}>
      <View style={[styles.quickBtn, { backgroundColor: theme.colors.surfaceVariant }]}>
        <MaterialCommunityIcons color="#0d9488" name={icon} size={20} />
        <Text style={styles.quickText}>{label}</Text>
      </View>
    </PressableScale>
  );
}

// ---- vista del canal ------------------------------------------------------------------------

function PubActionsSheet({ pub, channel, myJid, onClose, onEdit, onError }) {
  const [confirm, confirmNode] = useConfirmSheet();
  const visible = !!pub;
  const mine = pub?.by === myJid;
  const canEdit = pub && (!pub.kind || pub.kind === "text") && ((mine && canChannel(channel, "pm")) || canChannel(channel, "eom"));
  const canDelete = pub && ((mine && canChannel(channel, "pm")) || canChannel(channel, "dom"));
  const my = pub?.reactions?.find((r) => r.jid === myJid)?.emoji;
  const react = (e) => {
    tap();
    onClose();
    callTodus("todus.channels.react", channel.jid, pub.pubId, my === e ? "" : e).catch((err) => onError(todusErrorMessage(err)));
  };
  const del = () => {
    const p = pub;
    onClose();
    setTimeout(
      () =>
        confirm({
          confirmLabel: "Eliminar",
          destructive: true,
          icon: "delete-outline",
          message: "La publicación se borrará para todos los suscriptores.",
          onConfirm: () => callTodus("todus.channels.deletePub", channel.jid, p.pubId).catch((err) => onError(todusErrorMessage(err))),
          title: "Eliminar publicación",
        }),
      180
    );
  };
  return (
    <>
      <SheetFrame onClose={onClose} title="Publicación" visible={visible}>
        <View style={styles.reactRow}>
          {QUICK_REACTIONS.map((e) => (
            <PressableScale key={e} onPress={() => react(e)} scaleTo={0.8}>
              <View style={[styles.reactBtn, my === e && styles.reactOn]}>
                <Text style={{ fontSize: 26 }}>{e}</Text>
              </View>
            </PressableScale>
          ))}
        </View>
        {pub?.body ? (
          <ActionRow
            icon="content-copy"
            label="Copiar texto"
            onPress={() => {
              Clipboard.setStringAsync(pub.body);
              onClose();
            }}
          />
        ) : null}
        {canEdit ? (
          <ActionRow
            icon="pencil-outline"
            label="Editar"
            onPress={() => {
              const p = pub;
              onClose();
              onEdit(p);
            }}
          />
        ) : null}
        {canDelete ? <ActionRow color="#dc2626" icon="delete-outline" label="Eliminar" onPress={del} /> : null}
      </SheetFrame>
      {confirmNode}
    </>
  );
}

function ActionRow({ icon, label, onPress, color }) {
  const theme = useTheme();
  return (
    <PressableScale onPress={onPress} scaleTo={0.98}>
      <View style={styles.action}>
        <View style={[styles.actionIcon, { backgroundColor: `${color || "#0d9488"}1a` }]}>
          <MaterialCommunityIcons color={color || "#0d9488"} name={icon} size={21} />
        </View>
        <Text style={{ color: color || theme.colors.onSurface, fontSize: 15, fontWeight: "600" }}>{label}</Text>
      </View>
    </PressableScale>
  );
}

export function ChannelView({ chJid, onBack, headerColor, myJid, contacts }) {
  const theme = useTheme();
  const [limit, setLimit] = React.useState(PAGE);
  const [infoOpen, setInfoOpen] = React.useState(false);
  const [actionFor, setActionFor] = React.useState(null);
  const [editing, setEditing] = React.useState(null);
  const [viewing, setViewing] = React.useState(null);
  const [text, setText] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [uploading, setUploading] = React.useState(0);
  const [loadingOlder, setLoadingOlder] = React.useState(false);
  const [noMore, setNoMore] = React.useState(false);
  const [error, setError] = React.useState("");
  const { pubs, channel } = useTodusChannelPubs(chJid, limit);
  const canPublish = canChannel(channel, "pm");

  React.useEffect(() => {
    callTodus("todus.channels.loadPubs", chJid, null).catch((e) => setError(todusErrorMessage(e)));
  }, [chJid]);

  React.useEffect(() => {
    if (editing) setText(editing.body || "");
  }, [editing]);

  const older = async () => {
    if (loadingOlder || noMore) return;
    const last = pubs[pubs.length - 1];
    if (!last) return;
    setLoadingOlder(true);
    try {
      const res = await callTodus("todus.channels.loadPubs", chJid, last.pubId);
      if (!res.more) setNoMore(true);
      setLimit((l) => l + PAGE);
    } catch (e) {
      setError(todusErrorMessage(e));
    } finally {
      setLoadingOlder(false);
    }
  };

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      if (editing) await callTodus("todus.channels.editPub", chJid, editing.pubId, body);
      else await callTodus("todus.channels.publish", chJid, body);
      setText("");
      setEditing(null);
    } catch (e) {
      setError(todusErrorMessage(e));
    } finally {
      setSending(false);
    }
  };

  const attach = async (source) => {
    let started = false;
    try {
      let file = null;
      if (source === "gallery") {
        const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images", "videos"], quality: 0.85 });
        if (!res.canceled) {
          const a = res.assets[0];
          file = { uri: a.uri, kind: a.type === "video" ? "video" : kindForMime(a.mimeType, a.fileName || a.uri), name: a.fileName, duration: a.duration ? Math.round(a.duration / 1000) : undefined };
        }
      } else {
        const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
        if (!res.canceled) {
          const f = res.assets[0];
          const k = kindForMime(f.mimeType, f.name);
          file = { uri: f.uri, kind: k === "gif" || k === "image" || k === "video" || k === "audio" ? k : "file", name: f.name };
        }
      }
      if (!file) return;
      started = true;
      setUploading((n) => n + 1);
      await uploadTodusFile("todus.channels.mediaTicket", [chJid, file.kind, { name: file.name || undefined, duration: file.duration, caption: text.trim() || undefined }], file.uri);
      setText("");
    } catch (e) {
      setError(todusErrorMessage(e));
    } finally {
      if (started) setUploading((n) => Math.max(0, n - 1));
    }
  };

  const renderPub = ({ item, index }) => {
    const prevOlder = pubs[index + 1];
    const newDay = !prevOlder || !sameDay(prevOlder.timestamp, item.timestamp);
    const msg = { ...item, _id: item.pubId, stanzaId: item.pubId, direction: "in", senderJid: item.by, mediaKey: item.mediaKey };
    return (
      <View>
        {newDay ? (
          <View style={styles.dayWrap}>
            <View style={[styles.dayChip, { backgroundColor: theme.dark ? "rgba(148,163,184,0.18)" : "rgba(15,118,110,0.10)" }]}>
              <Text style={{ color: theme.colors.onSurfaceVariant, fontSize: 11, fontWeight: "700" }}>{fmtDayLabel(item.timestamp)}</Text>
            </View>
          </View>
        ) : null}
        <View style={styles.pubRow}>
          <MessageBubble item={msg} lastOfRun mine={false} onLongPress={() => setActionFor(item)} onOpenMedia={setViewing} />
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.background }]}>
      <AppHeader
        actions={<IconButton icon="information-outline" iconColor="#fff" onPress={() => setInfoOpen(true)} />}
        backgroundColor={headerColor}
        left={
          <View style={styles.headerLeft}>
            <IconButton icon="arrow-left" iconColor="#fff" onPress={onBack} />
            <PressableScale onPress={() => setInfoOpen(true)} scaleTo={0.9}>
              <PersonAvatar group jid={chJid} label={channel?.name || "Canal"} size={36} uri={avatarUri(channel)} />
            </PressableScale>
          </View>
        }
        subtitle={channel ? `${channel.subscribers || 0} suscriptores` : ""}
        title={channel?.name || "Canal"}
      />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.flex}>
        <Animated.FlatList
          contentContainerStyle={styles.chatContent}
          data={pubs}
          inverted
          keyExtractor={(p) => p.pubId}
          ListEmptyComponent={
            <Animated.View entering={FadeIn.delay(200)} style={[styles.empty, styles.flipped]}>
              <Text style={{ fontSize: 40 }}>📢</Text>
              <Text style={{ color: theme.colors.onSurfaceVariant }}>{canPublish ? "Publica la primera novedad" : "Aún no hay publicaciones"}</Text>
            </Animated.View>
          }
          ListFooterComponent={pubs.length && !noMore ? <Button compact loading={loadingOlder} onPress={older}>Cargar anteriores</Button> : null}
          ListHeaderComponent={
            uploading ? (
              <View style={styles.uploading}>
                <ActivityIndicator color="#0d9488" size="small" />
                <Text style={{ color: theme.colors.onSurfaceVariant }}>Publicando adjunto…</Text>
              </View>
            ) : null
          }
          renderItem={renderPub}
        />
        {canPublish ? (
          <View>
            {editing ? (
              <Animated.View entering={ZoomIn.duration(180)} style={[styles.context, { backgroundColor: theme.colors.elevation.level2 }]}>
                <MaterialCommunityIcons color="#0d9488" name="pencil-outline" size={20} />
                <Text numberOfLines={1} style={[styles.flex, { color: theme.colors.onSurfaceVariant }]}>Editando publicación</Text>
                <PressableScale
                  onPress={() => {
                    setEditing(null);
                    setText("");
                  }}
                  scaleTo={0.85}
                >
                  <MaterialCommunityIcons color={theme.colors.onSurfaceVariant} name="close" size={20} />
                </PressableScale>
              </Animated.View>
            ) : null}
            <View style={styles.composerWrap}>
              <View style={[styles.composer, { backgroundColor: theme.colors.surfaceVariant }]}>
                {!editing ? (
                  <>
                    <PressableScale accessibilityLabel="Foto o vídeo" onPress={() => attach("gallery")} scaleTo={0.85}>
                      <MaterialCommunityIcons color={theme.colors.onSurfaceVariant} name="image-outline" size={22} style={styles.attachIcon} />
                    </PressableScale>
                    <PressableScale accessibilityLabel="Archivo" onPress={() => attach("document")} scaleTo={0.85}>
                      <MaterialCommunityIcons color={theme.colors.onSurfaceVariant} name="paperclip" size={22} style={styles.attachIcon} />
                    </PressableScale>
                  </>
                ) : null}
                <RNTextInput
                  maxLength={16000}
                  multiline
                  onChangeText={setText}
                  placeholder={editing ? "Edita la publicación" : "Publicar en el canal"}
                  placeholderTextColor={theme.colors.outline}
                  style={[styles.input, { color: theme.colors.onSurface }]}
                  value={text}
                />
              </View>
              <PressableScale accessibilityLabel="Publicar" disabled={!text.trim() || sending} onPress={send} scaleTo={0.88}>
                <LinearGradient colors={TODUS_GRADIENT} style={[styles.send, (!text.trim() || sending) && { opacity: 0.6 }]}>
                  {sending ? <ActivityIndicator color="#fff" size="small" /> : <MaterialCommunityIcons color="#fff" name={editing ? "check" : "send"} size={21} />}
                </LinearGradient>
              </PressableScale>
            </View>
          </View>
        ) : (
          <View style={[styles.readOnly, { backgroundColor: theme.colors.elevation.level1 }]}>
            <MaterialCommunityIcons color={theme.colors.onSurfaceVariant} name="bullhorn-outline" size={16} />
            <Text style={{ color: theme.colors.onSurfaceVariant }} variant="bodySmall">Solo los administradores pueden publicar</Text>
          </View>
        )}
      </KeyboardAvoidingView>
      <PubActionsSheet channel={channel} myJid={myJid} onClose={() => setActionFor(null)} onEdit={setEditing} onError={setError} pub={actionFor} />
      <ChannelInfoSheet channel={channel} contacts={contacts} myJid={myJid} onClose={() => setInfoOpen(false)} onLeft={onBack} visible={infoOpen} />
      <MediaViewer index={0} items={viewing ? [viewing] : undefined} onClose={() => setViewing(null)} titleOf={() => channel?.name || ""} />
      <Snackbar duration={4000} onDismiss={() => setError("")} style={styles.snack} visible={!!error}>
        {error}
      </Snackbar>
    </View>
  );
}

const styles = StyleSheet.create({
  action: { alignItems: "center", flexDirection: "row", gap: 14, paddingVertical: 10 },
  actionIcon: { alignItems: "center", borderRadius: 12, height: 38, justifyContent: "center", width: 38 },
  attachIcon: { marginRight: 8 },
  bold: { fontWeight: "800" },
  btn: { alignItems: "center", borderRadius: 16, flex: 1, flexDirection: "row", gap: 6, justifyContent: "center", paddingVertical: 13 },
  btnDanger: { backgroundColor: "rgba(220,38,38,0.12)" },
  btnPrimary: { backgroundColor: "#0d9488" },
  camBadge: { alignItems: "center", backgroundColor: "#0d9488", borderColor: "#fff", borderRadius: 15, borderWidth: 2, bottom: 0, height: 30, justifyContent: "center", position: "absolute", right: 0, width: 30 },
  chatContent: { paddingHorizontal: 12, paddingVertical: 8 },
  composer: { alignItems: "center", borderRadius: 24, flex: 1, flexDirection: "row", minHeight: 46, paddingHorizontal: 12 },
  composerWrap: { alignItems: "flex-end", flexDirection: "row", gap: 8, paddingBottom: 10, paddingHorizontal: 10, paddingTop: 4 },
  context: { alignItems: "center", borderRadius: 16, flexDirection: "row", gap: 10, marginHorizontal: 10, marginTop: 4, paddingHorizontal: 12, paddingVertical: 8 },
  dayChip: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4 },
  dayWrap: { alignItems: "center", marginVertical: 10 },
  disabled: { opacity: 0.45 },
  empty: { alignItems: "center", gap: 8, padding: 36 },
  emptyText: { padding: 20, textAlign: "center" },
  error: { color: "#dc2626", marginBottom: 6 },
  field: { borderRadius: 14, fontSize: 16, marginTop: 8, paddingHorizontal: 14, paddingVertical: 12 },
  fieldMulti: { minHeight: 90, textAlignVertical: "top" },
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  flipped: { transform: [{ scaleY: -1 }] },
  form: { gap: 4, paddingVertical: 6 },
  headerLeft: { alignItems: "center", flexDirection: "row" },
  hero: { alignItems: "center", gap: 6, paddingVertical: 4 },
  iconChip: { backgroundColor: "rgba(13,148,136,0.1)", borderRadius: 14, padding: 8 },
  iconChipDanger: { backgroundColor: "rgba(220,38,38,0.1)" },
  input: { flex: 1, fontSize: 16, maxHeight: 120, paddingVertical: Platform.OS === "ios" ? 10 : 6 },
  linkRow: { alignItems: "center", flexDirection: "row", gap: 8 },
  listContent: { paddingBottom: 120, paddingHorizontal: 12 },
  meta: { alignItems: "flex-end", gap: 4 },
  nameRow: { alignItems: "center", flexDirection: "row", gap: 4 },
  person: { alignItems: "center", flexDirection: "row", gap: 10, paddingVertical: 7 },
  previewCard: { alignItems: "center", borderRadius: 18, flexDirection: "row", gap: 12, marginTop: 12, padding: 14 },
  primary: { alignItems: "center", backgroundColor: "#0d9488", borderRadius: 16, paddingVertical: 14 },
  primaryText: { color: "#fff", fontSize: 15, fontWeight: "800" },
  pubRow: { alignItems: "flex-start", marginTop: 8 },
  quick: { flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "center", marginTop: 6 },
  quickBtn: { alignItems: "center", borderRadius: 14, gap: 2, minWidth: 78, paddingHorizontal: 10, paddingVertical: 8 },
  quickText: { fontSize: 11, fontWeight: "700" },
  reactBtn: { alignItems: "center", borderRadius: 22, height: 44, justifyContent: "center", width: 44 },
  reactOn: { backgroundColor: "#0d948833" },
  reactRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 8 },
  readOnly: { alignItems: "center", flexDirection: "row", gap: 8, justifyContent: "center", padding: 14 },
  roundBtn: { alignItems: "center", borderRadius: 20, height: 44, justifyContent: "center", marginTop: 8, width: 44 },
  row: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 8 },
  row2: { flexDirection: "row", gap: 10 },
  send: { alignItems: "center", borderRadius: 23, height: 46, justifyContent: "center", width: 46 },
  snack: { borderRadius: 14, marginBottom: 80 },
  switchRow: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 8 },
  unread: { alignItems: "center", backgroundColor: "#0d9488", borderRadius: 10, minWidth: 20, paddingHorizontal: 6, paddingVertical: 2 },
  unreadText: { color: "#fff", fontSize: 11, fontWeight: "800" },
  uploading: { alignItems: "center", alignSelf: "flex-end", flexDirection: "row", gap: 8, padding: 10 },
});
