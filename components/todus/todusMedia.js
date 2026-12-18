import * as FileSystem from "expo-file-system/legacy";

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
