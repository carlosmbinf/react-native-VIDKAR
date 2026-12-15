import { useIsFocused } from "expo-router/react-navigation";
import React from "react";
import { StyleSheet, View } from "react-native";
import { useTheme } from "react-native-paper";

import CosmosBackdrop from "./CosmosBackdrop.native";

// Pantalla con cielo de estrellas detrás (menú principal y login). El resto de la app usa
// el fondo del tema de Paper, que ya se adapta a modo claro y oscuro.
export default function CosmosScreen({ children }) {
  const theme = useTheme();
  const isFocused = useIsFocused();
  return (
    <View style={styles.root}>
      <CosmosBackdrop isDarkMode={theme.dark} active={isFocused} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
