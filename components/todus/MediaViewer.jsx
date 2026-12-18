import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import * as Sharing from "expo-sharing";
import * as FileSystem from "expo-file-system/legacy";
import React from "react";
import { ActivityIndicator, Image, Modal, StatusBar, StyleSheet, View, useWindowDimensions } from "react-native";
import { Text } from "react-native-paper";
import Animated, { FadeIn, ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PressableScale } from "./TodusUi";
import { fmtTime } from "./todusFormat";
import { mediaUri } from "./todusMedia";

const { VLCPlayer } = require("react-native-vlc-media-player");

/** Visor a pantalla completa de una foto, GIF o video de toDus (servido por VIDKAR). */
export default function MediaViewer({ item, onClose, title }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [loading, setLoading] = React.useState(true);
  const [sharing, setSharing] = React.useState(false);
  const uri = item ? mediaUri(item.mediaKey) : undefined;
  const video = item?.kind === "video";

  React.useEffect(() => setLoading(true), [item?.mediaKey]);

  const share = async () => {
    if (!uri || sharing) return;
    setSharing(true);
    try {
      const ext = video ? "mp4" : item.kind === "gif" ? "gif" : "jpg";
      const target = `${FileSystem.cacheDirectory}todus-${item.mediaKey}.${ext}`;
      const info = await FileSystem.getInfoAsync(target);
      if (!info.exists) await FileSystem.downloadAsync(uri, target);
      await Sharing.shareAsync(target);
    } catch {
      // compartir cancelado o no disponible
    } finally {
      setSharing(false);
    }
  };

  return (
    <Modal animationType="fade" onRequestClose={onClose} statusBarTranslucent transparent visible={!!item}>
      <StatusBar barStyle="light-content" />
      <Animated.View entering={FadeIn.duration(180)} style={styles.root}>
        {item && uri ? (
          video ? (
            <VLCPlayer
              autoplay
              onBuffering={() => setLoading(true)}
              onPlaying={() => setLoading(false)}
              resizeMode="contain"
              source={{ uri, initType: 2 }}
              style={{ width, height }}
            />
          ) : (
            <Animated.View entering={ZoomIn.duration(220)}>
              <Image onLoadEnd={() => setLoading(false)} resizeMode="contain" source={{ uri }} style={{ width, height }} />
            </Animated.View>
          )
        ) : null}
        {loading ? <ActivityIndicator color="#fff" size="large" style={styles.loader} /> : null}
        <View style={[styles.top, { paddingTop: insets.top + 6 }]}>
          <PressableScale accessibilityLabel="Cerrar" onPress={onClose} scaleTo={0.85}>
            <View style={styles.btn}>
              <MaterialCommunityIcons color="#fff" name="close" size={24} />
            </View>
          </PressableScale>
          <View style={styles.titleBox}>
            {title ? <Text numberOfLines={1} style={styles.title}>{title}</Text> : null}
            {item?.timestamp ? <Text style={styles.subtitle}>{fmtTime(item.timestamp)}</Text> : null}
          </View>
          <PressableScale accessibilityLabel="Compartir" onPress={share} scaleTo={0.85}>
            <View style={styles.btn}>
              {sharing ? <ActivityIndicator color="#fff" size="small" /> : <MaterialCommunityIcons color="#fff" name="share-variant-outline" size={22} />}
            </View>
          </PressableScale>
        </View>
        {item?.body ? (
          <View style={[styles.caption, { paddingBottom: insets.bottom + 14 }]}>
            <Text style={styles.captionText}>{item.body}</Text>
          </View>
        ) : null}
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  btn: { alignItems: "center", backgroundColor: "rgba(255,255,255,0.14)", borderRadius: 22, height: 44, justifyContent: "center", width: 44 },
  caption: { backgroundColor: "rgba(0,0,0,0.55)", bottom: 0, left: 0, paddingHorizontal: 18, paddingTop: 12, position: "absolute", right: 0 },
  captionText: { color: "#fff", fontSize: 15 },
  loader: { position: "absolute" },
  root: { alignItems: "center", backgroundColor: "#000", flex: 1, justifyContent: "center" },
  subtitle: { color: "rgba(255,255,255,0.75)", fontSize: 12 },
  title: { color: "#fff", fontSize: 16, fontWeight: "700" },
  titleBox: { flex: 1, marginHorizontal: 12 },
  top: { alignItems: "center", flexDirection: "row", left: 0, paddingHorizontal: 12, position: "absolute", right: 0, top: 0 },
});
