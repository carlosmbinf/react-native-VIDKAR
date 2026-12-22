import { requireOptionalNativeModule } from "expo-modules-core";
import { AppRegistry, Platform } from "react-native";

const NativeVidkarPip = requireOptionalNativeModule("VidkarPip");

// La abre y la cierra el modulo nativo mientras dura la llamada: solo evita que JS se detenga.
if (Platform.OS === "android") {
  AppRegistry.registerHeadlessTask("VidkarCall", () => () => new Promise(() => {}));
}

export const isNativePipAvailable = () => Platform.OS === "android" && Boolean(NativeVidkarPip);

// Android: entrada/salida de Picture in Picture: listener(enPip, appOculta). `appOculta` llega al
// cerrar la ventana o salir sin PiP. Devuelve la funcion para dejar de escuchar.
export const addNativePipListener = (listener) => {
  if (!isNativePipAvailable() || typeof NativeVidkarPip.addListener !== "function") return () => {};
  const sub = NativeVidkarPip.addListener("onPipChange", (event) => listener(Boolean(event?.active), Boolean(event?.hidden)));
  return () => sub.remove();
};

// Cierra la ventana PiP (la llamada termino) sin traer la app a primer plano.
export const closeNativePip = async () => {
  if (!isNativePipAvailable() || typeof NativeVidkarPip.closePip !== "function") return false;
  try {
    return await NativeVidkarPip.closePip();
  } catch (_error) {
    return false;
  }
};

// Servicio en primer plano de una llamada (Android): mantiene microfono/camara fuera de la app.
export const startNativeCallService = async (title, text, video) => {
  if (!isNativePipAvailable() || typeof NativeVidkarPip.startCallService !== "function") return false;
  try {
    return await NativeVidkarPip.startCallService(String(title || "Llamada de Todus"), String(text || "Llamada en curso"), Boolean(video));
  } catch (_error) {
    return false;
  }
};

export const stopNativeCallService = async () => {
  if (!isNativePipAvailable() || typeof NativeVidkarPip.stopCallService !== "function") return false;
  try {
    return await NativeVidkarPip.stopCallService();
  } catch (_error) {
    return false;
  }
};

// `aspect` = { width, height } de la ventana PiP (por defecto 16:9, como un reproductor).
export const setNativePipPlayerActive = async (active, aspect) => {
  if (!isNativePipAvailable()) {
    return { supported: false, playerActive: false, inPictureInPicture: false };
  }

  try {
    // Builds viejas solo aceptan (active): se reintenta sin la proporcion si rechaza los argumentos extra.
    try {
      return await NativeVidkarPip.setPlayerActive(Boolean(active), aspect?.width ?? null, aspect?.height ?? null);
    } catch (_arityError) {
      return await NativeVidkarPip.setPlayerActive(Boolean(active));
    }
  } catch (_error) {
    return { supported: false, playerActive: false, inPictureInPicture: false };
  }
};

export const getNativePipStatus = async () => {
  if (!isNativePipAvailable()) {
    return { supported: false, playerActive: false, inPictureInPicture: false };
  }

  try {
    return await NativeVidkarPip.getStatus();
  } catch (_error) {
    return { supported: false, playerActive: false, inPictureInPicture: false };
  }
};
