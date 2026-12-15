import FontAwesome5 from "@expo/vector-icons/FontAwesome5";
import MeteorBase from "@meteorrn/core";
import * as AppleAuthentication from "expo-apple-authentication";
import * as WebBrowser from "expo-web-browser";
import { router } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import React, { useEffect, useState } from "react";
import {
    Alert,
    Animated,
    Easing,
    Keyboard,
    KeyboardAvoidingView,
    NativeModules,
    Platform,
    ScrollView,
    StyleSheet,
    View,
} from "react-native";
import { Button, Text, TextInput, useTheme } from "react-native-paper";
import { SafeAreaView } from "react-native-safe-area-context";

import {
    connectToMeteor,
    ensureMeteorConnection,
    getMeteorUrl,
} from "../../services/meteor/client";
import { buildManualMeteorUrl, getMeteorHost, getPrivacyPolicyUrl } from "../../services/appUrls";
import { registerPushTokenForActiveSession } from "../../services/notifications/PushMessaging.native";
import { WATCH_ROOT_USER_FIELDS } from "../../services/watch/watchDashboard";
import { ConfigCollection } from "../collections/collections";
import { resolveSessionRoute } from "../navigator/sessionRoute";
import { markLoginArrival } from "./loginArrivalHandoff";
import useSystemReducedMotion from "../../hooks/useSystemReducedMotion";
import LoginAtmosphere from "./LoginAtmosphere.native";
import LoginCardAura from "./LoginCardAura.native";
import LoginFieldShell, { LOGIN_FIELD_RADIUS } from "./LoginFieldShell.native";
import LoginSpaceJourney from "./LoginSpaceJourney.native";
import { markLoginIntroPlayed, shouldPlayLoginIntro } from "./space/loginIntroPolicy";
import { getLoginPalette, loginScreenStyles as styles } from "./Loguin.styles";
import LoginRocketFlight from "./LoginRocketFlight.native";

const Meteor =
  /** @type {typeof MeteorBase & { useTracker: typeof import("@meteorrn/core").useTracker, _startLoggingIn?: () => Promise<void> | void, _endLoggingIn?: () => Promise<void> | void, _handleLoginCallback?: (error: any, response: any) => void }} */ (
    MeteorBase
  );

const GOOGLE_IOS_CLIENT_ID =
  "1043110071233-p7e56eu0sb203j32pf66b1blaql14f26.apps.googleusercontent.com";
const GOOGLE_WEB_CLIENT_ID =
  "1043110071233-5mf355rcrf02hq4ja99uaq9kspokur1t.apps.googleusercontent.com";
const LOGIN_CONFIG_FIELDS = {
  active: 1,
  clave: 1,
  type: 1,
  valor: 1,
};
let cachedGoogleSignInModulePromise = null;

const loadGoogleSignInModule = async () => {
  if (cachedGoogleSignInModulePromise) {
    return cachedGoogleSignInModulePromise;
  }

  if (!NativeModules?.RNGoogleSignin) {
    return null;
  }

  cachedGoogleSignInModulePromise =
    import("@react-native-google-signin/google-signin")
      .then((module) => module)
      .catch((error) => {
        console.warn("[Loguin] Error cargando RN Google Sign-In:", error);
        return null;
      });

  return cachedGoogleSignInModulePromise;
};

const isGoogleCancelledResponse = (response) => response?.type === "cancelled";
const isGoogleSuccessResponse = (response) => response?.type === "success";
const isValidMeteorEndpoint = (endpoint) => {
  try {
    const url = new URL(endpoint);
    return ["ws:", "wss:"].includes(url.protocol) && Boolean(url.hostname) && !url.username && !url.password;
  } catch (_error) {
    return false;
  }
};

const buildAppleFullName = (fullName) => {
  if (!fullName) {
    return undefined;
  }

  const normalized = {
    givenName: fullName.givenName || undefined,
    familyName: fullName.familyName || undefined,
    middleName: fullName.middleName || undefined,
    nickname: fullName.nickname || undefined,
    namePrefix: fullName.namePrefix || undefined,
    nameSuffix: fullName.nameSuffix || undefined,
  };

  return Object.values(normalized).some(Boolean) ? normalized : undefined;
};

