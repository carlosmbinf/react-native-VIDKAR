import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import {
  AppState,
  BackHandler,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import {
  ActivityIndicator,
  Button,
  IconButton,
  Searchbar,
  Snackbar,
  Surface,
  Text,
  TextInput,
  useTheme,
} from "react-native-paper";
import Animated, {
  FadeIn,
  LinearTransition,
  SlideOutLeft,
  ZoomIn,
} from "react-native-reanimated";

import AppHeader, { MENU_PRINCIPAL_HEADER_COLOR } from "../Header/AppHeader";
import MyProfileSheet from "./MyProfileSheet";
import TodusChat from "./TodusChat";
import { ChannelView, ChannelsPanel, CreateChannelSheet, JoinLinkSheet } from "./TodusChannels";
import { StatusesPanel, groupStatuses } from "./TodusStatuses";
import TodusProfile from "./TodusProfile";
import SwipeToDelete from "./SwipeToDelete";
import { avatarUri } from "./todusAvatar";
import { NewChatSheet, NewGroupSheet, useConfirmSheet } from "./TodusSheets";
import {
  AnimatedTabs,
  ExpandableFab,
  PersonAvatar,
  PressableScale,
  PulseDot,
  TODUS_GRADIENT,
} from "./TodusUi";
import {
  fmtLastSeen,
  fmtListTime,
  isOnline,
  peerLabel,
  presenceLabel,
} from "./todusFormat";
import useTodusAccess, { callTodus, todusErrorMessage, useMeteorReady, useTodusAccessReady } from "./useTodusAccess";
import { useTodusLists } from "./useTodusData";

const TODUS_HEADER_COLOR = MENU_PRINCIPAL_HEADER_COLOR; // mismo cristal que el menú principal
const isGroupJid = (jid) => /@muclight\./.test(jid || "");
const UNDO_MS = 4500; // tiempo para deshacer el borrado de un chat
// A partir de este ancho (iPad, Mac, tablets) la lista va a la izquierda y el chat a la derecha.
const SPLIT_MIN_WIDTH = 768;

// ---- vinculacion ------------------------------------------------------------

function LinkAccount() {
  const theme = useTheme();
  const [phone, setPhone] = React.useState("");
  const [code, setCode] = React.useState("");
  const [step, setStep] = React.useState("phone");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const digits = phone.replace(/\D/g, "");

  const run = async (method, ...args) => {
    setBusy(true);
    setError("");
    try {
      await callTodus(method, ...args);
      return true;
    } catch (e) {
      setError(todusErrorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.flex}>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Animated.View entering={ZoomIn.duration(260)}>
        <Surface elevation={2} style={styles.linkCard}>
          <LinearGradient colors={TODUS_GRADIENT} style={styles.linkBadge}>
            <Text style={styles.linkBadgeText}>T</Text>
          </LinearGradient>
          <Text variant="titleLarge">Vincula tu toDus</Text>
          <Text style={{ color: theme.colors.onSurfaceVariant }} variant="bodyMedium">
            Usa tu número de toDus con código de país y sin +. Te llegará un SMS con un código. Tus credenciales se
            guardan cifradas en el servidor.
          </Text>
          {step === "phone" ? (
            <>
              <TextInput autoFocus keyboardType="number-pad" label="Número (ej. 5355123456)" mode="outlined" onChangeText={setPhone} value={phone} />
              <Button
                disabled={busy || digits.length < 8}
                loading={busy}
                mode="contained"
                onPress={async () => {
                  if (await run("todus.account.reserve", digits)) setStep("code");
                }}
              >
                Enviar código
              </Button>
            </>
          ) : (
            <>
              {/* Arriba del campo: con el teclado abierto en Android el boton de abajo quedaba tapado. */}
              <View style={styles.codeFor}>
                <View style={styles.flex}>
                  <Text style={{ color: theme.colors.onSurfaceVariant }} variant="labelMedium">Código enviado a</Text>
                  <Text variant="titleMedium">+{digits}</Text>
                </View>
                <Button compact icon="pencil-outline" mode="outlined" onPress={() => { setStep("phone"); setCode(""); setError(""); }}>
                  Cambiar número
                </Button>
              </View>
              <TextInput autoFocus keyboardType="number-pad" label="Código de verificación" maxLength={8} mode="outlined" onChangeText={setCode} value={code} />
              <Button disabled={busy || code.trim().length < 4} loading={busy} mode="contained" onPress={() => run("todus.account.register", digits, code.trim())}>
                Vincular
              </Button>
            </>
          )}
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </Surface>
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ---- cabecera de resumen -------------------------------------------------------

function Hero({ status, stats, onChangeNumber }) {
  const connected = status?.online;
  const [busy, setBusy] = React.useState(false);
  const reconnect = async () => {
    setBusy(true);
    try {
      await callTodus("todus.account.connect");
    } catch {
      // el motivo queda en status.error (lo publica el servidor)
    } finally {
      setBusy(false);
    }
  };
  return (
    <Animated.View entering={ZoomIn.duration(260)}>
      <LinearGradient colors={["#0f766e", "#0d9488", "#2dd4bf"]} end={{ x: 1, y: 1 }} start={{ x: 0, y: 0 }} style={styles.hero}>
        <View style={styles.heroTop}>
          <View style={styles.heroStatus}>
            <PulseDot color={connected ? "#4ade80" : "#fbbf24"} pulse={!!connected} ringColor="rgba(255,255,255,0.9)" size={12} />
            <Text style={styles.heroStatusText}>
              {connected ? "Conectado" : status?.connecting ? "Conectando…" : "Desconectado"}
            </Text>
          </View>
          {onChangeNumber ? (
            <PressableScale accessibilityLabel="Cambiar número de toDus" onPress={onChangeNumber} scaleTo={0.94} style={styles.heroChange}>
              <MaterialCommunityIcons color="#fff" name="phone-sync-outline" size={14} />
              <Text style={styles.heroChangeText}>Cambiar número</Text>
            </PressableScale>
          ) : null}
        </View>
        <Text style={styles.heroPhone}>{status?.phone ? `+${status.phone}` : "toDus"}</Text>
        {!connected && !status?.connecting && status?.linked ? (
          <View style={styles.heroErrorRow}>
            <Text numberOfLines={2} style={styles.heroError}>
              {status?.error || "Sin conexión con toDus"}
            </Text>
            <PressableScale onPress={reconnect} scaleTo={0.94} style={styles.heroRetry}>
              <Text style={styles.heroRetryText}>{busy ? "…" : "Reconectar"}</Text>
            </PressableScale>
          </View>
        ) : null}
        <View style={styles.heroStats}>
          {stats.map((s, i) => (
            <Animated.View entering={ZoomIn.delay(120 + i * 80).duration(260)} key={s.label} style={styles.heroStat}>
              <Text style={styles.heroStatValue}>{s.value}</Text>
              <Text style={styles.heroStatLabel}>{s.label}</Text>
            </Animated.View>
          ))}
        </View>
      </LinearGradient>
    </Animated.View>
  );
}

function OnlineStrip({ contacts, onOpen }) {
  const theme = useTheme();
  if (!contacts.length) return null;
  return (
    <View style={styles.strip}>
      <Text style={[styles.stripTitle, { color: theme.colors.onSurfaceVariant }]}>EN LÍNEA AHORA</Text>
      <ScrollView contentContainerStyle={styles.stripContent} horizontal showsHorizontalScrollIndicator={false}>
        {contacts.map((c, i) => (
          <Animated.View entering={ZoomIn.delay(i * 60).duration(260)} key={c.jid}>
            <PressableScale onPress={() => onOpen(c.jid)} style={styles.stripItem}>
              <PersonAvatar jid={c.jid} label={peerLabel(c.name, c.jid)} online ring size={52} uri={avatarUri(c)} />
              <Text numberOfLines={1} style={styles.stripName} variant="labelSmall">
                {peerLabel(c.name, c.jid).split(" ")[0]}
              </Text>
            </PressableScale>
          </Animated.View>
        ))}
      </ScrollView>
    </View>
  );
}

// ---- pantalla ---------------------------------------------------------------

/**
 * Avisa al servidor si Todus esta a la vista (pantalla enfocada y app activa). Mientras lo
 * este no se mandan notificaciones push de toDus. Se repite cada minuto por si la conexion
 * DDP se reabrio (el servidor olvida el estado al cerrarse cada conexion).
 */
function useTodusForeground(enabled) {
  const [focused, setFocused] = React.useState(true);
  const [appActive, setAppActive] = React.useState(AppState.currentState === "active");
  useFocusEffect(
    React.useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, [])
  );
  React.useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setAppActive(s === "active"));
    return () => sub.remove();
  }, []);
  const visible = !!enabled && focused && appActive;
  React.useEffect(() => {
    if (!enabled) return undefined;
    const send = () => callTodus("todus.client.active", visible).catch(() => {});
    send();
    const timer = visible ? setInterval(send, 60000) : null;
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [enabled, visible]);
  React.useEffect(
    () => () => {
      if (enabled) callTodus("todus.client.active", false).catch(() => {});
    },
    [enabled]
  );
}

export default function TodusScreen() {
  // La capa de llamadas vive en el layout raiz (TodusCallHost): suena en toda la app.
  const ready = useMeteorReady();
  if (ready) return <TodusScreenBody />;
  return (
    <View style={styles.flex}>
      <AppHeader backgroundColor={TODUS_HEADER_COLOR} backHref="/(normal)/Main" showBackButton title="Todus" />
      <ActivityIndicator style={styles.flex} />
    </View>
  );
}

function TodusScreenBody() {
  const theme = useTheme();
  const hasAccess = useTodusAccess();
  const accessReady = useTodusAccessReady();
  const data = useTodusLists();
  const { width } = useWindowDimensions();
  const split = width >= SPLIT_MIN_WIDTH;
  const listWidth = Math.round(Math.min(420, Math.max(320, width * 0.34)));

  const [selected, setSelected] = React.useState(null);
  const [profileJid, setProfileJid] = React.useState(null);
  const [tab, setTab] = React.useState("chats");
  const [query, setQuery] = React.useState("");
  const [onlineOnly, setOnlineOnly] = React.useState(false);
  const [sortByLast, setSortByLast] = React.useState(false);
  const [syncing, setSyncing] = React.useState(false);
  const [sheet, setSheet] = React.useState(null); // 'chat' | 'group' | 'channel' | 'join' | 'me'
  const [channelSel, setChannelSel] = React.useState(null);
  const [notice, setNotice] = React.useState("");
  useTodusForeground(hasAccess === true);

  // Al tocar una notificacion de toDus se llega con ?item=<jid>: se abre ese chat.
  const params = useLocalSearchParams();
  const pushItem = typeof params?.item === "string" ? params.item : "";
  React.useEffect(() => {
    if (!pushItem || !pushItem.includes("@")) return;
    setProfileJid(null);
    setChannelSel(null);
    setSelected(pushItem);
  }, [pushItem]);

  // ---- borrar chats deslizando (con deshacer) ---------------------------------
  // El chat se oculta al instante y se borra en el servidor tras unos segundos,
  // salvo que el usuario pulse "Deshacer".
  const openRowRef = React.useRef(null);
  const [hiddenChats, setHiddenChats] = React.useState(() => new Set());
  const [pendingDelete, setPendingDelete] = React.useState(null); // { jid, label }
  const [deleteError, setDeleteError] = React.useState("");
  const deleteTimer = React.useRef(null);
  const pendingRef = React.useRef(null);

  const unhideChat = React.useCallback((jid) => {
    setHiddenChats((prev) => {
      const next = new Set(prev);
      next.delete(jid);
      return next;
    });
  }, []);

  const flushPending = React.useCallback(async () => {
    clearTimeout(deleteTimer.current);
    const pending = pendingRef.current;
    pendingRef.current = null;
    setPendingDelete(null);
    if (!pending) return;
    try {
      await callTodus("todus.chat.delete", pending.jid);
    } catch (e) {
      setDeleteError(todusErrorMessage(e));
    } finally {
      // El servidor ya no lo publica (o, si fallo, vuelve a aparecer).
      unhideChat(pending.jid);
    }
  }, [unhideChat]);

  const requestDelete = React.useCallback((jid, label) => {
    if (pendingRef.current) flushPending();
    openRowRef.current = null;
    setHiddenChats((prev) => new Set(prev).add(jid));
    pendingRef.current = { jid, label };
    setPendingDelete(pendingRef.current);
    deleteTimer.current = setTimeout(flushPending, UNDO_MS);
  }, [flushPending]);

  const undoDelete = () => {
    clearTimeout(deleteTimer.current);
    const pending = pendingRef.current;
    pendingRef.current = null;
    setPendingDelete(null);
    if (pending) unhideChat(pending.jid);
  };

  // Al salir de la pantalla, lo pendiente se confirma.
  React.useEffect(() => () => {
    clearTimeout(deleteTimer.current);
    if (pendingRef.current) callTodus("todus.chat.delete", pendingRef.current.jid).catch(() => {});
  }, []);

  // Atras de Android: del chat a la lista antes de salir de la pantalla.
  React.useEffect(() => {
    if (!selected && !profileJid && !channelSel) return undefined;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (profileJid) setProfileJid(null);
      else if (channelSel) setChannelSel(null);
      else setSelected(null);
      return true;
    });
    return () => sub.remove();
  }, [selected, profileJid, channelSel]);

  const contactByJid = React.useMemo(() => new Map(data.contacts.map((c) => [c.jid, c])), [data.contacts]);
  const roomByJid = React.useMemo(() => new Map(data.rooms.map((r) => [r.jid, r])), [data.rooms]);

  const q = query.trim().toLowerCase();
  const matches = (label, jid) => !q || label.toLowerCase().includes(q) || String(jid).includes(q);

  const chatItems = data.conversations
    .map((c) => {
      const room = isGroupJid(c.peerJid);
      return {
        key: c.peerJid,
        jid: c.peerJid,
        room,
        label: room ? roomByJid.get(c.peerJid)?.name || "Grupo" : peerLabel(contactByJid.get(c.peerJid)?.name, c.peerJid),
        conv: c,
      };
    })
    .filter((i) => !hiddenChats.has(i.jid) && matches(i.label, i.jid));

  const contactItems = React.useMemo(() => {
    const list = data.contacts
      .map((c) => ({ key: c.jid, jid: c.jid, label: peerLabel(c.name, c.jid), contact: c }))
      .filter((i) => matches(i.label, i.jid) && (!onlineOnly || isOnline(i.contact.presence)));
    list.sort((a, b) => {
      if (sortByLast) {
        const av = isOnline(a.contact.presence) ? Infinity : new Date(a.contact.lastSeenAt || 0).getTime();
        const bv = isOnline(b.contact.presence) ? Infinity : new Date(b.contact.lastSeenAt || 0).getTime();
        if (av !== bv) return bv > av ? 1 : -1;
      }
      return a.label.localeCompare(b.label, "es");
    });
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.contacts, q, onlineOnly, sortByLast]);

  const roomItems = data.rooms
    .filter((r) => matches(r.name || "", r.jid))
    .sort((a, b) => (a.name || "").localeCompare(b.name || "", "es"))
    .map((r) => ({ key: r.jid, jid: r.jid, room: true, label: r.name || "Grupo", roomDoc: r }));

  const toggleSort = async () => {
    const next = !sortByLast;
    setSortByLast(next);
    if (!next) return;
    setSyncing(true);
    try {
      await callTodus("todus.contacts.syncLastSeen");
    } catch {
      // el orden usa lo ya conocido
    } finally {
      setSyncing(false);
    }
  };

  const [confirm, confirmNode] = useConfirmSheet();
  const unlink = () =>
    confirm({
      destructive: true,
      icon: "link-off",
      message: `Se desvinculará ${data.status?.phone ? `+${data.status.phone}` : "este número"} y volverás al inicio de sesión para vincular otro. Se borrarán las credenciales y los mensajes guardados en VIDKAR (en toDus no se borra nada).`,
      onConfirm: async () => {
        try {
          await callTodus("todus.account.unlink");
          setSelected(null);
        } catch (e) {
          confirm({ title: "Todus", message: todusErrorMessage(e), confirmLabel: "Entendido", hideCancel: true });
        }
      },
      title: "Cambiar número",
      confirmLabel: "Cambiar número",
    });

  // Con dos columnas la cabecera va dentro de la lista (sin portal), si no se pintaba a todo
  // el ancho encima de la cabecera del chat.
  const header = (props) => (
    <AppHeader backgroundColor={TODUS_HEADER_COLOR} backHref="/(normal)/Main" portal={!split} showBackButton {...props} />
  );
  const root = { backgroundColor: theme.colors.background };
  const centered = (children) => <View style={[styles.flex, styles.center]}>{children}</View>;

  // ---- sin acceso / cargando / sin vincular ----------------------------------
  if (!hasAccess) {
    return (
      <View style={[styles.flex, root]}>
        {header({ title: "Todus" })}
        {centered(
          accessReady ? <Text style={styles.muted}>Todus no está habilitado en tu cuenta. Pide a un administrador que active el acceso.</Text> : <ActivityIndicator />,
        )}
      </View>
    );
  }
  if (!data.ready) {
    return (
      <View style={[styles.flex, root]}>
        {header({ title: "Todus" })}
        {centered(<ActivityIndicator />)}
      </View>
    );
  }
  if (!data.status?.linked) {
    return (
      <View style={[styles.flex, root]}>
        {header({ title: "Todus", subtitle: "Vincular cuenta" })}
        <LinkAccount />
      </View>
    );
  }

  const myJid = `${data.status.phone}@im.todus.cu`;

  // ---- detalle (perfil, canal o chat) ----------------------------------------
  let detail = null;
  if (profileJid) {
    detail = (
      <TodusProfile
        contact={contactByJid.get(profileJid)}
        jid={profileJid}
        key={`p-${profileJid}`}
        onBack={() => setProfileJid(null)}
        onChat={(j) => {
          setProfileJid(null);
          setSelected(j);
        }}
        onOpenGroup={(j) => {
          setProfileJid(null);
          setSelected(j);
        }}
      />
    );
  } else if (channelSel) {
    detail = (
      <ChannelView chJid={channelSel} contacts={data.contacts} headerColor={TODUS_HEADER_COLOR} key={`c-${channelSel}`} myJid={myJid} onBack={() => setChannelSel(null)} />
    );
  } else if (selected) {
    detail = (
      <TodusChat
        contact={contactByJid.get(selected)}
        contacts={data.contacts}
        conversations={data.conversations}
        headerColor={TODUS_HEADER_COLOR}
        key={`m-${selected}`}
        myJid={myJid}
        onBack={() => setSelected(null)}
        onOpenProfile={() => setProfileJid(selected)}
        peerJid={selected}
        room={roomByJid.get(selected)}
        rooms={data.rooms}
      />
    );
  }

  // Movil: una sola columna, el detalle ocupa toda la pantalla.
  if (!split && detail) {
    return <View style={[styles.flex, root]}>{detail}</View>;
  }

  // Abrir algo en el panel derecho cierra lo que hubiera abierto antes.
  const openChat = (jid) => {
    setProfileJid(null);
    setChannelSel(null);
    setSelected(jid);
  };
  const openChannel = (jid) => {
    setProfileJid(null);
    setSelected(null);
    setChannelSel(jid);
  };
  const openProfile = (jid) => {
    setChannelSel(null);
    setProfileJid(jid);
  };
  const activeJid = split ? profileJid || channelSel || selected : null;

  // ---- lista ------------------------------------------------------------------
  const unread = data.conversations.reduce((n, c) => n + (c.unread || 0), 0);
  const unseenStatuses = groupStatuses(data.statuses).others.filter((o) => o.unseen).length;
  const channelUnread = data.channels.reduce((n, c) => n + (c.unread || 0), 0);
  const listTab = tab === "chats" || tab === "contacts" || tab === "groups";
  const onlineContacts = data.contacts.filter((c) => isOnline(c.presence));
  const items = tab === "chats" ? chatItems : tab === "contacts" ? contactItems : roomItems;

  const renderItem = ({ item, index }) => {
    const contact = item.contact || contactByJid.get(item.jid);
    const online = !item.room && isOnline(contact?.presence);
    let secondary = "";
    if (tab === "chats") {
      const mine = item.conv.lastDirection === "out";
      const who = item.room && !mine && item.conv.lastSenderJid ? `${peerLabel(contactByJid.get(item.conv.lastSenderJid)?.name, item.conv.lastSenderJid).split(" ")[0]}: ` : "";
      secondary = `${mine ? "Tú: " : who}${item.conv.lastBody || ""}`;
    } else if (tab === "contacts") {
      secondary = contact?.blocked
        ? "bloqueado"
        : online
        ? presenceLabel(contact.presence) || "en línea"
        : contact?.lastSeenAt
          ? fmtLastSeen(contact.lastSeenAt)
          : contact?.statusText || "";
    } else if (item.roomDoc?.memberCount) {
      secondary = `${item.roomDoc.memberCount} miembros`;
    }
    const hasUnread = tab === "chats" && item.conv.unread > 0;
    const active = activeJid === item.jid;
    const row = (
      <PressableScale
        onPress={() => openChat(item.jid)}
        scaleTo={0.98}
        style={[styles.rowInner, active && { backgroundColor: theme.dark ? "rgba(45,212,191,0.14)" : "rgba(13,148,136,0.10)" }]}
      >
        <PersonAvatar group={item.room} jid={item.jid} label={item.label} online={online} size={50} uri={avatarUri(item.room ? item.roomDoc || roomByJid.get(item.jid) : contact)} />
        <View style={styles.rowText}>
          <Text numberOfLines={1} style={hasUnread ? styles.rowTitleUnread : undefined} variant="titleSmall">
            {item.label}
          </Text>
          <Text
            numberOfLines={1}
            style={{ color: hasUnread ? theme.colors.onSurface : theme.colors.onSurfaceVariant, fontWeight: hasUnread ? "600" : "400" }}
            variant="bodySmall"
          >
            {secondary}
          </Text>
        </View>
        {tab === "contacts" ? (
          <PressableScale onPress={() => openProfile(item.jid)} scaleTo={0.85} style={styles.profileBtn}>
            <MaterialCommunityIcons color="#0d9488" name="account-circle-outline" size={26} />
          </PressableScale>
        ) : null}
        {tab === "chats" ? (
          <View style={styles.rowMeta}>
            <Text style={{ color: hasUnread ? "#0d9488" : theme.colors.outline, fontWeight: hasUnread ? "700" : "400" }} variant="labelSmall">
              {fmtListTime(item.conv.lastAt)}
            </Text>
            {hasUnread ? (
              <Animated.View entering={ZoomIn.duration(260)} key={`u-${item.conv.unread}`} style={styles.unread}>
                <Text style={styles.unreadText}>{item.conv.unread}</Text>
              </Animated.View>
            ) : null}
          </View>
        ) : null}
      </PressableScale>
    );
    return (
      <Animated.View
        entering={ZoomIn.delay(Math.min(index, 8) * 45).duration(260)}
        exiting={tab === "chats" ? SlideOutLeft.duration(260) : undefined}
        layout={LinearTransition.duration(220)}
      >
        {tab === "chats" ? (
          <SwipeToDelete onDelete={() => requestDelete(item.jid, item.label)} openRowRef={openRowRef}>
            {row}
          </SwipeToDelete>
        ) : (
          row
        )}
      </Animated.View>
    );
  };

  const listPane = (
    <View style={[styles.flex, root]}>
      {header({
        title: "Todus",
        subtitle: data.status.online ? `Conectado · +${data.status.phone}` : data.status.connecting ? "Conectando…" : "Desconectado",
        actions: (
          <View style={styles.headerActions}>
            <IconButton accessibilityLabel="Mi perfil" icon="account-circle-outline" iconColor="#fff" onPress={() => setSheet("me")} />
            <IconButton accessibilityLabel="Cambiar número" icon="phone-sync-outline" iconColor="#fff" onPress={unlink} />
          </View>
        ),
      })}
      {tab !== "status" ? (
        <Animated.View entering={FadeIn.delay(80)}>
          <Searchbar elevation={0} onChangeText={setQuery} placeholder={tab === "channels" ? "Buscar canales" : "Buscar chats, contactos o grupos"} style={styles.search} value={query} />
        </Animated.View>
      ) : null}
      <AnimatedTabs
        onChange={setTab}
        tabs={[
          { value: "chats", label: "Chats", badge: unread || undefined },
          { value: "contacts", label: "Contactos" },
          { value: "groups", label: "Grupos" },
          { value: "status", label: "Estados", badge: unseenStatuses || undefined },
          { value: "channels", label: "Canales", badge: channelUnread || undefined },
        ]}
        value={tab}
      />
      {tab === "contacts" ? (
        <Animated.View entering={ZoomIn.duration(260)} style={styles.chips}>
          <FilterChip active={!onlineOnly} label="Todos" onPress={() => setOnlineOnly(false)} />
          <FilterChip active={onlineOnly} label={`En línea (${onlineContacts.length})`} onPress={() => setOnlineOnly(true)} />
          <FilterChip active={sortByLast} icon={syncing ? "loading" : "clock-outline"} label={syncing ? "Consultando…" : "Últ. conexión"} onPress={toggleSort} />
        </Animated.View>
      ) : null}
      {tab === "status" ? (
        <StatusesPanel contacts={data.contacts} me={data.status.me} myJid={myJid} onError={setNotice} statuses={data.statuses} />
      ) : null}
      {tab === "channels" ? <ChannelsPanel channels={data.channels} onOpen={openChannel} query={query} /> : null}
      {listTab ? (
      <Animated.FlatList
        contentContainerStyle={styles.listContent}
        data={items}
        itemLayoutAnimation={LinearTransition}
        key={tab}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(i) => i.key}
        ListEmptyComponent={
          <Animated.View entering={FadeIn.delay(150)} style={styles.emptyBox}>
            <Text style={styles.emptyEmoji}>{tab === "contacts" && onlineOnly ? "😴" : "💬"}</Text>
            <Text style={styles.muted}>{tab === "contacts" && onlineOnly ? "Ningún contacto en línea ahora." : "Nada por aquí todavía."}</Text>
          </Animated.View>
        }
        ListHeaderComponent={
          tab === "chats" && !q ? (
            <View>
              <Hero
                stats={[
                  { label: "Chats", value: data.conversations.filter((c) => !hiddenChats.has(c.peerJid)).length },
                  { label: "En línea", value: onlineContacts.length },
                  { label: "Grupos", value: data.rooms.length },
                ]}
                onChangeNumber={unlink}
                status={data.status}
              />
              <OnlineStrip contacts={onlineContacts} onOpen={openChat} />
            </View>
          ) : null
        }
        renderItem={renderItem}
      />
      ) : null}
      {tab !== "status" ? (
        <ExpandableFab
          actions={[
            { label: "Unirse con enlace", icon: "link-variant-plus", onPress: () => setSheet("join") },
            { label: "Nuevo canal", icon: "bullhorn-outline", onPress: () => setSheet("channel") },
            { label: "Nuevo grupo", icon: "account-multiple-plus-outline", onPress: () => setSheet("group") },
            { label: "Nuevo chat", icon: "message-plus-outline", onPress: () => setSheet("chat") },
          ]}
        />
      ) : null}
      <CreateChannelSheet onClose={() => setSheet(null)} onCreated={openChannel} visible={sheet === "channel"} />
      <JoinLinkSheet
        onClose={() => setSheet(null)}
        onJoined={(kind, jid) => {
          setNotice(kind === "channel" ? "Te has suscrito al canal" : "Te has unido al grupo");
          if (kind === "channel") setTab("channels");
          else if (jid) openChat(jid);
        }}
        visible={sheet === "join"}
      />
      <MyProfileSheet contacts={data.contacts} onClose={() => setSheet(null)} status={data.status} visible={sheet === "me"} />
      <Snackbar duration={3500} onDismiss={() => setNotice("")} style={styles.snack} visible={!!notice}>
        {notice}
      </Snackbar>
      <NewChatSheet contacts={data.contacts} onClose={() => setSheet(null)} onStart={openChat} visible={sheet === "chat"} />
      <NewGroupSheet contacts={data.contacts} onClose={() => setSheet(null)} onCreated={openChat} visible={sheet === "group"} />
      <Snackbar
        action={{ label: "Deshacer", onPress: undoDelete, textColor: "#5eead4" }}
        duration={UNDO_MS}
        onDismiss={() => {}}
        style={styles.snack}
        visible={!!pendingDelete}
      >
        {pendingDelete ? `Chat con ${pendingDelete.label} eliminado` : ""}
      </Snackbar>
      <Snackbar duration={3500} onDismiss={() => setDeleteError("")} visible={!!deleteError}>
        {deleteError}
      </Snackbar>
      {confirmNode}
    </View>
  );

  if (!split) return listPane;

  // Pantalla grande: lista a la izquierda y el chat (o un aviso) a la derecha, como WhatsApp.
  return (
    <View style={[styles.flex, styles.splitRow, root]}>
      <View style={[styles.listPane, { width: listWidth }]}>{listPane}</View>
      <View style={[styles.divider, { backgroundColor: theme.colors.outlineVariant }]} />
      <View style={styles.detailPane}>{detail || <EmptyDetail dark={theme.dark} />}</View>
    </View>
  );
}

