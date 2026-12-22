import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { ActivityIndicator, FlatList, Image, Modal, Pressable, StatusBar, StyleSheet, View, useWindowDimensions } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import { Text } from "react-native-paper";
import Animated, { Easing, FadeIn, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Glass } from "./TodusGlass";
import { PressableScale } from "./TodusUi";
import { fmtTime } from "./todusFormat";
import { useAndroidPip } from "./useAndroidPip";
import { fmtDuration, mediaUri, saveAndShareMedia } from "./todusMedia";

const { VLCPlayer } = require("react-native-vlc-media-player");

const clamp = (v, lo, hi) => {
  "worklet";
  return Math.min(hi, Math.max(lo, v));
};
const EASE = Easing.out(Easing.cubic);

// ---- imagen con zoom (pellizco, doble toque, arrastre) y cierre arrastrando hacia abajo ----

function ZoomableImage({ uri, width, height, backdrop, onTap, onClose, onLoad }) {
  const scale = useSharedValue(1);
  const saved = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const stx = useSharedValue(0);
  const sty = useSharedValue(0);
  const dy = useSharedValue(0);

  const reset = () => {
    "worklet";
    scale.value = withTiming(1, { duration: 200, easing: EASE });
    saved.value = 1;
    tx.value = withTiming(0, { duration: 200, easing: EASE });
    ty.value = withTiming(0, { duration: 200, easing: EASE });
  };

  const pinch = Gesture.Pinch()
    .onUpdate((e) => {
      scale.value = clamp(saved.value * e.scale, 0.8, 5);
    })
    .onEnd(() => {
      if (scale.value < 1) reset();
      else saved.value = scale.value;
    });

  // Arrastre con zoom: solo se activa si la imagen esta ampliada (si no, deja pasar el paginado).
  const pan = Gesture.Pan()
    .manualActivation(true)
    .onTouchesMove((_e, state) => {
      if (scale.value > 1.02) state.activate();
      else state.fail();
    })
    .onBegin(() => {
      stx.value = tx.value;
      sty.value = ty.value;
    })
    .onUpdate((e) => {
      const maxX = (width * scale.value - width) / 2;
      const maxY = (height * scale.value - height) / 2;
      tx.value = clamp(stx.value + e.translationX, -maxX, maxX);
      ty.value = clamp(sty.value + e.translationY, -maxY, maxY);
    });

  // Sin zoom, deslizar hacia abajo (o arriba) cierra el visor.
  const dismiss = Gesture.Pan()
    .activeOffsetY([-14, 14])
    .failOffsetX([-14, 14])
    .onUpdate((e) => {
      if (scale.value > 1.02) return;
      dy.value = e.translationY;
      backdrop.value = 1 - Math.min(1, Math.abs(e.translationY) / 320);
    })
    .onEnd((e) => {
      if (scale.value > 1.02) return;
      if (Math.abs(e.translationY) > 120 || Math.abs(e.velocityY) > 900) {
        dy.value = withTiming(e.translationY > 0 ? height : -height, { duration: 200, easing: EASE }, (done) => {
          if (done) runOnJS(onClose)();
        });
        backdrop.value = withTiming(0, { duration: 200 });
      } else {
        dy.value = withTiming(0, { duration: 180, easing: EASE });
        backdrop.value = withTiming(1, { duration: 180 });
      }
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .maxDelay(250)
    .onEnd((e, ok) => {
      if (!ok) return;
      if (scale.value > 1.02) {
        reset();
      } else {
        const next = 2.6;
        scale.value = withTiming(next, { duration: 220, easing: EASE });
        saved.value = next;
        // Zoom hacia el punto tocado.
        const cx = width / 2;
        const cy = height / 2;
        const nx = clamp((cx - e.x) * (next - 1), -((width * next - width) / 2), (width * next - width) / 2);
        const ny = clamp((cy - e.y) * (next - 1), -((height * next - height) / 2), (height * next - height) / 2);
        tx.value = withTiming(nx, { duration: 220, easing: EASE });
        ty.value = withTiming(ny, { duration: 220, easing: EASE });
      }
    });
  const singleTap = Gesture.Tap().onEnd((_e, ok) => {
    if (ok) runOnJS(onTap)();
  });

  const gesture = Gesture.Race(Gesture.Exclusive(doubleTap, singleTap), Gesture.Simultaneous(pinch, pan, dismiss));
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value + dy.value }, { scale: scale.value }],
  }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[{ height, width }, style]}>
        <Image onLoadEnd={onLoad} resizeMode="contain" source={{ uri }} style={{ height, width }} />
      </Animated.View>
    </GestureDetector>
  );
}

