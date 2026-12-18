// Capa de llamadas (pesada: WebRTC, audio, pantalla de llamada). La carga TodusCallHost
// solo con sesion iniciada y acceso a Todus, para no evaluarla al arrancar la app.
import MeteorBase from "@meteorrn/core";
import React from "react";

import TodusCallScreen from "./TodusCallScreen";
import { startCallMedia } from "./todusCallMedia";
import { TodusContacts } from "./todusCollections";
import { useCallState, useTodusCallSignals } from "./useTodusCalls";

const Meteor = /** @type {typeof MeteorBase & { useTracker: typeof import('@meteorrn/core').useTracker }} */ (
  MeteorBase
);

export default function TodusCallLayer() {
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
