// Capa global de llamadas de Todus: montada en el layout raiz para que una llamada
// entrante suene y se pueda contestar desde cualquier pantalla de VIDKAR (no solo desde
// Todus), y para recibir el CALL que reenvia el servidor al abrir la app desde el push.
import MeteorBase from "@meteorrn/core";
import React from "react";

import TodusCallScreen from "./TodusCallScreen";
import { startCallMedia } from "./todusCallMedia";
import { TodusContacts } from "./todusCollections";
import useTodusAccess from "./useTodusAccess";
import { useCallState, useTodusCallSignals } from "./useTodusCalls";

const Meteor = /** @type {typeof MeteorBase & { useTracker: typeof import('@meteorrn/core').useTracker }} */ (
  MeteorBase
);

function CallLayer() {
  useTodusCallSignals();
  // Timbre, vibracion, pantalla encendida y auricular/altavoz.
  React.useEffect(() => startCallMedia(), []);
  const call = useCallState();
  // Solo durante una llamada se trae la agenda (nombre y foto del otro).
  const contacts = Meteor.useTracker(() => {
    if (!call.peerJid) return [];
    Meteor.subscribe("todus.contacts");
    return TodusContacts.find({ jid: call.peerJid }).fetch();
  }, [call.peerJid]);
  return <TodusCallScreen contacts={contacts} />;
}

export default function TodusCallHost() {
  const loggedIn = Meteor.useTracker(() => Boolean(Meteor.userId()), []);
  const hasAccess = useTodusAccess();
  if (!loggedIn || !hasAccess) return null;
  return <CallLayer />;
}
