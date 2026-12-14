// Sombreado procedural de planetas para Skia (SkSL). No usa texturas: el relieve,
// las nubes y las luces nocturnas salen de ruido 3D muestreado sobre la esfera,
// así la rotación es continua y no hay costuras en el meridiano.

export const PLANET_KIND = {
  earth: 0,
  mercury: 1,
  venus: 2,
  mars: 3,
  jupiter: 4,
  saturn: 5,
  moon: 6,
};

// Orden y tamaño de los uniforms; makeShader recibe un arreglo plano en este orden.
export const PLANET_UNIFORMS = [
  ["uCenter", 2],
  ["uRadius", 1],
  ["uRot", 1],
  ["uTilt", 1],
  ["uLight", 3],
  ["uKind", 1],
  ["uAlpha", 1],
  ["uAtm", 3],
  ["uAtmK", 1],
  ["uAmb", 1],
];

export const PLANET_SKSL = `
uniform float2 uCenter;
uniform float uRadius;
uniform float uRot;
uniform float uTilt;
uniform float3 uLight;
uniform float uKind;
uniform float uAlpha;
uniform float3 uAtm;
uniform float uAtmK;
uniform float uAmb;

float hash(float3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise(float3 x) {
  float3 i = floor(x);
  float3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + float3(1, 0, 0)), f.x),
        mix(hash(i + float3(0, 1, 0)), hash(i + float3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + float3(0, 0, 1)), hash(i + float3(1, 0, 1)), f.x),
        mix(hash(i + float3(0, 1, 1)), hash(i + float3(1, 1, 1)), f.x), f.y),
    f.z);
}

float fbm5(float3 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 5; i++) {
    s += a * noise(p);
    p = p * 2.03 + float3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return s / 0.96875;
}

float fbm3(float3 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 3; i++) {
    s += a * noise(p);
    p = p * 2.03 + float3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return s / 0.875;
}

float3 spin(float3 t, float a) {
  float c = cos(a);
  float s = sin(a);
  return float3(t.x * c + t.z * s, t.y, -t.x * s + t.z * c);
}

half4 main(float2 fc) {
  float2 q = (fc - uCenter) / uRadius;
  float d = dot(q, q);
  if (d >= 1.0) {
    return half4(0.0);
  }
  float nz = sqrt(1.0 - d);
  float3 n = float3(q.x, -q.y, nz);
  float dif = dot(n, uLight);
  float ct = cos(uTilt);
  float st = sin(uTilt);
  float3 t = float3(n.x * ct - n.y * st, n.x * st + n.y * ct, n.z);
  float3 s = spin(t, uRot);
  float lat = asin(clamp(s.y, -1.0, 1.0));
  float l = smoothstep(-0.12, 1.0, dif);

  float3 col = float3(0.5);
  float water = 0.0;
  float lights = 0.0;
  float cloud = 0.0;

  if (uKind < 0.5) {
    float h = fbm5(s * 1.6 + float3(3.1, 1.3, 7.7));
    if (abs(lat) > 1.26 - (h - 0.5) * 0.6) {
      col = float3(0.91, 0.94, 0.97);
    } else if (h < 0.555) {
      float k = clamp((h - 0.3) / 0.255, 0.0, 1.0);
      col = mix(float3(0.02, 0.086, 0.27), float3(0.094, 0.41, 0.70), k * k);
      water = 1.0;
    } else {
      float m = fbm3(s * 5.0 + float3(9.0, 0.0, 0.0));
      col = mix(float3(0.133, 0.36, 0.17), float3(0.70, 0.59, 0.38),
        clamp((1.0 - abs(lat) / 0.9) * 1.1 - 0.35 + (m - 0.5) * 1.4, 0.0, 1.0));
      col = mix(col, float3(0.46, 0.42, 0.38), clamp((h - 0.6) * 4.0, 0.0, 1.0));
      float c = fbm3(s * 9.0 + float3(0.0, 4.0, 0.0));
      float sp = hash(floor(s * 140.0));
      lights = (c > 0.55 && sp > 0.72) ? clamp((c - 0.55) * 5.0 + 0.3, 0.0, 1.0) : 0.0;
    }
    float3 s2 = spin(t, uRot * 1.18 + 0.7);
    float w = fbm3(s2 * 1.5 + float3(4.0, 0.0, 0.0)) * 2.2;
    cloud = clamp((fbm5(float3(s2.x * 3.0 + w + 11.0, s2.y * 4.2, s2.z * 3.0 + w)) - 0.55) / 0.16, 0.0, 1.0) * 0.85;
  } else if (uKind < 1.5 || uKind > 5.5) {
    float k = uKind > 5.5 ? 1.12 : 0.95;
    float nn = fbm5(s * 4.0 + float3(uKind * 7.0, 0.0, 0.0));
    float cr = fbm3(s * 11.0 + float3(uKind * 3.0, 0.0, 0.0)) > 0.6 ? 0.16 : 0.0;
    float g = (0.27 + nn * 0.51 - cr) * k;
    col = float3(g, g * 0.96, g * 0.9);
  } else if (uKind < 2.5) {
    float nn = fbm5(s * 2.0 + float3(fbm3(s * 3.0) * 2.0, 0.0, 0.0));
    col = mix(float3(0.77, 0.59, 0.35), float3(0.98, 0.90, 0.73), nn);
  } else if (uKind < 3.5) {
    col = abs(lat) > 1.32
      ? float3(0.94, 0.90, 0.87)
      : mix(float3(0.43, 0.16, 0.09), float3(0.83, 0.45, 0.26), fbm5(s * 2.4));
  } else if (uKind < 4.5) {
    float nn = fbm3(s * 3.0);
    col = mix(float3(0.58, 0.40, 0.27), float3(0.91, 0.81, 0.65), (sin(lat * 16.0 + nn * 3.4) + 1.0) * 0.5);
    float dd = length(float3(s.x - 0.33, (s.y + 0.37) * 2.0, s.z - 0.86));
    if (dd < 0.22) {
      col = mix(col, float3(0.77, 0.36, 0.23), 1.0 - dd / 0.22);
    }
  } else {
    col = mix(float3(0.75, 0.64, 0.44), float3(0.93, 0.86, 0.67),
      (sin(lat * 12.0 + fbm3(s * 2.0) * 1.5) + 1.0) * 0.5);
  }

  float3 c3 = col * (uAmb + l * 1.08);
  if (uKind < 0.5) {
    float cw = 0.03 + l;
    c3 = mix(c3, float3(cw, cw, cw * 1.03), cloud);
    float3 hv = normalize(uLight + float3(0.0, 0.0, 1.0));
    float spec = pow(max(0.0, dot(n, hv)), 46.0) * (1.0 - cloud) * 0.8 * l * water;
    c3 += float3(0.9, 0.94, 1.0) * spec;
    float night = clamp(1.0 - (dif + 0.02) / 0.2, 0.0, 1.0);
    c3 += float3(1.0, 0.73, 0.41) * night * lights * (1.0 - cloud) * 0.95;
  }
  c3 += uAtm * pow(1.0 - nz, 2.4) * (0.2 + l * 0.95) * uAtmK;

  float a = clamp((1.0 - sqrt(d)) * uRadius * 1.5, 0.0, 1.0) * uAlpha;
  return half4(half3(clamp(c3, 0.0, 1.0)) * a, a);
}
`;
