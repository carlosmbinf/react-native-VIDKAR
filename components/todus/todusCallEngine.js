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
//   ambos     -> END | REJECT ; CHECKING_REQUEST -> CHECKING_RESPONSE yes|no
import { callTodus, todusErrorMessage } from "./useTodusAccess";

let W = null;
try {
  // Modulo nativo: no existe en Expo Go ni en builds anteriores a su instalacion.
  W = require("react-native-webrtc");
} catch {
  W = null;
}

export const webrtcAvailable = () => Boolean(W?.RTCPeerConnection);
export const RTCView = () => W?.RTCView || null;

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
  localStream: null,
  remoteStream: null,
  startedAt: null,
  reason: "",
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
  if (!W) return null;
  return W.mediaDevices.getUserMedia({
    audio: true,
    video: video ? { facingMode: "user", frameRate: 30, width: 640, height: 480 } : false,
  });
}

async function iceServers() {
  const cred = await callTodus("todus.call.turn");
  return [
    STUN,
    ...(cred?.uris || []).map((u) => ({ urls: u.uri, username: cred.username, credential: cred.password })),
  ];
}

function createPeer(servers, stream) {
  pc = new W.RTCPeerConnection({ iceServers: servers });
  pendingRemoteIce = [];
  pendingLocalIce = [];
  canSendIce = false;
  stream?.getTracks().forEach((t) => pc.addTrack(t, stream));

  pc.addEventListener("icecandidate", (e) => {
    const c = e.candidate;
    if (!c) return;
    const cmd = `ICE ${c.sdpMid}$${c.sdpMLineIndex}$${c.candidate}`;
    if (canSendIce) send(cmd);
    else pendingLocalIce.push(cmd);
  });
  pc.addEventListener("track", (e) => {
    const remote = e.streams?.[0];
    if (remote) set({ remoteStream: remote });
  });
  pc.addEventListener("connectionstatechange", () => {
    const s = pc?.connectionState;
    if (s === "connected" && state.phase !== "active") {
      clearTimeout(ringTimer);
      set({ phase: "active", startedAt: state.startedAt || Date.now() });
    } else if (s === "failed") {
      hangup("No se pudo establecer la conexión");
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
  set({ ...IDLE, phase: "outgoing", peerJid, video, outgoing: true, callId: randomCallId(), camOn: video });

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

export function flipCamera() {
  state.localStream?.getVideoTracks().forEach((t) => {
    // react-native-webrtc: cambia entre camara frontal y trasera.
    if (typeof t._switchCamera === "function") t._switchCamera();
  });
  set({ frontCamera: !state.frontCamera });
}

// ---- señales entrantes (publicacion todus.calls) -------------------------------

export async function onSignal(sig) {
  const from = sig.fromJid;
  const name = sig.name;
  const payload = sig.payload || "";
  const samePeer = from && from === state.peerJid;

  if (name === "CHECKING_REQUEST") {
    const alive = samePeer && ["connecting", "active", "outgoing", "incoming"].includes(state.phase);
    callTodus("todus.call.signal", from, `CHECKING_RESPONSE ${alive ? "yes" : "no"}`, sig.callId || state.callId).catch(() => {});
    return;
  }

  if (name === "CALL") {
    const busy = state.phase !== "idle" && state.phase !== "ended";
    if (busy && !samePeer) {
      callTodus("todus.call.signal", from, "REJECT", sig.callId || "0").catch(() => {});
      return;
    }
    if (busy) return;
    clearTimeout(endTimer);
    const video = payload.split(" ")[1] === "1";
    set({ ...IDLE, phase: "incoming", peerJid: from, video, outgoing: false, callId: sig.callId || randomCallId(), camOn: video });
    ringTimer = setTimeout(() => state.phase === "incoming" && finish("Llamada perdida"), RING_TIMEOUT_MS);
    return;
  }

  if (!samePeer) return;

  try {
    switch (name) {
      case "PICKED": {
        if (!state.outgoing || !pc) return;
        clearTimeout(ringTimer);
        set({ phase: "connecting" });
        const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: state.video });
        await pc.setLocalDescription(offer);
        await send(`OFFER ${offer.sdp}`);
        flushLocalIce();
        break;
      }
      case "OFFER": {
        if (!pc) return;
        await pc.setRemoteDescription(new W.RTCSessionDescription({ type: "offer", sdp: payload }));
        await flushRemoteIce();
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await send(`ANSWER ${answer.sdp}`);
        flushLocalIce();
        break;
      }
      case "ANSWER": {
        if (!pc) return;
        await pc.setRemoteDescription(new W.RTCSessionDescription({ type: "answer", sdp: payload }));
        await flushRemoteIce();
        break;
      }
      case "ICE": {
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
        finish(state.phase === "incoming" ? "Llamada perdida" : "Llamada finalizada");
        break;
      default:
        break;
    }
  } catch (e) {
    hangup(todusErrorMessage(e));
  }
}
