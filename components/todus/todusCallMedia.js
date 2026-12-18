// Efectos de la llamada fuera de WebRTC: tono entrante + vibracion, tono de espera al
// llamar, pantalla encendida mientras dura y salida de audio (auricular o altavoz).
// Reacciona a los cambios de fase del motor (callStore); no decide nada de la llamada.
import { createAudioPlayer, setAudioModeAsync } from "expo-audio";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { Vibration } from "react-native";

import { callStore } from "./todusCallEngine";

const RING = require("../../assets/sounds/todus_ring.wav");
const RINGBACK = require("../../assets/sounds/todus_ringback.wav");
const KEEP_AWAKE_TAG = "todus-call";
const LIVE = new Set(["incoming", "outgoing", "connecting", "active"]);

let player = null;
let tone = null;
let last = { phase: "idle", speakerOn: null };
let awake = false;

const releaseAwake = () => {
  try {
    Promise.resolve(deactivateKeepAwake(KEEP_AWAKE_TAG)).catch(() => {});
  } catch {
    // no estaba activo
  }
};

function stopTone() {
  try {
    player?.pause();
    player?.remove();
  } catch {
    // ya liberado
  }
  player = null;
  tone = null;
}

function playTone(source, key) {
  if (tone === key) return;
  stopTone();
  try {
    player = createAudioPlayer(source);
    player.loop = true;
    player.play();
    tone = key;
  } catch {
    player = null;
  }
}

// Auricular = MODE_IN_COMMUNICATION sin altavoz (como una llamada de voz normal).
const route = (speaker) =>
  setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, shouldRouteThroughEarpiece: !speaker }).catch(() => {});

function apply(s) {
  const phaseChanged = s.phase !== last.phase;

  if (s.phase === "incoming") {
    if (phaseChanged) {
      route(true); // el timbre suena por el altavoz
      playTone(RING, "ring");
      Vibration.vibrate([0, 900, 1100], true);
    }
  } else {
    if (last.phase === "incoming") Vibration.cancel();
    if (s.phase === "outgoing") {
      if (phaseChanged) {
        route(s.speakerOn);
        playTone(RINGBACK, "ringback");
      }
    } else {
      stopTone();
    }
  }

  // Durante la llamada, la salida que eligio el usuario (video: altavoz por defecto).
  if ((s.phase === "connecting" || s.phase === "active" || s.phase === "outgoing") && (phaseChanged || s.speakerOn !== last.speakerOn)) {
    route(s.speakerOn);
  }

  const live = LIVE.has(s.phase);
  if (live && !awake) {
    awake = true;
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
  } else if (!live && awake) {
    awake = false;
    releaseAwake();
  }

  // Al terminar se devuelve el audio al modo normal del resto de la app.
  if (s.phase === "idle" && last.phase !== "idle") {
    setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, shouldRouteThroughEarpiece: false }).catch(() => {});
  }

  last = { phase: s.phase, speakerOn: s.speakerOn };
}

/** Activa los efectos; devuelve la funcion para desactivarlos. */
export function startCallMedia() {
  const unsubscribe = callStore.subscribe(() => apply(callStore.getSnapshot()));
  return () => {
    unsubscribe();
    stopTone();
    Vibration.cancel();
    if (awake) {
      awake = false;
      releaseAwake();
    }
  };
}
