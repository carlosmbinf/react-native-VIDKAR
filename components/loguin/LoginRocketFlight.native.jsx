import React, { useEffect } from "react";
import * as Haptics from "expo-haptics";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

// Despegue en dos tiempos: el cohete se lleva la tarjeta hacia la Tierra (zambullida) y
// luego la cámara se aleja del planeta hasta el fondo del menú.
export const LOGIN_ROCKET_DIVE_MS = 850;
export const LOGIN_ROCKET_LAUNCH_DURATION_MS = 1700;
export const LOGIN_ROCKET_DIVE_FRACTION = LOGIN_ROCKET_DIVE_MS / LOGIN_ROCKET_LAUNCH_DURATION_MS;
// Centro de la Tierra dentro del contenedor del vuelo (héroe al 80 %): la tarjeta se
// encoge hacia este punto. Debe coincidir con styles.hero y styles.planetAnchor.
const EARTH_ORIGIN_Y = 160;
export const LOGIN_ROCKET_REDUCED_DURATION_MS = 180;

const EASE_OUT = Easing.bezier(0.16, 1, 0.3, 1);
const EASE_ANTICIPATION = Easing.out(Easing.quad);
const EASE_BOOST = Easing.bezier(0.22, 1, 0.36, 1);

// Llama en capas: núcleo blanco, cuerpo cian y penacho azul; parpadea con dos
// frecuencias no múltiplos para que nunca se vea un bucle mecánico.
function RocketFlame({ active, isLaunching, reducedMotion }) {
  const flicker = useSharedValue(0);
  const thrust = useSharedValue(0);
  useEffect(() => {
    cancelAnimation(flicker);
    flicker.set(0);
    if (!active || reducedMotion) return undefined;
    flicker.set(withRepeat(withTiming(1, {
      duration: 1170,
      easing: Easing.linear,
      reduceMotion: ReduceMotion.Never,
    }), -1, false, undefined, ReduceMotion.Never));
    return () => cancelAnimation(flicker);
  }, [active, flicker, reducedMotion]);
  useEffect(() => {
    thrust.set(withTiming(isLaunching ? 1 : 0, {
      duration: reducedMotion ? 0 : 260,
      easing: EASE_ANTICIPATION,
      reduceMotion: ReduceMotion.Never,
    }));
  }, [isLaunching, reducedMotion, thrust]);

  const plumeStyle = useAnimatedStyle(() => {
    const phase = flicker.get() * Math.PI * 2;
    const wobble = Math.sin(phase * 3) * 0.06 + Math.sin(phase * 7 + 1.3) * 0.04;
    return {
      opacity: 0.82 + Math.sin(phase * 5) * 0.08 + thrust.get() * 0.1,
      transform: [{ scaleY: 1 + wobble + thrust.get() * 0.55 }, { scaleX: 1 - wobble * 0.5 + thrust.get() * 0.12 }],
    };
  });
  const coreStyle = useAnimatedStyle(() => {
    const phase = flicker.get() * Math.PI * 2;
    return {
      opacity: 0.9 + Math.sin(phase * 11) * 0.1,
      transform: [{ scaleY: 1 + Math.sin(phase * 9 + 0.4) * 0.08 + thrust.get() * 0.35 }],
    };
  });

  return (
    <View pointerEvents="none" style={styles.flameAnchor}>
      <Animated.View style={[styles.flameLayer, plumeStyle]}>
        <Svg width="44" height="80" viewBox="-22 0 44 80">
          <Defs>
            <LinearGradient id="vkPlume" x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0" stopColor="#bff6ff" stopOpacity="0.95" />
              <Stop offset="0.3" stopColor="#38bdf8" stopOpacity="0.85" />
              <Stop offset="0.7" stopColor="#2563eb" stopOpacity="0.35" />
              <Stop offset="1" stopColor="#1d4ed8" stopOpacity="0" />
            </LinearGradient>
            <RadialGradient id="vkFlameGlow" cx="50%" cy="22%" rx="50%" ry="45%">
              <Stop offset="0" stopColor="#7dd3fc" stopOpacity="0.55" />
              <Stop offset="1" stopColor="#1d4ed8" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Ellipse cx="0" cy="20" rx="21" ry="22" fill="url(#vkFlameGlow)" />
          <Path d="M-12 0 Q-20 30 -6 58 Q0 74 6 58 Q20 30 12 0Z" fill="url(#vkPlume)" />
        </Svg>
      </Animated.View>
      <Animated.View style={[styles.flameLayer, coreStyle]}>
        <Svg width="44" height="80" viewBox="-22 0 44 80">
          <Defs>
            <LinearGradient id="vkCore" x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0" stopColor="#ffffff" />
              <Stop offset="0.55" stopColor="#d9fbff" stopOpacity="0.9" />
              <Stop offset="1" stopColor="#7dd3fc" stopOpacity="0" />
            </LinearGradient>
          </Defs>
          <Path d="M-6 0 Q-9 18 -2 34 Q0 40 2 34 Q9 18 6 0Z" fill="url(#vkCore)" />
          <Ellipse cx="0" cy="9" rx="2.6" ry="1.6" fill="#ffffff" opacity="0.8" />
          <Ellipse cx="0" cy="19" rx="2" ry="1.2" fill="#e0f2fe" opacity="0.6" />
        </Svg>
      </Animated.View>
    </View>
  );
}

