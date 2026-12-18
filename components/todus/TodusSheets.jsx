import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import React from "react";
import { Linking, ScrollView, StyleSheet, View , FlatList } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { ActivityIndicator, Button, Searchbar, Text, TextInput, useTheme } from "react-native-paper";
import Animated, { ZoomIn } from "react-native-reanimated";

import { avatarUri } from "./todusAvatar";
import { PersonAvatar, PressableScale } from "./TodusUi";
import { peerLabel } from "./todusFormat";
import DrawerBottom from "../drawer/DrawerBottom";
import useDeviceContacts from "./useDeviceContacts";
import { callTodus, todusErrorMessage } from "./useTodusAccess";

// Contexto para que las listas internas avisen al drawer si estan arriba del todo
// (permite cerrar arrastrando el contenido, igual que el resto de drawers de la app).
const SheetScrollContext = React.createContext(null);

/** Props de scroll para las listas dentro de un SheetFrame. */
export function useSheetScroll() {
  const ref = React.useContext(SheetScrollContext);
  return React.useMemo(
    () => ({
      bounces: false,
      onScroll: (e) => {
        if (ref) ref.current = e.nativeEvent.contentOffset.y <= 0.5;
      },
      scrollEventThrottle: 16,
      showsVerticalScrollIndicator: false,
    }),
    [ref]
  );
}

/** FlatList que informa al drawer de su posicion de scroll. */
export function SheetList(props) {
  const scroll = useSheetScroll();
  return <FlatList {...scroll} {...props} />;
}

/** Drawer inferior de Todus: reutiliza DrawerBottom (blur, gesto de cierre, teclado, acciones). */
export function SheetFrame({ actions, children, footer, onClose, subtitle, title, visible }) {
  const theme = useTheme();
  const contentAtTopRef = React.useRef(true);
  return (
    <DrawerBottom
      actions={actions}
      contentAtTopRef={contentAtTopRef}
      footer={footer ? <View style={styles.footer}>{footer}</View> : undefined}
      keyboardShouldPersistTaps="handled"
      onClose={onClose}
      open={visible}
      overlayOpacity={0.45}
      title={title}
    >
      <SheetScrollContext.Provider value={contentAtTopRef}>
        <View style={styles.body}>
          {subtitle ? <Text style={{ color: theme.colors.onSurfaceVariant }} variant="bodySmall">{subtitle}</Text> : null}
          {children}
        </View>
      </SheetScrollContext.Provider>
    </DrawerBottom>
  );
}

/**
 * Confirmacion en drawer inferior (sustituye a Alert.alert).
 * const [confirm, confirmNode] = useConfirmSheet(); confirm({ title, message, confirmLabel, destructive, onConfirm })
 */
export function useConfirmSheet() {
  const [cfg, setCfg] = React.useState(null);
  const [open, setOpen] = React.useState(false);
  const confirm = React.useCallback((next) => {
    setCfg(next);
    setOpen(true);
  }, []);
  const close = () => setOpen(false);
  const cancel = () => {
    close();
    cfg?.onCancel?.();
  };
  const color = cfg?.destructive ? "#dc2626" : "#0d9488";
  const node = (
    <SheetFrame
      footer={
        <View style={styles.row2}>
          {cfg?.hideCancel ? null : (
            <PressableScale onPress={cancel} style={[styles.confirmBtn, styles.confirmGhost]}>
              <Text style={styles.confirmText}>Cancelar</Text>
            </PressableScale>
          )}
          <PressableScale
            onPress={() => {
              close();
              cfg?.onConfirm?.();
            }}
            style={[styles.confirmBtn, { backgroundColor: color }]}
          >
            <Text style={[styles.confirmText, { color: "#fff" }]}>{cfg?.confirmLabel || "Aceptar"}</Text>
          </PressableScale>
        </View>
      }
      onClose={open ? cancel : close}
      title={cfg?.title || ""}
      visible={open}
    >
      <View style={styles.confirmBody}>
        <View style={[styles.confirmIcon, { backgroundColor: `${color}1f` }]}>
          <MaterialCommunityIcons color={color} name={cfg?.icon || (cfg?.destructive ? "alert-outline" : "information-outline")} size={30} />
        </View>
        <Text style={styles.confirmMessage}>{cfg?.message}</Text>
      </View>
    </SheetFrame>
  );
  return [confirm, node];
}

