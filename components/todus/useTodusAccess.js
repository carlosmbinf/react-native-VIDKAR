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
