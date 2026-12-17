// Escucha las señales de llamada (publicacion `todus.calls`) y las pasa al motor.
import MeteorBase from "@meteorrn/core";
import React, { useSyncExternalStore } from "react";

import { callStore, onSignal } from "./todusCallEngine";
import { TodusCallSignals } from "./todusCollections";

const Meteor = /** @type {typeof MeteorBase & { useTracker: typeof import('@meteorrn/core').useTracker }} */ (
  MeteorBase
);

function useLiveSignals() {
  const seen = React.useRef(new Set());
  const signals = Meteor.useTracker(() => {
    Meteor.subscribe("todus.calls");
    return TodusCallSignals.find({}, { sort: { at: 1 } }).fetch();
  }, []);
  React.useEffect(() => {
    for (const s of signals) {
      if (seen.current.has(s._id)) continue;
      seen.current.add(s._id);
      onSignal(s);
    }
  }, [signals]);
}

/** Monta la escucha de llamadas (una vez, en la pantalla de Todus). */
export const useTodusCallSignals = useLiveSignals;

export const useCallState = () => useSyncExternalStore(callStore.subscribe, callStore.getSnapshot);
