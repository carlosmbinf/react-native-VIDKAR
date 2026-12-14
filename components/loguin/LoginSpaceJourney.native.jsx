import React, { useEffect, useMemo, useState } from "react";
import { AccessibilityInfo, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Canvas, createPicture, Picture, Skia } from "@shopify/react-native-skia";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { playCosmosArrival } from "../cosmos/cosmosArrival";
import { drawSpace } from "./space/drawSpace";
import { PLANET_SKSL } from "./space/planetShader";
import { CAPTIONS, JOURNEY, captionAt, createSpaceData, createView } from "./space/spaceJourneyModel";
import { LOGIN_ROCKET_DIVE_FRACTION, LOGIN_ROCKET_DIVE_MS, LOGIN_ROCKET_LAUNCH_DURATION_MS } from "./LoginRocketFlight.native";

// El salto interno (p. ej. al tocar un campo durante el viaje) lleva al tramo final: la Tierra se asienta en menos de un segundo.
const SKIP_TO = JOURNEY.settleStart - 0.15;
const EASE_OUT = Easing.bezier(0.16, 1, 0.3, 1);
const timing = (duration, easing = EASE_OUT) => ({ duration, easing, reduceMotion: ReduceMotion.Never });
const FALLBACK_BACKGROUND = "#02050d";

function reportDrawError(message) {
  console.warn("[LoginSpaceJourney] Se desactivó el fondo 3D:", message);
}

function Caption({ caption, bottom }) {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.set(0);
    progress.set(withTiming(1, timing(520)));
    return () => cancelAnimation(progress);
  }, [caption, progress]);
  const style = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [{ translateY: (1 - progress.get()) * 10 }],
  }));
  const data = CAPTIONS.find((item) => item.id === caption);
  if (!data) return null;
  return (
    <Animated.View style={[styles.caption, { bottom }, style]}>
      <View style={styles.captionRule} />
      <Text style={styles.captionTitle}>{data.title}</Text>
      <Text style={styles.captionSubtitle}>{data.subtitle}</Text>
    </Animated.View>
  );
}

/**
 * Fondo espacial 3D del login. Con playIntro recorre galaxia → Sol → sistema
 * solar → Tierra; sin él arranca directamente con la Tierra en reposo.
 * Loguin le pasa posiciones por `bridgeRef` para no re-renderizar al hacer scroll.
 */
