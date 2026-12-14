/* global __dirname */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

const root = path.join(__dirname, "..");

// Compila un módulo ESM del proyecto a CommonJS con dependencias simuladas estrictas.
function load(file, dependencies = {}) {
  const compiled = ts.transpileModule(fs.readFileSync(path.join(root, file), "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, jsx: ts.JsxEmit.React },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    Math,
    require(name) {
      assert.ok(Object.hasOwn(dependencies, name), `Dependencia no simulada: ${name}`);
      return dependencies[name];
    },
  }, { filename: file });
  return exports;
}

const model = load("components/loguin/space/spaceJourneyModel.js");
const shader = load("components/loguin/space/planetShader.js");

test("la línea de tiempo encadena galaxia, destello, sistema solar y llegada a la Tierra", () => {
  const { JOURNEY, CAPTIONS, captionAt, settleProgress, flashAmount } = model;
  assert.ok(JOURNEY.solarStart < JOURNEY.flashAt && JOURNEY.flashAt < JOURNEY.galaxyEnd, "el destello cubre el relevo de escenas");
  assert.ok(JOURNEY.settleStart < JOURNEY.reveal && JOURNEY.reveal < JOURNEY.end);
  assert.ok(JOURNEY.end <= 7, "el viaje completo dura menos de 7 s");
  for (let i = 1; i < CAPTIONS.length; i += 1) {
    assert.ok(CAPTIONS[i - 1].to <= CAPTIONS[i].from, "los rótulos no se solapan");
  }
  assert.equal(captionAt(1), "galaxy");
  assert.equal(captionAt(4), "solar");
  assert.equal(captionAt(6.2), "earth");
  assert.equal(captionAt(8), "");
  assert.equal(settleProgress(JOURNEY.settleStart), 0);
  assert.equal(settleProgress(JOURNEY.end), 1);
  assert.equal(settleProgress(20), 1);
  assert.equal(flashAmount(JOURNEY.flashAt), 1);
  assert.equal(flashAmount(1), 0);
});

test("las cámaras parten lejos y terminan junto al Sol y junto a la Tierra", () => {
  const { galaxyCamera, solarCamera, sub, PLANETS, EARTH_INDEX, planetPosition } = model;
  const length = (v) => Math.hypot(v[0], v[1], v[2]);
  const start = galaxyCamera(0);
  const dive = galaxyCamera(3.1);
  assert.ok(length(start.cam.c) > 2500, "la galaxia completa se ve desde lejos");
  assert.ok(length(sub(dive.cam.c, dive.sun)) < 20, "la zambullida termina en el Sol");
  const arrive = solarCamera(6);
  const earth = planetPosition(PLANETS[EARTH_INDEX], 6);
  assert.ok(length(sub(arrive.cam.c, earth)) < 70, "la cámara termina junto a la Tierra");
  for (const camera of [start.cam, dive.cam, arrive.cam]) {
    assert.ok(Math.abs(length(camera.f) - 1) < 1e-9, "base ortonormal");
    assert.ok(Math.abs(model.dot(camera.f, camera.r)) < 1e-9);
  }
});

test("la proyección descarta puntos detrás de la cámara y escala con la distancia", () => {
  const { createView, lookAt, project } = model;
  const view = createView(390, 844);
  const cam = lookAt([0, 0, 100], [0, 0, 0]);
  const center = project(view, cam, [0, 0, 0]);
  assert.deepEqual(Array.from(center.slice(0, 2)), [195, 422]);
  assert.equal(project(view, cam, [0, 0, 200]), null);
  assert.ok(project(view, cam, [0, 0, 50])[2] > center[2]);
});

test("los datos del espacio son deterministas y del tamaño pedido", () => {
  const a = model.createSpaceData({ galaxyCount: 500, starCount: 80, beltCount: 40 });
  const b = model.createSpaceData({ galaxyCount: 500, starCount: 80, beltCount: 40 });
  assert.equal(a.galaxy.x.length, 500);
  assert.equal(a.stars.x.length, 80);
  assert.equal(a.belt.a.length, 40);
  assert.deepEqual(a, b);
  assert.ok(a.galaxy.bucket.every((value) => value >= 0 && value < 12));
  assert.ok(a.stars.bucket.every((value) => value >= 0 && value < 9));
});