function RocketIllustration({ isLaunching = false, reducedMotion = false, active = true, spacePlanet = false, onPlanetLayout, planetAnchorRef }) {
  const flameBoost = useSharedValue(1);
  const hover = useSharedValue(0);
  useEffect(() => {
    cancelAnimation(hover);
    hover.set(0);
    if (!active || reducedMotion || isLaunching) return undefined;
    hover.set(withRepeat(withTiming(1, {
      duration: 3200,
      easing: Easing.inOut(Easing.sin),
      reduceMotion: ReduceMotion.Never,
    }), -1, true, undefined, ReduceMotion.Never));
    return () => cancelAnimation(hover);
  }, [active, hover, isLaunching, reducedMotion]);

  useEffect(() => {
    if (!isLaunching || reducedMotion) {
      cancelAnimation(flameBoost);
      flameBoost.set(1);
      return undefined;
    }

    flameBoost.set(
      withSequence(
        withTiming(1.08, {
          duration: Math.round(LOGIN_ROCKET_DIVE_MS * 0.22),
          easing: EASE_ANTICIPATION,
          reduceMotion: ReduceMotion.Never,
        }),
        withTiming(1.16, {
          duration: Math.round(LOGIN_ROCKET_DIVE_MS * 0.78),
          easing: EASE_BOOST,
          reduceMotion: ReduceMotion.Never,
        }),
      ),
    );

    return () => cancelAnimation(flameBoost);
  }, [flameBoost, isLaunching, reducedMotion]);

  const rocketStyle = useAnimatedStyle(() => {
    const value = hover.get();
    return {
      transform: [
        { perspective: 700 },
        { translateY: -value * 9 },
        { rotateY: `${value * 12 - 6}deg` },
        { rotateZ: `${value * 4 - 2}deg` },
        { scale: flameBoost.get() },
      ],
    };
  });
  const orbitStyle = useAnimatedStyle(() => ({
    transform: [{ perspective: 850 }, { rotateX: `${hover.get() * 9}deg` }],
  }));

  return (
    <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.hero}>
      {spacePlanet ? (
        <View ref={planetAnchorRef} collapsable={false} onLayout={onPlanetLayout} style={styles.planetAnchor} />
      ) : null}
      <Animated.View style={[styles.heroPlanet, orbitStyle]}>
        <Svg width="330" height="164" viewBox="0 0 330 164">
          <Defs>
            <RadialGradient id="vkGlow" cx="50%" cy="50%" rx="50%" ry="50%">
              <Stop offset="0" stopColor="#147afc" stopOpacity="0.6" />
              <Stop offset="1" stopColor="#147afc" stopOpacity="0" />
            </RadialGradient>
            <RadialGradient id="vkPlanet" cx="35%" cy="18%" rx="75%" ry="88%">
              <Stop offset="0" stopColor="#6deaff" />
              <Stop offset="0.3" stopColor="#1269d8" />
              <Stop offset="0.75" stopColor="#0a2453" />
              <Stop offset="1" stopColor="#071221" />
            </RadialGradient>
            <LinearGradient id="vkTile" x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0" stopColor="#3569b7" />
              <Stop offset="1" stopColor="#10223f" />
            </LinearGradient>
          </Defs>
          {spacePlanet ? null : <Ellipse cx="174" cy="93" rx="159" ry="70" fill="url(#vkGlow)" />}
          {spacePlanet ? null : (
            <G transform="rotate(-12 165 101)">
              <Ellipse cx="165" cy="101" rx="156" ry="35" fill="none" stroke="#348bff" strokeOpacity="0.36" strokeWidth="7" />
              <Ellipse cx="165" cy="101" rx="156" ry="35" fill="none" stroke="#70ddff" strokeWidth="1.8" />
            </G>
          )}
          {spacePlanet ? null : (
            <>
              <Circle cx="168" cy="139" r="63" fill="url(#vkPlanet)" stroke="#6cd9ff" strokeWidth="1.5" />
              <G fill="none" stroke="#7ddaff" strokeOpacity="0.38">
                <Ellipse cx="168" cy="139" rx="31" ry="63" />
                <Ellipse cx="168" cy="139" rx="51" ry="63" />
                <Ellipse cx="168" cy="139" rx="61" ry="21" />
                <Path d="M112 110 Q168 136 224 110 M115 155 Q168 129 221 155" />
              </G>
            </>
          )}
          {spacePlanet ? null : [[23,29],[79,15],[123,37],[282,22],[307,85],[44,123],[267,126]].map(([x,y],i)=><Circle key={i} cx={x} cy={y} r={i%2 ? 1.5 : 2.5} fill="#b7efff" opacity={0.8} />)}
          <G transform="translate(40 75) rotate(-10)">
            <Rect width="47" height="48" rx="12" fill="url(#vkTile)" stroke="#73caff" />
            <Rect x="15" y="8" width="17" height="31" rx="4" fill="none" stroke="#d8f5ff" strokeWidth="2.5" />
            <Path d="M19 25l5-6 5 6 M24 19v13" fill="none" stroke="#6ee7ff" strokeWidth="2.5" />
          </G>
          <G transform="translate(247 89) rotate(12)">
            <Rect width="47" height="48" rx="12" fill="url(#vkTile)" stroke="#73caff" />
            <Path d="M10 20h27l-3-9H13z M13 21v17h21V21 M21 38V27h8v11" fill="none" stroke="#d8f5ff" strokeWidth="2.5" strokeLinejoin="round" />
          </G>
        </Svg>
      </Animated.View>
      <Animated.View style={[styles.rocketIllustration, rocketStyle]}>
        <RocketFlame active={active} isLaunching={isLaunching} reducedMotion={reducedMotion} />
        <Svg width="132" height="152" viewBox="0 0 120 140">
          <Defs>
            <LinearGradient id="vkMetal" x1="0%" y1="0%" x2="100%" y2="0%">
              <Stop offset="0" stopColor="#355a9c" />
              <Stop offset="0.23" stopColor="#e9f8ff" />
              <Stop offset="0.55" stopColor="#b7d3ef" />
              <Stop offset="1" stopColor="#263d71" />
            </LinearGradient>
            <LinearGradient id="vkBlue" x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0" stopColor="#a8f4ff" />
              <Stop offset="0.45" stopColor="#247aff" />
              <Stop offset="1" stopColor="#11266e" />
            </LinearGradient>
          </Defs>
          <G transform="translate(61 54) rotate(24)">
            <Path d="M-17 10Q-35 16-35 37L-12 25 M17 10Q35 16 35 37L12 25" fill="url(#vkBlue)" stroke="#72b6ff" />
            <Path d="M0-44Q-28-18-20 17L-13 30H13L20 17Q28-18 0-44Z" fill="url(#vkMetal)" stroke="#b0d9ff" strokeWidth="1" />
            <Path d="M0-44Q-14-32-19-19Q0-11 19-19Q14-32 0-44Z" fill="url(#vkBlue)" />
            <Circle cy="-4" r="12" fill="#071b3e" stroke="#61caff" strokeWidth="3" />
            <Path d="M-6 -6 L0 1 7 -8" fill="none" stroke="#93ecff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M-14 23H14L11 32H-11Z" fill="url(#vkBlue)" />
          </G>
        </Svg>
      </Animated.View>
    </View>
  );
}

