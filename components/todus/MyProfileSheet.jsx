import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import * as ImagePicker from "expo-image-picker";
import React from "react";
import { ActivityIndicator, TextInput as RNTextInput, StyleSheet, View } from "react-native";
import { Text, useTheme } from "react-native-paper";
import Animated, { FadeIn, ZoomIn } from "react-native-reanimated";

import { avatarUri } from "./todusAvatar";
import { SheetFrame } from "./TodusSheets";
import { PersonAvatar, PressableScale, tap } from "./TodusUi";
import { formatPhone } from "./todusFormat";
import { uploadTodusFile } from "./todusMedia";
import { callTodus, todusErrorMessage } from "./useTodusAccess";

const OPTIONS = [
  { value: "all", label: "Todos" },
  { value: "contacts", label: "Contactos" },
  { value: "none", label: "Nadie" },
];
const PRIVACY_ROWS = [
  { key: "photo", label: "Foto de perfil", icon: "account-circle-outline" },
  { key: "last", label: "Última conexión", icon: "clock-outline" },
  { key: "info", label: "Info y descripción", icon: "information-outline" },
  { key: "groupsWhoCan", label: "Quién puede añadirme a grupos", icon: "account-multiple-plus-outline" },
];
const TODUS_ID_RE = /^[A-Za-z][A-Za-z0-9_.]{3,31}$/;

function Segmented({ value, onChange, disabled }) {
  const theme = useTheme();
  return (
    <View style={[styles.segment, { backgroundColor: theme.colors.surfaceVariant }]}>
      {OPTIONS.map((o) => {
        const on = o.value === value;
        return (
          <PressableScale
            disabled={disabled}
            key={o.value}
            onPress={() => {
              tap();
              onChange(o.value);
            }}
            scaleTo={0.94}
            style={styles.segItem}
          >
            <View style={[styles.segInner, on && styles.segOn]}>
              <Text style={{ color: on ? "#fff" : theme.colors.onSurfaceVariant, fontSize: 12, fontWeight: "700" }}>{o.label}</Text>
            </View>
          </PressableScale>
        );
      })}
    </View>
  );
}

