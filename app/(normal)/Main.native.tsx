import MeteorBase from "@meteorrn/core";
import * as Application from "expo-application";
import Constants from "expo-constants";
import { router } from "expo-router";
import React from "react";
import { Alert, Linking, Platform, StatusBar, StyleSheet } from "react-native";
import { ActivityIndicator, Surface, Text, useTheme } from "react-native-paper";

import CadeteNavigator from "../../components/cadete/CadeteNavigator";
import EmpresaNavigator from "../../components/empresa/EmpresaNavigator";
import LoginArrivalScene, {
  LOGIN_ARRIVAL_REDUCED_MS,
  LOGIN_ARRIVAL_TOTAL_MS,
} from "../../components/loguin/LoginArrivalScene.native";
import { consumeLoginArrival } from "../../components/loguin/loginArrivalHandoff";
import CosmosScreen from "../../components/cosmos/CosmosScreen.native";
import Loguin from "../../components/loguin/Loguin.native";
import MenuPrincipal from "../../components/Main/MenuPrincipal.native";
import { userHasEmpresaRole } from "../../components/navigator/sessionRoute";
import PushNotificationDialogHost from "../../components/shared/PushNotificationDialogHost.native";
import UpdateRequired from "../../components/update/UpdateRequired";
import { syncCadeteBackgroundLocation } from "../../services/location/cadeteBackgroundLocation.native";
import { consumeMCPPlaybackAuthorization } from "../../services/mcp/mcpClient";
import {
  APPROVE_EVIDENCE_ACTION,
  APPROVE_SALE_ACTION,
  OPEN_SALE_APPROVAL_ACTION,
  REJECT_EVIDENCE_ACTION,
  registerPushTokenForActiveSession,
  registerPushTokenForUser,
  resolvePushNavigationTarget,
  setupPushListeners,
} from "../../services/notifications/PushMessaging.native";
import {
  WATCH_ROOT_USER_FIELDS,
} from "../../services/watch/watchDashboard";
import { syncUserSpotlightIndex } from "../../services/spotlight/spotlight";
import {
  canConsumeUniversalLink,
  getUniversalLinkKey,
  resolveUniversalLink,
} from "../../services/navigation/universalLinks";
import useSystemReducedMotion from "../../hooks/useSystemReducedMotion";

const Meteor = MeteorBase as unknown as {
  useTracker: <T>(reactiveFn: () => T) => T;
  userId: () => string | null;
  getAuthToken?: () => string | null;
  user: () => any;
  subscribe: (...args: any[]) => { ready: () => boolean };
  status: () => { connected: boolean };
  call: (
    methodName: string,
    ...args: [...any[], (error: any, result: any) => void]
  ) => void;
};

const VERSION_CHECK_TIMEOUT_MS = 5_000;
const VERSION_CHECK_RETRIES = 2;
const VERSION_CHECK_RETRY_DELAY_MS = 500;
const METEOR_CONNECTION_TIMEOUT_MS = 10_000;
const METEOR_CONNECTION_POLL_MS = 500;

const ROOT_USER_FIELDS = WATCH_ROOT_USER_FIELDS;
const PUSH_ACTION_SESSION_RETRIES = 20;
const PUSH_ACTION_SESSION_DELAY_MS = 500;

const resolveCurrentBuildNumber = () => {
  const nativeBuildNumber = parseInt(Application.nativeBuildVersion ?? "", 10);

  if (!Number.isNaN(nativeBuildNumber) && nativeBuildNumber > 0) {
    return nativeBuildNumber;
  }

  if (Platform.OS === "android") {
    const androidVersionCode = Number(
      Constants.expoConfig?.android?.versionCode,
    );

    if (Number.isFinite(androidVersionCode) && androidVersionCode > 0) {
      return androidVersionCode;
    }
  }

  const iosBuildNumber = parseInt(
    Constants.expoConfig?.ios?.buildNumber ?? "",
    10,
  );

  if (!Number.isNaN(iosBuildNumber) && iosBuildNumber > 0) {
    return iosBuildNumber;
  }

  return 0;
};

class VersionCheckTimeoutError extends Error {
  constructor() {
    super("Timeout esperando respuesta del servidor");
    this.name = "VersionCheckTimeoutError";
  }
}

