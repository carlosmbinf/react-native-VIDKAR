import { requireNativeView } from "expo";
import { requireOptionalNativeModule } from "expo-modules-core";
import type { ComponentType, ReactNode } from "react";
import type { StyleProp, ViewStyle } from "react-native";

export type DroppedFile = { uri: string; name: string; mimeType: string; size: number };

export type VidkarDropViewProps = {
  enabled?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  onDragStateChange?: (event: { nativeEvent: { active: boolean } }) => void;
  onFilesDropped?: (event: { nativeEvent: { files: DroppedFile[] } }) => void;
  onDropError?: (event: { nativeEvent: { message: string } }) => void;
};

/** true si esta build trae la zona nativa de soltar archivos (hace falta una build nueva). */
export const isDropAvailable = (): boolean => Boolean(requireOptionalNativeModule("VidkarDrop"));

let View: ComponentType<VidkarDropViewProps> | null = null;
/** Vista nativa que recibe archivos soltados; null si la build no la incluye. */
export function getVidkarDropView(): ComponentType<VidkarDropViewProps> | null {
  if (View || !isDropAvailable()) return View;
  try {
    View = requireNativeView("VidkarDrop") as ComponentType<VidkarDropViewProps>;
  } catch {
    View = null;
  }
  return View;
}
