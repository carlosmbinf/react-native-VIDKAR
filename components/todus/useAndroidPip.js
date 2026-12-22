// Picture in Picture en Android: solo se ve la ventana de la actividad. Los `Modal` tienen
// ventana propia y taparian el video, asi que quien abra uno debe ocultarlo mientras tanto.
import React from "react";
import { AppState, Platform, useWindowDimensions } from "react-native";

import { addNativePipListener, getNativePipStatus } from "../../services/pip/nativePip";

export function useAndroidPip() {
  const [inPip, setInPip] = React.useState(false);
  const { width, height } = useWindowDimensions();
  const refresh = React.useCallback(() => {
    if (Platform.OS !== "android") return;
    getNativePipStatus().then((s) => setInPip(Boolean(s.inPictureInPicture))).catch(() => {});
  }, []);
  React.useEffect(() => {
    if (Platform.OS !== "android") return undefined;
    const removePip = addNativePipListener(setInPip);
    const appState = AppState.addEventListener("change", refresh);
    return () => {
      removePip();
      appState.remove();
    };
  }, [refresh]);
  // El evento nativo no llega si la app se abrio desde un aviso estando cerrada: al entrar o
  // salir de PiP cambian el tamaño y el estado de la app, y entonces se consulta.
  React.useEffect(refresh, [refresh, width, height]);
  return inPip;
}