export function NewChatSheet({ contacts = [], onClose, onStart, visible }) {
  const theme = useTheme();
  const [query, setQuery] = React.useState("");
  const { error, load, people, phoneNames, status } = useDeviceContacts();

  React.useEffect(() => {
    if (visible && status === "idle") load();
  }, [visible, status, load]);

  // Roster + descubiertos en la agenda, sin duplicados, ordenados por nombre.
  const list = React.useMemo(() => {
    const map = new Map();
    for (const c of contacts) map.set(c.jid, { jid: c.jid, name: c.alias || c.name, avatarKey: c.avatarKey, sub: c.description || "En tus contactos de Todus" });
    for (const p of people) {
      const n = p.jid.split("@")[0];
      const prev = map.get(p.jid);
      map.set(p.jid, {
        jid: p.jid,
        name: phoneNames[n] || prev?.name || p.name,
        avatarKey: p.avatarKey || prev?.avatarKey,
        sub: p.description || (prev ? prev.sub : "En tu agenda"),
        fromPhone: !prev,
      });
    }
    const q = query.trim().toLowerCase();
    return [...map.values()]
      .filter((x) => !q || x.name.toLowerCase().includes(q) || x.jid.includes(q))
      .sort((x, y) => x.name.localeCompare(y.name));
  }, [contacts, people, phoneNames, query]);

  const open = (jid) => {
    setQuery("");
    onStart(jid);
    onClose();
  };

  return (
    <SheetFrame onClose={onClose} title="Nuevo chat" visible={visible}>
      <Searchbar onChangeText={setQuery} placeholder="Buscar contacto" value={query} />
      {status === "loading" ? (
        <View style={styles.stateBox}>
          <ActivityIndicator />
          <Text style={{ color: theme.colors.onSurfaceVariant }}>Buscando quién de tu agenda tiene Todus…</Text>
        </View>
      ) : null}
      {status === "denied" ? (
        <View style={styles.stateBox}>
          <Text style={{ color: theme.colors.onSurfaceVariant, textAlign: "center" }}>
            Permite el acceso a tus contactos para ver quién tiene Todus.
          </Text>
          <Button onPress={() => Linking.openSettings()}>Abrir ajustes</Button>
          <Button onPress={load}>Reintentar</Button>
        </View>
      ) : null}
      {status === "error" ? (
        <View style={styles.stateBox}>
          <Text style={{ color: theme.colors.error, textAlign: "center" }}>{error}</Text>
          <Button onPress={load}>Reintentar</Button>
        </View>
      ) : null}
      <SheetList
        data={list}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(x) => x.jid}
        ListEmptyComponent={
          status === "ready" ? (
            <Text style={[styles.stateBox, { color: theme.colors.onSurfaceVariant, textAlign: "center" }]}>
              Ninguno de tus contactos tiene Todus todavía.
            </Text>
          ) : null
        }
        renderItem={({ index, item }) => (
          <Animated.View entering={ZoomIn.delay(Math.min(index, 8) * 40).duration(260)}>
            <PressableScale onPress={() => open(item.jid)} scaleTo={0.98} style={styles.personRow}>
              <PersonAvatar jid={item.jid} label={item.name} size={44} uri={avatarUri(item)} />
              <View style={styles.flex}>
                <Text numberOfLines={1} variant="titleSmall">{item.name}</Text>
                <Text numberOfLines={1} style={{ color: theme.colors.onSurfaceVariant }} variant="bodySmall">{item.sub}</Text>
              </View>
              {item.fromPhone ? <MaterialCommunityIcons color="#0d9488" name="cellphone-check" size={18} /> : null}
            </PressableScale>
          </Animated.View>
        )}
        style={styles.pickList}
      />
      {status === "ready" ? (
        <Button icon="refresh" onPress={load}>Actualizar agenda</Button>
      ) : null}
    </SheetFrame>
  );
}