/** Mi perfil de toDus: alias, descripcion, foto, nombre de usuario (todus_id) y privacidad. */
export default function MyProfileSheet({ visible, onClose, status }) {
  const theme = useTheme();
  const me = status?.me || {};
  const [mode, setMode] = React.useState("view"); // view | edit | id | privacy
  const [alias, setAlias] = React.useState("");
  const [desc, setDesc] = React.useState("");
  const [todusId, setTodusId] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [photoBusy, setPhotoBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [privacy, setPrivacy] = React.useState(null);

  React.useEffect(() => {
    if (!visible) return;
    setMode("view");
    setError("");
    callTodus("todus.me.profile").catch(() => {});
    callTodus("todus.privacy.get")
      .then(setPrivacy)
      .catch(() => setPrivacy(status?.privacy || null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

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

  const save = () =>
    run(async () => {
      await callTodus("todus.me.update", { alias: alias.trim(), description: desc.trim() });
      setMode("view");
    });
  const saveId = () =>
    run(async () => {
      await callTodus("todus.me.setTodusId", todusId.trim());
      setMode("view");
    });
  const changePhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ allowsEditing: true, aspect: [1, 1], mediaTypes: ["images"], quality: 0.9 });
    if (res.canceled) return;
    setPhotoBusy(true);
    setError("");
    try {
      await uploadTodusFile("todus.me.photoTicket", [], res.assets[0].uri);
    } catch (e) {
      setError(todusErrorMessage(e));
    } finally {
      setPhotoBusy(false);
    }
  };
  const removePhoto = () => run(() => callTodus("todus.me.removePhoto"));
  const setPriv = (key, value) => {
    const prev = privacy;
    setPrivacy((p) => (key === "groupsWhoCan" ? { ...p, groups: { ...(p?.groups || {}), whoCan: value } } : { ...p, [key]: value }));
    callTodus("todus.privacy.set", { [key]: value })
      .then(setPrivacy)
      .catch((e) => {
        setPrivacy(prev);
        setError(todusErrorMessage(e));
      });
  };

  const field = [styles.field, { backgroundColor: theme.colors.surfaceVariant, color: theme.colors.onSurface }];
  const idValid = TODUS_ID_RE.test(todusId.trim()) && !todusId.trim().endsWith("_");
  let footer = null;
  if (mode === "edit" || mode === "id") {
    const ok = mode === "edit" ? !!alias.trim() : idValid;
    footer = (
      <View style={styles.row2}>
        <PressableScale onPress={() => setMode("view")} style={[styles.btn, { backgroundColor: theme.colors.surfaceVariant }]}>
          <Text style={styles.bold}>Cancelar</Text>
        </PressableScale>
        <PressableScale disabled={busy || !ok} onPress={mode === "edit" ? save : saveId} style={[styles.btn, styles.btnPrimary, (busy || !ok) && styles.disabled]}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={[styles.bold, { color: "#fff" }]}>Guardar</Text>}
        </PressableScale>
      </View>
    );
  } else if (mode === "privacy") {
    footer = (
      <PressableScale onPress={() => setMode("view")} style={[styles.btn, { backgroundColor: theme.colors.surfaceVariant }]}>
        <Text style={styles.bold}>Listo</Text>
      </PressableScale>
    );
  }

  const titles = { view: "Mi perfil", edit: "Editar perfil", id: "Nombre de usuario", privacy: "Privacidad" };
  return (
    <SheetFrame footer={footer ? <>{error ? <Text style={styles.error}>{error}</Text> : null}{footer}</> : undefined} onClose={onClose} subtitle={!footer && error ? error : undefined} title={titles[mode]} visible={visible}>
      {mode === "view" ? (
        <Animated.View entering={FadeIn.duration(200)} style={styles.hero}>
          <Animated.View entering={ZoomIn.duration(240)}>
            <PressableScale disabled={photoBusy} onPress={changePhoto} scaleTo={0.94}>
              <PersonAvatar jid={me.jid || status?.phone} label={me.alias || "Yo"} ring size={96} uri={avatarUri(me)} />
              <View style={styles.camBadge}>
                {photoBusy ? <ActivityIndicator color="#fff" size="small" /> : <MaterialCommunityIcons color="#fff" name="camera-outline" size={16} />}
              </View>
            </PressableScale>
          </Animated.View>
          <Text style={[styles.bold, { textAlign: "center" }]} variant="titleLarge">{me.alias || "Sin nombre"}</Text>
          <Text style={{ color: theme.colors.onSurfaceVariant }}>{formatPhone(status?.phone || "")}</Text>
          {me.description ? <Text style={{ color: theme.colors.onSurfaceVariant, textAlign: "center" }}>{me.description}</Text> : null}
          <View style={styles.list}>
            <Row
              icon="pencil-outline"
              label="Nombre y descripción"
              onPress={() => {
                setAlias(me.alias || "");
                setDesc(me.description || "");
                setMode("edit");
              }}
              value={me.alias || ""}
            />
            <Row
              icon="at"
              label="Nombre de usuario"
              onPress={() => {
                setTodusId(me.todusId || "");
                setMode("id");
              }}
              value={me.todusId ? `@${me.todusId}` : "Sin definir"}
            />
            <Row icon="shield-lock-outline" label="Privacidad" onPress={() => setMode("privacy")} value="" />
            {me.avatarKey ? <Row color="#dc2626" icon="image-remove" label="Quitar foto de perfil" onPress={removePhoto} value="" /> : null}
          </View>
        </Animated.View>
      ) : null}
      {mode === "edit" ? (
        <View style={styles.form}>
          <Text style={[styles.section, { color: theme.colors.onSurfaceVariant }]}>NOMBRE</Text>
          <RNTextInput maxLength={60} onChangeText={setAlias} placeholder="Tu nombre en toDus" placeholderTextColor={theme.colors.outline} style={field} value={alias} />
          <Text style={[styles.section, { color: theme.colors.onSurfaceVariant }]}>DESCRIPCIÓN</Text>
          <RNTextInput maxLength={250} multiline onChangeText={setDesc} placeholder="Algo sobre ti" placeholderTextColor={theme.colors.outline} style={[...field, styles.fieldMulti]} value={desc} />
          <Text style={{ color: theme.colors.outline, textAlign: "right" }} variant="labelSmall">{`${desc.length}/250`}</Text>
        </View>
      ) : null}
      {mode === "id" ? (
        <View style={styles.form}>
          <Text style={{ color: theme.colors.onSurfaceVariant }} variant="bodySmall">
            Otros podrán encontrarte por tu nombre de usuario sin conocer tu número.
          </Text>
          <View style={[styles.idRow, { backgroundColor: theme.colors.surfaceVariant }]}>
            <Text style={[styles.bold, { color: "#0d9488", fontSize: 16 }]}>@</Text>
            <RNTextInput autoCapitalize="none" autoCorrect={false} maxLength={32} onChangeText={setTodusId} placeholder="usuario" placeholderTextColor={theme.colors.outline} style={[styles.idInput, { color: theme.colors.onSurface }]} value={todusId} />
            {todusId ? <MaterialCommunityIcons color={idValid ? "#16a34a" : "#dc2626"} name={idValid ? "check-circle" : "alert-circle-outline"} size={20} /> : null}
          </View>
          <Text style={{ color: theme.colors.outline }} variant="bodySmall">
            {'Entre 4 y 32 caracteres: letras, números, "_" y "."; empieza por letra y no acaba en "_".'}
          </Text>
        </View>
      ) : null}
      {mode === "privacy" ? (
        <View style={styles.form}>
          {!privacy ? <ActivityIndicator style={{ margin: 20 }} /> : null}
          {privacy
            ? PRIVACY_ROWS.map((r, i) => (
                <Animated.View entering={FadeIn.delay(i * 40).duration(200)} key={r.key} style={styles.privRow}>
                  <View style={styles.privLabel}>
                    <MaterialCommunityIcons color="#0d9488" name={r.icon} size={18} />
                    <Text style={styles.bold}>{r.label}</Text>
                  </View>
                  <Segmented onChange={(v) => setPriv(r.key, v)} value={r.key === "groupsWhoCan" ? privacy.groups?.whoCan || "all" : privacy[r.key] || "all"} />
                </Animated.View>
              ))
            : null}
        </View>
      ) : null}
    </SheetFrame>
  );
}

function Row({ icon, label, value, onPress, color }) {
  const theme = useTheme();
  return (
    <PressableScale onPress={onPress} scaleTo={0.98}>
      <View style={styles.rowItem}>
        <View style={[styles.rowIcon, { backgroundColor: `${color || "#0d9488"}1a` }]}>
          <MaterialCommunityIcons color={color || "#0d9488"} name={icon} size={20} />
        </View>
        <Text style={[styles.flex, { color: color || theme.colors.onSurface, fontWeight: "600" }]}>{label}</Text>
        {value ? <Text numberOfLines={1} style={{ color: theme.colors.onSurfaceVariant, maxWidth: 140 }}>{value}</Text> : null}
        <MaterialCommunityIcons color={theme.colors.outline} name="chevron-right" size={20} />
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  bold: { fontWeight: "800" },
  btn: { alignItems: "center", borderRadius: 16, flex: 1, flexDirection: "row", gap: 6, justifyContent: "center", paddingVertical: 13 },
  btnPrimary: { backgroundColor: "#0d9488" },
  camBadge: { alignItems: "center", backgroundColor: "#0d9488", borderColor: "#fff", borderRadius: 15, borderWidth: 2, bottom: 0, height: 30, justifyContent: "center", position: "absolute", right: 0, width: 30 },
  disabled: { opacity: 0.45 },
  error: { color: "#dc2626", marginBottom: 6 },
  field: { borderRadius: 14, fontSize: 16, paddingHorizontal: 14, paddingVertical: 12 },
  fieldMulti: { minHeight: 90, textAlignVertical: "top" },
  flex: { flex: 1 },
  form: { gap: 8, paddingVertical: 6 },
  hero: { alignItems: "center", gap: 4, paddingVertical: 4 },
  idInput: { flex: 1, fontSize: 16, paddingVertical: 12 },
  idRow: { alignItems: "center", borderRadius: 14, flexDirection: "row", gap: 6, paddingHorizontal: 14 },
  list: { alignSelf: "stretch", marginTop: 12 },
  privLabel: { alignItems: "center", flexDirection: "row", gap: 8 },
  privRow: { gap: 8, paddingVertical: 8 },
  row2: { flexDirection: "row", gap: 10 },
  rowIcon: { alignItems: "center", borderRadius: 12, height: 36, justifyContent: "center", width: 36 },
  rowItem: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 9 },
  section: { fontSize: 11, fontWeight: "800", letterSpacing: 1 },
  segInner: { alignItems: "center", borderRadius: 12, paddingVertical: 8 },
  segItem: { flex: 1 },
  segOn: { backgroundColor: "#0d9488" },
  segment: { borderRadius: 14, flexDirection: "row", gap: 4, padding: 4 },
});
