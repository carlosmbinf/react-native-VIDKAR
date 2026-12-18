import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import * as ImagePicker from "expo-image-picker";
import React from "react";
import { ActivityIndicator, Share, StyleSheet, TextInput, View } from "react-native";
import { Text, useTheme } from "react-native-paper";
import Animated, { FadeIn, ZoomIn } from "react-native-reanimated";

import { SheetFrame, SheetList, useConfirmSheet } from "./TodusSheets";
import { avatarUri } from "./todusAvatar";
import { PersonAvatar, PressableScale } from "./TodusUi";
import { formatPhone, isOnline, peerLabel } from "./todusFormat";
import { uploadTodusFile } from "./todusMedia";
import { callTodus, todusErrorMessage } from "./useTodusAccess";

const ROLE = { owner: "Propietario", admin: "Admin", member: "Miembro" };
const ROLE_ORDER = { owner: 0, admin: 1, member: 2 };

export default function GroupInfoSheet({ contacts = [], myJid, onClose, onLeft, room, visible }) {
  const theme = useTheme();
  const [adding, setAdding] = React.useState(false);
  const [picked, setPicked] = React.useState([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [editing, setEditing] = React.useState(false);
  const [draftName, setDraftName] = React.useState("");
  const [draftSubject, setDraftSubject] = React.useState("");
  const [photoBusy, setPhotoBusy] = React.useState(false);
  const [confirm, confirmNode] = useConfirmSheet();
  const roomJid = room?.jid;

  // Al abrir: pide al servidor miembros (con alias y foto) e info actualizada.
  React.useEffect(() => {
    if (!visible || !roomJid) return undefined;
    let alive = true;
    setLoading(true);
    callTodus("todus.groups.reload", roomJid)
      .catch((e) => alive && setError(todusErrorMessage(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [visible, roomJid]);

  const contactByJid = React.useMemo(() => new Map(contacts.map((c) => [c.jid, c])), [contacts]);
  if (!room) return null;

  // Nombre: el de tu agenda; si no, el alias de toDus; si no, el numero.
  const nameOf = (jid, alias) => (jid === myJid ? "Tú" : peerLabel(contactByJid.get(jid)?.name || alias, jid));
  const members = [...(room.members || [])].sort((a, b) => {
    if (a.jid === myJid) return -1;
    if (b.jid === myJid) return 1;
    const ra = ROLE_ORDER[a.affiliation] ?? 3;
    const rb = ROLE_ORDER[b.affiliation] ?? 3;
    return ra !== rb ? ra - rb : nameOf(a.jid, a.alias).localeCompare(nameOf(b.jid, b.alias), "es");
  });
  const memberJids = new Set(members.map((m) => m.jid));
  const canManage = room.myAffiliation === "owner" || room.myAffiliation === "admin";
  const total = members.length || room.memberCount || 0;
  const adminCount = members.filter((m) => m.affiliation === "owner" || m.affiliation === "admin").length;
  const knownCount = members.filter((m) => m.jid !== myJid && contactByJid.has(m.jid)).length;
  const ownerJid = members.find((m) => m.affiliation === "owner")?.jid || room.adminJid;
  const ownerMember = members.find((m) => m.jid === ownerJid);
  const candidates = contacts.filter((c) => !memberJids.has(c.jid));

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

  const add = () =>
    run(async () => {
      await callTodus("todus.groups.addMembers", room.jid, picked.map((j) => j.split("@")[0]));
      setPicked([]);
      setAdding(false);
    });
  const remove = (jid) => run(() => callTodus("todus.groups.removeMember", room.jid, jid));
  const startEdit = () => {
    setDraftName(room.name || "");
    setDraftSubject(room.subject || "");
    setEditing(true);
  };
  const saveInfo = () =>
    run(async () => {
      const patch = {};
      if (draftName.trim() && draftName.trim() !== room.name) patch.name = draftName.trim();
      if (draftSubject.trim() !== (room.subject || "")) patch.subject = draftSubject.trim();
      if (Object.keys(patch).length) await callTodus("todus.groups.setInfo", room.jid, patch);
      setEditing(false);
    });
  const changePhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ allowsEditing: true, aspect: [1, 1], mediaTypes: ["images"], quality: 0.9 });
    if (res.canceled) return;
    setPhotoBusy(true);
    setError("");
    try {
      await uploadTodusFile("todus.groups.photoTicket", [room.jid], res.assets[0].uri);
    } catch (e) {
      setError(todusErrorMessage(e));
    } finally {
      setPhotoBusy(false);
    }
  };
  const removePhoto = () => run(() => callTodus("todus.groups.removePhoto", room.jid));
  const setAdmin = (member, label) => {
    const makeAdmin = member.affiliation !== "admin";
    confirm({
      confirmLabel: makeAdmin ? "Nombrar admin" : "Quitar admin",
      icon: makeAdmin ? "shield-account-outline" : "shield-off-outline",
      message: makeAdmin ? `${label} podrá añadir y expulsar miembros y cambiar la información del grupo.` : `${label} dejará de administrar el grupo.`,
      onConfirm: () => run(() => callTodus("todus.groups.setAdmin", room.jid, member.jid, makeAdmin)),
      title: makeAdmin ? "Nombrar administrador" : "Quitar administrador",
    });
  };
  const shareLink = () =>
    run(async () => {
      const { url } = await callTodus("todus.groups.inviteLink", room.jid);
      await Share.share({ message: `Únete a ${room.name || "mi grupo"} en toDus: ${url}`, url });
    });

  const toggle = (jid) => setPicked((p) => (p.includes(jid) ? p.filter((x) => x !== jid) : [...p, jid]));

  const leave = () =>
    confirm({
      confirmLabel: "Salir",
      destructive: true,
      icon: "exit-to-app",
      message: `¿Salir de ${room.name || "este grupo"}? Dejarás de recibir sus mensajes.`,
      onConfirm: () =>
        run(async () => {
          await callTodus("todus.groups.leave", room.jid);
          onClose();
          onLeft?.();
        }),
      title: "Salir del grupo",
    });

  const data = adding ? candidates : members;

  return (
    <>
    <SheetFrame
      footer={
        <>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {editing ? (
            <View style={styles.row2}>
              <PressableScale onPress={() => setEditing(false)} style={[styles.btn, { backgroundColor: theme.colors.surfaceVariant }]}>
                <Text style={styles.btnText}>Cancelar</Text>
              </PressableScale>
              <PressableScale disabled={busy || !draftName.trim()} onPress={saveInfo} style={[styles.btn, styles.btnPrimary, (busy || !draftName.trim()) && styles.disabled]}>
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={[styles.btnText, { color: "#fff" }]}>Guardar</Text>}
              </PressableScale>
            </View>
          ) : adding ? (
            <View style={styles.row2}>
              <PressableScale onPress={() => { setAdding(false); setPicked([]); }} style={[styles.btn, { backgroundColor: theme.colors.surfaceVariant }]}>
                <Text style={styles.btnText}>Volver</Text>
              </PressableScale>
              <PressableScale disabled={busy || !picked.length} onPress={add} style={[styles.btn, styles.btnPrimary, (busy || !picked.length) && styles.disabled]}>
                <Text style={[styles.btnText, { color: "#fff" }]}>{picked.length ? `Añadir (${picked.length})` : "Añadir"}</Text>
              </PressableScale>
            </View>
          ) : (
            <View style={styles.row2}>
              {canManage ? (
                <PressableScale onPress={() => setAdding(true)} style={[styles.btn, styles.btnPrimary]}>
                  <MaterialCommunityIcons color="#fff" name="account-plus-outline" size={18} />
                  <Text style={[styles.btnText, { color: "#fff" }]}>Añadir miembros</Text>
                </PressableScale>
              ) : null}
              <PressableScale disabled={busy} onPress={leave} style={[styles.btn, styles.btnDanger]}>
                <MaterialCommunityIcons color="#dc2626" name="exit-to-app" size={18} />
                <Text style={[styles.btnText, { color: "#dc2626" }]}>Salir</Text>
              </PressableScale>
            </View>
          )}
        </>
      }
      onClose={onClose}
      subtitle={adding ? "Elige contactos para añadir" : undefined}
      title={adding ? "Añadir miembros" : editing ? "Editar grupo" : room.name || "Grupo"}
      visible={visible}
    >
      {editing ? (
        <Animated.View entering={FadeIn.duration(200)} style={styles.form}>
          <Text style={[styles.section, { color: theme.colors.onSurfaceVariant }]}>NOMBRE</Text>
          <TextInput maxLength={60} onChangeText={setDraftName} placeholder="Nombre del grupo" placeholderTextColor={theme.colors.outline} style={[styles.field, { backgroundColor: theme.colors.surfaceVariant, color: theme.colors.onSurface }]} value={draftName} />
          <Text style={[styles.section, { color: theme.colors.onSurfaceVariant }]}>DESCRIPCIÓN</Text>
          <TextInput maxLength={500} multiline onChangeText={setDraftSubject} placeholder="De qué trata el grupo" placeholderTextColor={theme.colors.outline} style={[styles.field, styles.fieldMulti, { backgroundColor: theme.colors.surfaceVariant, color: theme.colors.onSurface }]} value={draftSubject} />
        </Animated.View>
      ) : null}
      {!adding && !editing ? (
        <Animated.View entering={FadeIn.duration(220)} style={styles.hero}>
          <Animated.View entering={ZoomIn.duration(260)}>
            <PressableScale disabled={!canManage || photoBusy} onPress={changePhoto} scaleTo={0.94}>
              <PersonAvatar group jid={room.jid} label={room.name || "Grupo"} ring size={92} uri={avatarUri(room)} />
              {canManage ? (
                <View style={styles.camBadge}>
                  {photoBusy ? <ActivityIndicator color="#fff" size="small" /> : <MaterialCommunityIcons color="#fff" name="camera-outline" size={16} />}
                </View>
              ) : null}
            </PressableScale>
          </Animated.View>
          <Text numberOfLines={2} style={styles.heroName} variant="titleLarge">{room.name || "Grupo"}</Text>
          {room.subject ? (
            <Text style={[styles.heroSubject, { color: theme.colors.onSurfaceVariant }]} variant="bodyMedium">{room.subject}</Text>
          ) : null}
          <View style={styles.badges}>
            <Badge icon="shield-account-outline" label={`Eres ${(ROLE[room.myAffiliation] || "miembro").toLowerCase()}`} />
            {ownerJid ? <Badge icon="crown-outline" label={`Creado por ${nameOf(ownerJid, ownerMember?.alias)}`} /> : null}
          </View>
          <View style={styles.quick}>
            {canManage ? <QuickAction icon="pencil-outline" label="Editar" onPress={startEdit} /> : null}
            {canManage && room.avatarKey ? <QuickAction icon="image-remove" label="Quitar foto" onPress={removePhoto} /> : null}
            {room.myAffiliation === "owner" || room.shareId ? <QuickAction icon="link-variant" label="Invitar" onPress={shareLink} /> : null}
          </View>
          <View style={styles.stats}>
            <Stat label="Miembros" value={total} />
            <Stat label="Admins" value={members.length ? adminCount : "–"} />
            <Stat label="En tu agenda" value={members.length ? knownCount : "–"} />
          </View>
        </Animated.View>
      ) : null}
      {!adding && !editing ? (
        <View style={styles.sectionRow}>
          <Text style={[styles.section, { color: theme.colors.onSurfaceVariant }]}>{`MIEMBROS · ${total}`}</Text>
          {loading ? <Text style={styles.updating}>Actualizando…</Text> : null}
        </View>
      ) : null}
      <SheetList
        data={editing ? [] : data}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(m) => m.jid}
        ListEmptyComponent={
          adding ? (
            <Text style={[styles.empty, { color: theme.colors.onSurfaceVariant }]}>Todos tus contactos ya están en el grupo.</Text>
          ) : loading ? (
            <View>{[0, 1, 2].map((i) => <SkeletonRow key={i} />)}</View>
          ) : (
            <Text style={[styles.empty, { color: theme.colors.onSurfaceVariant }]}>No se pudieron cargar los miembros.</Text>
          )
        }
        renderItem={({ item, index }) => {
          const label = nameOf(item.jid, item.alias);
          if (editing) return null;
          if (adding) {
            const on = picked.includes(item.jid);
            return (
              <PressableScale onPress={() => toggle(item.jid)} scaleTo={0.98} style={styles.person}>
                <PersonAvatar jid={item.jid} label={label} size={42} uri={avatarUri(item)} />
                <Text numberOfLines={1} style={styles.flex} variant="titleSmall">{label}</Text>
                <View style={[styles.check, on && styles.checkOn]}>
                  {on ? <MaterialCommunityIcons color="#fff" name="check" size={16} /> : null}
                </View>
              </PressableScale>
            );
          }
          const contact = contactByJid.get(item.jid);
          const me = item.jid === myJid;
          const phone = formatPhone(item.jid.split("@")[0]);
          // Debajo del nombre: el alias de toDus si difiere del de tu agenda, y el numero.
          const aliasLine = item.alias && contact?.name && item.alias !== contact.name ? `~${item.alias} · ` : "";
          const detail = me ? "Tu cuenta" : `${aliasLine}${phone}`;
          const role = item.affiliation === "owner" || item.affiliation === "admin" ? ROLE[item.affiliation] : "";
          return (
            <Animated.View entering={FadeIn.delay(Math.min(index, 10) * 35).duration(220)} style={styles.person}>
              <PersonAvatar
                jid={item.jid}
                label={label}
                online={!me && isOnline(contact?.presence)}
                size={44}
                uri={avatarUri(contact?.avatarKey ? contact : item)}
              />
              <View style={styles.flex}>
                <Text numberOfLines={1} style={styles.personName} variant="titleSmall">{label}</Text>
                <Text numberOfLines={1} style={{ color: theme.colors.onSurfaceVariant }} variant="bodySmall">{detail}</Text>
                {item.description && !me ? (
                  <Text numberOfLines={1} style={[styles.personBio, { color: theme.colors.outline }]} variant="bodySmall">{item.description}</Text>
                ) : null}
              </View>
              {role ? (
                <View style={[styles.rolePill, item.affiliation === "owner" && styles.rolePillOwner]}>
                  <Text style={[styles.role, item.affiliation === "owner" && styles.roleOwner]}>{role}</Text>
                </View>
              ) : null}
              {room.myAffiliation === "owner" && !me && item.affiliation !== "owner" ? (
                <PressableScale accessibilityLabel={item.affiliation === "admin" ? `Quitar admin a ${label}` : `Nombrar admin a ${label}`} disabled={busy} onPress={() => setAdmin(item, label)} scaleTo={0.85} style={styles.adminBtn}>
                  <MaterialCommunityIcons color="#0d9488" name={item.affiliation === "admin" ? "shield-off-outline" : "shield-plus-outline"} size={20} />
                </PressableScale>
              ) : null}
              {canManage && !me && item.affiliation !== "owner" ? (
                <PressableScale accessibilityLabel={`Expulsar a ${label}`} disabled={busy} onPress={() => remove(item.jid)} scaleTo={0.85} style={styles.removeBtn}>
                  <MaterialCommunityIcons color="#dc2626" name="account-remove-outline" size={20} />
                </PressableScale>
              ) : null}
            </Animated.View>
          );
        }}
        style={styles.list}
      />
    </SheetFrame>
      {confirmNode}
    </>
  );
}

function Badge({ icon, label }) {
  const theme = useTheme();
  return (
    <View style={[styles.badge, { backgroundColor: theme.colors.surfaceVariant }]}>
      <MaterialCommunityIcons color="#0d9488" name={icon} size={14} />
      <Text numberOfLines={1} style={styles.badgeText}>{label}</Text>
    </View>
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

function Stat({ label, value }) {
  const theme = useTheme();
  return (
    <View style={[styles.stat, { backgroundColor: theme.colors.surfaceVariant }]}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={[styles.statLabel, { color: theme.colors.onSurfaceVariant }]}>{label}</Text>
    </View>
  );
}

function SkeletonRow() {
  const theme = useTheme();
  const bg = { backgroundColor: theme.colors.surfaceVariant };
  return (
    <View style={styles.person}>
      <View style={[styles.skelAvatar, bg]} />
      <View style={[styles.flex, { gap: 6 }]}>
        <View style={[styles.skelLine, bg, { width: "55%" }]} />
        <View style={[styles.skelLine, bg, { width: "35%" }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  adminBtn: { backgroundColor: "rgba(13,148,136,0.1)", borderRadius: 14, padding: 8 },
  camBadge: { alignItems: "center", backgroundColor: "#0d9488", borderColor: "#fff", borderRadius: 15, borderWidth: 2, bottom: 0, height: 30, justifyContent: "center", position: "absolute", right: 0, width: 30 },
  field: { borderRadius: 14, fontSize: 16, paddingHorizontal: 14, paddingVertical: 12 },
  fieldMulti: { minHeight: 90, textAlignVertical: "top" },
  form: { gap: 8, paddingVertical: 6 },
  quick: { flexDirection: "row", gap: 8, marginTop: 8 },
  quickBtn: { alignItems: "center", borderRadius: 14, gap: 2, minWidth: 78, paddingHorizontal: 10, paddingVertical: 8 },
  quickText: { fontSize: 11, fontWeight: "700" },
  badge: { alignItems: "center", borderRadius: 12, flexDirection: "row", gap: 5, maxWidth: "100%", paddingHorizontal: 10, paddingVertical: 5 },
  badgeText: { fontSize: 12, fontWeight: "700" },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "center", marginTop: 4 },
  heroName: { fontWeight: "800", marginTop: 8, textAlign: "center" },
  heroSubject: { textAlign: "center" },
  personBio: { fontStyle: "italic" },
  personName: { fontWeight: "700" },
  rolePill: { backgroundColor: "rgba(13,148,136,0.14)", borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  rolePillOwner: { backgroundColor: "rgba(245,158,11,0.16)" },
  roleOwner: { color: "#d97706" },
  sectionRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginTop: 6 },
  skelAvatar: { borderRadius: 22, height: 44, opacity: 0.6, width: 44 },
  skelLine: { borderRadius: 6, height: 10, opacity: 0.6 },
  stat: { alignItems: "center", borderRadius: 16, flex: 1, paddingVertical: 10 },
  statLabel: { fontSize: 11, fontWeight: "600" },
  statValue: { fontSize: 20, fontWeight: "800" },
  stats: { flexDirection: "row", gap: 8, marginTop: 10, width: "100%" },
  updating: { color: "#0d9488", fontSize: 11, fontWeight: "700" },
  btn: { alignItems: "center", borderRadius: 16, flex: 1, flexDirection: "row", gap: 6, justifyContent: "center", paddingVertical: 13 },
  btnDanger: { backgroundColor: "rgba(220,38,38,0.12)", flex: 0.6 },
  btnPrimary: { backgroundColor: "#0d9488" },
  btnText: { fontWeight: "800" },
  check: { alignItems: "center", borderColor: "#94a3b8", borderRadius: 11, borderWidth: 1.5, height: 22, justifyContent: "center", width: 22 },
  checkOn: { backgroundColor: "#0d9488", borderColor: "#0d9488" },
  disabled: { opacity: 0.45 },
  empty: { padding: 20, textAlign: "center" },
  error: { color: "#dc2626" },
  flex: { flex: 1 },
  hero: { alignItems: "center", gap: 4, paddingVertical: 4 },
  list: { flexGrow: 0, maxHeight: 380 },
  person: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 7 },
  removeBtn: { backgroundColor: "rgba(220,38,38,0.1)", borderRadius: 14, padding: 8 },
  role: { color: "#0d9488", fontSize: 12, fontWeight: "700" },
  row2: { flexDirection: "row", gap: 10 },
  section: { fontSize: 11, fontWeight: "800", letterSpacing: 1 },
});
