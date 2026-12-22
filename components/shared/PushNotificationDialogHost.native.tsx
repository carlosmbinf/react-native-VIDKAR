import { router } from "expo-router";
import React, { useSyncExternalStore } from "react";
import {
    Animated,
    Image,
    PanResponder,
    Pressable,
    ScrollView,
    StyleSheet,
    useWindowDimensions,
    View,
} from "react-native";
import { Avatar, IconButton, Portal, Surface, Text, useTheme } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
    dismissPushDialog,
    subscribeToPushDialog,
    type PushDialogPayload,
} from "../../services/notifications/PushMessaging.native";
import { callStore } from "../todus/todusCallEngine";

// Aviso dentro de la app: banner superior que no tapa ni bloquea la pantalla. Se cierra solo,
// deslizando hacia arriba o con la X; al tocarlo abre su destino (o muestra el texto completo).
const AUTO_HIDE_MS = 5000;
const LONG_TEXT_HIDE_MS = 10000;
// Espera antes de mostrar el push de una llamada: normalmente ya esta la pantalla de llamada.
const CALL_PUSH_DELAY_MS = 2500;

// La pantalla de llamada ya avisa: se recuerda la ultima para descartar su push atrasado.
let lastCall = { peer: "", at: 0 };
callStore.subscribe(() => {
  const call = callStore.getSnapshot();
  if (call.phase !== "idle") lastCall = { peer: call.peerJid || "", at: Date.now() };
});

// Cada pantalla monta su host; solo el ultimo pinta y lleva el temporizador, para no apilar
// banners ni que una copia tapada cierre el aviso que se esta leyendo.
const hosts: object[] = [];
const hostListeners = new Set<() => void>();
const subscribeHosts = (listener: () => void) => {
  hostListeners.add(listener);
  return () => {
    hostListeners.delete(listener);
  };
};
const topHost = () => hosts[hosts.length - 1];