const LoginBlurCard = ({ active = true, children, palette, reducedMotion = false, glass = false, revealed = true, launching = false, cardRef, onCardLayout }) => {
  const glowPrimaryProgress = React.useRef(new Animated.Value(0)).current;
  const glowSecondaryProgress = React.useRef(new Animated.Value(0)).current;
  const sheenProgress = React.useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reducedMotion || !active) {
      glowPrimaryProgress.setValue(0);
      glowSecondaryProgress.setValue(0);
      sheenProgress.setValue(0);
      return undefined;
    }

    const primaryLoop = Animated.loop(
      Animated.timing(glowPrimaryProgress, {
        toValue: 1,
        duration: 18000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    const secondaryLoop = Animated.loop(
      Animated.timing(glowSecondaryProgress, {
        toValue: 1,
        duration: 22000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    const sheenLoop = Animated.loop(
      Animated.timing(sheenProgress, {
        toValue: 1,
        duration: 26000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );

    glowPrimaryProgress.setValue(0);
    glowSecondaryProgress.setValue(0);
    sheenProgress.setValue(0);
    primaryLoop.start();
    secondaryLoop.start();
    sheenLoop.start();

    return () => {
      primaryLoop.stop();
      secondaryLoop.stop();
      sheenLoop.stop();
      glowPrimaryProgress.stopAnimation();
      glowSecondaryProgress.stopAnimation();
      sheenProgress.stopAnimation();
    };
  }, [active, glowPrimaryProgress, glowSecondaryProgress, reducedMotion, sheenProgress]);

  const glowPrimaryTranslateX = glowPrimaryProgress.interpolate({
    inputRange: [0, 0.25, 0.5, 0.75, 1],
    outputRange: [0, -16, -30, -12, 0],
  });
  const glowPrimaryTranslateY = glowPrimaryProgress.interpolate({
    inputRange: [0, 0.25, 0.5, 0.75, 1],
    outputRange: [0, 24, 52, 18, 0],
  });
  const glowSecondaryTranslateX = glowSecondaryProgress.interpolate({
    inputRange: [0, 0.25, 0.5, 0.75, 1],
    outputRange: [0, 28, 12, -10, 0],
  });
  const glowSecondaryTranslateY = glowSecondaryProgress.interpolate({
    inputRange: [0, 0.25, 0.5, 0.75, 1],
    outputRange: [0, -18, -42, -14, 0],
  });
  const sheenTranslateX = sheenProgress.interpolate({
    inputRange: [0, 0.25, 0.5, 0.75, 1],
    outputRange: [0, 26, 54, 18, 0],
  });
  const sheenTranslateY = sheenProgress.interpolate({
    inputRange: [0, 0.25, 0.5, 0.75, 1],
    outputRange: [0, 12, -8, -24, 0],
  });

  return (
    <View ref={cardRef} collapsable={false} onLayout={onCardLayout} style={{ position: "relative", width: "100%" }}>
    {glass ? <LoginCardAura revealed={revealed} launching={launching} reducedMotion={reducedMotion} /> : null}
    <View
      style={[
        styles.blurCard,
        {
          // Con el fondo espacial, el desenfoque real lo dibuja Skia detrás de la tarjeta.
          backgroundColor: glass ? "rgba(11,24,48,0.34)" : "#0B1830",
          borderColor: palette.blurCardBorder,
        },
      ]}
    >
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: glass ? "rgba(5,10,22,0.36)" : palette.blurCardOverlay },
        ]}
      />
      <Animated.View
        pointerEvents="none"
        style={[
          styles.blurGlowOrb,
          {
            backgroundColor: palette.blurCardGlow,
            transform: [
              { translateX: glowPrimaryTranslateX },
              { translateY: glowPrimaryTranslateY },
            ],
          },
        ]}
      />
      <Animated.View
        pointerEvents="none"
        style={[
          styles.blurGlowOrbSecondary,
          {
            backgroundColor: palette.blurCardAccent,
            transform: [
              { translateX: glowSecondaryTranslateX },
              { translateY: glowSecondaryTranslateY },
            ],
          },
        ]}
      />
      <Animated.View
        pointerEvents="none"
        style={[
          styles.blurSheen,
          {
            backgroundColor: palette.blurCardSheen,
            transform: [
              { translateX: sheenTranslateX },
              { translateY: sheenTranslateY },
              { rotate: "-8deg" },
            ],
          },
        ]}
      />
      {children}
    </View>
    </View>
  );
};

// Tiempo para que el cohete, la Tierra y el desplazamiento vuelvan a su sitio tras
// cerrar el teclado (la Tierra tarda 280 ms en reaparecer).
export const LOGIN_LAUNCH_SETTLE_MS = 420;

const Loguin = ({
  deferSessionRedirect = false,
  onLaunchComplete,
  reducedMotion = false,
} = {}) => {
  const isFocused = useIsFocused();
  const systemReducedMotion = useSystemReducedMotion();
  const shouldReduceMotion = Boolean(reducedMotion || systemReducedMotion);
  const [ipserver, setIpserver] = useState(() => getMeteorHost() || "");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [showServerInput, setShowServerInput] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [connectingToServer, setConnectingToServer] = useState(false);
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const [loadingApple, setLoadingApple] = useState(false);
  const [appleAuthAvailable, setAppleAuthAvailable] = useState(false);
  const [localLaunching, setLocalLaunching] = useState(false);
  const [redirectFlightCompleted, setRedirectFlightCompleted] = useState(false);
  // Viaje espacial: una vez por arranque, nunca con sesión activa o restaurándose.
  const [introPlaying] = useState(() => shouldPlayLoginIntro({
    reducedMotion: shouldReduceMotion,
    userId: Meteor.userId(),
    loggingIn: Boolean(Meteor.loggingIn?.()),
    hasAuthToken: Boolean(Meteor.getAuthToken?.()),
  }));
  const [introRevealed, setIntroRevealed] = useState(() => !introPlaying);
  const [focusedField, setFocusedField] = useState(null);
  const [loginError, setLoginError] = useState("");
  const [shakeKey, setShakeKey] = useState(0);
  const spaceBridgeRef = React.useRef(null);
  const screenRef = React.useRef(null);
  const planetAnchorRef = React.useRef(null);
  const contentOriginRef = React.useRef(null);
  const cardRef = React.useRef(null);
  const redirectedUserIdRef = React.useRef(null);
  const passwordInputRef = React.useRef(null);
  const scrollRef = React.useRef(null);
  const credentialsRef = React.useRef(null);
  const usernameFieldRef = React.useRef(null);
  const passwordFieldRef = React.useRef(null);
  const serverFieldRef = React.useRef(null);
  const focusedFieldRef = React.useRef(null);
  const scrollOffsetRef = React.useRef(0);
  const keyboardHiddenAtRef = React.useRef(0);
  const effectiveIsLaunching = localLaunching;
  const revealCredentials = React.useCallback(() => {
    scrollRef.current?.measureInWindow((_x, viewportTop, _width, viewportHeight) => {
      credentialsRef.current?.measureInWindow((_x, _top, _width, height) => {
        const target = focusedFieldRef.current === serverFieldRef.current || height > viewportHeight
          ? focusedFieldRef.current
          : credentialsRef.current;
        target?.measureInWindow((_x, targetTop, _width, targetHeight) => {
          const viewportBottom = viewportTop + viewportHeight;
          const offset = targetTop < viewportTop + 8
            ? targetTop - viewportTop - 8
            : Math.max(0, targetTop + targetHeight - viewportBottom + 8);
          if (offset !== 0) {
            scrollRef.current?.scrollTo({ y: Math.max(0, scrollOffsetRef.current + offset), animated: true });
          }
        });
      });
    });
  }, []);
  const openPrivacyPolicy = () => WebBrowser.openBrowserAsync(getPrivacyPolicyUrl());

  // La Tierra y la tarjeta se miden en coordenadas del contenido del ScrollView:
  // no dependen del desplazamiento, que el viaje resta en vivo al dibujar. Medir en
  // ventana y emparejarlo con un scroll que llega tarde dejaba la Tierra fuera de sitio.
  const measureSpaceTargets = React.useCallback(() => {
    screenRef.current?.measureInWindow((screenX, screenY) => {
      scrollRef.current?.measureInWindow((_viewportX, viewportY) => {
        contentOriginRef.current?.measureInWindow((_contentX, contentY) => {
          const toContent = (y) => viewportY - screenY + (y - contentY);
          planetAnchorRef.current?.measureInWindow((x, y, width, height) => {
            if (width > 0) {
              spaceBridgeRef.current?.setEarthAnchor({ x: x - screenX + width / 2, y: toContent(y) + height / 2, r: width / 2 });
            }
          });
          cardRef.current?.measureInWindow((x, y, width, height) => {
            if (width > 0) {
              spaceBridgeRef.current?.setCard({ x: x - screenX, y: toContent(y), width, height, radius: 28 });
            }
          });
        });
      });
    });
  }, []);
  const handleIntroReveal = React.useCallback(() => {
    setIntroRevealed(true);
  }, []);

  useEffect(() => {
    if (introPlaying) markLoginIntroPlayed();
  }, [introPlaying]);

  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = "keyboardDidHide";
    const showSubscription = Keyboard.addListener(showEvent, () => {
      setKeyboardVisible(true);
      revealCredentials();
    });
    const hideSubscription = Keyboard.addListener(hideEvent, () => {
      keyboardHiddenAtRef.current = Date.now();
      setKeyboardVisible(false);
    });
    const shownSubscription = Keyboard.addListener("keyboardDidShow", () => measureSpaceTargets());
    return () => {
      showSubscription.remove();
      hideSubscription.remove();
      shownSubscription.remove();
    };
  }, [measureSpaceTargets, revealCredentials]);

  useEffect(() => {
    if (keyboardVisible) revealCredentials();
  }, [keyboardVisible, revealCredentials]);

  // Al cerrar el teclado el cohete y el ancla de la Tierra se montan de nuevo con su
  // animación de entrada: se vuelve a medir cuando la maqueta ya está quieta.
  useEffect(() => {
    if (keyboardVisible) return undefined;
    const timers = [120, 420, 900].map((delay) => setTimeout(measureSpaceTargets, delay));
    return () => timers.forEach(clearTimeout);
  }, [keyboardVisible, measureSpaceTargets]);

  const theme = useTheme();
  const isDarkMode = theme.dark;
  const palette = React.useMemo(
    () => getLoginPalette(isDarkMode),
    [isDarkMode],
  );
  const inputTheme = React.useMemo(
    () => ({
      ...theme,
      colors: {
        ...theme.colors,
        onSurface: palette.inputText,
        onSurfaceVariant: palette.inputLabel,
        outline: palette.secondaryButtonBorder,
        primary: palette.inputTint,
        surfaceVariant: palette.inputBackground,
      },
    }),
    [
      palette.inputBackground,
      palette.inputLabel,
      palette.inputText,
      palette.inputTint,
      palette.secondaryButtonBorder,
      theme,
    ],
  );

  const { loginRouteReady, user, userId } = Meteor.useTracker(() => {
    const currentUserId = Meteor.userId();

    if (!currentUserId) {
      return {
        loginRouteReady: false,
        user: null,
        userId: null,
      };
    }

    const subscription = Meteor.subscribe(
      "user",
      { _id: currentUserId },
      { fields: WATCH_ROOT_USER_FIELDS },
    );

    return {
      loginRouteReady: subscription.ready(),
      user: Meteor.user(),
      userId: currentUserId,
    };
  });
  const permitirLoginWithGoogle = Meteor.useTracker(() => {
    if (!Meteor.status()?.connected) return null;
    Meteor.subscribe("propertys", {
      active: true,
      type: "CONFIG",
      clave: "LOGIN_WITH_GOOGLE",
    }, {
      fields: LOGIN_CONFIG_FIELDS,
    });
    return ConfigCollection.findOne({
      active: true,
      type: "CONFIG",
      clave: "LOGIN_WITH_GOOGLE",
    }, {
      fields: LOGIN_CONFIG_FIELDS,
    });
  });
  const permitirLoginWithApple = Meteor.useTracker(() => {
    if (!Meteor.status()?.connected) return null;
    Meteor.subscribe("propertys", {
      active: true,
      type: "CONFIG",
      clave: "LOGIN_WITH_APPLE",
    }, {
      fields: LOGIN_CONFIG_FIELDS,
    });
    return ConfigCollection.findOne({
      active: true,
      type: "CONFIG",
      clave: "LOGIN_WITH_APPLE",
    }, {
      fields: LOGIN_CONFIG_FIELDS,
    });
  });

  useEffect(() => {
    (async () => {
      const configuredServer =
        getMeteorUrl();

      try {
        const status = Meteor.status?.();
        if (!status || !status.connected) {
          setConnectingToServer(true);
          await ensureMeteorConnection();
        }
      } catch (error) {
        console.warn("[Loguin] Error conectando a Meteor:", error);
        Alert.alert(
          "Error de Conexión",
          `No se pudo conectar al servidor: ${configuredServer}`,
        );
      } finally {
        setConnectingToServer(false);
      }
    })();

  }, []);

  useEffect(() => {
    loadGoogleSignInModule().then((googleModule) => {
      if (!googleModule?.GoogleSignin) {
        return;
      }

      googleModule.GoogleSignin.configure({
        forceCodeForRefreshToken: false,
        iosClientId: GOOGLE_IOS_CLIENT_ID,
        offlineAccess: true,
        scopes: ["profile", "email"],
        webClientId: GOOGLE_WEB_CLIENT_ID,
      });
    });
  }, []);

  useEffect(() => {
    let mounted = true;
    let revokeSubscription = null;

    const setupAppleAuthentication = async () => {
      if (Platform.OS !== "ios") {
        return;
      }

      try {
        const available = await AppleAuthentication.isAvailableAsync();

        if (!mounted) {
          return;
        }

        setAppleAuthAvailable(available);

        if (!available) {
          return;
        }

        revokeSubscription = AppleAuthentication.addRevokeListener(() => {
          console.warn(
            "[Loguin] Apple revocó las credenciales del usuario autenticado.",
          );
        });
      } catch (error) {
        if (mounted) {
          setAppleAuthAvailable(false);
        }

        console.warn("[Loguin] No se pudo inicializar Apple Sign-In:", error);
      }
    };

    setupAppleAuthentication();

    return () => {
      mounted = false;
      revokeSubscription?.remove?.();
    };
  }, []);

  useEffect(() => {
    if (!userId) {
      redirectedUserIdRef.current = null;
      setLocalLaunching(false);
      setRedirectFlightCompleted(false);
      return;
    }

    if (!isFocused || !loginRouteReady || localLaunching || redirectFlightCompleted) {
      return;
    }

    Keyboard.dismiss();
    if (keyboardVisible) {
      return;
    }

    // Con el teclado abierto el cohete y la Tierra estaban ocultos y el formulario subido:
    // se vuelve arriba, se espera a que reaparezcan y se mide la Tierra antes del despegue,
    // para que el cohete se lleve la tarjeta hacia el planeta visible.
    const settleMs = shouldReduceMotion ? 60 : LOGIN_LAUNCH_SETTLE_MS;
    const scrolled = scrollOffsetRef.current > 1;
    if (scrolled) {
      scrollRef.current?.scrollTo({ y: 0, animated: !shouldReduceMotion });
    }
    const sinceKeyboard = Date.now() - keyboardHiddenAtRef.current;
    const wait = Math.max(scrolled ? settleMs : 0, settleMs - sinceKeyboard, 0);
    let frame = 0;
    const timer = setTimeout(() => {
      measureSpaceTargets();
      // Deja que KeyboardAvoidingView y la medición se asienten antes del despegue.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => setLocalLaunching(true));
      });
    }, wait);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [
    isFocused,
    keyboardVisible,
    loginRouteReady,
    localLaunching,
    measureSpaceTargets,
    redirectFlightCompleted,
    shouldReduceMotion,
    userId,
  ]);

  useEffect(() => {
    if (userId && !introRevealed) spaceBridgeRef.current?.skip();
  }, [introRevealed, userId]);

  const handleLaunchComplete = React.useCallback(() => {
    if (!userId || Meteor.userId() !== userId) {
      return;
    }
    setRedirectFlightCompleted(true);
    onLaunchComplete?.(userId);
  }, [onLaunchComplete, userId]);

  useEffect(() => {
    if (
      !isFocused ||
      deferSessionRedirect ||
      !userId ||
      !loginRouteReady ||
      !redirectFlightCompleted ||
      redirectedUserIdRef.current === userId
    ) {
      return;
    }
    redirectedUserIdRef.current = userId;
    markLoginArrival(userId);
    router.replace(resolveSessionRoute(userId, user));
  }, [
    isFocused,
    deferSessionRedirect,
    loginRouteReady,
    redirectFlightCompleted,
    user,
    userId,
  ]);

  const handleUsernameChange = (text) => {
    setUsername(text);
    if (loginError) setLoginError("");
    if (text.toLowerCase() === "change server") {
      setShowServerInput(true);
    }
  };

  const reconnectToServer = async () => {
    try {
      const manualEndpoint = buildManualMeteorUrl(ipserver);
      if (!manualEndpoint || !isValidMeteorEndpoint(manualEndpoint)) {
        throw new Error("Escribe un host o una URL Meteor válida.");
      }
      setConnectingToServer(true);
      await Meteor.disconnect();
      await new Promise((resolve) => setTimeout(resolve, 500));
      await connectToMeteor(manualEndpoint);
      Alert.alert("Conexión Exitosa", `Conectado exitosamente a: ${ipserver}`);
    } catch (error) {
      Alert.alert(
        "Error de Conexión",
        `No se pudo conectar al servidor: ${ipserver}\n\nError: ${error.message}`,
      );
    } finally {
      setConnectingToServer(false);
    }
  };

  const handleLogin = async () => {
    if (submitting || loadingGoogle || loadingApple || connectingToServer || userId) {
      return;
    }
    Keyboard.dismiss();
    try {
      setSubmitting(true);
      await new Promise((resolve, reject) => {
        Meteor.loginWithPassword(username, password, (error) => {
          if (error) {
            reject(error);
            return;
          }

          resolve();
        });
      });

      await registerPushTokenForActiveSession().catch((error) => {
        console.warn(
          "[Loguin] Error registrando token push tras login:",
          error,
        );
      });
    } catch (_error) {
      setLoginError("Usuario o contraseña incorrectos.");
      setShakeKey((value) => value + 1);
    } finally {
      setSubmitting(false);
    }
  };

  const handleUsernameSubmit = () => {
    passwordInputRef.current?.focus();
  };

  const handlePasswordSubmit = () => {
    Keyboard.dismiss();
    handleLogin();
  };

  const onGoogleLogin = async () => {
    if (loadingGoogle || loadingApple || submitting || connectingToServer || userId) {
      return;
    }

    let googleStatusCodes = null;

    try {
      setLoadingGoogle(true);

      const googleModule = await loadGoogleSignInModule();
      const GoogleSignin = googleModule?.GoogleSignin;
      googleStatusCodes = googleModule?.statusCodes;

      if (!GoogleSignin || !googleStatusCodes) {
        throw new Error(
          "El binario actual no incluye Google Sign-In nativo. Abre la app desde el dev build de VIDKAR o recompila con expo run:android.",
        );
      }

      await GoogleSignin.hasPlayServices({
        showPlayServicesUpdateDialog: true,
      });

      let googleUser = null;
      if (GoogleSignin.hasPreviousSignIn()) {
        try {
          const silentResponse = await GoogleSignin.signInSilently();

          if (isGoogleSuccessResponse(silentResponse)) {
            googleUser = silentResponse.data;
          }
        } catch (silentError) {
          console.warn(
            "[Loguin] signInSilently falló; se intentará signIn interactivo.",
            {
              code: silentError?.code,
              message: silentError?.message,
              platform: Platform.OS,
              isPad: Platform.isPad,
            },
          );

          await GoogleSignin.signOut().catch(() => null);
        }
      }

      if (!googleUser) {
        const signInResponse = await GoogleSignin.signIn({
          loginHint: username?.includes("@") ? username.trim() : undefined,
        });

        if (isGoogleCancelledResponse(signInResponse)) {
          return;
        }

        if (!isGoogleSuccessResponse(signInResponse)) {
          throw new Error("No se pudo completar el flujo de Google Sign-In.");
        }

        if (!signInResponse.data) {
          return;
        }

        googleUser = signInResponse.data;
      }

      if (!googleUser) {
        throw new Error(
          "Algo salio mal al obtener la informacion del usuario.",
        );
      }

      const tokens = await GoogleSignin.getTokens();

      await Meteor._startLoggingIn?.();

      await new Promise((resolve, reject) => {
        Meteor.call(
          "login",
          {
            googleSignIn: true,
            accessToken: tokens?.accessToken,
            refreshToken: undefined,
            idToken: tokens?.idToken || googleUser?.idToken || undefined,
            serverAuthCode: googleUser?.serverAuthCode || undefined,
            email: googleUser?.user?.email,
            imageUrl: googleUser?.user?.photo,
            userId: googleUser?.user?.id,
          },
          (error, response) => {
            if (error) {
              GoogleSignin.revokeAccess().catch(() => null);
              GoogleSignin.signOut().catch(() => null);
              Meteor._endLoggingIn?.();
              Meteor._handleLoginCallback?.(error, response);
              reject(error);
              return;
            }

            Meteor._endLoggingIn?.();
            Meteor._handleLoginCallback?.(error, response);
            resolve(response);
          },
        );
      });

      await registerPushTokenForActiveSession().catch((error) => {
        console.warn(
          "[Loguin] Error registrando token push tras login Google:",
          error,
        );
      });
    } catch (error) {
      const signInCancelledCode = googleStatusCodes?.SIGN_IN_CANCELLED;
      const signInProgressCode = googleStatusCodes?.IN_PROGRESS;

      if (
        (signInCancelledCode && error?.code === signInCancelledCode) ||
        (signInProgressCode && error?.code === signInProgressCode)
      ) {
        return;
      }

      Alert.alert(
        "Google",
        error?.reason ||
          error?.message ||
          (error?.code
            ? `Error iniciando sesión con Google (${error.code}).`
            : "Error iniciando sesión con Google."),
      );
    } finally {
      setLoadingGoogle(false);
    }
  };

  const onAppleLogin = async () => {
    if (loadingApple || loadingGoogle || submitting || connectingToServer || userId) {
      return;
    }

    try {
      setLoadingApple(true);

      if (Platform.OS !== "ios") {
        throw new Error(
          "Apple Login solo está disponible en dispositivos iOS.",
        );
      }

      if (!appleAuthAvailable) {
        throw new Error(
          "El binario actual no tiene disponible Sign in with Apple. Recompila la app iOS con la capability habilitada.",
        );
      }

      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });

      const credentialState = await AppleAuthentication.getCredentialStateAsync(
        credential.user,
      );

      if (!credential.authorizationCode || !credential.identityToken) {
        throw new Error(
          "Apple no devolvió los tokens requeridos para iniciar sesión.",
        );
      }

      if (
        credentialState !==
        AppleAuthentication.AppleAuthenticationCredentialState.AUTHORIZED
      ) {
        throw new Error(
          `Credenciales de Apple no autorizadas (estado: ${credentialState}).`,
        );
      }

      const fullName = buildAppleFullName(credential.fullName);
      const appleAuthData = {
        authorizationCode: credential.authorizationCode || undefined,
        email: credential.email || undefined,
        fullName,
        identityToken: credential.identityToken || undefined,
        realUserStatus: credential.realUserStatus,
        user: credential.user,
      };

      const standardLoginPayload = {
        appleSignIn: true,
        accessToken: credential.authorizationCode || undefined,
        authorizationCode: credential.authorizationCode || undefined,
        email: credential.email || undefined,
        fullName,
        idToken: credential.identityToken || undefined,
        identityToken: credential.identityToken || undefined,
        realUserStatus: credential.realUserStatus,
        user: credential.user,
        userId: credential.user,
      };

      await Meteor._startLoggingIn?.();

      let standardLoginError = null;
      let standardLoginResponse = null;

      try {
        standardLoginResponse = await new Promise((resolve, reject) => {
          Meteor.call("login", standardLoginPayload, (error, response) => {
            if (error) {
              reject(error);
              return;
            }

            resolve(response);
          });
        });

        Meteor._endLoggingIn?.();
        Meteor._handleLoginCallback?.(null, standardLoginResponse);
      } catch (error) {
        standardLoginError = error;
        Meteor._endLoggingIn?.();
      }

      if (standardLoginError) {
        console.warn(
          "[Loguin] Falló login estándar con Apple; se intentará auth.appleSignIn.",
          {
            code: standardLoginError?.error,
            message: standardLoginError?.reason || standardLoginError?.message,
          },
        );

        await Meteor._startLoggingIn?.();

        const fallbackResponse = await new Promise((resolve, reject) => {
          Meteor.call("auth.appleSignIn", appleAuthData, (error, response) => {
            if (error) {
              reject(error);
              return;
            }

            resolve(response);
          });
        }).finally(() => {
          Meteor._endLoggingIn?.();
        });

        if (fallbackResponse?.token) {
          Meteor._handleLoginCallback?.(null, {
            id: fallbackResponse.id || fallbackResponse.userId,
            token: fallbackResponse.token,
            tokenExpires: fallbackResponse.tokenExpires,
          });
        }

        if (fallbackResponse?.token && !Meteor.userId()) {
          await new Promise((resolve, reject) => {
            Meteor.loginWithToken(fallbackResponse.token, (error) => {
              if (error) {
                reject(error);
                return;
              }

              resolve();
            });
          });
        }
      }

      await registerPushTokenForActiveSession().catch((error) => {
        console.warn(
          "[Loguin] Error registrando token push tras login Apple:",
          error,
        );
      });
    } catch (error) {
      if (error?.code === "ERR_REQUEST_CANCELED") {
        return;
      }

      Alert.alert(
        "Apple",
        error?.reason || error?.message || "Error iniciando sesión con Apple.",
      );
    } finally {
      setLoadingApple(false);
    }
  };

  return (
    <View ref={screenRef} collapsable={false} onLayout={measureSpaceTargets} style={[styles.screen, { backgroundColor: effectiveIsLaunching ? "transparent" : "#02050d" }]}>
      <LoginSpaceJourney
        playIntro={introPlaying}
        active={isFocused}
        reducedMotion={shouldReduceMotion}
        isLaunching={effectiveIsLaunching}
        bridgeRef={spaceBridgeRef}
        earthVisible={!keyboardVisible}
        onReveal={handleIntroReveal}
      />
      {introRevealed && !effectiveIsLaunching ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: 0.35 }]}>
          <LoginAtmosphere enabled={isFocused && !effectiveIsLaunching} reducedMotion={shouldReduceMotion} />
        </View>
      ) : null}

      <SafeAreaView
        style={styles.safeArea}
        edges={["top", "bottom"]}
        pointerEvents={introRevealed ? "auto" : "none"}
        accessibilityElementsHidden={!introRevealed}
        importantForAccessibility={introRevealed ? "auto" : "no-hide-descendants"}
      >
        <KeyboardAvoidingView
          style={styles.safeArea}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          keyboardVerticalOffset={Platform.OS === "ios" ? 16 : 0}
        >
          <ScrollView
            ref={scrollRef}
            style={styles.safeArea}
            contentContainerStyle={styles.loginScrollContent}
            keyboardShouldPersistTaps="handled"
            onLayout={() => {
              if (keyboardVisible) revealCredentials();
              measureSpaceTargets();
            }}
            onContentSizeChange={measureSpaceTargets}
            onScroll={(event) => {
              scrollOffsetRef.current = event.nativeEvent.contentOffset.y;
              spaceBridgeRef.current?.setScroll(event.nativeEvent.contentOffset.y);
            }}
            onScrollEndDrag={measureSpaceTargets}
            onMomentumScrollEnd={measureSpaceTargets}
            scrollEventThrottle={16}
            scrollEnabled={!effectiveIsLaunching}
          >
          <View ref={contentOriginRef} collapsable={false} pointerEvents="none" style={styles.contentOrigin} />
          <View style={styles.loginShell}>
            <View style={styles.formPanel}>
              <LoginRocketFlight
                isLaunching={effectiveIsLaunching}
                onLaunchComplete={handleLaunchComplete}
                reducedMotion={shouldReduceMotion}
                showRocket={!keyboardVisible}
                active={isFocused && !keyboardVisible}
                revealed={introRevealed}
                shakeKey={shakeKey}
                spacePlanet
                planetAnchorRef={planetAnchorRef}
                onPlanetLayout={measureSpaceTargets}
              >
                <LoginBlurCard
                  active={isFocused && !effectiveIsLaunching}
                  palette={palette}
                  reducedMotion={shouldReduceMotion}
                  glass
                  revealed={introRevealed}
                  launching={effectiveIsLaunching}
                  cardRef={cardRef}
                  onCardLayout={measureSpaceTargets}
                >
                  <View style={styles.blurCardContent}>
                    <View style={styles.formHeader}>
                        <View style={styles.loginBrandMark}>
                          <FontAwesome5 color={palette.brandEyebrow} name="bolt" size={19} />
                          <Text style={[styles.loginBrandName, { color: palette.brandTitle }]}>VIDKAR</Text>
                        </View>
                      <Text style={[styles.formEyebrow, { color: palette.formEyebrow }]}>Inicio de sesión</Text>
                      <Text style={[styles.title, { color: palette.formTitle }]}>Bienvenido de nuevo</Text>
                      <Text style={[styles.formDescription, { color: palette.formDescription }]}>Recargas, remesas y tus servicios en un solo lugar.</Text>
                    </View>

                  {showServerInput ? (
                      <View
                      style={[
                        styles.serverCard,
                        {
                          backgroundColor: palette.serverCardSurface,
                          borderColor: palette.serverCardBorder,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.serverLabel,
                          { color: palette.serverLabel },
                        ]}
                      >
                        Servidor personalizado
                      </Text>
                      <View style={styles.serverRow}>
                        <View ref={serverFieldRef} collapsable={false} style={styles.serverInput}>
                        <TextInput
                          mode="flat"
                          value={ipserver}
                          onChangeText={setIpserver}
                          onFocus={() => {
                            focusedFieldRef.current = serverFieldRef.current;
                            if (keyboardVisible) revealCredentials();
                          }}
                          label="Host, IP o URL del servidor"
                          returnKeyType="done"
                          dense
                          style={[
                            styles.input,
                            { backgroundColor: palette.inputBackground },
                          ]}
                          textColor={palette.inputText}
                          cursorColor={palette.inputTint}
                          selectionColor={palette.inputTint}
                          theme={inputTheme}
                        />
                        </View>
                        <Button
                          mode="contained"
                          onPress={reconnectToServer}
                          disabled={connectingToServer}
                          loading={connectingToServer}
                          style={styles.reconnectButton}
                          contentStyle={styles.reconnectButtonContent}
                          buttonColor={theme.colors.primary}
                          textColor="#ffffff"
                          compact
                        >
                          <FontAwesome5 name="sync-alt" size={14} />
                        </Button>
                      </View>
                    </View>
                  ) : null}

                  <View ref={credentialsRef} collapsable={false}>
                  <View style={styles.fieldsBlock}>
                    <View ref={usernameFieldRef} collapsable={false}>
                    <LoginFieldShell
                      borderColor={palette.inputBorder}
                      focused={focusedField === "username"}
                      valid={username.trim().length >= 3}
                      error={Boolean(loginError)}
                      reducedMotion={shouldReduceMotion}
                    >
                    <TextInput
                      mode="flat"
                      value={username}
                      onChangeText={handleUsernameChange}
                      onFocus={() => {
                        focusedFieldRef.current = usernameFieldRef.current;
                        setFocusedField("username");
                        if (keyboardVisible) revealCredentials();
                      }}
                      onBlur={() => setFocusedField((field) => (field === "username" ? null : field))}
                      onSubmitEditing={handleUsernameSubmit}
                      blurOnSubmit={false}
                      label="Usuario"
                      dense
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="username"
                      returnKeyType="next"
                      style={[
                        styles.input,
                        {
                          backgroundColor: palette.inputBackground,
                          borderRadius: LOGIN_FIELD_RADIUS,
                          borderWidth: 0,
                        },
                      ]}
                      textColor={palette.inputText}
                      cursorColor={palette.inputTint}
                      selectionColor={palette.inputTint}
                      underlineColor="transparent"
                      activeUnderlineColor="transparent"
                      theme={inputTheme}
                    />
                    </LoginFieldShell>
                    </View>
                    <View ref={passwordFieldRef} collapsable={false}>
                    <LoginFieldShell
                      borderColor={palette.inputBorder}
                      focused={focusedField === "password"}
                      valid={password.length >= 4}
                      error={Boolean(loginError)}
                      reducedMotion={shouldReduceMotion}
                    >
                    <TextInput
                      ref={passwordInputRef}
                      mode="flat"
                      value={password}
                      onChangeText={(text) => {
                        setPassword(text);
                        if (loginError) setLoginError("");
                      }}
                      onFocus={() => {
                        focusedFieldRef.current = passwordFieldRef.current;
                        setFocusedField("password");
                        if (keyboardVisible) revealCredentials();
                      }}
                      onBlur={() => setFocusedField((field) => (field === "password" ? null : field))}
                      onSubmitEditing={handlePasswordSubmit}
                      label="Contraseña"
                      dense
                      returnKeyType="done"
                      secureTextEntry={!passwordVisible}
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="current-password"
                      right={<TextInput.Icon icon={passwordVisible ? "eye-off" : "eye"} accessibilityLabel={passwordVisible ? "Ocultar contraseña" : "Mostrar contraseña"} onPress={() => setPasswordVisible((value) => !value)} color={palette.inputLabel} />}
                      style={[
                        styles.input,
                        {
                          backgroundColor: palette.inputBackground,
                          borderRadius: LOGIN_FIELD_RADIUS,
                          borderWidth: 0,
                        },
                      ]}
                      textColor={palette.inputText}
                      cursorColor={palette.inputTint}
                      selectionColor={palette.inputTint}
                      underlineColor="transparent"
                      activeUnderlineColor="transparent"
                      theme={inputTheme}
                    />
                    </LoginFieldShell>
                    </View>
                  </View>

                    {loginError ? (
                      <Text
                        accessibilityRole="alert"
                        accessibilityLiveRegion="assertive"
                        style={{ color: "#FCA5A5", fontSize: 13, fontWeight: "600", marginBottom: 10, marginTop: -4, textAlign: "center" }}
                      >
                        {loginError}
                      </Text>
                    ) : null}

                    <Button
                      mode="contained"
                      onPress={handleLogin}
                      loading={submitting}
                      disabled={submitting || loadingGoogle || loadingApple || connectingToServer || Boolean(userId)}
                      style={styles.primaryButton}
                      contentStyle={styles.primaryButtonContent}
                      labelStyle={styles.primaryButtonLabel}
                      buttonColor={userId ? "#0EA5E9" : "#2563EB"}
                      textColor="#FFFFFF"
                      icon={userId ? "check-circle" : undefined}
                    >
                      Iniciar sesión
                    </Button>
                  </View>

                  {keyboardVisible ? (
                    <Button compact icon="keyboard-off" onPress={Keyboard.dismiss} style={styles.keyboardDismissAction}>
                      Ocultar teclado
                    </Button>
                  ) : null}

                  {(permitirLoginWithGoogle?.valor === "true" ||
                  (permitirLoginWithApple?.valor === "true" &&
                    Platform.OS === "ios" &&
                    appleAuthAvailable)) ? (
                    <View style={styles.socialSection}>
                        <View style={styles.dividerRow}>
                          <View style={[styles.dividerLine, { backgroundColor: palette.divider }]} />
                          <Text style={[styles.altText, { color: palette.altText }]}>o continúa con</Text>
                          <View style={[styles.dividerLine, { backgroundColor: palette.divider }]} />
                        </View>

                      <View style={styles.socialButtons}>
                        {permitirLoginWithGoogle?.valor === "true" ? (
                          <Button
                            mode="outlined"
                            icon="google"
                            onPress={onGoogleLogin}
                            disabled={loadingGoogle || loadingApple || submitting || connectingToServer || Boolean(userId)}
                            loading={loadingGoogle}
                            style={[
                              styles.secondaryButton,
                              { borderColor: palette.secondaryButtonBorder },
                            ]}
                            contentStyle={styles.secondaryButtonContent}
                            labelStyle={styles.secondaryButtonLabel}
                            textColor={palette.secondaryButtonText}
                            accessibilityLabel="Entrar con Google"
                          >
                            Google
                          </Button>
                        ) : null}

                        {permitirLoginWithApple?.valor === "true" &&
                        Platform.OS === "ios" &&
                        appleAuthAvailable ? (
                          <Button
                            mode="outlined"
                            icon="apple"
                            onPress={onAppleLogin}
                            disabled={loadingApple || loadingGoogle || submitting || connectingToServer || Boolean(userId)}
                            loading={loadingApple}
                            style={[
                              styles.secondaryButton,
                              { borderColor: palette.secondaryButtonBorder },
                            ]}
                            contentStyle={styles.secondaryButtonContent}
                            labelStyle={styles.secondaryButtonLabel}
                            textColor={palette.secondaryButtonText}
                            accessibilityLabel="Entrar con Apple"
                          >
                            Apple
                          </Button>
                        ) : null}
                      </View>
                    </View>
                  ) : null}

                    <View style={styles.footerPanel}>
                      <Button
                        mode="text"
                        compact
                        onPress={openPrivacyPolicy}
                        textColor={palette.secondaryButtonText}
                        accessibilityLabel="Abrir política de privacidad"
                      >
                        Política de privacidad
                      </Button>

                      {connectingToServer ? (
                        <Text
                          style={[
                            styles.statusText,
                            { color: palette.statusText },
                          ]}
                        >
                          Preparando acceso...
                        </Text>
                      ) : null}
                    </View>
                </View>
                </LoginBlurCard>
              </LoginRocketFlight>
            </View>
          </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
};

export default Loguin;
