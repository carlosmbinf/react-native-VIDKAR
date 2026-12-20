// Motor de llamadas de Todus: replica el flujo del APK oficial (CallManager +
// WebRtcSessionManagerImpl). La señalizacion viaja SOLO con los comandos de toDus
// (SignalingCommand) a traves de `todus.call.signal`; el servidor los envuelve en
// el IQ `todus:call:status`. Los TURN salen de `todus:turn:cred` (`todus.call.turn`).
//
// Flujo (igual que el APK):
//   llamante  -> CALL <calidad> <1 video|0 voz>
//   llamado   -> PICKED <calidad>             (al contestar)
//   llamante  -> OFFER <sdp>                  (tras PICKED)
//   llamado   -> ANSWER <sdp>
//   ambos     -> ICE <sdpMid>$<sdpMLineIndex>$<candidato>  (despues de OFFER/ANSWER)
//   ambos     -> CONFIG CAMERA_<bool> | MIC_<bool>
//   ambos     -> END | REJECT
// El CALL viaja como mensaje tcall y el CHECKING_REQUEST/RESPONSE lo resuelve el servidor.
import { Platform } from "react-native";

import { callTodus, todusErrorMessage } from "./useTodusAccess";

// react-native-webrtc se carga en la primera llamada, no al abrir la app: este motor se
// importa desde el layout raiz y un fallo del modulo nativo no debe impedir arrancar.
let W;
function loadW() {
  if (W !== undefined) return W;
  try {
    // Modulo nativo: no existe en Expo Go ni en builds anteriores a su instalacion.
    W = require("react-native-webrtc");
  } catch {
    W = null;
  }
  return W;
}

export const webrtcAvailable = () => Boolean(loadW()?.RTCPeerConnection);
export const RTCView = () => loadW()?.RTCView || null;
// Video remoto: en iOS usa RTCPIPView (Picture in Picture nativo al salir de la app); en
// builds sin esa version del modulo, o en Android, cae a RTCView normal.
export const RTCRemoteView = () => {
  const lib = loadW();
  if (!lib) return null;
  return Platform.OS === "ios" && lib.RTCPIPView ? lib.RTCPIPView : lib.RTCView || null;
};

const QUALITY = 2; // CallQuality por defecto del APK (send/receive = 2)
const RING_TIMEOUT_MS = 45 * 1000;
const STUN = { urls: "stun:l.google.com:19302" }; // mismo STUN que el APK

const IDLE = {
  phase: "idle", // idle | outgoing | incoming | connecting | active | ended
  peerJid: null,
  callId: "",
  video: false,
  outgoing: false,
  micOn: true,
  camOn: false,
  remoteCamOn: true,
  remoteMicOn: true,
  frontCamera: true,
  speakerOn: false, // video: altavoz; voz: auricular (como la app de toDus)
  localStream: null,
  remoteStream: null,
  startedAt: null,
  reason: "",
  minimized: false, // la llamada sigue activa pero la pantalla completa esta oculta
  bubble: false, // minimizada como burbuja compacta (sin ventana de video)
};

let state = { ...IDLE };
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());
const set = (patch) => {
  state = { ...state, ...patch };
  emit();
};

let pc = null;
let pendingRemoteIce = [];
let pendingLocalIce = [];
let canSendIce = false;
let ringTimer = null;
let endTimer = null;

