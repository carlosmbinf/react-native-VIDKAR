// Cuando el despegue termina en el login de la ruta (auth), la navegación monta el menú
// de cero: esta marca le dice que viene de un inicio de sesión para que haga su llegada
// en lugar de aparecer de golpe. Caduca pronto para no afectar a montajes posteriores.
const HANDOFF_TTL_MS = 5000;
let pending = null;

export function markLoginArrival(userId, now = Date.now()) {
  pending = userId ? { userId, at: now } : null;
}

export function consumeLoginArrival(userId, now = Date.now()) {
  const handoff = pending;
  pending = null;
  return Boolean(handoff && userId && handoff.userId === userId && now - handoff.at <= HANDOFF_TTL_MS);
}
