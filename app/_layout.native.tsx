import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import { BlurTargetView } from "expo-blur";
import React, { useEffect, useMemo } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import {
    MD3DarkTheme,
    MD3LightTheme,
    PaperProvider,
} from "react-native-paper";
import { SafeAreaProvider } from "react-native-safe-area-context";

import SpotlightNavigation from "../components/spotlight/SpotlightNavigation.native";
import SiriSearchNavigation from "../components/mcp/SiriSearchNavigation.native";
import ProxyVpnWidgetSyncHost from "../components/widgets/ProxyVpnWidgetSyncHost";
import CosmosBackdrop from "../components/cosmos/CosmosBackdrop.native";
import CosmicLogoutHost from "../components/cosmos/CosmicLogoutHost.native";
import { getCosmosPalette } from "../components/cosmos/cosmosModel";
import { appHeaderBlurTargetRef } from "../components/Header/appHeaderBlurTarget";
import useIosCoursesVisibility from "../hooks/useIosCoursesVisibility";
import { syncIosCourseVisibility } from "../services/courses/iosCourseVisibility.native";
import { useColorScheme } from "../hooks/use-color-scheme";

export default function RootLayout() {
  const { userId, enabled, ready } = useIosCoursesVisibility();
  useEffect(() => {
    if (process.env.EXPO_OS !== "ios") return;
    syncIosCourseVisibility(userId, ready && enabled).catch((error) => {
      console.error("[Cursos iOS] No se pudo sincronizar la visibilidad con Siri y Spotlight.", error);
    });
  }, [userId, ready, enabled]);
  const colorScheme = useColorScheme();
  const isDarkMode = colorScheme === "dark";
  const theme = useMemo(
    () => ({
      ...(isDarkMode ? MD3DarkTheme : MD3LightTheme),
      colors: {
        ...(isDarkMode ? MD3DarkTheme.colors : MD3LightTheme.colors),
        primary: "#3f51b5",
        secondary: "#00a86b",
        // Translúcido para que el fondo cósmico se vea detrás de cada pantalla.
        background: getCosmosPalette(isDarkMode).themeBackground,
      },
    }),
    [isDarkMode],
  );

  // El tema de navegación pinta un gris (#F2F2F2) o negro detrás de cada pantalla:
  // transparente, para que el fondo cósmico se vea en toda la app.
  const navigationTheme = useMemo(() => {
    const base = isDarkMode ? DarkTheme : DefaultTheme;
    return { ...base, colors: { ...base.colors, background: "transparent" } };
  }, [isDarkMode]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <PaperProvider theme={theme}>
          <CosmosBackdrop isDarkMode={isDarkMode} />
          <ThemeProvider value={navigationTheme}>
            <BlurTargetView ref={appHeaderBlurTargetRef} style={{ flex: 1 }}>
              <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: "transparent" } }}>
                {/* Al abrir la app, index redirige a (normal): sin animación de "cambio de página"
                    para que el splash pase directo al viaje del login. */}
                <Stack.Screen name="index" options={{ animation: "none" }} />
                <Stack.Screen name="(normal)" options={{ animation: "none" }} />
              </Stack>
            </BlurTargetView>
          </ThemeProvider>
          <SpotlightNavigation />
          <SiriSearchNavigation />
          <ProxyVpnWidgetSyncHost />
          <CosmicLogoutHost isDarkMode={isDarkMode} />
        </PaperProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
