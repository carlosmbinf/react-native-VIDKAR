import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import * as Clipboard from "expo-clipboard";
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { TextInput as RNTextInput, StyleSheet, View } from "react-native";
import { ActivityIndicator, Text, useTheme } from "react-native-paper";
import Animated, {
  FadeIn,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  ZoomIn,
} from "react-native-reanimated";

import AppHeader, { useAppHeaderContentInset } from "../Header/AppHeader";
import { startCall } from "./todusCallEngine";
import { SheetFrame, useConfirmSheet } from "./TodusSheets";
import { avatarUri } from "./todusAvatar";
import { PersonAvatar, PressableScale, PulseDot } from "./TodusUi";
import { fmtLastSeen, formatPhone, isOnline, peerLabel, presenceLabel } from "./todusFormat";
import { callTodus, todusErrorMessage } from "./useTodusAccess";

const HERO_H = 250 + 56;

// Contador que sube con una animacion suave.
function CountUp({ value, style }) {
  const [shown, setShown] = React.useState(0);
  React.useEffect(() => {
    let raf;
    const start = Date.now();
    const tick = () => {
      const p = Math.min(1, (Date.now() - start) / 700);
      setShown(Math.round(value * (1 - (1 - p) ** 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <Text style={style}>{shown}</Text>;
}

function QuickAction({ icon, label, onPress, color, delay }) {
  const theme = useTheme();
  return (
    <Animated.View entering={ZoomIn.delay(delay).duration(260)} style={styles.qaWrap}>
      <PressableScale onPress={onPress} scaleTo={0.9} style={styles.qa}>
        <View style={[styles.qaIcon, { backgroundColor: theme.dark ? "rgba(148,163,184,0.16)" : "rgba(15,118,110,0.10)" }]}>
          <MaterialCommunityIcons color={color || "#0d9488"} name={icon} size={24} />
        </View>
        <Text style={[styles.qaLabel, { color: color || theme.colors.onSurface }]}>{label}</Text>
      </PressableScale>
    </Animated.View>
  );
}

function InfoRow({ icon, label, value, onPress, delay, mono }) {
  const theme = useTheme();
  if (!value) return null;
  return (
    <Animated.View entering={ZoomIn.delay(delay).duration(260)}>
      <PressableScale onPress={onPress} scaleTo={0.985} style={styles.infoRow} haptic={!!onPress}>
        <View style={styles.infoIcon}>
          <MaterialCommunityIcons color="#0d9488" name={icon} size={20} />
        </View>
        <View style={styles.flex}>
          <Text style={[styles.infoLabel, { color: theme.colors.onSurfaceVariant }]}>{label}</Text>
          <Text style={mono ? styles.mono : styles.infoValue}>{value}</Text>
        </View>
        {onPress ? <MaterialCommunityIcons color={theme.colors.outline} name="content-copy" size={16} /> : null}
      </PressableScale>
    </Animated.View>
  );
}

export default function TodusProfile({ jid, contact: seed, onBack, onChat, onOpenGroup }) {
  const theme = useTheme();
  const [data, setData] = React.useState(null);
  const [loading, setLoading] = React.useState(true);
  const [blocking, setBlocking] = React.useState(false);
  const [toast, setToast] = React.useState("");
  const [nameEdit, setNameEdit] = React.useState(null); // texto del nombre al editar la agenda
  const [savingName, setSavingName] = React.useState(false);
  const [confirm, confirmNode] = useConfirmSheet();
  const scrollY = useSharedValue(0);
  const headerInset = useAppHeaderContentInset();

  const load = React.useCallback(async () => {
    try {
      setData(await callTodus("todus.contacts.profile", jid));
    } catch (e) {
      setToast(todusErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [jid]);
  React.useEffect(() => {
    load();
  }, [load]);

  const showToast = (text) => {
    setToast(text);
    setTimeout(() => setToast(""), 1800);
  };

  const c = data?.contact || seed || {};
  const number = jid.split("@")[0];
  const name = c.alias || c.name || peerLabel(undefined, jid);
  const online = isOnline(c.presence);
  const blocked = c.blocked === true;

  const status = online
    ? presenceLabel(c.presence) || "en línea"
    : c.lastSeenAt
      ? fmtLastSeen(c.lastSeenAt)
      : "última conexión oculta";

  const copy = async (text, what) => {
    await Clipboard.setStringAsync(text);
    showToast(`${what} copiado`);
  };

  const toggleBlock = () => {
    const next = !blocked;
    const run = async () => {
      setBlocking(true);
      try {
        await callTodus("todus.contacts.block", jid, next);
        await load();
        showToast(next ? "Contacto bloqueado" : "Contacto desbloqueado");
      } catch (e) {
        confirm({ title: "Todus", message: todusErrorMessage(e), confirmLabel: "Entendido", hideCancel: true });
      } finally {
        setBlocking(false);
      }
    };
    if (!next) {
      run();
      return;
    }
    confirm({
      confirmLabel: "Bloquear",
      destructive: true,
      icon: "block-helper",
      message: `${name} ya no podrá escribirte ni ver tu última conexión.`,
      onConfirm: run,
      title: "Bloquear contacto",
    });
  };

  // Agenda de toDus (todus:roster:update / delete): el nombre con el que guardas al contacto.
  const agendaName = seed?.name && seed.name !== number && !/^\+?\d+$/.test(seed.name) ? seed.name : "";
  const inAgenda = !!seed;
  const saveName = async () => {
    const clean = (nameEdit || "").trim();
    if (!clean) return;
    setSavingName(true);
    try {
      await callTodus("todus.contacts.save", jid, clean);
      setNameEdit(null);
      showToast(inAgenda ? "Nombre actualizado" : "Contacto guardado");
      load();
    } catch (e) {
      confirm({ title: "Todus", message: todusErrorMessage(e), confirmLabel: "Entendido", hideCancel: true });
    } finally {
      setSavingName(false);
    }
  };
  const removeFromAgenda = () =>
    confirm({
      confirmLabel: "Quitar",
      destructive: true,
      icon: "account-remove-outline",
      message: `${name} dejará de estar en tu agenda de toDus. El chat se conserva.`,
      onConfirm: async () => {
        try {
          await callTodus("todus.contacts.remove", jid);
          showToast("Contacto quitado de la agenda");
        } catch (e) {
          confirm({ title: "Todus", message: todusErrorMessage(e), confirmLabel: "Entendido", hideCancel: true });
        }
      },
      title: "Quitar de la agenda",
    });

  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });
  const heroStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(scrollY.value, [-200, 0, HERO_H], [-100, 0, HERO_H * 0.45], "clamp") },
      { scale: interpolate(scrollY.value, [-200, 0], [1.5, 1], "clamp") },
    ],
    opacity: interpolate(scrollY.value, [0, HERO_H * 0.9], [1, 0.25], "clamp"),
  }));

  const stats = data?.stats || { sent: 0, received: 0 };
  const groups = data?.commonGroups || [];

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.background }]}>
      <AppHeader
        onBack={onBack}
        overlapContent
        showBackButton
        subtitle={status}
        title={name}
        transparent
      />
      <Animated.ScrollView bounces={false} overScrollMode="never" onScroll={onScroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false}>
        <Animated.View style={heroStyle}>
          <LinearGradient colors={["#0f766e", "#0d9488", "#5eead4"]} end={{ x: 1, y: 1 }} start={{ x: 0, y: 0 }} style={[styles.hero, { paddingTop: headerInset }]}>
            <Animated.View entering={ZoomIn.duration(260)}>
              <PersonAvatar jid={jid} label={name} online={online} ring size={104} uri={avatarUri(c)} />
            </Animated.View>
            <Animated.View entering={ZoomIn.delay(150).duration(260)} style={styles.heroNameRow}>
              <Text style={styles.heroName}>{name}</Text>
              {c.official ? <MaterialCommunityIcons color="#fff" name="check-decagram" size={22} /> : null}
            </Animated.View>
            <Animated.View entering={FadeIn.delay(300)} style={styles.heroStatus}>
              {online ? <PulseDot color="#4ade80" ringColor="rgba(255,255,255,0.9)" size={10} /> : null}
              <Text style={styles.heroStatusText}>{status}</Text>
            </Animated.View>
            {c.todusId ? (
              <Animated.View entering={FadeIn.delay(380)} style={styles.idChip}>
                <Text style={styles.idChipText}>@{c.todusId}</Text>
              </Animated.View>
            ) : null}
          </LinearGradient>
        </Animated.View>

        <View style={[styles.sheet, { backgroundColor: theme.colors.background }]}>
          <View style={styles.qaRow}>
            <QuickAction delay={120} icon="message-text-outline" label="Mensaje" onPress={() => onChat(jid)} />
            <QuickAction delay={150} icon="phone-outline" label="Llamar" onPress={() => startCall(jid, false)} />
            <QuickAction delay={180} icon="video-outline" label="Video" onPress={() => startCall(jid, true)} />
            <QuickAction delay={210} icon="content-copy" label="Copiar" onPress={() => copy(`+${number}`, "Número")} />
            <QuickAction
              color={blocked ? "#16a34a" : "#dc2626"}
              delay={260}
              icon={blocked ? "lock-open-variant-outline" : "block-helper"}
              label={blocking ? "…" : blocked ? "Desbloquear" : "Bloquear"}
              onPress={toggleBlock}
            />
          </View>

          {blocked ? (
            <Animated.View entering={ZoomIn.duration(260)} style={styles.blockedBanner}>
              <MaterialCommunityIcons color="#dc2626" name="block-helper" size={16} />
              <Text style={styles.blockedText}>Has bloqueado a este contacto</Text>
            </Animated.View>
          ) : null}

          {loading ? (
            <ActivityIndicator style={styles.loader} />
          ) : (
            <>
              <InfoRow delay={60} icon="card-account-details-outline" label="Nombre en tu agenda" value={agendaName} />
              <InfoRow delay={80} icon="information-outline" label="Info" value={c.description} />
              <InfoRow delay={140} icon="phone-outline" label="Teléfono" onPress={() => copy(`+${number}`, "Número")} value={formatPhone(number)} />
              <InfoRow delay={200} icon="at" label="toDus ID" mono onPress={c.todusId ? () => copy(c.todusId, "ID") : undefined} value={c.todusId} />
              <InfoRow delay={260} icon="comment-quote-outline" label="Estado" value={c.statusText} />
              <InfoRow delay={320} icon="clock-outline" label="Última conexión" value={online ? "en línea ahora" : c.lastSeenAt ? fmtLastSeen(c.lastSeenAt).replace("últ. vez ", "") : "oculta por privacidad"} />

              <Animated.View entering={ZoomIn.delay(380).duration(260)} style={styles.statsRow}>
                {[
                  { label: "Enviados", value: stats.sent, icon: "arrow-top-right" },
                  { label: "Recibidos", value: stats.received, icon: "arrow-bottom-left" },
                  { label: "Grupos", value: groups.length, icon: "account-group-outline" },
                ].map((s) => (
                  <View key={s.label} style={[styles.stat, { backgroundColor: theme.dark ? "rgba(148,163,184,0.12)" : "rgba(15,118,110,0.07)" }]}>
                    <MaterialCommunityIcons color="#0d9488" name={s.icon} size={18} />
                    <CountUp style={styles.statValue} value={s.value} />
                    <Text style={[styles.infoLabel, { color: theme.colors.onSurfaceVariant }]}>{s.label}</Text>
                  </View>
                ))}
              </Animated.View>

              <View style={styles.section}>
                <Text style={[styles.sectionTitle, { color: theme.colors.onSurfaceVariant }]}>AGENDA DE TODUS</Text>
                <PressableScale onPress={() => setNameEdit(agendaName || c.alias || "")} scaleTo={0.985} style={styles.groupRow}>
                  <View style={styles.infoIcon}>
                    <MaterialCommunityIcons color="#0d9488" name={inAgenda ? "account-edit-outline" : "account-plus-outline"} size={20} />
                  </View>
                  <Text style={styles.flex} variant="titleSmall">{inAgenda ? "Cambiar nombre en la agenda" : "Guardar en la agenda"}</Text>
                  <MaterialCommunityIcons color={theme.colors.outline} name="chevron-right" size={22} />
                </PressableScale>
                {inAgenda ? (
                  <PressableScale onPress={removeFromAgenda} scaleTo={0.985} style={styles.groupRow}>
                    <View style={[styles.infoIcon, { backgroundColor: "rgba(220,38,38,0.1)" }]}>
                      <MaterialCommunityIcons color="#dc2626" name="account-remove-outline" size={20} />
                    </View>
                    <Text style={[styles.flex, { color: "#dc2626" }]} variant="titleSmall">Quitar de la agenda</Text>
                  </PressableScale>
                ) : null}
              </View>

              {groups.length ? (
                <View style={styles.section}>
                  <Text style={[styles.sectionTitle, { color: theme.colors.onSurfaceVariant }]}>GRUPOS EN COMÚN</Text>
                  {groups.map((g, i) => (
                    <Animated.View entering={ZoomIn.delay(440 + i * 70).duration(260)} key={g.jid}>
                      <PressableScale onPress={() => onOpenGroup(g.jid)} scaleTo={0.985} style={styles.groupRow}>
                        <PersonAvatar group jid={g.jid} label={g.name} size={40} />
                        <Text style={styles.flex} variant="titleSmall">{g.name}</Text>
                        <MaterialCommunityIcons color={theme.colors.outline} name="chevron-right" size={22} />
                      </PressableScale>
                    </Animated.View>
                  ))}
                </View>
              ) : null}
            </>
          )}
        </View>
      </Animated.ScrollView>

      <SheetFrame
        footer={
          <PressableScale disabled={savingName || !(nameEdit || "").trim()} onPress={saveName} style={[styles.saveBtn, (savingName || !(nameEdit || "").trim()) && { opacity: 0.45 }]}>
            {savingName ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveText}>Guardar</Text>}
          </PressableScale>
        }
        onClose={() => setNameEdit(null)}
        subtitle={formatPhone(number)}
        title={inAgenda ? "Nombre en la agenda" : "Guardar contacto"}
        visible={nameEdit !== null}
      >
        <RNTextInput
          autoFocus
          maxLength={60}
          onChangeText={setNameEdit}
          onSubmitEditing={saveName}
          placeholder="Nombre del contacto"
          placeholderTextColor={theme.colors.outline}
          style={[styles.nameField, { backgroundColor: theme.colors.surfaceVariant, color: theme.colors.onSurface }]}
          value={nameEdit || ""}
        />
      </SheetFrame>
      {confirmNode}
      {toast ? (
        <Animated.View entering={ZoomIn.duration(260)} style={styles.toast}>
          <Text style={styles.toastText}>{toast}</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  blockedBanner: { alignItems: "center", backgroundColor: "rgba(220,38,38,0.1)", borderRadius: 14, flexDirection: "row", gap: 8, marginHorizontal: 16, marginTop: 8, padding: 12 },
  blockedText: { color: "#dc2626", fontWeight: "700" },
  flex: { flex: 1 },
  groupRow: { alignItems: "center", flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  hero: { alignItems: "center", gap: 6, height: HERO_H, justifyContent: "center", paddingBottom: 24 },
  heroName: { color: "#fff", fontSize: 24, fontWeight: "800", letterSpacing: -0.4 },
  heroNameRow: { alignItems: "center", flexDirection: "row", gap: 6, marginTop: 8 },
  heroStatus: { alignItems: "center", flexDirection: "row", gap: 8 },
  heroStatusText: { color: "rgba(255,255,255,0.92)", fontWeight: "600" },
  idChip: { backgroundColor: "rgba(0,0,0,0.22)", borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3 },
  idChipText: { color: "#fff", fontSize: 12, fontWeight: "700" },
  infoIcon: { alignItems: "center", backgroundColor: "rgba(13,148,136,0.12)", borderRadius: 12, height: 40, justifyContent: "center", width: 40 },
  infoLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 0.4 },
  infoRow: { alignItems: "center", flexDirection: "row", gap: 14, paddingHorizontal: 18, paddingVertical: 10 },
  infoValue: { fontSize: 15 },
  loader: { marginVertical: 40 },
  mono: { fontFamily: "Menlo", fontSize: 14 },
  nameField: { borderRadius: 14, fontSize: 16, marginVertical: 8, paddingHorizontal: 14, paddingVertical: 12 },
  saveBtn: { alignItems: "center", backgroundColor: "#0d9488", borderRadius: 16, paddingVertical: 14 },
  saveText: { color: "#fff", fontSize: 15, fontWeight: "800" },
  qa: { alignItems: "center", gap: 6 },
  qaIcon: { alignItems: "center", borderRadius: 22, height: 54, justifyContent: "center", width: 54 },
  qaLabel: { fontSize: 12, fontWeight: "700" },
  qaRow: { flexDirection: "row", justifyContent: "space-evenly", paddingVertical: 16 },
  qaWrap: { alignItems: "center" },
  section: { marginTop: 18 },
  sectionTitle: { fontSize: 11, fontWeight: "800", letterSpacing: 1, paddingHorizontal: 18, paddingVertical: 6 },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, marginTop: -22, minHeight: 500, paddingBottom: 60 },
  stat: { alignItems: "center", borderRadius: 18, flex: 1, gap: 2, paddingVertical: 12 },
  statValue: { fontSize: 22, fontWeight: "800" },
  statsRow: { flexDirection: "row", gap: 10, marginHorizontal: 16, marginTop: 14 },
  toast: { alignSelf: "center", backgroundColor: "rgba(15,23,42,0.92)", borderRadius: 20, bottom: 40, paddingHorizontal: 18, paddingVertical: 10, position: "absolute" },
  toastText: { color: "#fff", fontWeight: "600" },
});
