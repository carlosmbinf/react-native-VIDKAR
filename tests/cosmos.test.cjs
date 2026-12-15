/* global __dirname */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

const root = path.join(__dirname, "..");

function load(file, dependencies = {}, globals = {}) {
  const compiled = ts.transpileModule(fs.readFileSync(path.join(root, file), "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, jsx: ts.JsxEmit.React },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    Math,
    Promise,
    ...globals,
    require(name) {
      assert.ok(Object.hasOwn(dependencies, name), `Dependencia no simulada: ${name}`);
      return dependencies[name];
    },
  }, { filename: file });
  return exports;
}

const journeyModel = load("components/loguin/space/spaceJourneyModel.js");
const cosmos = load("components/cosmos/cosmosModel.js", { "../loguin/space/spaceJourneyModel": journeyModel });

function loadLogout() {
  const policy = { resets: 0 };
  const logout = load("services/session/cosmicLogout.js", {
    "../../components/loguin/space/loginIntroPolicy": { resetLoginIntroPolicy: () => { policy.resets += 1; } },
  });
  return { logout, policy };
}

test("el fondo cósmico tiene paleta clara y oscura", () => {
  const dark = cosmos.getCosmosPalette(true);
  const light = cosmos.getCosmosPalette(false);
  assert.notEqual(dark, light);
  for (const palette of [dark, light]) {
    assert.equal(palette.sky.length, 3);
  }
  assert.ok(light.starAlpha < dark.starAlpha, "en claro las estrellas son más sutiles");
});

test("las estrellas son deterministas, caben en pantalla y escalan con el área", () => {
  const phone = cosmos.createStarLayers({ width: 390, height: 844 });
  const again = cosmos.createStarLayers({ width: 390, height: 844 });
  assert.deepEqual(JSON.parse(JSON.stringify(phone)), JSON.parse(JSON.stringify(again)));
  const all = [...phone.far, ...phone.near, ...phone.bright];
  assert.ok(all.every((p) => p.x >= 0 && p.x <= 390 && p.y >= 0 && p.y <= 844));
  const tablet = cosmos.createStarLayers({ width: 1024, height: 1366 });
  assert.ok(tablet.far.length > phone.far.length);
  assert.ok(tablet.far.length <= 260, "densidad acotada para no cargar el hilo de UI");
  const warp = cosmos.createWarpStars(50);
  assert.equal(warp.angles.length, 50);
  assert.ok(warp.radii.every((r) => r > 0 && r <= 1));
});

test("cerrar sesión con anfitrión: velo, cierre debajo y el viaje vuelve a reproducirse", async () => {
  const { logout, policy } = loadLogout();
  const steps = [];
  const unregister = logout.registerCosmicLogoutHost(async (run) => {
    steps.push("velo");
    await run();
    steps.push("revelar");
  });
  const meteor = { logout: (done) => { steps.push("logout"); done(); } };
  await logout.logoutToCosmos(meteor, () => steps.push("navegar"));
  assert.deepEqual(steps, ["velo", "logout", "navegar", "revelar"]);
  assert.equal(policy.resets, 2, "se reinicia antes y después de cerrar sesión");
  unregister();
});

test("sin anfitrión (web) cierra la sesión directamente y propaga el error al callback", async () => {
  const { logout } = loadLogout();
  const failure = new Error("sin conexión");
  let received;
  await logout.logoutToCosmos({ logout: (done) => done(failure) }, (error) => { received = error; });
  assert.equal(received, failure);
});

test("un anfitrión anterior no puede desregistrar al actual", async () => {
  const { logout } = loadLogout();
  const calls = [];
  const first = logout.registerCosmicLogoutHost(async (run) => { calls.push("primero"); await run(); });
  logout.registerCosmicLogoutHost(async (run) => { calls.push("segundo"); await run(); });
  first();
  await logout.logoutToCosmos({ logout: (done) => done() });
  assert.deepEqual(calls, ["segundo"]);
});

test("todas las salidas de sesión de la app pasan por el regreso al cosmos", () => {
  const files = [
    "components/Main/MenuPrincipal.native.jsx",
    "components/shared/ModeShell.native.js",
    "components/empresa/components/EmpresaTopBar.native.jsx",
    "components/comercio/pedidos/PedidosComerciosList.native.jsx",
    "components/productos/ProductosScreen.native.jsx",
    "components/users/componentsUserDetails/UserDataCard.js",
    "components/users/componentsUserDetails/DeleteAccountCard.jsx",
  ];
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    assert.ok(!source.includes("Meteor.logout("), `${file} cierra sesión sin animación`);
    assert.ok(source.includes("logoutToCosmos(Meteor"), file);
  }
  const layout = fs.readFileSync(path.join(root, "app/_layout.native.tsx"), "utf8");
  assert.ok(layout.includes("<CosmicLogoutHost isDarkMode={isDarkMode} />"));
});

test("las estrellas solo están en el menú principal y el login; el resto usa el fondo de Paper", () => {
  const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
  const layout = read("app/_layout.native.tsx");
  assert.ok(!layout.includes("<CosmosBackdrop"), "el fondo cósmico ya no es global");
  assert.ok(!layout.includes("transparent"), "las pantallas no son transparentes");
  assert.match(layout, /background: theme\.colors\.background/, "la navegación usa el fondo del tema de Paper");
  for (const group of ["(auth)", "(cadete)", "(normal)"]) {
    assert.ok(!read(`app/${group}/_layout.tsx`).includes("transparent"), `${group} no es transparente`);
  }
  assert.match(read("app/(normal)/Main.native.tsx"), /<CosmosScreen>\s*<MainScreenContent \/>/);
  assert.match(read("app/(auth)/Loguin.native.tsx"), /<CosmosScreen>\s*<Loguin \/>/);
  const screen = read("components/cosmos/CosmosScreen.native.jsx");
  assert.match(screen, /<CosmosBackdrop isDarkMode=\{theme\.dark\} active=\{isFocused\} \/>/, "sin foco deja de titilar");
});