export default function PushNotificationDialogHost() {
  const [id] = React.useState(() => ({}));
  React.useEffect(() => {
    hosts.push(id);
    hostListeners.forEach((l) => l());
    return () => {
      hosts.splice(hosts.indexOf(id), 1);
      hostListeners.forEach((l) => l());
    };
  }, [id]);
  const isTop = useSyncExternalStore(subscribeHosts, topHost) === id;
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const call = useSyncExternalStore(callStore.subscribe, callStore.getSnapshot);
  const [payload, setPayload] = React.useState<PushDialogPayload | null>(null);
  const [expanded, setExpanded] = React.useState(false);
  const [held, setHeld] = React.useState(false);
  const [imageFailed, setImageFailed] = React.useState(false);
  const [callReady, setCallReady] = React.useState(false);
  const [translateY] = React.useState(() => new Animated.Value(-200));

  React.useEffect(
    () =>
      subscribeToPushDialog((next) => {
        setPayload(next);
        // Lo que el usuario toco desde la bandeja y no tiene destino se muestra entero.
        setExpanded(next?.reason === "opened");
        setHeld(false);
        setImageFailed(false);
        setCallReady(false);
      }),
    [],
  );

  const isCallPush = Boolean(payload?.callFrom);
  const callAlreadyShown =
    isCallPush &&
    (call.phase !== "idle" ||
      (lastCall.peer === payload?.callFrom && Date.now() - lastCall.at < 60000));

  React.useEffect(() => {
    if (!isCallPush) return undefined;
    if (callAlreadyShown) {
      dismissPushDialog();
      return undefined;
    }
    const t = setTimeout(() => setCallReady(true), CALL_PUSH_DELAY_MS);
    return () => clearTimeout(t);
  }, [isCallPush, callAlreadyShown, payload]);

  const visible = isTop && Boolean(payload) && (!isCallPush || (callReady && !callAlreadyShown));

  React.useEffect(() => {
    if (!visible) return;
    translateY.setValue(-200);
    Animated.spring(translateY, { toValue: 0, bounciness: 4, useNativeDriver: true }).start();
  }, [visible, payload, translateY]);

  // Sin temporizador mientras se toca, se lee expandido o es algo que el usuario pidio ver.
  React.useEffect(() => {
    if (!visible || held || expanded) return undefined;
    const long = (payload?.body?.length || 0) > 120;
    const t = setTimeout(dismissPushDialog, long ? LONG_TEXT_HIDE_MS : AUTO_HIDE_MS);
    return () => clearTimeout(t);
  }, [visible, held, expanded, payload]);

  const [pan] = React.useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy < -6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderGrant: () => setHeld(true),
      onPanResponderMove: (_, g) => translateY.setValue(Math.min(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        setHeld(false);
        if (g.dy < -30 || g.vy < -0.5) dismissPushDialog();
        else Animated.spring(translateY, { toValue: 0, useNativeDriver: true }).start();
      },
      onPanResponderTerminate: () => {
        setHeld(false);
        translateY.setValue(0);
      },
    }),
  );

  const handlePress = () => {
    const target = payload?.navigationTarget;
    if (!target?.pathname) {
      setExpanded((v) => !v);
      return;
    }
    dismissPushDialog();
    requestAnimationFrame(() => {
      router.push({ pathname: target.pathname as never, params: target.params });
    });
  };

  if (!payload || !visible) return null;

  const title = (payload.title || "Nueva notificación").trim();
  const body = (payload.body || "Tienes un nuevo mensaje").trim();
  const image = payload.imageUrl && !imageFailed ? payload.imageUrl : null;

  return (
    <Portal>
      <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        <Animated.View
          {...(expanded ? null : pan.panHandlers)}
          pointerEvents="box-none"
          style={[
            styles.wrapper,
            { top: insets.top + 6, left: insets.left + 8, right: insets.right + 8, transform: [{ translateY }] },
          ]}
        >
          <Surface elevation={4} style={[styles.card, { backgroundColor: theme.colors.elevation.level3 }]}>
            <View style={styles.bar}>
            <Pressable
              accessibilityHint={payload.navigationTarget ? "Abre la notificación" : "Muestra el texto completo"}
              accessibilityLiveRegion="polite"
              accessibilityRole="button"
              onPress={handlePress}
              onPressIn={() => setHeld(true)}
              onPressOut={() => setHeld(false)}
              style={styles.row}
            >
              <Avatar.Icon icon="bell-outline" size={38} style={styles.icon} />
              <View style={styles.texts}>
                <Text numberOfLines={1} style={styles.title} variant="titleSmall">
                  {title}
                </Text>
                <ScrollView scrollEnabled={expanded} style={{ maxHeight: expanded ? height * 0.4 : undefined }}>
                  <Text numberOfLines={expanded ? undefined : 2} variant="bodySmall">
                    {body}
                  </Text>
                </ScrollView>
              </View>
              {image ? (
                <Image onError={() => setImageFailed(true)} source={{ uri: image }} style={styles.thumb} />
              ) : null}
            </Pressable>
              <IconButton
                accessibilityLabel="Cerrar aviso"
                icon="close"
                onPress={dismissPushDialog}
                size={18}
                style={styles.close}
              />
            </View>
          </Surface>
        </Animated.View>
      </View>
    </Portal>
  );
}

const styles = StyleSheet.create({
  bar: { alignItems: "center", flexDirection: "row", paddingRight: 4 },
  card: { alignSelf: "center", borderRadius: 16, maxWidth: 560, width: "100%" },
  close: { alignSelf: "flex-start", margin: 0 },
  icon: { marginRight: 10 },
  row: { alignItems: "center", flex: 1, flexDirection: "row", minHeight: 60, paddingLeft: 12, paddingVertical: 10 },
  texts: { flex: 1 },
  thumb: { borderRadius: 8, height: 44, marginLeft: 8, width: 44 },
  title: { fontWeight: "700" },
  wrapper: { position: "absolute" },
});