export default function LoginRocketFlight({
  children,
  isLaunching = false,
  onLaunchComplete,
  reducedMotion = false,
  showRocket = true,
  active = true,
  revealed = true,
  shakeKey = 0,
  spacePlanet = false,
  onPlanetLayout,
  planetAnchorRef,
}) {
  const completionRef = React.useRef(onLaunchComplete);
  const flightRunRef = React.useRef(0);
  useEffect(() => {
    completionRef.current = onLaunchComplete;
  }, [onLaunchComplete]);
  const completeFlight = React.useCallback((run) => {
    if (flightRunRef.current !== run) {
      return;
    }
    flightRunRef.current += 1;
    completionRef.current?.();
  }, []);
  const cardEntranceProgress = useSharedValue(reducedMotion ? 1 : 0);
  // Si el formulario espera al viaje espacial, su entrada es más larga y teatral.
  const revealedLateRef = React.useRef(!revealed);
  const lateEntrance = revealedLateRef.current;
  const flightOpacity = useSharedValue(1);
  const flightTranslateX = useSharedValue(0);
  const flightTranslateY = useSharedValue(0);
  const flightRotateDeg = useSharedValue(0);
  const flightScale = useSharedValue(1);
  const presence = useSharedValue(revealed ? 1 : 0);
  const shakeX = useSharedValue(0);

  useEffect(() => {
    cancelAnimation(cardEntranceProgress);

    if (!revealed) {
      cardEntranceProgress.set(0);
      presence.set(0);
      return undefined;
    }

    if (presence.get() < 1) {
      presence.set(withTiming(1, {
        duration: reducedMotion ? 160 : 420,
        easing: EASE_OUT,
        reduceMotion: ReduceMotion.Never,
      }));
    }

    if (reducedMotion) {
      cardEntranceProgress.set(
        withTiming(1, {
          duration: 160,
          easing: EASE_OUT,
          reduceMotion: ReduceMotion.Never,
        }),
      );
    } else {
      cardEntranceProgress.set(
        withTiming(1, {
          duration: lateEntrance ? 620 : 320,
          easing: EASE_OUT,
          reduceMotion: ReduceMotion.Never,
        }),
      );
    }

    return () => cancelAnimation(cardEntranceProgress);
  }, [cardEntranceProgress, lateEntrance, presence, reducedMotion, revealed]);

  // Error de credenciales: sacudida corta con muelle amortiguado y vibración de error.
  useEffect(() => {
    if (!shakeKey) return undefined;
    Haptics.notificationAsync?.(Haptics.NotificationFeedbackType?.Error).catch?.(() => {});
    if (reducedMotion) return undefined;
    cancelAnimation(shakeX);
    shakeX.set(withSequence(
      withTiming(-11, { duration: 55, reduceMotion: ReduceMotion.Never }),
      withTiming(9, { duration: 70, reduceMotion: ReduceMotion.Never }),
      withTiming(-6, { duration: 65, reduceMotion: ReduceMotion.Never }),
      withSpring(0, { damping: 9, stiffness: 420, reduceMotion: ReduceMotion.Never }),
    ));
    return () => cancelAnimation(shakeX);
  }, [reducedMotion, shakeKey, shakeX]);

  useEffect(() => {
    const run = ++flightRunRef.current;
    const notifyCompletion = (finished) => {
      "worklet";
      if (finished) {
        scheduleOnRN(completeFlight, run);
      }
    };
    cancelAnimation(flightOpacity);
    cancelAnimation(flightTranslateX);
    cancelAnimation(flightTranslateY);
    cancelAnimation(flightRotateDeg);
    cancelAnimation(flightScale);

    if (!isLaunching) {
      flightOpacity.set(1);
      flightTranslateX.set(0);
      flightTranslateY.set(0);
      flightRotateDeg.set(0);
      flightScale.set(1);
      return undefined;
    }

    if (reducedMotion) {
      flightOpacity.set(
        withTiming(0, {
          duration: LOGIN_ROCKET_REDUCED_DURATION_MS,
          easing: EASE_OUT,
          reduceMotion: ReduceMotion.Never,
        }, notifyCompletion),
      );
      return () => {
        flightRunRef.current += 1;
        cancelAnimation(flightOpacity);
      };
    }

    // Zambullida: un leve impulso y luego la tarjeta, llevada por el cohete, cae acelerando
    // hacia el centro de la Tierra hasta desaparecer en ella.
    const dive = (duration, easing) => ({ duration, easing, reduceMotion: ReduceMotion.Never });
    flightScale.set(
      withSequence(
        withTiming(1.03, dive(140, EASE_ANTICIPATION)),
        withTiming(0.03, dive(LOGIN_ROCKET_DIVE_MS - 140, Easing.in(Easing.quad))),
      ),
    );
    flightRotateDeg.set(withTiming(-14, dive(LOGIN_ROCKET_DIVE_MS, Easing.in(Easing.quad))));
    flightOpacity.set(
      withSequence(
        withTiming(1, dive(Math.round(LOGIN_ROCKET_DIVE_MS * 0.78), Easing.linear)),
        withTiming(0, dive(Math.round(LOGIN_ROCKET_DIVE_MS * 0.22), Easing.linear)),
      ),
    );
    // El menú llega cuando la cámara ya se alejó de la Tierra.
    flightTranslateX.set(
      withTiming(0, dive(LOGIN_ROCKET_LAUNCH_DURATION_MS, Easing.linear), notifyCompletion),
    );

    return () => {
      flightRunRef.current += 1;
      cancelAnimation(flightOpacity);
      cancelAnimation(flightTranslateX);
      cancelAnimation(flightTranslateY);
      cancelAnimation(flightRotateDeg);
      cancelAnimation(flightScale);
    };
  }, [
    completeFlight,
    flightOpacity,
    flightRotateDeg,
    flightScale,
    flightTranslateX,
    flightTranslateY,
    isLaunching,
    reducedMotion,
  ]);

  const cardAnimatedStyle = useAnimatedStyle(() => {
    const entrance = cardEntranceProgress.get();
    return {
      opacity: 0.12 + entrance * 0.88,
      transform: [
        { translateY: reducedMotion ? 0 : (1 - entrance) * (lateEntrance ? 42 : 18) },
        { scale: reducedMotion ? 1 : (lateEntrance ? 0.92 + entrance * 0.08 : 0.97 + entrance * 0.03) },
        { translateX: shakeX.get() },
      ],
    };
  }, [lateEntrance, reducedMotion]);

  const flightStyle = useAnimatedStyle(() => ({
    opacity: flightOpacity.get() * presence.get(),
    transform: [
      { translateX: flightTranslateX.get() },
      { translateY: flightTranslateY.get() },
      { rotate: `${flightRotateDeg.get()}deg` },
      { scale: flightScale.get() },
    ],
  }));

  return (
    <Animated.View
      collapsable={false}
      pointerEvents={isLaunching || !revealed ? "none" : "auto"}
      style={[styles.container, flightStyle]}
    >
      {showRocket || isLaunching ? (
        <RocketIllustration
          isLaunching={isLaunching}
          reducedMotion={reducedMotion}
          active={active && revealed}
          spacePlanet={spacePlanet}
          onPlanetLayout={onPlanetLayout}
          planetAnchorRef={planetAnchorRef}
        />
      ) : null}
      <Animated.View style={[styles.card, cardAnimatedStyle]}>
        <View style={styles.cardInner}>{children}</View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "relative",
    width: "100%",
    transformOrigin: ["50%", EARTH_ORIGIN_Y, 0],
  },
  card: {
    width: "100%",
    zIndex: 1,
  },
  cardInner: {
    width: "100%",
  },
  // El héroe se dibuja al 80 %: los márgenes negativos devuelven el espacio que sobra.
  // Es alto para que el cohete quede sobre el planeta (solo la llama lo roza).
  hero: {
    height: 224,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    marginTop: -22,
    marginBottom: -22,
    transform: [{ scale: 0.8 }],
  },
  heroPlanet: { position: "absolute", bottom: 0, alignSelf: "center" },
  // Ancla de la Tierra 3D: un 35 % mayor que el planeta SVG original (r 63) para que
  // domine sobre el cohete y los iconos. Centro en héroe 199 → contenedor
  // -22 + 112 + (199 - 112) × 0,8 ≈ 160 (EARTH_ORIGIN_Y).
  planetAnchor: {
    position: "absolute",
    top: 114,
    left: "50%",
    marginLeft: -82,
    width: 170,
    height: 170,
  },
  flameAnchor: {
    position: "absolute",
    left: 54.6 - 22,
    top: 87.5 - 4,
    width: 44,
    height: 80,
    transform: [{ rotate: "24deg" }],
    transformOrigin: "22px 4px",
  },
  flameLayer: {
    position: "absolute",
    left: 0,
    top: 0,
    width: 44,
    height: 80,
    transformOrigin: "22px 0px",
  },
  rocketIllustration: {
    position: "absolute",
    top: 0,
    alignSelf: "center",
    width: 132,
    height: 152,
    zIndex: 2,
  },
});
