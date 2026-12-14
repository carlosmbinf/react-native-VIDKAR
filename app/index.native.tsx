import { Redirect } from "expo-router";
import React from "react";
import { View } from "react-native";

// Mismo cielo que el splash y que el viaje del login: entre ambos no aparece otro fondo.
const SPLASH_SKY = "#02050d";

export default function IndexScreen() {
  return (
    <View style={{ flex: 1, backgroundColor: SPLASH_SKY }}>
      <Redirect href="/(normal)/Main" />
    </View>
  );
}