const callRequiredBuildNumber = (propertyKey: string) =>
  new Promise<string | null>((resolve, reject) => {
    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) {
        return;
      }

      settled = true;
      reject(new VersionCheckTimeoutError());
    }, VERSION_CHECK_TIMEOUT_MS);

    try {
      Meteor.call("property.getValor", "CONFIG", propertyKey, (error, result) => {
        if (settled) {
          return;
        }

        settled = true;
        clearTimeout(timeout);

        if (error) {
          reject(error);
          return;
        }

        resolve(result ?? null);
      });
    } catch (error) {
      settled = true;
      clearTimeout(timeout);
      reject(error);
    }
  });

const getRequiredBuildNumber = async (propertyKey: string) => {
  let lastError: unknown = null;

  for (let attempt = 0; attempt < VERSION_CHECK_RETRIES; attempt += 1) {
    try {
      return await callRequiredBuildNumber(propertyKey);
    } catch (error) {
      lastError = error;

      if (
        !(error instanceof VersionCheckTimeoutError) ||
        attempt === VERSION_CHECK_RETRIES - 1
      ) {
        throw error;
      }

      await new Promise((resolve) => {
        setTimeout(resolve, VERSION_CHECK_RETRY_DELAY_MS);
      });
    }
  }

  throw lastError ?? new Error("No se pudo consultar la versión mínima");
};

// Solo el menú principal (y el login que vive aquí) tiene el cielo de estrellas detrás.
export default function IndexScreen() {
  return (
    <CosmosScreen>
      <MainScreenContent />
    </CosmosScreen>
  );
}

