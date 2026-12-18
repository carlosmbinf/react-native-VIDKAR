import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";

import { getMeteorHttpOriginUrl } from "../../services/appUrls";
import { callTodus } from "./useTodusAccess";

// Medios de Todus servidos por VIDKAR: el token de toDus nunca llega a la app.
//  - /todus/media/<llave>   adjuntos, mapas, estados y publicaciones de canal
//  - /todus/sticker/<pack>/<archivo>  catalogo de stickers
//  - POST /todus/upload/<ticket>  subida (el ticket lo da un metodo todus.*)

const origin = () => getMeteorHttpOriginUrl() || "";

export const mediaUri = (key) => (key && origin() ? `${origin()}/todus/media/${key}` : undefined);
export const stickerUri = (pack, file) =>
  pack && file && origin() ? `${origin()}/todus/sticker/${encodeURIComponent(pack)}/${encodeURIComponent(file)}` : undefined;

const DEFAULT_EXT = { image: "jpg", gif: "gif", video: "mp4", voice: "m4a", audio: "mp3", sticker: "webp" };

/** Nombre de archivo seguro para el sistema de ficheros, conservando el original. */
export function fileNameFor(item) {
  const raw = String(item?.media?.name || item?.name || "").split(/[\\/]/).pop().trim();
  const clean = raw.replace(/[\u0000-\u001f<>:"|?*]/g, "_").slice(0, 120);
  if (clean && /\.[A-Za-z0-9]{1,6}$/.test(clean)) return clean;
  const ext = DEFAULT_EXT[item?.kind] || "bin";
  return `${clean || `toDus-${String(item?.mediaKey || Date.now()).slice(0, 8)}`}.${ext}`;
}

/**
 * Descarga un adjunto con su nombre real y abre el menu del sistema para guardarlo o
 * abrirlo (en iOS "Guardar en Archivos"). Antes se abria la URL y el archivo salia
 * con la llave interna como nombre y sin tipo.
 */
export async function saveAndShareMedia(item) {
  const uri = mediaUri(item?.mediaKey);
  if (!uri) throw new Error("Archivo no disponible");
  const dir = `${FileSystem.cacheDirectory}todus/${item.mediaKey}/`;
  const target = dir + fileNameFor(item);
  const info = await FileSystem.getInfoAsync(target);
  let mimeType;
  if (!info.exists || !info.size) {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
    const res = await FileSystem.downloadAsync(`${uri}?download=1`, target);
    if (res.status !== 200 && res.status !== 206) {
      await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => {});
      throw new Error("No se pudo descargar el archivo");
    }
    mimeType = res.headers?.["Content-Type"] || res.headers?.["content-type"];
  }
  if (!(await Sharing.isAvailableAsync())) throw new Error("No se puede compartir en este dispositivo");
  await Sharing.shareAsync(target, { dialogTitle: fileNameFor(item), mimeType: mimeType?.split(";")[0] });
  return target;
}

/** Sube un archivo local con el ticket recibido de `method(...args)`; devuelve la respuesta del servidor. */
export async function uploadTodusFile(method, args, fileUri) {
  const ticket = await callTodus(method, ...args);
  const res = await FileSystem.uploadAsync(`${origin()}${ticket.path}`, fileUri, {
    httpMethod: "POST",
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: { "Content-Type": "application/octet-stream" },
  });
  let body = {};
  try {
    body = res.body ? JSON.parse(res.body) : {};
  } catch {
    body = {};
  }
  if (res.status !== 200) {
    const error = new Error(body.error || (res.status === 413 ? "El archivo es demasiado grande" : "No se pudo enviar el archivo"));
    error.reason = error.message;
    throw error;
  }
  return body;
}

/** Tipo de adjunto de toDus segun el mime del archivo elegido. */
export function kindForMime(mime = "", name = "") {
  const m = String(mime).toLowerCase();
  if (m === "image/gif" || /\.gif$/i.test(name)) return "gif";
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("video/")) return "video";
  if (m.startsWith("audio/")) return "audio";
  return "file";
}

export function fmtBytes(n) {
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function fmtDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Color de estado de texto (ARGB con signo, como el APK) <-> #rrggbb. */
export const argbToHex = (argb) => `#${((Number(argb) >>> 0) & 0xffffff).toString(16).padStart(6, "0")}`;
export const hexToArgb = (hex) => (0xff000000 | parseInt(String(hex).replace("#", ""), 16)) | 0;

export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