function EmptyDetail({ dark }) {
  const theme = useTheme();
  const colors = dark ? ["#06201f", "#0a1a1f", "#0b1220"] : ["#dff3ee", "#e8f1f7", "#eef2f9"];
  return (
    <View style={[styles.flex, styles.center]}>
      <LinearGradient colors={colors} end={{ x: 0.8, y: 1 }} start={{ x: 0.1, y: 0 }} style={StyleSheet.absoluteFill} />
      <Animated.View entering={FadeIn.duration(260)} style={styles.emptyDetail}>
        <LinearGradient colors={TODUS_GRADIENT} style={styles.linkBadge}>
          <Text style={styles.linkBadgeText}>T</Text>
        </LinearGradient>
        <Text style={{ color: theme.colors.onSurface, fontWeight: "800" }} variant="headlineSmall">
          toDus en VIDKAR
        </Text>
        <Text style={[styles.muted, { color: theme.colors.onSurfaceVariant }]} variant="bodyMedium">
          Selecciona un chat, contacto, grupo o canal de la lista para verlo aquí.
        </Text>
      </Animated.View>
      <View style={styles.emptyFoot}>
        <MaterialCommunityIcons color={theme.colors.onSurfaceVariant} name="lock-outline" size={14} />
        <Text style={{ color: theme.colors.onSurfaceVariant }} variant="labelSmall">
          Tus credenciales de toDus se guardan cifradas en el servidor.
        </Text>
      </View>
    </View>
  );
}

