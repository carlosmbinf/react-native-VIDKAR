import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { Avatar, Text, useTheme } from "react-native-paper";
import Animated, {
  Easing,
  FadeIn,
  ZoomIn,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { avatarColor, initials } from "./todusFormat";

export const TODUS_GRADIENT = ["#0f766e", "#0d9488", "#14b8a6"];
export const TODUS_ACCENT = "#0d9488";
const tabsFont = 12.5;

export const tap = () => {
  if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
};

// ---- pulsacion con escala + feedback haptico --------------------------------
// Props de tamaño/posicion: van al Pressable (zona tactil). Antes iban a la vista animada
// interior y un `flex: 1` la dejaba con alto 0 (padre de alto automatico): solo se veia el
// relleno y no el texto. `flex: n` se traduce a crecer desde el tamaño del contenido, que
// funciona igual en filas y en columnas de alto automatico.
const OUTER_KEYS = [
  "flexGrow", "flexShrink", "flexBasis", "alignSelf", "width", "minWidth", "maxWidth", "height", "minHeight", "maxHeight",
  "margin", "marginHorizontal", "marginVertical", "marginTop", "marginBottom", "marginLeft", "marginRight",
  "position", "top", "bottom", "left", "right", "zIndex",
];

function splitStyle(style) {
  const flat = StyleSheet.flatten(style) || {};
  const outer = {};
  const inner = {};
  Object.keys(flat).forEach((k) => {
    if (k === "flex") return;
    if (OUTER_KEYS.includes(k)) outer[k] = flat[k];
    else inner[k] = flat[k];
  });
  if (typeof flat.flex === "number" && flat.flex > 0) {
    if (outer.flexGrow === undefined) outer.flexGrow = flat.flex;
    if (outer.flexShrink === undefined) outer.flexShrink = 1;
  }
  // La vista animada llena la zona tactil cuando esta tiene tamaño propio.
  if (["flexGrow", "width", "height"].some((k) => outer[k] !== undefined)) inner.flexGrow = 1;
  return [outer, inner];
}

export function PressableScale({ accessibilityLabel, children, disabled, onPress, onLongPress, style, scaleTo = 0.97, haptic = true }) {
  const [outerStyle, innerStyle] = React.useMemo(() => splitStyle(style), [style]);
  const scale = useSharedValue(1);
  const reduce = useReducedMotion();
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      disabled={disabled}
      onLongPress={onLongPress}
      onPress={() => {
        if (haptic) tap();
        onPress?.();
      }}
      onPressIn={() => {
        if (!reduce) scale.value = withTiming(scaleTo, { duration: 90 });
      }}
      onPressOut={() => {
        if (!reduce) scale.value = withTiming(1, { duration: 120 });
      }}
      style={outerStyle}
    >
      <Animated.View style={[animated, innerStyle]}>{children}</Animated.View>
    </Pressable>
  );
}

// ---- punto de presencia con onda -------------------------------------------
export function PulseDot({ size = 12, color = "#22c55e", ringColor = "#fff", pulse = true }) {
  const t = useSharedValue(0);
  const reduce = useReducedMotion();
  React.useEffect(() => {
    if (!pulse || reduce) return undefined;
    t.value = withRepeat(withTiming(1, { duration: 1600, easing: Easing.out(Easing.quad) }), -1, false);
    return () => {
      t.value = 0;
    };
  }, [pulse, reduce, t]);
  const wave = useAnimatedStyle(() => ({
    opacity: interpolate(t.value, [0, 1], [0.55, 0]),
    transform: [{ scale: interpolate(t.value, [0, 1], [1, 2.4]) }],
  }));
  return (
    <View style={{ height: size, width: size }}>
      {pulse ? (
        <Animated.View
          style={[StyleSheet.absoluteFill, { backgroundColor: color, borderRadius: size }, wave]}
        />
      ) : null}
      <View
        style={{
          backgroundColor: color,
          borderColor: ringColor,
          borderRadius: size,
          borderWidth: 2,
          height: size,
          width: size,
        }}
      />
    </View>
  );
}

