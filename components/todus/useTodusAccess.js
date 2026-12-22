import MeteorBase from "@meteorrn/core";

const Meteor = /** @type {typeof MeteorBase & { useTracker: typeof import('@meteorrn/core').useTracker }} */ (
  MeteorBase
);

// Mismo criterio que la web: solo `tieneAccesoTodus === true` habilita Todus.
// El servidor lo vuelve a validar en cada metodo y publicacion.
export const hasTodusAccess = (user) => user?.tieneAccesoTodus === true;

const useTodusAccess = () =>
  Meteor.useTracker(() => {
    Meteor.subscribe("todus.access");
    return hasTodusAccess(Meteor.user());
  }, []);

export default useTodusAccess;

/** false mientras la cuenta aun carga o se reconecta: no es lo mismo que no tener acceso. */
export const useTodusAccessReady = () =>
  Meteor.useTracker(() => {
    const ready = Meteor.subscribe("todus.access").ready();
    return ready && Boolean(Meteor.user());
  }, []);

// Promesa sobre Meteor.call (compatible con meteorrn).
export const callTodus = (method, ...args) => {
  return new Promise((resolve, reject) => {
    MeteorBase.call(method, ...args, (error, result) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
};

export const todusErrorMessage = (error) =>
  error?.reason || error?.message || "Ocurrió un error. Inténtalo de nuevo.";