function FilterChip({ active, icon, label, onPress }) {
  const theme = useTheme();
  return (
    <PressableScale onPress={onPress} scaleTo={0.94}>
      <View
        style={[
          styles.chip,
          active
            ? { backgroundColor: "#0d9488", borderColor: "#0d9488" }
            : { backgroundColor: "transparent", borderColor: theme.colors.outlineVariant },
        ]}
      >
        <Text style={{ color: active ? "#fff" : theme.colors.onSurface, fontSize: 12, fontWeight: "700" }}>{label}</Text>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  heroError: { color: "#fff", flex: 1, fontSize: 12, opacity: 0.9 },
  heroErrorRow: { alignItems: "center", backgroundColor: "rgba(0,0,0,0.22)", borderRadius: 12, flexDirection: "row", gap: 10, marginTop: 6, paddingHorizontal: 10, paddingVertical: 6 },
  heroChange: { alignItems: "center", backgroundColor: "rgba(255,255,255,0.22)", borderColor: "rgba(255,255,255,0.5)", borderRadius: 14, borderWidth: 1, flexDirection: "row", gap: 5, paddingHorizontal: 10, paddingVertical: 5 },
  heroChangeText: { color: "#fff", fontSize: 12, fontWeight: "800" },
  heroRetry: { backgroundColor: "#fff", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5 },
  heroRetryText: { color: "#0f766e", fontSize: 12, fontWeight: "800" },
  center: { alignItems: "center", justifyContent: "center", padding: 24 },
  detailPane: { flex: 1, overflow: "hidden" },
  divider: { width: StyleSheet.hairlineWidth },
  emptyDetail: { alignItems: "center", gap: 12, maxWidth: 420 },
  emptyFoot: { alignItems: "center", bottom: 24, flexDirection: "row", gap: 6, position: "absolute" },
  listPane: { overflow: "hidden" },
  splitRow: { flexDirection: "row" },
  chip: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 7 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingBottom: 6, paddingHorizontal: 14 },
  demoChip: { backgroundColor: "rgba(0,0,0,0.28)", borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  demoChipText: { color: "#fff", fontSize: 9, fontWeight: "800", letterSpacing: 0.6 },
  emptyBox: { alignItems: "center", gap: 8, padding: 40 },
  emptyEmoji: { fontSize: 40 },
  error: { color: "#dc2626" },
  flex: { flex: 1 },
  hero: { borderRadius: 24, marginHorizontal: 14, marginTop: 4, padding: 18 },
  heroPhone: { color: "#fff", fontSize: 26, fontWeight: "800", letterSpacing: -0.5, marginTop: 10 },
  heroStat: { alignItems: "center", backgroundColor: "rgba(255,255,255,0.16)", borderRadius: 16, flex: 1, paddingVertical: 10 },
  heroStatLabel: { color: "rgba(255,255,255,0.85)", fontSize: 11, fontWeight: "600" },
  heroStats: { flexDirection: "row", gap: 10, marginTop: 14 },
  heroStatValue: { color: "#fff", fontSize: 22, fontWeight: "800" },
  heroStatus: { alignItems: "center", flexDirection: "row", gap: 8 },
  heroStatusText: { color: "#fff", fontWeight: "700" },
  heroTop: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  linkBadge: { alignItems: "center", borderRadius: 20, height: 56, justifyContent: "center", width: 56 },
  linkBadgeText: { color: "#fff", fontSize: 28, fontWeight: "800" },
  codeFor: { alignItems: "center", flexDirection: "row", gap: 10 },
  linkCard: { borderRadius: 24, gap: 12, margin: 16, padding: 22 },
  listContent: { paddingBottom: 120 },
  muted: { opacity: 0.7, textAlign: "center" },
  rowInner: { alignItems: "center", flexDirection: "row", gap: 14, paddingHorizontal: 16, paddingVertical: 10 },
  profileBtn: { padding: 4 },
  rowMeta: { alignItems: "flex-end", gap: 6 },
  rowText: { flex: 1, gap: 2, minWidth: 0 },
  rowTitleUnread: { fontWeight: "800" },
  search: { borderRadius: 16, marginHorizontal: 14, marginTop: 8 },
  strip: { marginTop: 14 },
  stripContent: { gap: 14, paddingHorizontal: 16, paddingVertical: 8 },
  stripItem: { alignItems: "center", gap: 6, width: 64 },
  stripName: { maxWidth: 64 },
  stripTitle: { fontSize: 11, fontWeight: "800", letterSpacing: 1, paddingHorizontal: 18 },
  unread: { alignItems: "center", backgroundColor: "#0d9488", borderRadius: 11, height: 22, justifyContent: "center", minWidth: 22, paddingHorizontal: 6 },
  headerActions: { flexDirection: "row" },
  snack: { borderRadius: 14, marginBottom: 90 },
  unreadText: { color: "#fff", fontSize: 11, fontWeight: "800" },
});