// ---- avatar con anillo y presencia -------------------------------------------
export function PersonAvatar({ jid, label, size = 48, online, group, ring, uri }) {
  // Debajo siempre las iniciales (o el icono de grupo); la foto aparece encima con un
  // fundido al cargar y, si falla, se descarta sin parpadeos.
  const [failed, setFailed] = React.useState(false);
  const shown = useSharedValue(0);
  React.useEffect(() => {
    setFailed(false);
    shown.value = 0;
  }, [uri, shown]);
  const photoStyle = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ scale: interpolate(shown.value, [0, 1], [1.08, 1]) }],
  }));
  const fallback = group ? (
    <Avatar.Icon icon="account-group" size={size} style={{ backgroundColor: avatarColor(jid) }} />
  ) : (
    <Avatar.Text
      label={initials(label)}
      labelStyle={{ fontWeight: "700" }}
      size={size}
      style={{ backgroundColor: avatarColor(jid) }}
    />
  );
  const body =
    uri && !failed ? (
      <View style={{ borderRadius: size / 2, height: size, overflow: "hidden", width: size }}>
        {fallback}
        <Animated.Image
          accessibilityIgnoresInvertColors
          onError={() => setFailed(true)}
          onLoad={() => {
            shown.value = withTiming(1, { duration: 320, easing: Easing.out(Easing.cubic) });
          }}
          source={{ uri }}
          style={[StyleSheet.absoluteFill, { borderRadius: size / 2 }, photoStyle]}
        />
      </View>
    ) : (
      fallback
    );
  return (
    <View>
      {ring ? (
        <LinearGradient colors={TODUS_GRADIENT} style={[styles.ring, { borderRadius: (size + 8) / 2, height: size + 8, width: size + 8 }]}>
          <View style={[styles.ringInner, { borderRadius: (size + 4) / 2 }]}>{body}</View>
        </LinearGradient>
      ) : (
        body
      )}
      {online ? (
        <View style={[styles.dot, { bottom: -size * 0.04, right: -size * 0.04 }]}>
          <PulseDot size={Math.max(9, Math.round(size * 0.27))} />
        </View>
      ) : null}
    </View>
  );
}

