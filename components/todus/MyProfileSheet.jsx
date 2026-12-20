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
import { BUILTIN_TONES, getRingtoneChoice, loadRingtone, pickDeviceRingtone, previewTone, setRingtoneChoice, stopPreview, subscribeRingtone } from "./todusRingtone";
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
export default function MyProfileSheet({ contacts, visible, onClose, status }) {
  const theme = useTheme();
  const me = status?.me || {};
  const [mode, setMode] = React.useState("view"); // view | edit | id | privacy | exceptions
  const [alias, setAlias] = React.useState("");
  const [desc, setDesc] = React.useState("");
  const [todusId, setTodusId] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [photoBusy, setPhotoBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [privacy, setPrivacy] = React.useState(null);
  const [picked, setPicked] = React.useState([]); // excepciones de grupos en edicion
  const [query, setQuery] = React.useState("");
  const [toneChoice, setToneChoice] = React.useState(getRingtoneChoice());
  React.useEffect(() => {
    loadRingtone().then(() => setToneChoice(getRingtoneChoice()));
    const off = subscribeRingtone(setToneChoice);
    return () => {
      off();
      stopPreview();
    };
  }, []);
  const chooseTone = (next, source) => {
    previewTone(source);
    setRingtoneChoice(next);
  };
  const pickTone = async () => {
    setError("");
    try {
      const picked = await pickDeviceRingtone();
      if (picked) previewTone({ uri: picked.uri });
    } catch (e) {
      setError(e?.message || "No se pudo usar ese audio");
    }
  };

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

  // "Mis contactos, excepto…" (PrivacyAddUpdateIQ: who_can=contacts + exceptions).
  // toDus puede devolver numero o JID: se normaliza a JID para compararlo con la agenda.
  const exceptions = (privacy?.groups?.exceptions || []).map((e) => (String(e).includes("@") ? String(e) : `${e}@im.todus.cu`));
  const openExceptions = () => {
    setPicked(exceptions);
    setQuery("");
    setMode("exceptions");
  };
  const saveExceptions = () =>
    run(async () => {
      setPrivacy(await callTodus("todus.privacy.set", { groupsExceptions: picked }));
      setMode("privacy");
    });
  const agenda = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return (contacts || [])
      .filter((c) => c.jid && (!q || `${c.name || ""} ${c.jid}`.toLowerCase().includes(q)))
      .sort((a, b) => (a.name || a.jid).localeCompare(b.name || b.jid));
  }, [contacts, query]);

  const field = [styles.field, { backgroundColor: theme.colors.surfaceVariant, color: theme.colors.onSurface }];
  const idValid = TODUS_ID_RE.test(todusId.trim()) && !todusId.trim().endsWith("_");
  let footer = null;
  if (mode === "exceptions") {
    footer = (
      <View style={styles.row2}>
        <PressableScale onPress={() => setMode("privacy")} style={[styles.btn, { backgroundColor: theme.colors.surfaceVariant }]}>
          <Text style={styles.bold}>Cancelar</Text>
        </PressableScale>
        <PressableScale disabled={busy} onPress={saveExceptions} style={[styles.btn, styles.btnPrimary, busy && styles.disabled]}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={[styles.bold, { color: "#fff" }]}>{`Guardar (${picked.length})`}</Text>}
        </PressableScale>
      </View>
    );
  } else if (mode === "edit" || mode === "id") {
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
  } else if (mode === "privacy" || mode === "tones") {
    footer = (
      <PressableScale onPress={() => setMode("view")} style={[styles.btn, { backgroundColor: theme.colors.surfaceVariant }]}>
        <Text style={styles.bold}>Listo</Text>
      </PressableScale>
    );
  }

  const titles = { tones: "Tono de llamada", view: "Mi perfil", edit: "Editar perfil", id: "Nombre de usuario", privacy: "Privacidad", exceptions: "Excepto…" };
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
            <Row icon="bell-ring-outline" label="Tono de llamada" onPress={() => setMode("tones")} value={toneChoice.id === "custom" ? toneChoice.name : BUILTIN_TONES.find((t) => t.id === toneChoice.id)?.name || ""} />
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
            Aparecerá en tu perfil de toDus junto a tu nombre.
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
                  {r.key === "groupsWhoCan" && privacy.groups?.whoCan === "contacts" ? (
                    <Row icon="account-cancel-outline" label="Mis contactos, excepto…" onPress={openExceptions} value={exceptions.length ? `${exceptions.length}` : "Nadie"} />
                  ) : null}
                </Animated.View>
              ))
            : null}
        </View>
      ) : null}
      {mode === "tones" ? (
        <View style={styles.form}>
          <Text style={{ color: theme.colors.onSurfaceVariant }} variant="bodySmall">
            Suena cuando te llaman por toDus. Toca un tono para oírlo y elegirlo.
          </Text>
          {BUILTIN_TONES.map((t) => (
            <ToneRow key={t.id} name={t.name} onPress={() => chooseTone({ id: t.id }, t.source)} selected={toneChoice.id === t.id} />
          ))}
          {toneChoice.id === "custom" ? (
            <ToneRow name={toneChoice.name || "Tono del dispositivo"} onPress={() => previewTone({ uri: toneChoice.uri })} selected subtitle="Del dispositivo" />
          ) : null}
          <Row icon="folder-music-outline" label="Elegir del dispositivo…" onPress={pickTone} value="" />
          {toneChoice.id !== "classic" ? <Row color="#64748b" icon="restore" label="Usar el tono predeterminado" onPress={() => chooseTone({ id: "classic" }, BUILTIN_TONES[0].source)} value="" /> : null}
        </View>
      ) : null}
      {mode === "exceptions" ? (
        <View style={styles.form}>
          <Text style={{ color: theme.colors.onSurfaceVariant }} variant="bodySmall">
            Los contactos marcados no podrán añadirte a grupos.
          </Text>
          <RNTextInput onChangeText={setQuery} placeholder="Buscar contacto" placeholderTextColor={theme.colors.outline} style={field} value={query} />
          {agenda.length ? (
            agenda.slice(0, 300).map((c) => {
              const on = picked.includes(c.jid);
              return (
                <PressableScale
                  key={c.jid}
                  onPress={() => setPicked((p) => (on ? p.filter((j) => j !== c.jid) : [...p, c.jid]))}
                  scaleTo={0.98}
                  style={styles.rowItem}
                >
                  <PersonAvatar jid={c.jid} label={c.name || c.jid} size={36} uri={avatarUri(c)} />
                  <Text numberOfLines={1} style={[styles.flex, { color: theme.colors.onSurface, fontWeight: "600" }]}>{c.name || formatPhone(c.jid.split("@")[0])}</Text>
                  <MaterialCommunityIcons color={on ? "#dc2626" : theme.colors.outline} name={on ? "checkbox-marked-circle" : "checkbox-blank-circle-outline"} size={22} />
                </PressableScale>
              );
            })
          ) : (
            <Text style={{ color: theme.colors.onSurfaceVariant, padding: 16, textAlign: "center" }}>No hay contactos.</Text>
          )}
        </View>
      ) : null}
    </SheetFrame>
  );
}

function ToneRow({ name, selected, onPress, subtitle }) {
  const theme = useTheme();
  return (
    <PressableScale onPress={onPress} scaleTo={0.98} style={styles.rowItem}>
      <MaterialCommunityIcons color={selected ? "#0d9488" : theme.colors.outline} name={selected ? "radiobox-marked" : "radiobox-blank"} size={22} />
      <View style={styles.flex}>
        <Text style={{ color: theme.colors.onSurface, fontWeight: "600" }}>{name}</Text>
        {subtitle ? <Text style={{ color: theme.colors.onSurfaceVariant, fontSize: 12 }}>{subtitle}</Text> : null}
      </View>
      <MaterialCommunityIcons color={theme.colors.outline} name="play-circle-outline" size={22} />
    </PressableScale>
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
  segItem: { flexBasis: 0, flexGrow: 1 },
  segOn: { backgroundColor: "#0d9488" },
  segment: { borderRadius: 14, flexDirection: "row", gap: 4, padding: 4 },
});