export const callStore = {
  getSnapshot: () => state,
  subscribe: (l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

const send = (command) => {
  if (!state.peerJid) return Promise.resolve();
  return callTodus("todus.call.signal", state.peerJid, command, state.callId).catch(() => {});
};

const randomCallId = () => `${Math.floor(Math.random() * 10)}${Math.floor(Math.random() * 10)}${Math.floor(Math.random() * 10)}`;

async function getMedia(video) {
  if (!loadW()) return null;
  return W.mediaDevices.getUserMedia({
    audio: true,
    video: video ? { facingMode: "user", frameRate: 30, width: 640, height: 480 } : false,
  });
}

async function iceServers() {
  const cred = await callTodus("todus.call.turn");
  return [
    STUN,
    // StreamPeerConnectionFactory: proto "tcp" -> uri + "?transport=tcp".
    ...(cred?.uris || []).map((u) => ({
      urls: String(u.proto || "").toLowerCase() === "tcp" && !String(u.uri).includes("?") ? `${u.uri}?transport=tcp` : u.uri,
      username: cred.username,
      credential: cred.password,
    })),
  ];
}

const ICE_FAIL_GRACE_MS = 30 * 1000; // el APK reintenta ICE y no cuelga por un fallo puntual
let iceFailTimer = null;

function createPeer(servers, stream) {
  loadW();
  // Misma RTCConfiguration que el APK (UNIFIED_PLAN, MAXBUNDLE, rtcpMux REQUIRE, pool 10).
  pc = new W.RTCPeerConnection({
    iceServers: servers,
    bundlePolicy: "max-bundle",
    rtcpMuxPolicy: "require",
    iceCandidatePoolSize: 10,
    iceTransportPolicy: "all",
  });
  pendingRemoteIce = [];
  pendingLocalIce = [];
  canSendIce = false;
  stream?.getTracks().forEach((t) => pc.addTrack(t, stream));

  pc.addEventListener("icecandidate", (e) => {
    const c = e.candidate;
    // StreamPeerConnection: solo se señalizan candidatos TURN ("typ relay").
    if (!c || !String(c.candidate || "").includes("typ relay")) return;
    const cmd = `ICE ${c.sdpMid}$${c.sdpMLineIndex}$${c.candidate}`;
    if (canSendIce) send(cmd);
    else pendingLocalIce.push(cmd);
  });
  pc.addEventListener("track", (e) => {
    // El APK oficial hace addTrack(track) SIN stream id (addTracksWithValidationSmartNew),
    // asi que su SDP lleva "a=msid:- <track>" y aqui `e.streams` llega vacio. El audio
    // remoto suena solo, pero RTCView necesita un MediaStream: se arma uno con la pista.
    const track = e.track;
    if (!track || track.kind !== "video") return;
    const own = (e.streams || []).find((s) => s.getVideoTracks?.().some((t) => t.id === track.id));
    let stream = own;
    if (!stream) {
      try {
        stream = new W.MediaStream([track]);
      } catch {
        stream = null;
      }
    }
    if (stream) set({ remoteStream: stream });
  });
  pc.addEventListener("connectionstatechange", () => {
    const s = pc?.connectionState;
    if (s === "connected") {
      clearTimeout(iceFailTimer);
      iceFailTimer = null;
      if (state.phase !== "active") {
        clearTimeout(ringTimer);
        set({ phase: "active", startedAt: state.startedAt || Date.now() });
      }
    } else if (s === "failed" || s === "disconnected") {
      // Como el APK: se reintenta ICE (restartIce) y solo se cuelga si no vuelve.
      if (s === "failed" && typeof pc?.restartIce === "function") pc.restartIce();
      if (!iceFailTimer) {
        iceFailTimer = setTimeout(() => {
          iceFailTimer = null;
          if (pc && pc.connectionState !== "connected") hangup("Se perdió la conexión");
        }, ICE_FAIL_GRACE_MS);
      }
    }
  });
}

// enableIceSendingOnRingNew(): tras enviar OFFER/ANSWER se vacia la cola de ICE.
function flushLocalIce() {
  canSendIce = true;
  const list = pendingLocalIce;
  pendingLocalIce = [];
  list.forEach((cmd) => send(cmd));
}

async function flushRemoteIce() {
  const list = pendingRemoteIce;
  pendingRemoteIce = [];
  for (const c of list) await pc?.addIceCandidate(c).catch(() => {});
}

function cleanup() {
  clearTimeout(ringTimer);
  clearTimeout(iceFailTimer);
  iceFailTimer = null;
  try {
    state.localStream?.getTracks().forEach((t) => t.stop());
  } catch {
    // ya detenido
  }
  try {
    pc?.close();
  } catch {
    // ya cerrado
  }
  pc = null;
  pendingRemoteIce = [];
  pendingLocalIce = [];
  canSendIce = false;
}

function finish(reason) {
  cleanup();
  set({ phase: "ended", reason, localStream: null, remoteStream: null });
  clearTimeout(endTimer);
  endTimer = setTimeout(() => {
    if (state.phase === "ended") set({ ...IDLE });
  }, 1800);
}

// ---- acciones del usuario ------------------------------------------------------

export async function startCall(peerJid, video) {
  if (state.phase !== "idle" && state.phase !== "ended") return;
  clearTimeout(endTimer);
  set({ ...IDLE, phase: "outgoing", peerJid, video, outgoing: true, callId: randomCallId(), camOn: video, speakerOn: video });

  if (!webrtcAvailable()) {
    finish("Esta versión de la app no incluye llamadas. Actualízala.");
    return;
  }
  try {
    const stream = await getMedia(video);
    set({ localStream: stream });
    const servers = await iceServers();
    createPeer(servers, stream);
    await send(`CALL ${QUALITY} ${video ? "1" : "0"}`);
    ringTimer = setTimeout(() => hangup("No contestó"), RING_TIMEOUT_MS);
  } catch (e) {
    await send("END");
    finish(todusErrorMessage(e));
  }
}

export async function acceptCall() {
  if (state.phase !== "incoming") return;
  clearTimeout(ringTimer);
  set({ phase: "connecting" });
  if (!webrtcAvailable()) {
    await send("REJECT");
    finish("Esta versión de la app no incluye llamadas. Actualízala.");
    return;
  }
  try {
    const stream = await getMedia(state.video);
    set({ localStream: stream, camOn: state.video });
    createPeer(await iceServers(), stream);
    await send(`PICKED ${QUALITY}`);
    // La pantalla de voz del APK avisa que la camara esta apagada.
    if (!state.video) send("CONFIG CAMERA_false");
  } catch (e) {
    await send("REJECT");
    finish(todusErrorMessage(e));
  }
}

export async function rejectCall() {
  if (state.phase !== "incoming") return;
  await send("REJECT");
  finish("Llamada rechazada");
}

export async function hangup(reason = "Llamada finalizada") {
  if (state.phase === "idle" || state.phase === "ended") return;
  await send("END");
  finish(reason);
}

export function toggleMic() {
  const on = !state.micOn;
  state.localStream?.getAudioTracks().forEach((t) => {
    t.enabled = on;
  });
  set({ micOn: on });
  send(`CONFIG MIC_${on}`);
}

export function toggleCamera() {
  const on = !state.camOn;
  state.localStream?.getVideoTracks().forEach((t) => {
    t.enabled = on;
  });
  set({ camOn: on });
  send(`CONFIG CAMERA_${on}`);
}

let camPaused = false;
/**
 * iOS y Android cortan la camara de una app que sale de primer plano (salvo en PiP): se
 * pausa el video local y se avisa al otro lado con el mismo CONFIG que el boton de camara,
 * para que el toDus oficial muestre "camara apagada" en vez de un cuadro congelado.
 */
export function pauseLocalVideo(paused) {
  if (camPaused === paused) return;
  camPaused = paused;
  if (!state.video || !state.camOn || (state.phase !== "connecting" && state.phase !== "active")) return;
  state.localStream?.getVideoTracks().forEach((t) => {
    t.enabled = !paused;
  });
  send(`CONFIG CAMERA_${!paused}`);
}

/** Oculta/muestra la pantalla de llamada sin colgar (la llamada sigue en curso). */
export function setMinimized(minimized) {
  if (state.phase === "idle" || state.phase === "ended") return;
  if (state.minimized !== minimized) set({ minimized, bubble: false });
}

/** Vuelve a la pantalla completa desde la ventana o la burbuja (idempotente, sin condiciones). */
export function expandCall() {
  if (state.phase === "idle") return;
  if (state.minimized || state.bubble) set({ minimized: false, bubble: false });
}

/** Minimizada: burbuja compacta (true) o ventana flotante con el video del otro (false). */
export function setBubble(bubble) {
  if (state.minimized && state.bubble !== bubble) set({ bubble });
}

export function toggleSpeaker() {
  set({ speakerOn: !state.speakerOn });
}

export function flipCamera() {
  state.localStream?.getVideoTracks().forEach((t) => {
    // react-native-webrtc: cambia entre camara frontal y trasera.
    if (typeof t._switchCamera === "function") t._switchCamera();
  });
  set({ frontCamera: !state.frontCamera });
}

// ---- señales entrantes (publicacion todus.calls) -------------------------------

// Las señales se procesan de una en una: OFFER/ANSWER son asincronos y dos a la vez dejan
// la conexion en un estado invalido ("Called in wrong state: stable").
let signalQueue = Promise.resolve();
export function onSignal(sig) {
  signalQueue = signalQueue.then(() => handleSignal(sig)).catch(() => {});
  return signalQueue;
}

async function handleSignal(sig) {
  const from = sig.fromJid;
  const name = sig.name;
  const payload = sig.payload || "";
  const samePeer = from && from === state.peerJid;

  if (name === "CALL") {
    const busy = state.phase !== "idle" && state.phase !== "ended";
    if (busy && !samePeer) {
      callTodus("todus.call.signal", from, "REJECT", sig.callId || "0").catch(() => {});
      return;
    }
    if (busy) return;
    clearTimeout(endTimer);
    const video = payload.split(" ")[1] === "1";
    // El receptor usa su propio callId (CallState del APK); el del llamante solo sirve
    // para CHECKING_REQUEST, que ya hizo el servidor antes de reenviar el CALL.
    set({ ...IDLE, minimized: false, phase: "incoming", peerJid: from, video, outgoing: false, callId: randomCallId(), camOn: video, speakerOn: video });
    // Reenviada al abrir la app desde el push: ya llevaba `ringingFor` segundos sonando.
    const left = RING_TIMEOUT_MS - Math.max(0, Number(sig.ringingFor) || 0) * 1000;
    if (left <= 0) {
      finish("Llamada perdida");
      return;
    }
    ringTimer = setTimeout(() => state.phase === "incoming" && finish("Llamada perdida"), left);
    return;
  }

  if (!samePeer) return;

  try {
    switch (name) {
      case "PICKED": {
        if (!state.outgoing || !pc) return;
        clearTimeout(ringTimer);
        set({ phase: "connecting" });
        // OfferToReceiveAudio/Video = true siempre (WebRtcSessionManagerImpl).
        const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true });
        await pc.setLocalDescription(offer);
        await send(`OFFER ${offer.sdp}`);
        flushLocalIce();
        if (!state.video) send("CONFIG CAMERA_false");
        break;
      }
      case "OFFER": {
        if (!pc) return;
        // Repetida (ya respondida) o llegada en mitad de otra negociacion: se ignora.
        if (pc.signalingState !== "stable" || pc.remoteDescription?.sdp === payload) return;
        await pc.setRemoteDescription(new W.RTCSessionDescription({ type: "offer", sdp: payload }));
        await flushRemoteIce();
        if (pc.signalingState !== "have-remote-offer") return;
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await send(`ANSWER ${answer.sdp}`);
        flushLocalIce();
        break;
      }
      case "ANSWER": {
        // Solo vale si esperamos respuesta a nuestra oferta; una repetida se ignora.
        if (!pc || pc.signalingState !== "have-local-offer") return;
        await pc.setRemoteDescription(new W.RTCSessionDescription({ type: "answer", sdp: payload }));
        await flushRemoteIce();
        break;
      }
      case "ICE": {
        // Solo llega con una llamada en curso con este contacto (samePeer); los candidatos
        // previos a la descripcion remota se guardan como antes.
        if (!loadW()) return;
        const [mid, index, ...rest] = payload.split("$");
        const candidate = new W.RTCIceCandidate({ sdpMid: mid, sdpMLineIndex: Number(index), candidate: rest.join("$") });
        if (pc?.remoteDescription) await pc.addIceCandidate(candidate).catch(() => {});
        else pendingRemoteIce.push(candidate);
        break;
      }
      case "CONFIG": {
        const [key, value] = payload.split("_");
        if (key === "CAMERA") set({ remoteCamOn: value === "true" });
        if (key === "MIC") set({ remoteMicOn: value === "true" });
        break;
      }
      case "REJECT":
        finish(state.phase === "outgoing" ? "Llamada rechazada" : "Llamada finalizada");
        break;
      case "END":
        finish(sig.reason || (state.phase === "incoming" ? "Llamada perdida" : "Llamada finalizada"));
        break;
      default:
        break;
    }
  } catch (e) {
    hangup(todusErrorMessage(e));
  }
}