// ---- pestanas con indicador deslizante -----------------------------------------
export function AnimatedTabs({ tabs, value, onChange }) {
  const theme = useTheme();
  const [width, setWidth] = React.useState(0);
  const index = Math.max(0, tabs.findIndex((t) => t.value === value));
  const x = useSharedValue(0);
  const tabWidth = width ? (width - 8) / tabs.length : 0;

  React.useEffect(() => {
    x.value = withTiming(index * tabWidth, { duration: 220 });
  }, [index, tabWidth, x]);

  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[styles.tabs, { backgroundColor: theme.dark ? "rgba(148,163,184,0.14)" : "rgba(15,118,110,0.09)" }]}
    >
      {tabWidth ? (
        <Animated.View style={[styles.tabPill, { width: tabWidth }, pill]}>
          <LinearGradient colors={TODUS_GRADIENT} end={{ x: 1, y: 1 }} start={{ x: 0, y: 0 }} style={StyleSheet.absoluteFill} />
        </Animated.View>
      ) : null}
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <Pressable
            key={t.value}
            onPress={() => {
              tap();
              onChange(t.value);
            }}
            style={styles.tab}
          >
            <Text adjustsFontSizeToFit minimumFontScale={0.8} numberOfLines={1} style={[styles.tabLabel, { color: active ? "#fff" : theme.colors.onSurfaceVariant }]}>{t.label}</Text>
            {t.badge ? (
              <Animated.View entering={FadeIn} key={`b-${t.badge}`} style={[styles.tabBadge, { backgroundColor: active ? "#fff" : TODUS_ACCENT }]}>
                <Text style={{ color: active ? TODUS_ACCENT : "#fff", fontSize: 10, fontWeight: "800" }}>{t.badge}</Text>
              </Animated.View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

// ---- "escribiendo…" ---------------------------------------------------------------
function Dot({ delay }) {
  const y = useSharedValue(0);
  const reduce = useReducedMotion();
  React.useEffect(() => {
    if (reduce) return;
    y.value = withDelay(
      delay,
      withRepeat(withSequence(withTiming(-5, { duration: 280 }), withTiming(0, { duration: 280 }), withTiming(0, { duration: 360 })), -1),
    );
  }, [delay, reduce, y]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return <Animated.View style={[styles.typingDot, style]} />;
}

export function TypingBubble({ name }) {
  const theme = useTheme();
  return (
    <Animated.View entering={ZoomIn.duration(260)} style={styles.typingRow}>
      <View style={[styles.typingBubble, { backgroundColor: theme.colors.surfaceVariant }]}>
        {name ? <Text style={{ color: TODUS_ACCENT, fontSize: 11, fontWeight: "700" }}>{name}</Text> : null}
        <View style={styles.typingDots}>
          <Dot delay={0} />
          <Dot delay={140} />
          <Dot delay={280} />
        </View>
      </View>
    </Animated.View>
  );
}

// ---- boton flotante que se despliega ------------------------------------------------
export function ExpandableFab({ actions, bottom = 24 }) {
  const open = useSharedValue(0);
  const [isOpen, setIsOpen] = React.useState(false);
  const toggle = () => {
    tap();
    const next = !isOpen;
    setIsOpen(next);
    open.value = withTiming(next ? 1 : 0, { duration: 200 });
  };
  const rotate = useAnimatedStyle(() => ({ transform: [{ rotate: `${open.value * 135}deg` }] }));
  const scrim = useAnimatedStyle(() => ({ opacity: open.value * 0.35 }));

  return (
    <>
      {isOpen ? <Animated.View pointerEvents="auto" style={[StyleSheet.absoluteFill, styles.scrim, scrim]}><Pressable onPress={toggle} style={StyleSheet.absoluteFill} /></Animated.View> : null}
      <View pointerEvents="box-none" style={[styles.fabWrap, { bottom }]}>
        {actions.map((a, i) => (
          <FabAction key={a.label} action={a} index={i} isOpen={isOpen} open={open} onDone={() => { setIsOpen(false); open.value = withTiming(0, { duration: 160 }); }} />
        ))}
        <Pressable onPress={toggle}>
          <LinearGradient colors={TODUS_GRADIENT} style={styles.fab}>
            <Animated.Text style={[styles.fabPlus, rotate]}>+</Animated.Text>
          </LinearGradient>
        </Pressable>
      </View>
    </>
  );
}

function FabAction({ action, index, isOpen, open, onDone }) {
  const theme = useTheme();
  const style = useAnimatedStyle(() => ({
    opacity: open.value,
    transform: [
      { translateY: interpolate(open.value, [0, 1], [20 * (index + 1), 0]) },
      { scale: interpolate(open.value, [0, 1], [0.6, 1]) },
    ],
  }));
  return (
    <Animated.View pointerEvents={isOpen ? "auto" : "none"} style={[styles.fabAction, style]}>
      <Pressable
        onPress={() => {
          onDone();
          action.onPress();
        }}
        style={[styles.fabActionInner, { backgroundColor: theme.colors.elevation?.level3 || theme.colors.surface }]}
      >
        <Text style={{ fontWeight: "700" }}>{action.label}</Text>
        <View style={styles.fabMini}>
          <Avatar.Icon color="#fff" icon={action.icon} size={36} style={{ backgroundColor: TODUS_ACCENT }} />
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  dot: { position: "absolute" },
  fab: { alignItems: "center", borderRadius: 30, elevation: 8, height: 60, justifyContent: "center", shadowColor: "#0d9488", shadowOffset: { height: 6, width: 0 }, shadowOpacity: 0.4, shadowRadius: 12, width: 60 },
  fabAction: { alignItems: "flex-end", marginBottom: 12 },
  fabActionInner: { alignItems: "center", borderRadius: 24, elevation: 4, flexDirection: "row", gap: 10, paddingLeft: 16, paddingRight: 6, paddingVertical: 6 },
  fabMini: { borderRadius: 18 },
  fabPlus: { color: "#fff", fontSize: 34, fontWeight: "300", lineHeight: 38, marginTop: -2 },
  fabWrap: { alignItems: "flex-end", position: "absolute", right: 20 },
  ring: { alignItems: "center", justifyContent: "center" },
  ringInner: { alignItems: "center", backgroundColor: "#fff", justifyContent: "center", padding: 2 },
  scrim: { backgroundColor: "#000" },
  tab: { alignItems: "center", flex: 1, flexDirection: "row", gap: 6, justifyContent: "center", paddingVertical: 10 },
  tabBadge: { alignItems: "center", borderRadius: 9, height: 18, justifyContent: "center", minWidth: 18, paddingHorizontal: 4 },
  tabLabel: { flexShrink: 1, fontSize: tabsFont, fontWeight: "700" },
  tabPill: { borderRadius: 14, bottom: 4, left: 4, overflow: "hidden", position: "absolute", top: 4 },
  tabs: { borderRadius: 18, flexDirection: "row", marginHorizontal: 14, marginVertical: 8, padding: 4 },
  typingBubble: { alignSelf: "flex-start", borderRadius: 16, borderBottomLeftRadius: 4, gap: 4, paddingHorizontal: 14, paddingVertical: 10 },
  typingDot: { backgroundColor: "#94a3b8", borderRadius: 4, height: 8, width: 8 },
  typingDots: { flexDirection: "row", gap: 5 },
  typingRow: { paddingHorizontal: 4, paddingVertical: 4 },
});