export function NewGroupSheet({ contacts, onClose, onCreated, visible }) {
  const theme = useTheme();
  const [name, setName] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [picked, setPicked] = React.useState([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  const byJid = React.useMemo(() => new Map(contacts.map((c) => [c.jid, c])), [contacts]);
  const toggle = (jid) => setPicked((p) => (p.includes(jid) ? p.filter((x) => x !== jid) : [...p, jid]));
  const shown = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return contacts
      .filter((c) => !q || peerLabel(c.name, c.jid).toLowerCase().includes(q))
      .sort((x, y) => peerLabel(x.name, x.jid).localeCompare(peerLabel(y.name, y.jid)));
  }, [contacts, query]);

  const create = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await callTodus("todus.groups.create", name.trim(), "", picked);
      setName("");
      setQuery("");
      setPicked([]);
      onClose();
      onCreated?.(res.jid);
    } catch (e) {
      setError(todusErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const ready = !busy && name.trim() && picked.length > 0;

  return (
    <SheetFrame
      footer={
        <>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <PressableScale disabled={!ready} onPress={create} scaleTo={0.97}>
            <LinearGradient
              colors={ready ? ["#0f766e", "#14b8a6"] : [theme.colors.surfaceVariant, theme.colors.surfaceVariant]}
              end={{ x: 1, y: 0 }}
              start={{ x: 0, y: 0 }}
              style={styles.cta}
            >
              {busy ? <ActivityIndicator color="#fff" size="small" /> : <MaterialCommunityIcons color={ready ? "#fff" : theme.colors.outline} name="account-multiple-plus" size={20} />}
              <Text style={[styles.ctaText, { color: ready ? "#fff" : theme.colors.outline }]}>
                {picked.length ? `Crear grupo · ${picked.length}` : "Crear grupo"}
              </Text>
            </LinearGradient>
          </PressableScale>
        </>
      }
      onClose={onClose}
      subtitle="Elige un nombre y al menos un miembro"
      title="Nuevo grupo"
      visible={visible}
    >
      <TextInput
        left={<TextInput.Icon icon="account-group-outline" />}
        maxLength={100}
        mode="outlined"
        onChangeText={setName}
        outlineStyle={styles.inputOutline}
        placeholder="Nombre del grupo"
        value={name}
      />
      {picked.length ? (
        <ScrollView contentContainerStyle={styles.chips} horizontal showsHorizontalScrollIndicator={false} style={styles.chipsScroll}>
          {picked.map((jid) => {
            const c = byJid.get(jid);
            return (
              <Animated.View entering={ZoomIn.duration(180)} key={jid}>
                <PressableScale onPress={() => toggle(jid)} scaleTo={0.92} style={styles.chip}>
                  <PersonAvatar jid={jid} label={peerLabel(c?.name, jid)} size={22} />
                  <Text numberOfLines={1} style={styles.chipText}>{peerLabel(c?.name, jid).split(" ")[0]}</Text>
                  <MaterialCommunityIcons color="#0d9488" name="close-circle" size={16} />
                </PressableScale>
              </Animated.View>
            );
          })}
        </ScrollView>
      ) : null}
      <Searchbar onChangeText={setQuery} placeholder="Buscar contacto" style={styles.search} value={query} />
      <SheetList
        data={shown}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(c) => c.jid}
        renderItem={({ item }) => {
          const on = picked.includes(item.jid);
          const label = peerLabel(item.name, item.jid);
          return (
            <PressableScale onPress={() => toggle(item.jid)} scaleTo={0.98} style={styles.personRow}>
              <PersonAvatar jid={item.jid} label={label} size={42} uri={avatarUri(item)} />
              <Text numberOfLines={1} style={styles.flex} variant="titleSmall">{label}</Text>
              <View style={[styles.check, on && styles.checkOn]}>
                {on ? <MaterialCommunityIcons color="#fff" name="check" size={16} /> : null}
              </View>
            </PressableScale>
          );
        }}
        style={styles.pickList}
      />
    </SheetFrame>
  );
}

const styles = StyleSheet.create({
  confirmBody: { alignItems: "center", gap: 12, paddingVertical: 8 },
  confirmBtn: { alignItems: "center", borderRadius: 16, flex: 1, justifyContent: "center", paddingVertical: 14 },
  confirmGhost: { backgroundColor: "rgba(148,163,184,0.18)" },
  confirmIcon: { alignItems: "center", borderRadius: 30, height: 60, justifyContent: "center", width: 60 },
  confirmMessage: { fontSize: 15, lineHeight: 21, textAlign: "center" },
  confirmText: { fontSize: 15, fontWeight: "800" },
  row2: { flexDirection: "row", gap: 10 },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(2,6,23,0.55)" },
  body: { gap: 10 },
  check: { alignItems: "center", borderColor: "#94a3b8", borderRadius: 11, borderWidth: 1.5, height: 22, justifyContent: "center", width: 22 },
  checkOn: { backgroundColor: "#0d9488", borderColor: "#0d9488" },
  chip: { alignItems: "center", backgroundColor: "rgba(13,148,136,0.14)", borderRadius: 16, flexDirection: "row", gap: 6, paddingHorizontal: 8, paddingVertical: 5 },
  chipText: { fontSize: 13, fontWeight: "600", maxWidth: 90 },
  chips: { gap: 8, paddingVertical: 2 },
  chipsScroll: { flexGrow: 0 },
  closeBtn: { alignItems: "center", borderRadius: 16, height: 32, justifyContent: "center", width: 32 },
  cta: { alignItems: "center", borderRadius: 18, flexDirection: "row", gap: 8, justifyContent: "center", paddingVertical: 14 },
  ctaText: { fontSize: 16, fontWeight: "800" },
  error: { color: "#dc2626" },
  flex: { flex: 1 },
  footer: { gap: 8, paddingTop: 12 },
  handle: { alignSelf: "center", borderRadius: 3, height: 5, marginBottom: 12, width: 40 },
  inputOutline: { borderRadius: 14 },
  personRow: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 7 },
  pickList: { flexGrow: 0, maxHeight: 300 },
  search: { borderRadius: 14, height: 44 },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: "88%", paddingBottom: 28, paddingHorizontal: 20, paddingTop: 10 },
  sheetWrap: { flex: 1, justifyContent: "flex-end" },
  stateBox: { alignItems: "center", gap: 8, padding: 16 },
  title: { fontSize: 20, fontWeight: "800", letterSpacing: -0.3 },
  titleRow: { alignItems: "center", flexDirection: "row", gap: 12, marginBottom: 12 },
});