test("la llegada de estrellas arranca en 0 y se asienta en 1; con movimiento reducido no anima", () => {
  const calls = [];
  const value = { current: 1, set(next) { calls.push(next); this.current = next; }, get() { return this.current; } };
  const arrival = load("components/cosmos/cosmosArrival.js", {
    "react-native-reanimated": {
      Easing: { bezier: () => "bezier" },
      ReduceMotion: { Never: "never" },
      makeMutable: () => value,
      withDelay: (delay, animation) => ({ delay, animation }),
      withTiming: (to, config) => ({ to, config }),
    },
  });
  arrival.playCosmosArrival();
  assert.equal(calls[0], 0);
  assert.equal(calls[1].delay, arrival.COSMOS_ARRIVAL_DELAY_MS);
  assert.equal(calls[1].animation.to, 1);
  assert.equal(calls[1].animation.config.reduceMotion, "never");
  calls.length = 0;
  arrival.playCosmosArrival({ reducedMotion: true });
  assert.deepEqual(calls, [1]);
});

test("el despegue del login se funde en el fondo global sin escalón", () => {
  const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
  const journey = read("components/loguin/LoginSpaceJourney.native.jsx");
  const launchEffect = journey.slice(journey.indexOf("cancelAnimation(launch);"), journey.indexOf("return () => cancelAnimation(launch);"));
  assert.match(launchEffect, /playCosmosArrival\(\{\s*reducedMotion,\s*delay: LOGIN_ROCKET_DIVE_MS - 150,/, "las estrellas del menú se asientan al alejarnos de la Tierra");
  assert.match(journey, /away: recede \* recede \* \(3 - 2 \* recede\)/, "la cámara se aleja tras la zambullida");
  const draw = read("components/loguin/space/drawSpace.js");
  assert.match(draw, /canvas\.translate\(ex, ey\);\s*canvas\.scale\(k, k\);/, "el alejamiento se centra en la Tierra");
  assert.match(draw, /bg\.setAlphaf\(sky\)/, "el cielo propio se retira sin dejar un rectángulo");
  assert.match(journey, /const canvasStyle = useAnimatedStyle/);
  assert.match(journey, /<Animated\.View pointerEvents="none" style=\{\[StyleSheet\.absoluteFill, canvasStyle\]\}>/);
  const login = read("components/loguin/Loguin.native.js");
  assert.match(login, /backgroundColor: effectiveIsLaunching \? "transparent" : "#02050d"/, "el login deja ver el cielo global al despegar");
  assert.match(login, /introRevealed && !effectiveIsLaunching \?/);
  const backdrop = read("components/cosmos/CosmosBackdrop.native.jsx");
  assert.match(backdrop, /cosmosArrival\.get\(\)/);
  assert.match(backdrop, /<Group transform=\{arrivalTransform\}>/);
  assert.doesNotMatch(backdrop, /origin=\{/, "un origen derivado congelaba el dibujo: el centro va en la transformación");
});

test("el velo de cierre de sesión parte de las mismas estrellas del fondo global", () => {
  const model = cosmos;
  const layers = model.createStarLayers({ width: 390, height: 844 });
  const flat = model.flattenStarLayers(layers, 0.9);
  const total = layers.far.length + layers.near.length + layers.bright.length;
  assert.equal(flat.xs.length, total);
  assert.equal(flat.xs[0], layers.far[0].x);
  assert.equal(flat.ys[total - 1], layers.bright.at(-1).y);
  assert.equal(flat.widths[layers.far.length], 2, "las cercanas conservan su grosor");
  const host = fs.readFileSync(path.join(root, "components/cosmos/CosmicLogoutHost.native.jsx"), "utf8");
  assert.match(host, /flattenStarLayers\(createStarLayers\(\{ width, height \}\)/, "misma semilla y tamaño que CosmosBackdrop");
  assert.match(host, /opacity: p <= 1 \? 1 : 2 - p/, "el velo no se funde al entrar: solo el cielo cubre el menú");
});

test("el velo agrupa las estrellas para dibujar pocas llamadas por cuadro", () => {
  const flat = cosmos.flattenStarLayers(cosmos.createStarLayers({ width: 390, height: 844 }), 0.9);
  const runs = cosmos.groupStarRuns(flat);
  assert.ok(runs.length < 20, `demasiados tramos: ${runs.length}`);
  assert.equal(runs.reduce((sum, run) => sum + run.end - run.start, 0), flat.xs.length);
  const warp = cosmos.groupWarpStars(cosmos.createWarpStars());
  assert.equal(warp.reduce((sum, group) => sum + group.angles.length, 0), 220);
  const host = fs.readFileSync(path.join(root, "components/cosmos/CosmicLogoutHost.native.jsx"), "utf8");
  assert.match(host, /canvas\.drawPoints\(PointMode\.Lines, segments, paint\)/);
  assert.doesNotMatch(host, /canvas\.drawLine\(/, "nada de una llamada por estrella");
});
