import { Easing, makeMutable, ReduceMotion, withDelay, withTiming } from "react-native-reanimated";

// Llegada de las estrellas del fondo global tras el despegue del login: la cámara se aleja
// de la Tierra y las estrellas del menú pasan de estar "cerca" (más grandes y separadas,
// alrededor del planeta) a su sitio. 1 = en reposo.
export const cosmosArrival = makeMutable(1);
// Punto desde el que se aleja la cámara, en fracciones de la pantalla (la Tierra del login).
export const cosmosArrivalFocus = makeMutable({ x: 0.5, y: 0.42 });

export const COSMOS_ARRIVAL_DELAY_MS = 220;
export const COSMOS_ARRIVAL_DURATION_MS = 1400;

export function playCosmosArrival({ reducedMotion = false, delay = COSMOS_ARRIVAL_DELAY_MS, focus } = {}) {
  if (focus) cosmosArrivalFocus.set(focus);
  if (reducedMotion) {
    cosmosArrival.set(1);
    return;
  }
  cosmosArrival.set(0);
  cosmosArrival.set(
    withDelay(
      delay,
      withTiming(1, {
        duration: COSMOS_ARRIVAL_DURATION_MS,
        easing: Easing.bezier(0.16, 1, 0.3, 1),
        reduceMotion: ReduceMotion.Never,
      }),
    ),
  );
}
