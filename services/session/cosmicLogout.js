import { resetLoginIntroPolicy } from "../../components/loguin/space/loginIntroPolicy";

// Cierre de sesión con regreso al cosmos: un anfitrión global (CosmicLogoutHost) cubre la
// pantalla con un salto estelar, cierra la sesión debajo y se desvanece sobre el login,
// que vuelve a reproducir el viaje espacial. Sin anfitrión (web) cierra la sesión sin más.
let host = null;

export function registerCosmicLogoutHost(handler) {
  host = handler;
  return () => {
    if (host === handler) host = null;
  };
}

export function logoutToCosmos(meteor, onLoggedOut) {
  const run = () =>
    new Promise((resolve) => {
      meteor.logout((error) => {
        // El login que se monte después de cerrar sesión debe volver a mostrar el viaje.
        resetLoginIntroPolicy();
        try {
          onLoggedOut?.(error);
        } finally {
          resolve(error);
        }
      });
    });
  resetLoginIntroPolicy();
  return host ? host(run) : run();
}
