// Decide si el login abre con el viaje espacial. Solo una vez por arranque de la
// app y nunca cuando retrasaría a alguien: sesión activa o restaurándose,
// movimiento reducido o lector de pantalla.
let playedThisLaunch = false;

export function shouldPlayLoginIntro({
  reducedMotion = false,
  screenReader = false,
  userId = null,
  loggingIn = false,
  hasAuthToken = false,
} = {}) {
  return !playedThisLaunch && !reducedMotion && !screenReader && !userId && !loggingIn && !hasAuthToken;
}

export function markLoginIntroPlayed() {
  playedThisLaunch = true;
}

export function resetLoginIntroPolicy() {
  playedThisLaunch = false;
}
