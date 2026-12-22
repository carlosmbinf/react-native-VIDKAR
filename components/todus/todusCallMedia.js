// Efectos de la llamada fuera de WebRTC: tono entrante + vibracion, tono de espera al
// llamar, pantalla encendida mientras dura y salida de audio (auricular o altavoz).
// Reacciona a los cambios de fase del motor (callStore); no decide nada de la llamada.
import { createAudioPlayer, setAudioModeAsync } from "expo-audio";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { AppState, Platform, Vibration } from "react-native";

import { addNativePipListener, getNativePipStatus, setNativePipPlayerActive, startNativeCallService, stopNativeCallService } from "../../services/pip/nativePip";
import { callStore, pauseLocalVideo } from "./todusCallEngine";
import { loadRingtone, ringtoneSource } from "./todusRingtone";

const RINGBACK = require("../../assets/sounds/todus_ringback.wav");
const KEEP_AWAKE_TAG = "todus-call";
const LIVE = new Set(["incoming", "outgoing", "connecting", "active"]);

let player = null;
let tone = null;
let last = { phase: "idle", speakerOn: null, video: false };
let awake = false;
let pipOn = false;
let serviceKey = null; // texto y tipo ya enviados al servicio en primer plano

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
      playTone(ringtoneSource(), "ring");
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

  // Android: con una videollamada a pantalla completa, salir de la app abre Picture in
  // Picture (VidkarPip). Minimizada o de voz no: sigue el audio sin ventana flotante.
  const wantPip = Boolean(s.video && !s.minimized && (s.phase === "connecting" || s.phase === "active"));
  if (wantPip !== pipOn) {
    pipOn = wantPip;
    // Videollamada = ventana vertical 9:16 (no el 16:9 de un reproductor).
    setNativePipPlayerActive(wantPip, { width: 9, height: 16 }).catch(() => {});
  }

  // Android: servicio en primer plano mientras dura la llamada (mic y camara fuera de la app).
  // Se arranca con el stream local ya creado: antes no hay permisos y Android cerraria la app.
  const wantService = Platform.OS === "android" && Boolean(s.localStream) && (s.phase === "connecting" || s.phase === "active" || s.phase === "outgoing");
  if (wantService) {
    const text = s.phase === "active" ? "Llamada en curso · toca para volver" : s.phase === "outgoing" ? "Llamando…" : "Conectando…";
    const key = `${text}|${s.video}`;
    if (key !== serviceKey) {
      serviceKey = key;
      startNativeCallService("Llamada de Todus", text, s.video).catch(() => {});
    }
  } else if (serviceKey) {
    serviceKey = null;
    stopNativeCallService().catch(() => {});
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

  last = { phase: s.phase, speakerOn: s.speakerOn, video: s.video };
}

/** Activa los efectos; devuelve la funcion para desactivarlos. */
export function startCallMedia() {
  loadRingtone();
  const unsubscribe = callStore.subscribe(() => apply(callStore.getSnapshot()));
  // Si ya habia una llamada (app abierta desde el aviso), sus efectos se aplican ahora.
  apply(callStore.getSnapshot());

  // La camara no se puede capturar con la app en segundo plano: se pausa y se reanuda al volver.
  // En Android la ventana PiP sigue visible, asi que alli la camara sigue activa.
  let bgTimer = null;
  const appSub = AppState.addEventListener("change", (next) => {
    clearTimeout(bgTimer);
    if (next === "active") return pauseLocalVideo(false);
    if (next !== "background") return undefined;
    bgTimer = setTimeout(async () => {
      if (Platform.OS === "android" && (await getNativePipStatus()).inPictureInPicture) return;
      pauseLocalVideo(true);
    }, 400);
    return undefined;
  });

  // Android: cerrar la ventana PiP no cambia el AppState (ya estaba en segundo plano); sin esto
  // la camara seguiria transmitiendo sin que el usuario vea nada. Al volver, "active" la reanuda.
  const removePipListener = addNativePipListener((inPip) => {
    if (!inPip && AppState.currentState !== "active") pauseLocalVideo(true);
  });

  return () => {
    unsubscribe();
    removePipListener();
    appSub.remove();
    clearTimeout(bgTimer);
    pauseLocalVideo(false);
    if (serviceKey) {
      serviceKey = null;
      stopNativeCallService().catch(() => {});
    }
    stopTone();
    Vibration.cancel();
    if (pipOn) {
      pipOn = false;
      setNativePipPlayerActive(false).catch(() => {});
    }
    if (awake) {
      awake = false;
      releaseAwake();
    }
  };
}
