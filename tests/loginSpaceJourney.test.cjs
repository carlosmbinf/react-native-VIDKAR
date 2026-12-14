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

test("el viaje es saltable, decorativo y se detiene sin foco", () => {
  const journey = fs.readFileSync(path.join(root, "components/loguin/LoginSpaceJourney.native.jsx"), "utf8");
  assert.match(journey, /accessibilityLabel="Saltar introducción"/);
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
  surface.delete();
});