// ---- video con controles propios --------------------------------------------------------

function VideoPage({ uri, width, height, active, onTap, chromeVisible, bottomInset, backdrop, onClose }) {
  const player = React.useRef(null);
  const [loading, setLoading] = React.useState(true);
  const [paused, setPaused] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [ended, setEnded] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const [pos, setPos] = React.useState(0);
  const [dur, setDur] = React.useState(0);
  const [barW, setBarW] = React.useState(0);
  const dy = useSharedValue(0);

  // Al salir de la pagina el video se pausa y se rebobina; al volver arranca de nuevo.
  React.useEffect(() => {
    if (!active) {
      setPaused(true);
    } else {
      setPaused(false);
      setEnded(false);
      setFailed(false);
      setLoading(true);
      setAttempt((n) => n + 1);
    }
  }, [active]);

  const toSeconds = (v) => (v > 36000 ? v / 1000 : v);
  const toggle = () => {
    if (failed || ended) {
      setFailed(false);
      setEnded(false);
      setPaused(false);
      setLoading(true);
      setAttempt((n) => n + 1);
      setPos(0);
      return;
    }
    setPaused((v) => !v);
  };
  const seek = (e) => {
    if (!barW) return;
    const r = clamp(e.nativeEvent.locationX / barW, 0, 1);
    player.current?.seek(r);
    setPos(r);
  };

  const dismiss = Gesture.Pan()
    .activeOffsetY([-14, 14])
    .failOffsetX([-14, 14])
    .onUpdate((e) => {
      dy.value = e.translationY;
      backdrop.value = 1 - Math.min(1, Math.abs(e.translationY) / 320);
    })
    .onEnd((e) => {
      if (Math.abs(e.translationY) > 120 || Math.abs(e.velocityY) > 900) {
        dy.value = withTiming(e.translationY > 0 ? height : -height, { duration: 200, easing: EASE }, (done) => {
          if (done) runOnJS(onClose)();
        });
        backdrop.value = withTiming(0, { duration: 200 });
      } else {
        dy.value = withTiming(0, { duration: 180, easing: EASE });
        backdrop.value = withTiming(1, { duration: 180 });
      }
    });
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: dy.value }] }));
  const showPlay = !loading && (paused || ended || failed);

  return (
    <GestureDetector gesture={dismiss}>
      <Animated.View style={[{ alignItems: "center", height, justifyContent: "center", width }, style]}>
        {active ? (
          <VLCPlayer
            autoplay
            key={attempt}
            onBuffering={() => setLoading(true)}
            onEnd={() => {
              setLoading(false);
              setEnded(true);
              setPos(1);
            }}
            onError={() => {
              setLoading(false);
              setFailed(true);
            }}
            onPaused={() => setLoading(false)}
            onPlaying={() => setLoading(false)}
            onProgress={(e) => {
              setLoading(false);
              if (typeof e.position === "number") setPos(e.position);
              if (e.duration) setDur(toSeconds(e.duration));
            }}
            paused={paused}
            ref={player}
            resizeMode="contain"
            source={{ uri, initType: 2 }}
            style={{ height, width }}
          />
        ) : null}
        <Pressable accessibilityLabel={paused ? "Reproducir" : "Pausar"} onPress={onTap} style={StyleSheet.absoluteFill} />
        {loading && !failed ? <ActivityIndicator color="#fff" size="large" style={styles.loader} /> : null}
        {showPlay ? (
          <PressableScale accessibilityLabel="Reproducir" onPress={toggle} scaleTo={0.9} style={styles.centerBtn}>
            <View style={styles.bigBtn}>
              <MaterialCommunityIcons color="#fff" name={failed || ended ? "reload" : "play"} size={44} style={{ marginLeft: failed || ended ? 0 : 4 }} />
            </View>
          </PressableScale>
        ) : null}
        {failed ? <Text style={styles.errorText}>No se pudo reproducir el video. Toca para reintentar</Text> : null}
        <Animated.View pointerEvents={chromeVisible ? "box-none" : "none"} style={[styles.vctrl, { bottom: bottomInset + 18, opacity: chromeVisible ? 1 : 0 }]}>
          <Glass intensity={50} radius={26} style={styles.vbar}>
            <View style={styles.vrow}>
              <PressableScale accessibilityLabel={paused ? "Reproducir" : "Pausar"} onPress={toggle} scaleTo={0.88} style={styles.vplay}>
                <MaterialCommunityIcons color="#fff" name={ended || failed ? "reload" : paused ? "play" : "pause"} size={26} />
              </PressableScale>
              <Text style={styles.vtime}>{fmtDuration(pos * dur)}</Text>
              <View onLayout={(e) => setBarW(e.nativeEvent.layout.width)} onResponderRelease={seek} onStartShouldSetResponder={() => true} style={styles.vtrackHit}>
                <View style={styles.vtrack}>
                  <View style={[styles.vfill, { width: `${Math.round(clamp(pos, 0, 1) * 100)}%` }]} />
                </View>
              </View>
              <Text style={styles.vtime}>{dur ? fmtDuration(dur) : "--:--"}</Text>
            </View>
          </Glass>
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

/**
 * Visor a pantalla completa de las fotos, GIF y videos del chat (como WhatsApp): pasa de
 * uno a otro deslizando, amplia con pellizco o doble toque, se cierra arrastrando hacia
 * abajo, y un toque oculta/muestra los controles.
 *
 * `items`: medios en orden cronologico; `index`: el que se abre; `titleOf(item)`: remitente.
 */
export default function MediaViewer({ items, index = 0, onClose, titleOf }) {
  const open = Array.isArray(items) && items.length > 0;
  const inPip = useAndroidPip();
  return (
    <Modal animationType="fade" onRequestClose={onClose} statusBarTranslucent transparent visible={open && !inPip}>
      {open ? (
        <GestureHandlerRootView style={styles.flex}>
          <ViewerBody index={index} items={items} onClose={onClose} titleOf={titleOf} />
        </GestureHandlerRootView>
      ) : null}
    </Modal>
  );
}

function ViewerBody({ items, index, onClose, titleOf }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const start = Math.min(Math.max(0, index), items.length - 1);
  const [current, setCurrent] = React.useState(start);
  const [chrome, setChrome] = React.useState(true);
  const [sharing, setSharing] = React.useState(false);
  const [loaded, setLoaded] = React.useState({});
  const backdrop = useSharedValue(1);
  const item = items[current];

  const share = async () => {
    if (!item || sharing) return;
    setSharing(true);
    try {
      await saveAndShareMedia(item);
    } catch {
      // compartir cancelado o no disponible
    } finally {
      setSharing(false);
    }
  };

  const onScrollEnd = (e) => {
    const i = Math.round(e.nativeEvent.contentOffset.x / width);
    if (i !== current) setCurrent(Math.max(0, Math.min(items.length - 1, i)));
  };

  const bg = useAnimatedStyle(() => ({ opacity: backdrop.value }));
  const chromeStyle = { opacity: chrome ? 1 : 0 };
  const toggleChrome = React.useCallback(() => setChrome((c) => !c), []);

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" />
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.black, bg]} />
      <FlatList
        data={items}
        getItemLayout={(_d, i) => ({ index: i, length: width, offset: width * i })}
        horizontal
        initialNumToRender={1}
        initialScrollIndex={start}
        keyExtractor={(it) => String(it._id || it.mediaKey)}
        maxToRenderPerBatch={2}
        onMomentumScrollEnd={onScrollEnd}
        pagingEnabled
        renderItem={({ item: it, index: i }) => {
          const uri = mediaUri(it.mediaKey);
          return (
            <Animated.View entering={FadeIn.duration(160)} style={{ height, width }}>
              {it.kind === "video" ? (
                <VideoPage active={i === current} backdrop={backdrop} bottomInset={insets.bottom} chromeVisible={chrome} height={height} onClose={onClose} onTap={toggleChrome} uri={uri} width={width} />
              ) : (
                <>
                  <ZoomableImage backdrop={backdrop} height={height} onClose={onClose} onLoad={() => setLoaded((l) => ({ ...l, [i]: true }))} onTap={toggleChrome} uri={uri} width={width} />
                  {!loaded[i] ? <ActivityIndicator color="#fff" size="large" style={styles.loader} /> : null}
                </>
              )}
            </Animated.View>
          );
        }}
        scrollEventThrottle={16}
        showsHorizontalScrollIndicator={false}
        windowSize={3}
      />
      <Animated.View pointerEvents={chrome ? "box-none" : "none"} style={[styles.top, { paddingTop: insets.top + 6 }, chromeStyle]}>
        <LinearGradient colors={["rgba(0,0,0,0.6)", "transparent"]} pointerEvents="none" style={StyleSheet.absoluteFill} />
        <Glass intensity={40} radius={22} style={styles.btnGlass}>
          <PressableScale accessibilityLabel="Cerrar" onPress={onClose} scaleTo={0.85} style={styles.btn}>
            <MaterialCommunityIcons color="#fff" name="close" size={24} />
          </PressableScale>
        </Glass>
        <View style={styles.titleBox}>
          <Text numberOfLines={1} style={styles.title}>{titleOf?.(item) || ""}</Text>
          <Text style={styles.subtitle}>
            {item?.timestamp ? fmtTime(item.timestamp) : ""}
            {items.length > 1 ? `  ·  ${current + 1} de ${items.length}` : ""}
          </Text>
        </View>
        <Glass intensity={40} radius={22} style={styles.btnGlass}>
          <PressableScale accessibilityLabel="Compartir" onPress={share} scaleTo={0.85} style={styles.btn}>
            {sharing ? <ActivityIndicator color="#fff" size="small" /> : <MaterialCommunityIcons color="#fff" name="share-variant-outline" size={22} />}
          </PressableScale>
        </Glass>
      </Animated.View>
      {item?.body && item.kind !== "video" ? (
        <Animated.View pointerEvents="none" style={[styles.caption, { paddingBottom: insets.bottom + 14 }, chromeStyle]}>
          <LinearGradient colors={["transparent", "rgba(0,0,0,0.65)"]} pointerEvents="none" style={StyleSheet.absoluteFill} />
          <Text style={styles.captionText}>{item.body}</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bigBtn: { alignItems: "center", backgroundColor: "rgba(0,0,0,0.5)", borderColor: "rgba(255,255,255,0.5)", borderRadius: 44, borderWidth: 1.5, height: 88, justifyContent: "center", width: 88 },
  black: { backgroundColor: "#000" },
  btn: { alignItems: "center", height: 44, justifyContent: "center", width: 44 },
  btnGlass: { height: 44, width: 44 },
  caption: { bottom: 0, left: 0, paddingHorizontal: 18, paddingTop: 36, position: "absolute", right: 0 },
  captionText: { color: "#fff", fontSize: 15 },
  centerBtn: { position: "absolute" },
  errorText: { bottom: 160, color: "#fff", fontSize: 14, paddingHorizontal: 32, position: "absolute", textAlign: "center" },
  flex: { flex: 1 },
  loader: { alignSelf: "center", position: "absolute", top: "48%" },
  root: { backgroundColor: "transparent", flex: 1 },
  subtitle: { color: "rgba(255,255,255,0.75)", fontSize: 12 },
  title: { color: "#fff", fontSize: 16, fontWeight: "700" },
  titleBox: { flex: 1, marginHorizontal: 12 },
  top: { alignItems: "center", flexDirection: "row", left: 0, paddingBottom: 14, paddingHorizontal: 12, position: "absolute", right: 0, top: 0 },
  vbar: { paddingHorizontal: 10, paddingVertical: 8 },
  vctrl: { left: 14, position: "absolute", right: 14 },
  vfill: { backgroundColor: "#fff", borderRadius: 2, height: "100%" },
  vplay: { alignItems: "center", height: 40, justifyContent: "center", width: 40 },
  vrow: { alignItems: "center", flexDirection: "row", gap: 8 },
  vtime: { color: "#fff", fontSize: 12, fontVariant: ["tabular-nums"], minWidth: 38, textAlign: "center" },
  vtrack: { backgroundColor: "rgba(255,255,255,0.3)", borderRadius: 2, height: 4, overflow: "hidden" },
  vtrackHit: { flex: 1, justifyContent: "center", paddingVertical: 14 },
});
