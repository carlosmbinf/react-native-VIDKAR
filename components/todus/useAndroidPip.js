// Picture in Picture en Android: solo se ve la ventana de la actividad. Los `Modal` tienen
// ventana propia y taparian el video, asi que quien abra uno debe ocultarlo mientras tanto.
import React from "react";
import { AppState, Platform, useWindowDimensions } from "react-native";

import { addNativePipListener, getNativePipStatus } from "../../services/pip/nativePip";

// Al salir de PiP la actividad tarda un momento en recuperar las barras del sistema. React Native
// copia ese estado al abrir un `Modal`: si se abre antes, las barras se quedan ocultas.
const LEAVE_DELAY_MS = 350;

export function useAndroidPip() {
  const [inPip, setInPip] = React.useState(false);
  const { width, height } = useWindowDimensions();
  const turn = React.useRef(0); // el evento siempre gana a una consulta anterior
  const leaveTimer = React.useRef(undefined);
  const apply = React.useCallback((active) => {
    clearTimeout(leaveTimer.current);
    if (active) setInPip(true);
    else leaveTimer.current = setTimeout(() => setInPip(false), LEAVE_DELAY_MS);
  }, []);
  const refresh = React.useCallback(() => {
    if (Platform.OS !== "android") return;
    turn.current += 1;
    const mine = turn.current;
    getNativePipStatus()
      .then((s) => mine === turn.current && apply(Boolean(s.inPictureInPicture)))
      .catch(() => {});
  }, [apply]);
  React.useEffect(() => {
    if (Platform.OS !== "android") return undefined;
    const removePip = addNativePipListener((active) => {
      turn.current += 1;
      apply(active);
    });
    const appState = AppState.addEventListener("change", refresh);
    return () => {
      removePip();
      appState.remove();
      clearTimeout(leaveTimer.current);
    };
  }, [apply, refresh]);
  // Respaldo del evento: al entrar o salir de PiP cambian el tamaño y el estado de la app.
  React.useEffect(refresh, [refresh, width, height]);
  return inPip;
}