export default function LoginSpaceJourney({
  playIntro = false,
  active = true,
  reducedMotion = false,
  isLaunching = false,
  earthVisible = true,
  bridgeRef,
  onReveal,
  onIntroEnd,
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [caption, setCaption] = useState("");
  const [introRunning, setIntroRunning] = useState(playIntro);
  const data = useMemo(() => createSpaceData(), []);
  const effect = useMemo(() => Skia.RuntimeEffect.Make(PLANET_SKSL), []);
  const view = useMemo(() => createView(width, height), [height, width]);

  const time = useSharedValue(playIntro ? 0 : JOURNEY.end);
  const lastCaption = useSharedValue("");
  const revealed = useSharedValue(!playIntro);
  const ended = useSharedValue(!playIntro);
  const anchor = useSharedValue({ x: width * 0.55, y: 190, r: 63, scroll: 0 });
  const card = useSharedValue({ x: 0, y: 0, width: 0, height: 0, radius: 28, scroll: 0 });
  const scroll = useSharedValue(0);
  const glass = useSharedValue(playIntro ? 0 : 1);
  const launch = useSharedValue(0);
  // Un error de dibujo en el hilo de UI cerraría la app en Release: se degrada a fondo liso.
  const drawFailed = useSharedValue(false);
  const earthAlpha = useSharedValue(earthVisible ? 1 : 0);

  const revealRef = React.useRef(onReveal);
  const endRef = React.useRef(onIntroEnd);
  useEffect(() => {
    revealRef.current = onReveal;
    endRef.current = onIntroEnd;
  }, [onIntroEnd, onReveal]);

  const notifyReveal = React.useCallback(() => {
    glass.set(withTiming(1, timing(700)));
    revealRef.current?.();
  }, [glass]);
  const notifyEnd = React.useCallback(() => {
    setCaption("");
    setIntroRunning(false);
    endRef.current?.();
  }, []);

  const finishNow = React.useCallback(() => {
    if (time.get() < SKIP_TO) time.set(SKIP_TO);
  }, [time]);

  // Con lector de pantalla no se reproduce el viaje: el formulario aparece de inmediato.
  useEffect(() => {
    if (!playIntro) {
      revealRef.current?.();
      return undefined;
    }
    let cancelled = false;
    AccessibilityInfo.isScreenReaderEnabled?.().then((enabled) => {
      if (!cancelled && enabled) {
        time.set(JOURNEY.end);
      }
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [playIntro, time]);

  useEffect(() => {
    if (!bridgeRef) return undefined;
    bridgeRef.current = {
      // Los rectángulos llegan en coordenadas del contenido (desplazamiento 0).
      setEarthAnchor: (rect) => anchor.set({ ...rect, scroll: 0 }),
      setCard: (rect) => card.set({ ...rect, scroll: 0 }),
      setScroll: (y) => scroll.set(y),
      skip: finishNow,
    };
    return () => {
      bridgeRef.current = null;
    };
  }, [anchor, bridgeRef, card, finishNow, scroll]);

  useEffect(() => {
    cancelAnimation(launch);
    if (!isLaunching) {
      launch.set(0);
      glass.set(revealed.get() ? 1 : 0);
      return undefined;
    }
    const duration = reducedMotion ? 180 : LOGIN_ROCKET_LAUNCH_DURATION_MS;
    // Reloj lineal del despegue: la primera parte es la zambullida hacia la Tierra y la
    // segunda, la cámara alejándose del planeta.
    launch.set(withTiming(1, timing(duration, Easing.linear)));
    // Las estrellas del fondo global se asientan mientras nos alejamos de la Tierra.
    const a = anchor.get();
    playCosmosArrival({
      reducedMotion,
      delay: LOGIN_ROCKET_DIVE_MS - 150,
      focus: { x: a.x / width, y: (a.y - (scroll.get() - a.scroll)) / height },
    });
    // El vidrio de la tarjeta se va con ella.
    glass.set(withTiming(0, timing(reducedMotion ? 120 : 280)));
    return () => cancelAnimation(launch);
  }, [anchor, glass, height, isLaunching, launch, reducedMotion, revealed, scroll, width]);

  // Con el teclado abierto el héroe se oculta; la Tierra se desvanece con él.
  useEffect(() => {
    earthAlpha.set(withTiming(earthVisible ? 1 : 0, timing(reducedMotion ? 0 : 280)));
  }, [earthAlpha, earthVisible, reducedMotion]);

  const frame = useFrameCallback((info) => {
    "worklet";
    const dt = Math.min(info.timeSincePreviousFrame ?? 16, 50) / 1000;
    const t = time.get() + dt;
    time.set(t);
    const id = captionAt(t);
    if (id !== lastCaption.get()) {
      lastCaption.set(id);
      scheduleOnRN(setCaption, id);
    }
    if (!revealed.get() && t >= JOURNEY.reveal) {
      revealed.set(true);
      scheduleOnRN(notifyReveal);
    }
    if (!ended.get() && t >= JOURNEY.end) {
      ended.set(true);
      scheduleOnRN(notifyEnd);
    }
  }, false);

  // El bucle se detiene sin foco y con movimiento reducido (queda un cuadro fijo).
  useEffect(() => {
    frame.setActive(Boolean(active && (!reducedMotion || !ended.get())));
    if (reducedMotion && !ended.get()) {
      time.set(JOURNEY.end);
    }
  }, [active, ended, frame, reducedMotion, time]);

  const picture = useDerivedValue(() => {
    const s = scroll.get();
    const a = anchor.get();
    const c = card.get();
    const l = launch.get();
    const dive = Math.min(1, l / LOGIN_ROCKET_DIVE_FRACTION);
    const recede = Math.max(0, (l - LOGIN_ROCKET_DIVE_FRACTION) / (1 - LOGIN_ROCKET_DIVE_FRACTION));
    const scene = {
      time: time.get(),
      earthTarget: { x: a.x, y: a.y - (s - a.scroll), r: a.r },
      card: { x: c.x, y: c.y - (s - c.scroll), width: c.width, height: c.height, radius: c.radius },
      glass: glass.get(),
      dive,
      impact: dive * dive * dive * dive * (1 - recede),
      away: recede * recede * (3 - 2 * recede),
      earthAlpha: earthAlpha.get(),
      motion: reducedMotion ? 0 : 1,
      streak: 0,
    };
    return createPicture((canvas) => {
      if (!drawFailed.get() && effect) {
        try {
          drawSpace(canvas, view, data, effect, scene);
          return;
        } catch (error) {
          drawFailed.set(true);
          scheduleOnRN(reportDrawError, String(error?.message ?? error));
        }
      }
      canvas.drawColor(Skia.Color(FALLBACK_BACKGROUND));
    }, { x: 0, y: 0, width: view.width, height: view.height });
  });


  // El alejamiento se dibuja en drawSpace (el cielo queda a pantalla completa); al final la
  // Tierra lejana se desvanece sobre el fondo global, sin escalón.
  const canvasStyle = useAnimatedStyle(() => {
    const r = Math.min(1, Math.max(0, (launch.get() - LOGIN_ROCKET_DIVE_FRACTION) / (1 - LOGIN_ROCKET_DIVE_FRACTION)));
    const f = Math.min(1, Math.max(0, (r - 0.5) / 0.5));
    return { opacity: 1 - f * f * (3 - 2 * f) };
  });

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, canvasStyle]}>
      <Canvas
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
      >
        <Picture picture={picture} />
      </Canvas>
      </Animated.View>
      {introRunning ? <Caption caption={caption} bottom={insets.bottom + 72} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  caption: {
    position: "absolute",
    left: 28,
    right: 28,
    alignItems: "center",
  },
  captionRule: {
    width: 36,
    height: 2,
    borderRadius: 1,
    backgroundColor: "#6EE7FF",
    marginBottom: 12,
    opacity: 0.85,
  },
  captionTitle: {
    color: "#F8FBFF",
    fontSize: 26,
    fontWeight: "700",
    letterSpacing: 0.4,
    textAlign: "center",
  },
  captionSubtitle: {
    color: "rgba(191,219,254,0.82)",
    fontSize: 13,
    letterSpacing: 1.6,
    marginTop: 6,
    textAlign: "center",
    textTransform: "uppercase",
  },
});
