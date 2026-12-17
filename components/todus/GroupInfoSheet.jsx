import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import React from "react";
import { StyleSheet, View } from "react-native";
import { Text, useTheme } from "react-native-paper";

import { SheetFrame, SheetList, useConfirmSheet } from "./TodusSheets";
import { PersonAvatar, PressableScale } from "./TodusUi";
import { peerLabel } from "./todusFormat";
import { callTodus, todusErrorMessage } from "./useTodusAccess";

const ROLE = { owner: "Propietario", admin: "Admin" };

export default function GroupInfoSheet({ contacts = [], myJid, onClose, onLeft, room, visible }) {
  const theme = useTheme();
  const [adding, setAdding] = React.useState(false);
  const [picked, setPicked] = React.useState([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [confirm, confirmNode] = useConfirmSheet();
  if (!room) return null;

  const members = room.members || [];
  const memberJids = new Set(members.map((m) => m.jid));
  const canManage = room.myAffiliation === "owner" || room.myAffiliation === "admin";
  const nameOf = (jid) => (jid === myJid ? "Tú" : peerLabel(contacts.find((c) => c.jid === jid)?.name, jid));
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
          {adding ? (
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
      subtitle={room.subject || `${members.length || room.memberCount || 0} miembros`}
      title={adding ? "Añadir miembros" : room.name || "Grupo"}
      visible={visible}
    >
      {!adding ? (
        <View style={styles.hero}>
          <PersonAvatar group jid={room.jid} label={room.name || "Grupo"} size={72} />
        </View>
      ) : null}
      {!adding ? <Text style={[styles.section, { color: theme.colors.onSurfaceVariant }]}>{`MIEMBROS · ${members.length || room.memberCount || 0}`}</Text> : null}
      <SheetList
        data={data}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(m) => m.jid}
        ListEmptyComponent={adding ? <Text style={[styles.empty, { color: theme.colors.onSurfaceVariant }]}>Todos tus contactos ya están en el grupo.</Text> : null}
        renderItem={({ item }) => {
          const label = nameOf(item.jid);
          if (adding) {
            const on = picked.includes(item.jid);
            return (
              <PressableScale onPress={() => toggle(item.jid)} scaleTo={0.98} style={styles.person}>
                <PersonAvatar jid={item.jid} label={label} size={42} uri={item.picUrl || undefined} />
                <Text numberOfLines={1} style={styles.flex} variant="titleSmall">{label}</Text>
                <View style={[styles.check, on && styles.checkOn]}>
                  {on ? <MaterialCommunityIcons color="#fff" name="check" size={16} /> : null}
                </View>
              </PressableScale>
            );
          }
          return (
            <View style={styles.person}>
              <PersonAvatar jid={item.jid} label={label} size={42} />
              <View style={styles.flex}>
                <Text numberOfLines={1} variant="titleSmall">{label}</Text>
                {ROLE[item.affiliation] ? <Text style={styles.role}>{ROLE[item.affiliation]}</Text> : null}
              </View>
              {canManage && item.jid !== myJid && item.affiliation !== "owner" ? (
                <PressableScale disabled={busy} onPress={() => remove(item.jid)} scaleTo={0.85} style={styles.removeBtn}>
                  <MaterialCommunityIcons color="#dc2626" name="account-remove-outline" size={20} />
                </PressableScale>
              ) : null}
            </View>
          );
        }}
        style={styles.list}
      />
    </SheetFrame>
      {confirmNode}
    </>
  );
}

const styles = StyleSheet.create({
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
  hero: { alignItems: "center", paddingVertical: 4 },
  list: { flexGrow: 0, maxHeight: 300 },
  person: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 7 },
  removeBtn: { backgroundColor: "rgba(220,38,38,0.1)", borderRadius: 14, padding: 8 },
  role: { color: "#0d9488", fontSize: 12, fontWeight: "700" },
  row2: { flexDirection: "row", gap: 10 },
  section: { fontSize: 11, fontWeight: "800", letterSpacing: 1 },
});