function MainScreenContent() {
  const theme = useTheme();
  const reducedMotion = useSystemReducedMotion();
  const statusBarStyle =
    Platform.OS === "android" || theme.dark ? "light-content" : "dark-content";
  const pushCleanupRef = React.useRef<null | (() => void)>(null);
  const lastHandledPushNavigationIdRef = React.useRef<string | null>(null);
  const [pendingPushNavigationNotification, setPendingPushNavigationNotification] = React.useState<any>(null);
  const lastHandledUniversalLinkRef = React.useRef<string | null>(null);
  const [pendingUniversalLink, setPendingUniversalLink] =
    React.useState<string | null>(null);
  const [versionGate, setVersionGate] = React.useState({
    checkingVersion: false,
    updateRequired: false,
    currentBuildNumber: null as number | null,
    requiredBuildNumber: null as number | null,
  });
  // Si el despegue terminó en el login de (auth), el menú llega con su transición.
  const [loginArrivalPending, setLoginArrivalPending] = React.useState(() =>
    consumeLoginArrival(Meteor.userId()),
  );
  const [loginFlightCompletedFor, setLoginFlightCompletedFor] = React.useState<string | null>(
    () => Meteor.userId(),
  );
  // Meteor.userId() de meteorrn se calcula con Users.findOne(): al reconectar,
  // el evento `connected` vacía las colecciones locales y devuelve null aunque
  // la sesión siga viva. Sin este respaldo, cada reconexión mandaba toda la app
  // al login. El token guardado solo se borra al cerrar sesión de verdad.
  const lastKnownUserIdRef = React.useRef<string | null>(Meteor.userId());
  const { connected, ready, user, userId } = Meteor.useTracker(
    (): {
      connected: boolean;
      ready: boolean;
      user: any;
      userId: string | null;
    } => {
      const liveUserId = Meteor.userId();
      const hasSessionToken = Boolean(Meteor.getAuthToken?.());
      if (liveUserId) {
        lastKnownUserIdRef.current = liveUserId;
      } else if (!hasSessionToken) {
        lastKnownUserIdRef.current = null;
      }
      const currentUserId =
        liveUserId ?? (hasSessionToken ? lastKnownUserIdRef.current : null);
      const connected = Boolean(Meteor.status()?.connected);

      if (!currentUserId) {
        return {
          connected,
          ready: false,
          user: null,
          userId: null,
        };
      }

      const subscription = Meteor.subscribe(
        "user",
        { _id: currentUserId },
        { fields: ROOT_USER_FIELDS },
      );

      return {
        connected,
        ready: subscription.ready(),
        user: Meteor.user(),
        userId: currentUserId,
      };
    },
  );
  const startingLoginTransition = Boolean(
    userId && loginFlightCompletedFor !== userId,
  );

  React.useEffect(() => {
    if (!userId) {
      setLoginFlightCompletedFor(null);
      setLoginArrivalPending(false);
    }
  }, [userId]);

  const handleLoginLaunchComplete = React.useCallback((completedUserId: string) => {
    if (Meteor.userId() !== completedUserId) {
      return;
    }
    setLoginFlightCompletedFor(completedUserId);
    setLoginArrivalPending(true);
  }, []);

  React.useEffect(() => {
    if (
      !loginArrivalPending ||
      !userId ||
      !ready ||
      versionGate.updateRequired
    ) {
      return;
    }

    // Se mantiene hasta que la llegada del menú termina por completo.
    const timeout = setTimeout(
      () => setLoginArrivalPending(false),
      (reducedMotion ? LOGIN_ARRIVAL_REDUCED_MS : LOGIN_ARRIVAL_TOTAL_MS) + 80,
    );
    return () => clearTimeout(timeout);
  }, [
    loginArrivalPending,
    ready,
    reducedMotion,
    userId,
    versionGate.updateRequired,
  ]);

  React.useEffect(() => {
    if (userId && !ready) {
      return;
    }

    syncUserSpotlightIndex(user ? [user] : []).catch((error) => {
      console.warn("[Spotlight] No se pudo sincronizar el usuario actual:", error);
    });
  }, [ready, user, userId]);

  React.useEffect(() => {
    let cancelled = false;

    const setSafeVersionGate = (
      nextState:
        | typeof versionGate
        | ((previousState: typeof versionGate) => typeof versionGate),
    ) => {
      if (!cancelled) {
        setVersionGate(nextState);
      }
    };

    const checkAppVersion = async () => {
      try {
        if (!Meteor.userId()) {
          setSafeVersionGate({
            checkingVersion: false,
            updateRequired: false,
            currentBuildNumber: null,
            requiredBuildNumber: null,
          });
          return;
        }

        setSafeVersionGate((previousState) => ({
          ...previousState,
          checkingVersion: true,
        }));

        const startTime = Date.now();

        while (
          !Meteor.status().connected &&
          Date.now() - startTime < METEOR_CONNECTION_TIMEOUT_MS
        ) {
          await new Promise((resolve) => {
            setTimeout(resolve, METEOR_CONNECTION_POLL_MS);
          });
        }

        const currentBuildNumber = resolveCurrentBuildNumber();

        if (!Meteor.status().connected) {
          setSafeVersionGate({
            checkingVersion: false,
            updateRequired: false,
            currentBuildNumber,
            requiredBuildNumber: null,
          });
          return;
        }

        const propertyKey =
          Platform.OS === "android"
            ? "androidVersionMinCompilation"
            : "iosVersionMinCompilation";
        const requiredVersionString = await getRequiredBuildNumber(propertyKey);
        const requiredBuildNumber = parseInt(requiredVersionString || "0", 10);

        if (!requiredVersionString || requiredBuildNumber === 0) {
          setSafeVersionGate({
            checkingVersion: false,
            updateRequired: false,
            currentBuildNumber,
            requiredBuildNumber: 0,
          });
          return;
        }

        setSafeVersionGate({
          checkingVersion: false,
          updateRequired: currentBuildNumber < requiredBuildNumber,
          currentBuildNumber,
          requiredBuildNumber,
        });
      } catch (error) {
        if (error instanceof VersionCheckTimeoutError) {
          console.warn(
            "[IndexScreen] No se pudo comprobar la versión mínima tras reintentar:",
            {
              propertyKey:
                Platform.OS === "android"
                  ? "androidVersionMinCompilation"
                  : "iosVersionMinCompilation",
              meteorStatus: Meteor.status(),
            },
          );
        } else {
          console.error("[IndexScreen] Error en checkAppVersion:", error);
        }

        setSafeVersionGate((previousState) => ({
          ...previousState,
          checkingVersion: false,
          updateRequired: false,
        }));
      }
    };

    if (!userId) {
      setSafeVersionGate({
        checkingVersion: false,
        updateRequired: false,
        currentBuildNumber: null,
        requiredBuildNumber: null,
      });
    } else {
      checkAppVersion();
    }

    return () => {
      cancelled = true;
    };
  }, [userId]);

  React.useEffect(() => {
    let active = true;

    const queueUniversalLink = (url: string | null | undefined) => {
      if (!active || !url) {
        return;
      }

      const linkKey = getUniversalLinkKey(url);
      if (lastHandledUniversalLinkRef.current === linkKey) {
        return;
      }

      const target = resolveUniversalLink(url);
      // +native-intent entrega búsquedas directamente en frío/caliente, sin doble navegación.
      if (!target || /^vidkar:\/\/search(?:\?|$)|^https:\/\/(?:www\.)?vidkar\.com\/search(?:\?|$)/i.test(url)) {
        return;
      }

      lastHandledUniversalLinkRef.current = linkKey;
      setPendingUniversalLink(url);
    };

    Linking.getInitialURL()
      .then(queueUniversalLink)
      .catch((error) => {
        console.warn("[UniversalLinks] No se pudo leer la URL inicial:", error);
      });

    const subscription = Linking.addEventListener("url", ({ url }) => {
      queueUniversalLink(url);
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  React.useEffect(() => {
    const pendingLink = pendingUniversalLink;
    if (!pendingLink || !canConsumeUniversalLink(pendingLink, ready, userId)) {
      return;
    }

    let cancelled = false;
    const navigateFromLink = async () => {
      let linkToResolve = pendingLink;
      let navigationTarget = resolveUniversalLink(linkToResolve);
      if (!navigationTarget) {
        setPendingUniversalLink(null);
        return;
      }

      let parsedURL: URL | null = null;
      try {
        parsedURL = new URL(pendingLink);
      } catch {
        // The shared resolver already rejects malformed URLs.
      }

      if (parsedURL?.searchParams.get("play") === "true") {
        const entityType = parsedURL.hostname.toLowerCase();
        const entityId = parsedURL.pathname.split("/").filter(Boolean)[0] || "";
        const playbackAuthorized = await consumeMCPPlaybackAuthorization(entityType, decodeURIComponent(entityId)).catch(() => false);
        if (cancelled) return;
        if (!playbackAuthorized) {
          Alert.alert("VIDKAR", "La reproducción necesita una confirmación válida en el dispositivo. No se inició el streaming.");
          parsedURL.searchParams.delete("play");
          linkToResolve = parsedURL.toString();
          navigationTarget = resolveUniversalLink(linkToResolve);
        }
      }

      setPendingUniversalLink(null);
      if (!navigationTarget) return;
      requestAnimationFrame(() => {
        if (cancelled) return;
        router.replace({
          pathname: navigationTarget.pathname as never,
          params: navigationTarget.params,
        });
      });
    };

    navigateFromLink().catch((error) => {
      if (!cancelled) {
        console.warn("[UniversalLinks] No se pudo validar el enlace de VIDKAR:", error);
        setPendingUniversalLink(null);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [pendingUniversalLink, ready, userId]);

  React.useEffect(() => {
    if (userId && !ready) {
      return;
    }

    if (!userId && !connected) {
      return;
    }

    const shouldEnableCadeteTracking = Boolean(userId && user?.modoCadete === true);

    const syncCadeteTracking = async () => {
      try {
        await syncCadeteBackgroundLocation({
          enabled: shouldEnableCadeteTracking,
          requestPermissions: false,
          userId: shouldEnableCadeteTracking ? userId ?? undefined : undefined,
        });
      } catch (error) {
        console.warn(
          "[CadeteLocation] No se pudo sincronizar el tracking en segundo plano:",
          error,
        );
      }
    };

    syncCadeteTracking();
  }, [connected, ready, user?.modoCadete, userId]);

  React.useEffect(() => {
    let active = true;

    const waitForPushActionSession = async () => {
      for (
        let attempt = 0;
        attempt < PUSH_ACTION_SESSION_RETRIES;
        attempt += 1
      ) {
        if (Meteor.userId() && Meteor.status()?.connected) {
          return true;
        }

        await new Promise((resolve) => {
          setTimeout(resolve, PUSH_ACTION_SESSION_DELAY_MS);
        });
      }

      return Boolean(Meteor.userId() && Meteor.status()?.connected);
    };

    const handleNotificationAction = async (
      notification: any,
      actionIdentifier: string,
    ) => {
      const data = (notification?.request?.content?.data || {}) as Record<
        string,
        unknown
      >;
      const isManualReviewNotification =
        data.notificationType === "EVIDENCIA_MANUAL_REVIEW";
      const isApprovedEvidenceNotification =
        data.notificationType === "EVIDENCIA_APROBADA_VENTA_PENDIENTE";
      if (!isManualReviewNotification && !isApprovedEvidenceNotification) {
        return;
      }

      const evidenciaId =
        typeof data.evidenciaId === "string"
          ? data.evidenciaId
          : typeof data.evidenceId === "string"
            ? data.evidenceId
            : "";
      const ventaId =
        typeof data.ventaId === "string" ? data.ventaId : undefined;

      if (
        !evidenciaId &&
        actionIdentifier !== APPROVE_SALE_ACTION &&
        actionIdentifier !== OPEN_SALE_APPROVAL_ACTION
      ) {
        Alert.alert(
          "Vidkar",
          "La notificación no contiene una evidencia válida.",
        );
        return;
      }

      const sessionReady = await waitForPushActionSession();
      if (!sessionReady) {
        Alert.alert(
          "Vidkar",
          "No se pudo conectar la sesión. Abra la aplicación e inténtelo nuevamente.",
        );
        return;
      }

      const methodName =
        actionIdentifier === APPROVE_SALE_ACTION && isApprovedEvidenceNotification
          ? "ventas.aprobarVenta"
          : actionIdentifier === APPROVE_EVIDENCE_ACTION && isManualReviewNotification
            ? "archivos.aprobarEvidencia"
            : actionIdentifier === REJECT_EVIDENCE_ACTION && isManualReviewNotification
            ? "archivos.denegarEvidencia"
            : null;
      if (actionIdentifier === OPEN_SALE_APPROVAL_ACTION) {
        setPendingPushNavigationNotification(notification);
        return;
      }
      if (!methodName) {
        return;
      }

      if (methodName === "ventas.aprobarVenta" && !ventaId) {
        if (actionIdentifier !== APPROVE_SALE_ACTION) {
          Alert.alert("Vidkar", "La notificación no contiene una venta válida.");
        }
        return;
      }

      try {
        const result = await new Promise<any>((resolve, reject) => {
          Meteor.call(
            methodName,
            methodName === "ventas.aprobarVenta" ? ventaId : evidenciaId,
            methodName === "ventas.aprobarVenta"
              ? { source: "PUSH_ACTION_SALE" }
              : ventaId
                ? { ventaId, source: "PUSH_ACTION" }
                : { source: "PUSH_ACTION" },
            (error: any, response: any) =>
              error ? reject(error) : resolve(response),
          );
        });
        if (actionIdentifier === APPROVE_SALE_ACTION) {
          console.info("[PushMessaging] Venta aprobada desde notificación", {
            ventaId,
          });
          return;
        }
        Alert.alert(
          "Vidkar",
          result?.message ||
            (actionIdentifier === APPROVE_EVIDENCE_ACTION
              ? "Evidencia aprobada. La venta queda pendiente de aprobación."
              : actionIdentifier === APPROVE_SALE_ACTION
                ? "Venta aprobada y procesada."
                : "Evidencia rechazada."),
        );
      } catch (error: any) {
        if (actionIdentifier === APPROVE_SALE_ACTION) {
          console.warn("[PushMessaging] No se pudo aprobar la venta desde notificación", {
            error: error?.reason || error?.message || "push-sale-approval-error",
            ventaId,
          });
          return;
        }
        Alert.alert(
          "Vidkar",
          error?.reason || error?.message || "No se pudo procesar la acción.",
        );
      }
    };

    const queuePushNavigation = async (notification: any) => {
      const notificationId = notification?.request?.identifier || null;

      if (notificationId && lastHandledPushNavigationIdRef.current === notificationId) {
        return;
      }

      if (notificationId) {
        lastHandledPushNavigationIdRef.current = notificationId;
      }

      setPendingPushNavigationNotification(notification);
    };

    setupPushListeners({
      onNotificationAction: handleNotificationAction,
      onInitialNotification: queuePushNavigation,
      onNotificationOpenedApp: queuePushNavigation,
      onToken: async (token) => {
        const currentUserId = Meteor.userId();
        if (currentUserId) {
          await registerPushTokenForUser(currentUserId, token).catch(
            () => null,
          );
        }
      },
    })
      .then((cleanup) => {
        if (!active) {
          cleanup?.();
          return;
        }

        pushCleanupRef.current = cleanup;
      })
      .catch((error) => {
        console.warn("[PushMessaging] Error configurando listeners:", error);
      });

    return () => {
      active = false;
      pushCleanupRef.current?.();
      pushCleanupRef.current = null;
    };
  }, []);

  React.useEffect(() => {
    if (!pendingPushNavigationNotification || !userId || !ready) {
      return;
    }

    const navigationTarget = resolvePushNavigationTarget(
      pendingPushNavigationNotification,
    );

    setPendingPushNavigationNotification(null);

    if (!navigationTarget?.pathname) {
      return;
    }

    requestAnimationFrame(() => {
      router.push({
        pathname: navigationTarget.pathname as never,
        params: navigationTarget.params,
      });
    });
  }, [pendingPushNavigationNotification, ready, user?.modoEmpresa, userId]);

  React.useEffect(() => {
    if (!userId) {
      return;
    }

    registerPushTokenForActiveSession().catch((error) => {
      console.warn(
        "[PushMessaging] Error registrando token del usuario:",
        error,
      );
    });
  }, [userId]);

  if (!userId || startingLoginTransition) {
    return (
      <>
        <PushNotificationDialogHost />
        <StatusBar
          barStyle={statusBarStyle}
        />
        <Loguin
          deferSessionRedirect
          onLaunchComplete={handleLoginLaunchComplete}
          reducedMotion={reducedMotion}
        />
      </>
    );
  }

  if (userId && !ready && loginArrivalPending) {
    // Recién llegados del despegue: se espera sobre las estrellas, sin pantalla de carga.
    return (
      <>
        <PushNotificationDialogHost />
        <StatusBar barStyle={statusBarStyle} />
      </>
    );
  }

  if (userId && !ready) {
    return (
      <>
        <PushNotificationDialogHost />
        <Surface
          style={[
            styles.loadingContainer,
            { backgroundColor: theme.colors.background },
          ]}
        >
          <StatusBar
            barStyle={statusBarStyle}
          />
          <ActivityIndicator
            animating
            size="large"
            color={theme.colors.primary}
          />
          <Text style={styles.loadingText}>Cargando...</Text>
        </Surface>
      </>
    );
  }

  if (versionGate.updateRequired) {
    return (
      <>
        <PushNotificationDialogHost />
        <StatusBar
          barStyle={statusBarStyle}
        />
        <UpdateRequired
          currentVersion={versionGate.currentBuildNumber ?? 0}
          requiredVersion={versionGate.requiredBuildNumber ?? 0}
        />
      </>
    );
  }

  if (ready && user?.modoCadete) {
    return (
      <>
        <PushNotificationDialogHost />
        <StatusBar
          barStyle={statusBarStyle}
        />
        <LoginArrivalScene
          enabled={loginArrivalPending}
          reducedMotion={reducedMotion}
        >
          <CadeteNavigator />
        </LoginArrivalScene>
      </>
    );
  }

  if (
    ready &&
    userHasEmpresaRole(user) &&
    user?.modoEmpresa
  ) {
    return (
      <>
        <PushNotificationDialogHost />
        <StatusBar
          barStyle={statusBarStyle}
        />
        <LoginArrivalScene
          enabled={loginArrivalPending}
          reducedMotion={reducedMotion}
        >
          <EmpresaNavigator />
        </LoginArrivalScene>
      </>
    );
  }

  if (Meteor.userId()) {
    return (
      <>
        <PushNotificationDialogHost />
        <StatusBar
          barStyle={statusBarStyle}
        />
        <LoginArrivalScene
          enabled={loginArrivalPending}
          reducedMotion={reducedMotion}
        >
          <MenuPrincipal />
        </LoginArrivalScene>
      </>
    );
  }

  return (
    <>
      <PushNotificationDialogHost />
      <StatusBar
        barStyle={statusBarStyle}
      />
      <Loguin deferSessionRedirect />
    </>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  loadingText: {
    marginTop: 12,
  },
});
