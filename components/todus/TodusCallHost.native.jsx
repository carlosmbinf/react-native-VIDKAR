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
    // Se reintenta en unos segundos: un fallo puntual no debe dejar sin llamadas hasta reiniciar.
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.setState({ failed: false }), 4000);
  }

  componentWillUnmount() {
    clearTimeout(this.retry);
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

// Solo con acceso a Todus (useTodusAccess suscribe `todus.access`).
function AccessGate() {
  const hasAccess = useTodusAccess();
  return hasAccess ? <LazyCallLayer /> : null;
}

export default function TodusCallHost() {
  // Este host se monta en el layout raiz, ANTES de que la app llame a Meteor.connect():
  // sin conexion DDP, Meteor.subscribe revienta ("Cannot read property 'sub' of null")
  // y la app se cierra al abrirse. Nada se suscribe hasta estar conectado y con sesion.
  // Basta con la primera conexion (despues la conexion DDP ya existe): un corte breve no
  // debe desmontar una llamada en curso. Sin sesion (logout) se desmonta.
  const { connected, loggedIn } = Meteor.useTracker(
    () => ({ connected: Boolean(Meteor.status().connected), loggedIn: Boolean(Meteor.userId()) }),
    []
  );
  const armed = React.useRef(false);
  if (connected) armed.current = true;
  if (!armed.current || !loggedIn) return null;
  return (
    <CallErrorBoundary>
      <AccessGate />
    </CallErrorBoundary>
  );
}