test("la política reproduce el viaje una vez y nunca retrasa a quien ya tiene sesión", () => {
  const policy = load("components/loguin/space/loginIntroPolicy.js");
  policy.resetLoginIntroPolicy();
  assert.equal(policy.shouldPlayLoginIntro({ reducedMotion: true }), false);
  assert.equal(policy.shouldPlayLoginIntro({ screenReader: true }), false);
  assert.equal(policy.shouldPlayLoginIntro({ userId: "u1" }), false);
  assert.equal(policy.shouldPlayLoginIntro({ loggingIn: true }), false);
  assert.equal(policy.shouldPlayLoginIntro({ hasAuthToken: true }), false);
  assert.equal(policy.shouldPlayLoginIntro({}), true);
  policy.markLoginIntroPlayed();
  assert.equal(policy.shouldPlayLoginIntro({}), false);
});

test("el viaje no muestra botón Saltar, es decorativo y se detiene sin foco", () => {
  const journey = fs.readFileSync(path.join(root, "components/loguin/LoginSpaceJourney.native.jsx"), "utf8");
  assert.doesNotMatch(journey, /Saltar/, "sin botón Saltar sobre el viaje");
  assert.match(journey, /skip: finishNow/, "el login puede seguir adelantando el viaje al tocar un campo");
  assert.match(journey, /isScreenReaderEnabled/);
  assert.match(journey, /frame\.setActive\(Boolean\(active/);
  assert.match(journey, /pointerEvents="none"/);
  assert.match(journey, /importantForAccessibility="no-hide-descendants"/);
});

let canvasKit;
async function getCanvasKit() {
  if (!canvasKit) canvasKit = await require("canvaskit-wasm")();
  return canvasKit;
}

test("el sombreador de planetas compila en Skia y pinta una esfera iluminada", async () => {
  const CK = await getCanvasKit();
  let error = null;
  const effect = CK.RuntimeEffect.Make(shader.PLANET_SKSL, (message) => { error = message; });
  assert.ok(effect, `SkSL inválido: ${error}`);
  const expected = shader.PLANET_UNIFORMS.reduce((sum, [, size]) => sum + size, 0);
  assert.equal(effect.getUniformFloatCount(), expected);

  const surface = CK.MakeSurface(96, 96);
  const canvas = surface.getCanvas();
  canvas.clear(CK.BLACK);
  const light = model.REST_LIGHT;
  const paint = new CK.Paint();
  paint.setShader(effect.makeShader([48, 48, 40, 1.2, 0.41, ...light, 0, 1, 0.38, 0.67, 1, 0.8, 0.02]));
  canvas.drawCircle(48, 48, 41, paint);
  const pixels = surface.makeImageSnapshot().readPixels(0, 0, {
    width: 96, height: 96, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB,
  });
  const at = (x, y) => Array.from(pixels.slice((y * 96 + x) * 4, (y * 96 + x) * 4 + 3));
  const brightness = (rgb) => rgb[0] + rgb[1] + rgb[2];
  assert.equal(brightness(at(2, 2)), 0, "fuera de la esfera no pinta");
  assert.ok(brightness(at(30, 32)) > brightness(at(70, 66)) + 60, "el lado iluminado es más claro que el nocturno");
  surface.delete();
});

test("el dibujo solo usa métodos que existen en React Native Skia 2.14", () => {
  const draw = fs.readFileSync(path.join(root, "components/loguin/space/drawSpace.js"), "utf8");
  assert.doesNotMatch(draw, /Skia\.Path\.Make\(/, "SkPath es inmutable en Skia 2.x");
  const skiaSource = (file) => fs.readFileSync(path.join(root, "node_modules/@shopify/react-native-skia/src/skia/types", file), "utf8");
  const builder = skiaSource("Path/PathBuilder.ts");
  for (const method of ["moveTo", "lineTo", "close", "build"]) {
    assert.match(builder, new RegExp(`\\b${method}\\(`), `PathBuilder.${method}`);
  }
  const paint = skiaSource("Paint/Paint.ts");
  for (const method of draw.match(/paint\w*\.set\w+|\b(?:ray|disc|halo|layer|bg|vignette|streak|orbitPaint|beltPaint)\.set\w+/gi) || []) {
    const name = method.split(".")[1];
    assert.match(paint, new RegExp(`\\b${name}\\b`), `SkPaint.${name}`);
  }
});

test("la escena completa se dibuja con Skia en cada fase sin errores", async () => {
  const CK = await getCanvasKit();
  const color = (value) => {
    if (value[0] === "#") {
      const hex = value.slice(1);
      return CK.Color4f(...[0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), 1);
    }
    const parts = value.match(/rgba?\(([^)]+)\)/)[1].split(",").map(Number);
    return CK.Color4f(parts[0] / 255, parts[1] / 255, parts[2] / 255, parts[3] ?? 1);
  };
  const point = (p) => [p.x, p.y];
  // Los arreglos creados dentro de vm son de otro realm: CanvasKit exige Array del realm principal.
  const list = (values) => (values ? Array.from(values) : values);
  const Skia = {
    Paint: () => new CK.Paint(),
    Color: color,
    Shader: {
      MakeRadialGradient: (c, r, colors, positions, mode) =>
        CK.Shader.MakeRadialGradient(point(c), r, list(colors), list(positions), mode),
      MakeLinearGradient: (a, b, colors, positions, mode) =>
        CK.Shader.MakeLinearGradient(point(a), point(b), list(colors), list(positions), mode),
      MakeTwoPointConicalGradient: (a, r0, b, r1, colors, positions, mode) =>
        CK.Shader.MakeTwoPointConicalGradient(point(a), r0, point(b), r1, list(colors), list(positions), mode),
    },
    // Igual que React Native Skia 2.x: SkPath es inmutable y solo PathBuilder acepta moveTo/lineTo.
    Path: { Make: () => Object.freeze({ immutablePath: true }) },
    PathBuilder: {
      // CanvasKit llama snapshot() a lo que React Native Skia llama build().
      Make: () => {
        const builder = new CK.PathBuilder();
        return {
          moveTo(x, y) { builder.moveTo(x, y); return this; },
          lineTo(x, y) { builder.lineTo(x, y); return this; },
          close() { builder.close(); return this; },
          build: () => builder.snapshot(),
        };
      },
    },
    XYWHRect: CK.XYWHRect,
    RRectXY: CK.RRectXY,
    ImageFilter: { MakeBlur: (x, y, mode, input) => CK.ImageFilter.MakeBlur(x, y, mode, input) },
  };
  const skia = {
    Skia,
    BlendMode: CK.BlendMode,
    ClipOp: CK.ClipOp,
    PaintStyle: CK.PaintStyle,
    PointMode: CK.PointMode,
    StrokeCap: CK.StrokeCap,
    TileMode: CK.TileMode,
  };
  const { drawSpace } = load("components/loguin/space/drawSpace.js", {
    "@shopify/react-native-skia": skia,
    "./spaceJourneyModel": model,
  });
  const effect = CK.RuntimeEffect.Make(shader.PLANET_SKSL);
  const data = model.createSpaceData({ galaxyCount: 1500, starCount: 300, beltCount: 120 });
  const view = model.createView(195, 422);
  const surface = CK.MakeSurface(195, 422);
  // Adapta la API de CanvasKit (Float32Array y Path inmutables) a la de React Native Skia.
  const canvas = surface.getCanvas();
  const proxy = new Proxy(canvas, {
    get(target, key) {
      if (key === "drawPoints") {
        return (mode, points, paint) => target.drawPoints(mode, Float32Array.from(points.flatMap(point)), paint);
      }
      if (key === "drawPath") {
        return (skPath, paint) => {
          assert.ok(skPath instanceof CK.Path, "drawPath recibe un SkPath ya construido (builder.build())");
          target.drawPath(skPath, paint);
        };
      }
      const value = target[key];
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const luminance = [];
  for (const time of [0.3, 2.6, 3.1, 4.2, 6.0, model.JOURNEY.end, 12]) {
    drawSpace(proxy, view, data, effect, {
      time,
      earthTarget: { x: 108, y: 92, r: 32 },
      card: { x: 10, y: 130, width: 175, height: 240, radius: 14 },
      glass: time >= model.JOURNEY.reveal ? 1 : 0,
      launch: 0,
      earthAlpha: 1,
      motion: 1,
      streak: 0,
    });
    const pixels = surface.makeImageSnapshot().readPixels(0, 0, {
      width: 195, height: 422, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB,
    });
    let sum = 0;
    for (let i = 0; i < pixels.length; i += 4) sum += pixels[i] + pixels[i + 1] + pixels[i + 2];
    luminance.push(sum / (pixels.length / 4));
  }
  assert.ok(luminance.every((value) => Number.isFinite(value) && value > 4), "ninguna fase queda en negro");
  assert.ok(luminance[2] > luminance[0], "el destello de la zambullida ilumina la escena");

  // Ya en el login, la Tierra debe seguir en su sitio todo el tiempo (antes desaparecía
  // a ratos porque seguía orbitando y quedaba detrás de la cámara).
  const box = (cx, cy, half) => {
    const pixels = surface.makeImageSnapshot().readPixels(cx - half, cy - half, {
      width: half * 2, height: half * 2, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB,
    });
    let sum = 0;
    for (let i = 0; i < pixels.length; i += 4) sum += pixels[i] + pixels[i + 1] + pixels[i + 2];
    return sum / (pixels.length / 4);
  };
  const missing = [];
  for (let time = model.JOURNEY.end; time < model.JOURNEY.end + 180; time += 1.5) {
    drawSpace(proxy, view, data, effect, {
      time,
      earthTarget: { x: 108, y: 92, r: 32 },
      card: { x: 10, y: 130, width: 175, height: 240, radius: 14 },
      glass: 1,
      launch: 0,
      earthAlpha: 1,
      motion: 1,
      streak: 0,
    });
    if (box(108, 92, 12) < box(30, 30, 12) + 20) missing.push(Number(time.toFixed(1)));
  }
  assert.deepEqual(missing, [], "la Tierra no desaparece en reposo");

  // Al abrir la app el primer cuadro es el cielo liso del splash (#02050d) y la galaxia
  // aparece con un fundido, sin salto de color ni de contenido.
  const sceneAt = (time) => drawSpace(proxy, view, data, effect, {
    time, earthTarget: { x: 108, y: 92, r: 32 }, card: { x: 10, y: 130, width: 175, height: 240, radius: 14 },
    glass: 0, launch: 0, earthAlpha: 1, motion: 1, streak: 0,
  });
  const app = JSON.parse(fs.readFileSync(path.join(root, "app.json"), "utf8"));
  const splash = app.expo.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === "expo-splash-screen")[1];
  assert.equal(splash.backgroundColor, "#02050d");
  assert.equal(splash.dark.backgroundColor, "#02050d");
  sceneAt(0);
  for (const [x, y] of [[97, 211], [20, 20], [175, 400]]) {
    assert.ok(Math.abs(box(x, y, 6) - (2 + 5 + 13)) < 2, `primer cuadro liso en ${x},${y}`);
  }
  sceneAt(0.3);
  const early = box(97, 211, 60);
  sceneAt(1.2);
  assert.ok(box(97, 211, 60) > early + 4, "la galaxia se enciende de forma gradual");

  // Al alejarnos de la Tierra el cielo propio se vuelve transparente en toda la pantalla
  // (deja ver el fondo global) y no queda un rectángulo oscuro encogiéndose.
  const alphaAt = (x, y) => surface.makeImageSnapshot().readPixels(x, y, {
    width: 1, height: 1, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB,
  })[3];
  canvas.clear(CK.TRANSPARENT);
  drawSpace(proxy, view, data, effect, {
    time: model.JOURNEY.end + 2, earthTarget: { x: 108, y: 92, r: 32 }, card: { x: 10, y: 130, width: 175, height: 240, radius: 14 },
    glass: 0, dive: 1, impact: 0, away: 1, earthAlpha: 1, motion: 1, streak: 0,
  });
  for (const [x, y] of [[3, 3], [190, 418], [5, 300]]) {
    assert.ok(alphaAt(x, y) < 40, `el borde ${x},${y} queda transparente al alejarnos`);
  }
  surface.delete();
});

test("los worklets del login no llaman a funciones JS normales del mismo archivo", () => {
  // En Release, llamar desde el hilo de UI a una función sin "worklet" cierra la app.
  const files = [
    "components/loguin/LoginSpaceJourney.native.jsx",
    "components/loguin/LoginCardAura.native.jsx",
    "components/loguin/LoginFieldShell.native.jsx",
    "components/loguin/LoginRocketFlight.native.jsx",
    "components/cosmos/CosmosBackdrop.native.jsx",
    "components/cosmos/CosmicLogoutHost.native.jsx",
    "components/loguin/LoginArrivalScene.native.jsx",
  ];
  const hooks = /\b(useAnimatedStyle|useAnimatedProps|useDerivedValue|useFrameCallback)\(/g;
  const bodyFrom = (source, start) => {
    let depth = 0;
    for (let i = start; i < source.length; i += 1) {
      if (source[i] === "(") depth += 1;
      if (source[i] === ")") {
        depth -= 1;
        if (depth === 0) return source.slice(start, i + 1);
      }
    }
    return source.slice(start);
  };
  const offenders = [];
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    const plainHelpers = [];
    const helper = /^(?:const (\w+) = (?:\([^)]*\)|\w+) =>|function (\w+)\()/gm;
    let match;
    while ((match = helper.exec(source))) {
      const name = match[1] ?? match[2];
      const head = source.slice(match.index, match.index + 200);
      if (!/^[A-Z]/.test(name) && !head.includes('"worklet"')) plainHelpers.push(name);
    }
    while ((match = hooks.exec(source))) {
      const body = bodyFrom(source, match.index + match[1].length);
      for (const name of plainHelpers) {
        if (new RegExp(`(?<![\\w.])${name}\\(`).test(body)) offenders.push(`${file}: ${match[1]} llama a ${name}()`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});

test("el anillo de foco calza sobre el borde del campo, sin un segundo marco", () => {
  const shell = fs.readFileSync(path.join(root, "components/loguin/LoginFieldShell.native.jsx"), "utf8");
  const ring = shell.slice(shell.indexOf("  ring: {"), shell.indexOf("  check: {"));
  for (const side of ["left", "right", "top", "bottom"]) assert.match(ring, new RegExp(`${side}: 0,`));
  assert.match(ring, /borderRadius: LOGIN_FIELD_RADIUS/);
  assert.doesNotMatch(shell, /scale: 1 \+ f/, "el anillo no se agranda respecto al campo");
  const login = fs.readFileSync(path.join(root, "components/loguin/Loguin.native.js"), "utf8");
  assert.equal((login.match(/borderRadius: LOGIN_FIELD_RADIUS/g) || []).length, 2, "usuario y contraseña usan el mismo radio");
});

test("al abrir la app no hay animación de cambio de página antes del viaje", () => {
  const layout = fs.readFileSync(path.join(root, "app/_layout.native.tsx"), "utf8");
  assert.match(layout, /<Stack\.Screen name="index" options=\{\{ animation: "none" \}\} \/>/);
  assert.match(layout, /<Stack\.Screen name="\(normal\)" options=\{\{ animation: "none" \}\} \/>/);
  const index = fs.readFileSync(path.join(root, "app/index.native.tsx"), "utf8");
  assert.match(index, /SPLASH_SKY = "#02050d"/, "index pinta el cielo del splash");
  assert.match(index, /<Redirect href="\/\(normal\)\/Main" \/>/);
});
