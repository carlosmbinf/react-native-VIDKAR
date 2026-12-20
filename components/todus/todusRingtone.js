// Tono de llamada entrante de Todus: uno de los incluidos en VIDKAR o un audio elegido en el
// dispositivo (Archivos / carpeta de tonos). La eleccion se guarda en el telefono.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createAudioPlayer } from "expo-audio";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";

const KEY = "todus.ringtone.v1";

export const BUILTIN_TONES = [
  { id: "classic", name: "Clásico de toDus", source: require("../../assets/sounds/todus_ring.wav") },
  { id: "soft", name: "Campanilla suave", source: require("../../assets/sounds/ring_soft.wav") },
  { id: "bells", name: "Campanas", source: require("../../assets/sounds/ring_bells.wav") },
  { id: "digital", name: "Digital", source: require("../../assets/sounds/ring_digital.wav") },
];
const DEFAULT = BUILTIN_TONES[0];

let choice = { id: "classic" };
let loaded = null;
const listeners = new Set();

/** Carga la eleccion guardada (una sola vez) y la deja en memoria para la llamada. */
export function loadRingtone() {
  if (!loaded) {
    loaded = AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (raw) choice = JSON.parse(raw);
      })
      .catch(() => {});
  }
  return loaded;
}

export const getRingtoneChoice = () => choice;
export const subscribeRingtone = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** Fuente de audio del tono elegido; si el archivo propio ya no existe, el clasico. */
export function ringtoneSource() {
  if (choice.id === "custom" && choice.uri) return { uri: choice.uri };
  return (BUILTIN_TONES.find((t) => t.id === choice.id) || DEFAULT).source;
}

export async function setRingtoneChoice(next) {
  choice = next;
  listeners.forEach((fn) => fn(choice));
  await AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
}

/** Abre el selector de archivos del dispositivo y guarda una copia propia como tono. */
export async function pickDeviceRingtone() {
  const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false, type: "audio/*" });
  if (res.canceled || !res.assets?.[0]) return null;
  const file = res.assets[0];
  if (file.size && file.size > 15 * 1024 * 1024) throw new Error("El tono es demasiado grande (máximo 15 MB)");
  const ext = (String(file.name || "").match(/\.([A-Za-z0-9]{2,5})$/) || [])[1] || "m4a";
  const dir = `${FileSystem.documentDirectory}todus/`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
  // Nombre nuevo cada vez para no reutilizar la cache del reproductor.
  const target = `${dir}ringtone-${Date.now()}.${ext}`;
  await FileSystem.copyAsync({ from: file.uri, to: target });
  if (choice.id === "custom" && choice.uri) FileSystem.deleteAsync(choice.uri, { idempotent: true }).catch(() => {});
  const next = { id: "custom", name: String(file.name || "Tono personalizado").replace(/\.[A-Za-z0-9]{2,5}$/, ""), uri: target };
  await setRingtoneChoice(next);
  return next;
}

let preview = null;
export function stopPreview() {
  try {
    preview?.pause();
    preview?.remove();
  } catch {
    // ya liberado
  }
  preview = null;
}

/** Suena unos segundos para probar un tono antes de elegirlo. */
export function previewTone(source, ms = 4000) {
  stopPreview();
  try {
    preview = createAudioPlayer(source);
    preview.play();
    const p = preview;
    setTimeout(() => {
      if (preview === p) stopPreview();
    }, ms);
  } catch {
    preview = null;
  }
}
