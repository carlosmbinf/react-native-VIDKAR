// Capa global de llamadas de Todus: montada en el layout raiz para que una llamada
// entrante suene y se pueda contestar desde cualquier pantalla de VIDKAR (no solo desde
// Todus), y para recibir el CALL que reenvia el servidor al abrir la app desde el push.
//
// Aqui solo hay lo minimo: la capa real (WebRTC, audio, pantalla) se carga con require
// cuando hay sesion y acceso, y cualquier fallo suyo queda aislado por el limite de
// errores: las llamadas se desactivan pero la app sigue funcionando.
import MeteorBase from "@meteorrn/core";
import React from "react";

import useTodusAccess from "./useTodusAccess";

const Meteor = /** @type {typeof MeteorBase & { useTracker: typeof import('@meteorrn/core').useTracker }} */ (
  MeteorBase
);

class CallErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.warn("[todus] capa de llamadas desactivada:", error?.message || error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function LazyCallLayer() {
  // require dentro del render: un error al evaluar el modulo lo captura el limite de errores.
  const Layer = require("./TodusCallLayer.native").default;
  return <Layer />;
}

export default function TodusCallHost() {
  const loggedIn = Meteor.useTracker(() => Boolean(Meteor.userId()), []);
  const hasAccess = useTodusAccess();
  if (!loggedIn || !hasAccess) return null;
  return (
    <CallErrorBoundary>
      <LazyCallLayer />
    </CallErrorBoundary>
  );
}
