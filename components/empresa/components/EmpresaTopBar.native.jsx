import MeteorBase from "@meteorrn/core";
import { useRouter } from "expo-router";
import { cloneElement, isValidElement, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Appbar, Menu, useTheme } from "react-native-paper";

import AppHeader from "../../Header/AppHeader";
import BlurMenuSurface, { blurMenuContentStyle } from "../../Header/BlurMenuSurface";
import MenuIconMensajes from "../../components/MenuIconMensajes.native";
import useSafeBack from "../../navigation/useSafeBack";
import { clearMCPConfiguration } from "../../../services/mcp/mcpClient";
import { EMPRESA_BRAND } from "../styles/empresaTheme";
import { logoutToCosmos } from "../../../services/session/cosmicLogout";

const Meteor =
  /** @type {typeof MeteorBase & { useTracker: typeof import("@meteorrn/core").useTracker }} */ (
    MeteorBase
  );

const EmpresaTopBar = ({
  title,
  subtitle,
  onOpenDrawer,
  backHref = "/(empresa)/EmpresaNavigator",
  onLogout,
  rightActions,
}) => {
  const router = useRouter();
  const theme = useTheme();
  const headerColor = theme.empresaAppearance?.headerText || '#ffffff';
  const safeBack = useSafeBack(backHref);
  const [menuVisible, setMenuVisible] = useState(false);

  const handleBack = () => {
    safeBack();
  };

  const handleLogout = () => {
    setMenuVisible(false);

    if (typeof onLogout === "function") {
      onLogout();
      return;
    }

    clearMCPConfiguration().finally(() => {
      logoutToCosmos(Meteor, () => router.replace("/(auth)/Loguin"));
    });
  };

  const actions = (
    <View style={styles.actionsRow}>
      {rightActions ? <View style={styles.injectedAction}>{theme.empresaAppearance && isValidElement(rightActions) ? cloneElement(rightActions, { iconColor: headerColor }) : rightActions}</View> : null}

      <MenuIconMensajes
        onOpenMessages={(item) => {
          if (item) {
            router.push({
              pathname: "/(empresa)/Mensaje",
              params: { item },
            });
            return;
          }

          router.push("/(empresa)/Mensaje");
        }}
      />

      <Menu
        anchor={<Appbar.Action icon="dots-vertical" iconColor={headerColor} onPress={() => setMenuVisible(true)} />}
        anchorPosition="bottom"
        contentStyle={styles.menuContent}
        onDismiss={() => setMenuVisible(false)}
        visible={menuVisible}
      >
        <BlurMenuSurface>
          <Menu.Item
            leadingIcon="account-circle-outline"
            onPress={() => {
              setMenuVisible(false);
              router.push("/(empresa)/User");
            }}
            title="Mi usuario"
          />
          <Menu.Item
            leadingIcon="logout"
            onPress={handleLogout}
            title="Cerrar sesión"
          />
        </BlurMenuSurface>
      </Menu>
    </View>
  );

  return (
    <AppHeader
      actions={actions}
      backgroundColor={EMPRESA_BRAND}
      backHref={backHref}
      left={
        onOpenDrawer ? (
          <Appbar.Action icon="menu" iconColor={headerColor} onPress={onOpenDrawer} />
        ) : null
      }
      onBack={handleBack}
      showBackButton={!onOpenDrawer}
      subtitle={subtitle}
      title={title}
    />
  );
};

const styles = StyleSheet.create({
  actionsRow: {
    alignItems: "center",
    flexDirection: "row",
    marginRight: 2,
  },
  injectedAction: {
    alignItems: "center",
    flexDirection: "row",
  },
  menuContent: {
    ...blurMenuContentStyle,
    minWidth: 204,
  },
});

export default EmpresaTopBar;
