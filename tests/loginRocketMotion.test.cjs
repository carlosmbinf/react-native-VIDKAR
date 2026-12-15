/* global __dirname */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const source = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("el cohete mantiene el mismo contenedor sin remounts ni Layout Animations durante el despegue", () => {
  const flight = source("components/loguin/LoginRocketFlight.native.jsx");

  assert.match(flight, /LOGIN_ROCKET_DIVE_MS = 850/);
  assert.match(flight, /LOGIN_ROCKET_LAUNCH_DURATION_MS = 1700/);
  assert.match(flight, /LOGIN_ROCKET_REDUCED_DURATION_MS = 180/);
  assert.match(flight, /withSequence/);
  assert.match(flight, /withTiming/);
  assert.match(flight, /ReduceMotion\.Never/);
  assert.match(flight, /showRocket \|\| isLaunching/);
  assert.doesNotMatch(
    flight,
    /if \(!isLaunching\)\s*\{\s*return <View|entering=\{launchAnimation\}|Keyframe/,
  );
});

test("el cohete se lleva la tarjeta hacia el centro de la Tierra", () => {
  const flight = source("components/loguin/LoginRocketFlight.native.jsx");

  assert.match(flight, /transformOrigin: \["50%", EARTH_ORIGIN_Y, 0\]/, "la tarjeta se encoge hacia la Tierra");
  assert.match(flight, /withTiming\(0\.03, dive\(LOGIN_ROCKET_DIVE_MS - 140, Easing\.in\(Easing\.quad\)\)\)/);
  // Centro del planeta = -22 (margen) + 112 + (top 114 + 85 - 112) × 0,8 del héroe al 80 %.
  assert.match(flight, /const EARTH_ORIGIN_Y = 160;/);
  assert.match(flight, /marginTop: -22,/);
  assert.match(flight, /top: 114,/);
  assert.match(flight, /transform: \[\{ scale: 0\.8 \}\]/);
});

test("el cohete queda sobre el planeta y no dentro de él", () => {
  const flight = source("components/loguin/LoginRocketFlight.native.jsx");
  const hero = flight.slice(flight.indexOf("  hero: {"), flight.indexOf("  heroPlanet:"));
  const height = Number(hero.match(/height: (\d+)/)[1]);
  const earthTop = Number(flight.match(/planetAnchor: \{[^}]*top: (\d+)/)[1]);
  // La base del cohete (≈92 px del SVG de 152) queda a la altura del borde superior de la Tierra.
  assert.ok(earthTop >= 110, `la Tierra empieza en ${earthTop}: el cohete se hunde en ella`);
  assert.ok(height >= earthTop + 100, "el héroe deja ver la parte alta del planeta");
});

test("el inicio nativo mantiene el login durante el vuelo y anima la llegada por rol", () => {
  const index = source("app/(normal)/Main.native.tsx");

  assert.match(index, /loginFlightCompletedFor !== userId/);
  assert.match(index, /if \(!userId \|\| startingLoginTransition\)/);
  assert.match(index, /onLaunchComplete=\{handleLoginLaunchComplete\}/);
  assert.doesNotMatch(index, /loginLaunchTimerRef|loginLaunchActive/);
  assert.equal((index.match(/<LoginArrivalScene/g) || []).length, 3);
  assert.match(index, /enabled=\{loginArrivalPending\}/);
});

test("el menú no aparece antes de que termine la transición del login", () => {
  const index = source("app/(normal)/Main.native.tsx");
  const arrival = source("components/loguin/LoginArrivalScene.native.jsx");
  // La llegada se mantiene activa toda su duración y, si se apaga antes, no salta al final.
  assert.match(index, /\(reducedMotion \? LOGIN_ARRIVAL_REDUCED_MS : LOGIN_ARRIVAL_TOTAL_MS\) \+ 80/);
  assert.doesNotMatch(index, /reducedMotion \? 160 : 320/);
  assert.match(arrival, /export const LOGIN_ARRIVAL_TOTAL_MS = ARRIVAL_DELAY_MS \+ ARRIVAL_MS;/);
  assert.match(arrival, /if \(!enabled\) \{\s*return undefined;\s*\}/);
  assert.doesNotMatch(arrival, /progress\.set\(1\)/, "nunca corta la llegada a mitad");
  // Desde el login de (auth) el menú se monta de cero: hace su llegada y espera sobre las
  // estrellas en lugar de mostrar una pantalla de carga.
  assert.match(index, /useState\(\(\) =>\s*consumeLoginArrival\(Meteor\.userId\(\)\),?\s*\)/);
  assert.match(index, /if \(userId && !ready && loginArrivalPending\)/);
});

test("la marca de llegada desde el login es de un solo uso y caduca", () => {
  const handoff = loadHandoff();
  handoff.markLoginArrival("u1", 1000);
  assert.equal(handoff.consumeLoginArrival("u1", 2000), true);
  assert.equal(handoff.consumeLoginArrival("u1", 2000), false, "solo se usa una vez");
  handoff.markLoginArrival("u1", 1000);
  assert.equal(handoff.consumeLoginArrival("u2", 1500), false, "otro usuario no hereda la llegada");
  handoff.markLoginArrival("u1", 1000);
  assert.equal(handoff.consumeLoginArrival("u1", 7000), false, "caduca");
});

function loadHandoff() {
  const ts = require("typescript");
  const vm = require("node:vm");
  const code = ts.transpileModule(source("components/loguin/loginArrivalHandoff.js"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, Date });
  return exports;
}

test("la llegada usa valores compartidos sin Layout Animations y respeta movimiento reducido", () => {
  const arrival = source("components/loguin/LoginArrivalScene.native.jsx");

  assert.match(arrival, /duration: reducedMotion \? LOGIN_ARRIVAL_REDUCED_MS : ARRIVAL_MS/);
  assert.match(arrival, /const ARRIVAL_MS = 620;/);
  assert.match(arrival, /LOGIN_ARRIVAL_REDUCED_MS = 160;/);
  assert.match(arrival, /ReduceMotion\.Never/);
  assert.match(arrival, /useAnimatedStyle/);
  assert.doesNotMatch(arrival, /entering=\{/);
});

test("el login nativo conserva acceso, desplazamiento y fondo animado sin textos promocionales", () => {
  const login = source("components/loguin/Loguin.native.js");

  assert.match(login, /<LoginAtmosphere enabled=\{isFocused && !effectiveIsLaunching\}/);
  assert.match(login, /showRocket/);
  assert.match(login, /redirectFlightCompleted/);
  assert.match(login, /onLaunchComplete=\{handleLaunchComplete\}/);
  assert.match(login, /const hideEvent = "keyboardDidHide"/);
  assert.doesNotMatch(login, /redirectFlightTimerRef|LOGIN_ROCKET_LAUNCH_DURATION_MS/);
  assert.match(login, /useSystemReducedMotion/);
  assert.match(login, /<KeyboardAvoidingView/);
  assert.match(login, /<ScrollView/);
  assert.match(login, /revealCredentials/);
  assert.match(login, /scrollEnabled=\{!effectiveIsLaunching\}/);
  assert.match(login, /Ocultar teclado/);
  assert.doesNotMatch(login, /brandDescription|brandHighlights|Cubacel y promos|Proxy, VPN y más|Pedidos y remesas/);
  assert.doesNotMatch(login, /formMetaRow|Operación centralizada|Gestiona lo que vendes/);
  assert.match(login, /label="Usuario"/);
  assert.match(login, /label="Contraseña"/);
  assert.match(login, /Iniciar sesión/);
  assert.match(login, /Política de privacidad/);
});

test("la atmósfera móvil replica las capas de nubes y respeta movimiento reducido", () => {
  const atmosphere = source("components/loguin/LoginAtmosphere.native.jsx");

  assert.match(atmosphere, /duration=\{36000\}/);
  assert.match(atmosphere, /duration=\{25000\}/);
  assert.match(atmosphere, /duration=\{17000\}/);
  assert.match(atmosphere, /if \(!enabled \|\| reducedMotion\)/);
  assert.match(atmosphere, /cancelAnimation\(progress\)/);
});

test("la escena orbital es decorativa, tiene perspectiva y detiene la flotación cuando no corresponde", () => {
  const flight = source("components/loguin/LoginRocketFlight.native.jsx");
  assert.match(flight, /if \(!active \|\| reducedMotion \|\| isLaunching\)/);
  assert.match(flight, /return \(\) => cancelAnimation\(hover\)/);
  assert.match(flight, /perspective: 700/);
  assert.match(flight, /rotateY:/);
  assert.match(flight, /rotateX:/);
  assert.match(flight, /pointerEvents="none" accessible=\{false\}/);
  assert.match(flight, /importantForAccessibility="no-hide-descendants"/);
});

test("la interfaz mantiene accesible el formulario y oculta la escena con el teclado", () => {
  const login = source("components/loguin/Loguin.native.js");
  assert.match(login, /showRocket=\{!keyboardVisible\}/);
  assert.match(login, /active=\{isFocused && !keyboardVisible\}/);
  assert.match(login, /secureTextEntry=\{!passwordVisible\}/);
  assert.match(login, /autoComplete="username"/);
  assert.match(login, /autoComplete="current-password"/);
  assert.match(login, /disabled=\{submitting \|\| loadingGoogle \|\| loadingApple \|\| connectingToServer \|\| Boolean\(userId\)\}/);
  assert.doesNotMatch(login, /<BlurView/);
});
