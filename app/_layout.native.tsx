import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import { BlurTargetView } from "expo-blur";
import React, { useEffect, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import {
    MD3DarkTheme,
    MD3LightTheme,
    PaperProvider,
    ThemeProvider as PaperThemeProvider,
} from "react-native-paper";
import { SafeAreaProvider } from "react-native-safe-area-context";

import SpotlightNavigation from "../components/spotlight/SpotlightNavigation.native";
import SiriSearchNavigation from "../components/mcp/SiriSearchNavigation.native";
import ProxyVpnWidgetSyncHost from "../components/widgets/ProxyVpnWidgetSyncHost";
import CosmicLogoutHost from "../components/cosmos/CosmicLogoutHost.native";
import TodusCallHost from "../components/todus/TodusCallHost.native";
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
      },
    }),
    [isDarkMode],
  );

  // Cada pantalla usa el fondo del tema de Paper (claro u oscuro); las estrellas solo
  // viven en el menú principal y el login (CosmosScreen).
  const navigationTheme = useMemo(() => {
    const base = isDarkMode ? DarkTheme : DefaultTheme;
    return { ...base, colors: { ...base.colors, background: theme.colors.background } };
  }, [isDarkMode, theme]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <PaperProvider theme={theme}>
          <ThemeProvider value={navigationTheme}>
            <BlurTargetView ref={appHeaderBlurTargetRef} style={{ flex: 1 }}>
              <Stack screenOptions={{ headerShown: false }}>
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
        {/* La llamada de Todus va FUERA del PaperProvider: su Portal (cabeceras, menus, avisos)
            se pinta despues de los hijos y taparia la llamada. Aqui queda por encima de todo. */}
        <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
          <PaperThemeProvider theme={theme}>
            <TodusCallHost />
          </PaperThemeProvider>
        </View>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
