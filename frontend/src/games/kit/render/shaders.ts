/** The tables' shaders, from the approved `poker-motor` mockup (render.js), with the 21's look
 * (`21-motor`) as options the poker leaves off: uSpecK under 1 says the camera looks straight down,
 * uPrintR lays a printed sheet on the felt, a card's negative burn scorches it. The mesh shader
 * switches on the material id (mesh.ts). Passes: the lamp's shadow map, opaque meshes,
 * glass that refracts the opaque image, particles, light in the smoke, bloom, and the post. */

export const NOISE = `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a*vnoise(p); p = p*2.03 + 17.1; a *= .5; } return s; }
float fbm3(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 3; i++){ s += a*vnoise(p); p = p*2.03 + 17.1; a *= .5; } return s * 1.14; }
vec2 voro(vec2 p){ vec2 n = floor(p), f = fract(p); float md = 8., md2 = 8.; float id = 0.;
  for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++){ vec2 g = vec2(i,j); vec2 o = hash22(n+g); vec2 r = g+o-f; float d = dot(r,r);
    if (d < md) { md2 = md; md = d; id = hash12(n+g); } else if (d < md2) md2 = d; }
  return vec2(sqrt(md2) - sqrt(md), id); }
`;

export const VS_MESH = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec2 aUv; layout(location=3) in float aMat;
layout(location=4) in vec4 iP; layout(location=5) in vec4 iQ; layout(location=6) in vec4 iA; layout(location=7) in vec4 iB;
uniform vec4 uCam;        // centre x, centre y (world screen units), px per unit, roll
uniform vec2 uRes, uShake;
uniform float uSE, uCE;
uniform mat4 uLightVP;
uniform int uPass;        // 0 camera, 1 lamp (shadow map)
out vec3 vW; out vec3 vN; out vec2 vUv; flat out float vMat; out vec4 vA; out vec4 vB; out vec4 vSh; out vec3 vLoc;
vec3 qrot(vec4 q, vec3 v){ return v + 2.*cross(q.xyz, cross(q.xyz, v) + q.w*v); }
void main(){
  vec3 p = aPos, n = aNrm;
  float m = aMat;
  if (m == 4. || m == 5.) {                  // a card curls along its width (held, peeked)
    float hx = p.x / 0.31, b = iA.z;
    p.y += b * hx*hx * 0.07;
    n = normalize(n + vec3(-b * 2.*hx/0.31*0.07 * sign(n.y), 0., 0.));
  }
  if (m == 21.) p.y *= iA.z;                  // sand: the instance sets the level
  if (m == 24.) p.x *= iA.z;                  // a stamp: its word's aspect
  vec3 w = iP.xyz + qrot(iQ, p * iP.w);
  vW = w; vN = qrot(iQ, n); vUv = aUv; vMat = m; vA = iA; vB = iB; vLoc = p;
  vSh = uLightVP * vec4(w, 1.);
  if (uPass == 1) { gl_Position = vSh; return; }
  vec2 s = vec2(w.x, w.z*uSE + w.y*uCE);
  float d = w.z*uCE - w.y*uSE;
  vec2 px = (s - uCam.xy) * uCam.z;
  float c = cos(uCam.w), sn = sin(uCam.w);
  px = mat2(c, sn, -sn, c) * px + uShake;
  gl_Position = vec4(px.x / (uRes.x*.5), px.y / (uRes.y*.5), d / 30., 1.);
}`;

export const LIGHTING = `
uniform vec3 uLamp; uniform float uLampI; uniform vec2 uCone; uniform vec3 uLampC;
uniform float uSE, uCE, uTime, uPx, uUp, uAmb, uDim;
uniform vec4 uSpot;                  // world x, z, radius, strength: the winner's spotlight
uniform vec4 uMint;                  // chaos light: world position, strength
uniform float uSpecK;                // the lamp's highlights: 1, or less when the camera looks straight down onto flat faces
vec3 mintAt(vec3 P, vec3 N){
  if (uMint.w <= 0.001) return vec3(0.);
  vec3 d = uMint.xyz - P; float dist = length(d);
  return vec3(0.18, 1.0, 0.80) * uMint.w * 5. / (dist*dist + 3.) * (0.35 + 0.65*max(dot(N, d/dist), 0.));
}
uniform highp sampler2DShadow uShadow; uniform float uShTexel; uniform int uShadowOn;
#define VDIR normalize(vec3(0., uSE, -uCE))
const vec2 POIS[8] = vec2[8](vec2(-0.613,0.617), vec2(0.170,-0.040), vec2(-0.299,0.791), vec2(0.645,0.493), vec2(-0.651,-0.717), vec2(0.421,-0.743), vec2(-0.818,-0.060), vec2(0.870,-0.239));
float shadowAt(vec4 sh, float soft){
  if (uShadowOn == 0) return 1.;
  vec3 p = sh.xyz / sh.w * 0.5 + 0.5;
  if (p.x < 0. || p.x > 1. || p.y < 0. || p.y > 1. || p.z > 1.) return 1.;
  float s = 0.; float r = uShTexel * soft;
  for (int i = 0; i < 4; i++) s += texture(uShadow, vec3(p.xy + POIS[i * 2 + 1]*r, p.z - 0.0009));
  return s / 4.;
}
float gSpot = 1.;
// the lamp: a shaded bulb above the table, its light a soft pool
float lampAt(vec3 P, out vec3 L){
  vec3 d = uLamp - P; float dist = length(d); L = d / dist;
  float cone = smoothstep(uCone.x, uCone.y, L.y);
  float k = uLampI * cone * 95. / (dist*dist + 30.);
  // the spotlight of a ceremony: everything but the circle falls dark
  gSpot = 1.;
  if (uSpot.w > 0.) { float r = length(P.xz - uSpot.xy); gSpot = mix(1., 0.12 + 1.6*smoothstep(uSpot.z*1.3, uSpot.z*0.7, r), uSpot.w); k *= gSpot; }
  return k;
}
float D_GGX(float nh, float a){ float a2 = a*a; float d = nh*nh*(a2 - 1.) + 1.; return a2 / (3.14159 * d*d + 1e-5); }
vec3 specGGX(vec3 N, vec3 L, vec3 V, float rough, vec3 F0){
  vec3 H = normalize(L + V); float nh = max(dot(N,H),0.), nl = max(dot(N,L),0.), nv = max(dot(N,V),1e-3), vh = max(dot(V,H),0.);
  float a = max(rough*rough, 0.002); float D = D_GGX(nh, a); float k = a*0.5;
  float G = nl/(nl*(1.-k)+k) * nv/(nv*(1.-k)+k);
  vec3 F = F0 + (1. - F0)*pow(1. - vh, 5.);
  return D*G*F / (4.*nv*max(nl, 1e-3)) * nl * uSpecK;
}
// what glossy things reflect: a dark salon, the lamp's shade glowing above, two soft tall panels, the green table below
vec3 envSalon(vec3 R, float rough){
  vec3 c = vec3(0.008,0.010,0.009);
  vec3 toLamp = normalize(uLamp - vec3(0., 0.5, 0.));
  float l = max(dot(R, toLamp), 0.);
  float sharp = mix(400., 12., rough);
  c += uLampC * (pow(l, sharp) * mix(9., 0.6, rough) * (uSpecK < 0.99 ? 0.02 : 1.) + pow(l, 6.) * 0.18) * uLampI;   // seen from above, flat faces would mirror the lamp itself
  c += uLampC * smoothstep(0.55, 0.95, R.y) * 0.10 * uLampI;                                    // the shade's warm inside
  float band = smoothstep(-0.1, 0.2, R.y) * smoothstep(0.75, 0.40, R.y);
  c += vec3(0.42,0.38,0.31) * band * (smoothstep(0.35, 0.6, R.x)*smoothstep(0.95, 0.72, R.x) + 0.6*smoothstep(-0.35, -0.6, R.x)*smoothstep(-0.95, -0.74, R.x)) * mix(0.55, 0.12, rough);
  c += vec3(0.02,0.08,0.045) * smoothstep(0.0, -0.6, R.y) * 0.8;                                // the felt below
  return c;
}
`;

export const FS_MESH = `#version 300 es
precision highp float;
in vec3 vW; in vec3 vN; in vec2 vUv; flat in float vMat; in vec4 vA; in vec4 vB; in vec4 vSh; in vec3 vLoc;
layout(location=0) out vec4 o;
uniform sampler2D uCards, uChips, uLabels, uStamp, uDetail, uLeather;
uniform vec3 uChipBody[5], uChipIns[5];
uniform vec2 uChipGrid;              // the chip atlas's cells across and down
uniform vec2 uCardGrid;              // the card atlas's cells across and down (8 x 8; the 21's 12 x 8)
uniform vec2 uAB;                    // the felt's semi-axes
uniform float uExp;                  // the outline's exponent: 2 an ellipse, more a rounded rectangle
uniform vec4 uMarks[12]; uniform int uMarkN;   // marks on the felt: x, z, radius, kind+strength
uniform float uStampK;               // the stamp's bevel light sweep
uniform sampler2D uPrint, uPrintOld; uniform vec4 uPrintR; uniform float uPrintMix;   // the felt's printing (r gold ink, g mint light) over a world rect x, z, w, h (w 0: none), and how far the old sheet has burned into the new one
${NOISE}
${LIGHTING}
vec3 srgb(vec3 c){ return pow(c, vec3(2.2)); }
// atlases are sampled a little sharper than the mip chain would (print on cards and chips must read crisp)
vec4 cell(sampler2D t, vec2 uv, float idx, vec2 grid){ vec2 c = vec2(mod(idx, grid.x), floor(idx / grid.x)); return texture(t, (c + clamp(uv, 0.002, 0.998)) / grid, -0.8); }
// signed distance to the felt's ellipse (negative inside), close to exact near the edge
float feltSd(vec2 p){ vec2 q = abs(p) / uAB; float f = pow(q.x, uExp) + pow(q.y, uExp) - 1.; vec2 g = uExp * vec2(pow(q.x, uExp - 1.) / uAB.x, pow(q.y, uExp - 1.) / uAB.y); return f / max(length(g), 1e-4); }

vec3 woodAlbedo(vec2 q, float along){
  // dark rosewood: wavy figure, a reddish heart, open pores
  vec2 g = vec2(along * 0.9, q.y * 7.);
  float warp = fbm3(g * vec2(0.25, 0.9) + 3.1) * 2.4;
  float fig = fract(g.y * 0.55 + warp + 0.2 * sin(g.x * 0.7));
  float ring = smoothstep(0.0, 0.18, fig) * smoothstep(0.65, 0.32, fig);
  float pore = vnoise(vec2(along * 140., q.y * 4.));
  vec3 dark = vec3(0.020, 0.0065, 0.0045), mid = vec3(0.075, 0.026, 0.015), red = vec3(0.12, 0.035, 0.018);
  vec3 b = mix(mid, dark, ring * 0.85);
  b = mix(b, red, smoothstep(0.55, 0.9, vnoise(g * 0.6 + 7.)) * 0.5);
  return b * (0.82 + 0.3 * pore);
}

void main(){
  vec3 N = normalize(vN);
  vec3 V = VDIR;
  float m = vMat;
  vec3 L; float atten = lampAt(vW, L);
  float soft = (m == 0. || m == 2. || m == 3.) ? 2.2 : 1.4;
  float sh = m == 18. ? 1. : shadowAt(vSh, soft);
  float lit = atten * sh;
  bool topDown = uSpecK < 0.99;
  vec3 col = vec3(0.); float alpha = 1.; float reflK = 0.05;
  vec3 amb = vec3(0.010, 0.013, 0.012) * uAmb;
  vec3 up = vec3(0.08, 1.0, 0.82) * uUp;                       // the inverted hand: a mint light from under the table
  float upK = max(-N.y, 0.) * 0.6 + (1. - abs(N.y)) * 0.25;

  if (m == 0.) {
    // ---- felt: wool with visible fibre, a gold betting line, marks
    vec2 q = vW.xz;
    vec4 dt = texture(uDetail, q * 0.5), dt2 = texture(uDetail, q * 0.025 + 0.31);
    float f1 = dt.r, f2 = dt.g, f3 = 0.5 + (dt2.g - 0.5) * 0.6, fib = dt.b;
    vec3 base = vec3(0.010, 0.074, 0.036) * (0.86 + 0.20*f2 + 0.16*(f3 - 0.5)) * (0.92 + 0.16*f1);
    base = mix(base, vec3(0.022, 0.12, 0.062), fib * 0.35);
    vec3 Nf = normalize(vec3((f1 - 0.5) * 0.25, 1., (dt.a - 0.5) * 0.25));
    float sd = feltSd(q);
    // a fine printed gold line inside the edge
    float lineD = abs(sd + 0.62) - 0.011;
    float ink = smoothstep(uPx * 1.2, -uPx * 0.6, lineD);
    // the table's printing: gold ink laid into the nap, and the chaos's mint light shining through its letters
    vec4 pr = vec4(0.); float prEmber = 0., prFlare = 0.;
    if (uPrintR.z > 0.) {
      vec2 puv = vec2((q.x - uPrintR.x) / uPrintR.z, 1. - (q.y - uPrintR.y) / uPrintR.w);
      float inPr = step(0., puv.x) * step(puv.x, 1.) * step(0., puv.y) * step(puv.y, 1.);
      pr = texture(uPrint, puv) * inPr;
      // a rule changes: the old letters burn away along a ragged front and the new ones show through it
      if (uPrintMix < 0.999) {
        vec4 po = texture(uPrintOld, puv) * inPr;
        float diff = smoothstep(0.02, 0.2, abs(po.r - pr.r) + abs(po.g - pr.g));
        float nb = fbm3(q * 1.6 + 4.3) * 0.8 + 0.2 * vnoise(q * 11.);
        float front = uPrintMix * 1.5 - 0.25;
        float burnt = smoothstep(front + 0.015, front - 0.035, nb);
        prEmber = smoothstep(0.07, 0.0, abs(nb - front)) * max(po.r, po.g) * diff;
        prFlare = smoothstep(0.16, 0.0, front - nb) * burnt * pr.g * diff;
        pr = mix(po, pr, burnt);
      }
      ink = max(ink, pr.r * (0.82 + 0.18 * fib));
    }
    // the wear of the lamp's pool: the nap a touch lighter where hands rest, darker toward the rail
    base *= 1. - 0.25 * smoothstep(-0.9, 0.0, sd);
    float nl = max(dot(Nf, L), 0.) * 0.8 + 0.2;
    col = base * (lit * nl + 0.0) + amb * base * 6.;
    col += uLampC * lit * fib * 0.012;                                             // stray fibres catch the light
    vec3 goldInk = vec3(0.55, 0.40, 0.12);
    col = mix(col, goldInk * (lit * 0.9 + 0.02) + specGGX(vec3(0,1,0), L, V, 0.35, vec3(0.8,0.6,0.25)) * lit * 0.5, ink * 0.85);
    if (uPrintR.z > 0.) {
      col = mix(col, vec3(0.05, 0.55, 0.40) * (lit * 0.55 + 0.05) + vec3(0.06, 0.62, 0.46) * 0.18, pr.g * 0.92);   // the mint letters: their own light, no halo
      col += vec3(2.4, 0.85, 0.22) * prEmber * 1.6 + vec3(0.25, 2.0, 1.5) * prFlare;
    }
    // marks laid on the felt: scorched suit, light rings, mint glow
    for (int i = 0; i < 12; i++) { if (i >= uMarkN) break; vec4 mk = uMarks[i];
      float r = length(q - mk.xy) / mk.z; float kind = floor(mk.w); float k = fract(mk.w) * 1.25;
      if (kind == 1.) { col += vec3(1.6, 1.15, 0.5) * exp(-r*r*3.) * k * 0.6; }                          // a warm light on the felt
      else if (kind == 2.) { col += vec3(0.25, 1.4, 1.1) * exp(-r*r*2.5) * k * 0.5; }                     // mint
      else if (kind == 3.) { float ring = exp(-pow((r - 1.)*7., 2.)); col *= 1. - 0.35*ring*k; col += vec3(0.02,0.06,0.04)*ring*k; }  // a dent ring
      else if (kind == 4.) { col *= 1. - k * 0.62 * exp(-r*r*2.2); }                                                                 // the soft shadow of a lifted card
    }
    // mint from under the felt (inverted hand)
    col += up * (base * 3.0 + 0.030) * (0.55 + 0.7*f3) + up * 0.02 * fib;
    reflK = 0.14;
  } else if (m == 2.) {
    // ---- padded bordeaux leather with two stitched seams
    vec4 lt = texture(uLeather, vec2(vUv.x * 46., vUv.y * 9.) / 32.);
    vec2 cl = vec2(lt.r * 0.5, lt.g);
    float pebble = smoothstep(0.0, 0.12, cl.x);
    vec3 Nl = normalize(N + vec3(0., (1. - pebble) * -0.15, 0.) + (vec3(lt.b, 0., lt.a) - 0.5) * 0.12);
    vec3 base = vec3(0.105, 0.006, 0.014) * (0.85 + 0.25 * cl.y) * mix(0.82, 1., pebble);
    float v = vUv.y;
    float seam = smoothstep(0.012, 0.0, abs(v - 0.10)) + smoothstep(0.012, 0.0, abs(v - 0.90));
    float dash = smoothstep(0.35, 0.45, fract(vUv.x * 13.)) * smoothstep(0.95, 0.85, fract(vUv.x * 13.));
    float stitch = (smoothstep(0.009, 0.003, abs(v - 0.085)) + smoothstep(0.009, 0.003, abs(v - 0.915))) * dash;
    base *= 1. - 0.55 * seam;
    float nl = max(dot(Nl, L), 0.);
    col = base * (lit * nl + amb.g * 4.) + specGGX(Nl, L, V, 0.36, vec3(0.04)) * lit * uLampC * 0.9;
    col += envSalon(reflect(-V, Nl), 0.5) * 0.06;
    col = mix(col, vec3(0.62, 0.48, 0.25) * (lit * max(dot(N, L), 0.) + 0.02), stitch * 0.9);
    col += up * base * upK * 3.; reflK = 0.06;
  } else if (m == 1. || m == 9.) {
    // ---- brass, polished, faintly brushed
    float brush = vnoise(vec2(vUv.x * 300., vUv.y * 6.)) * 0.6 + vnoise(vW.xz * 40.) * 0.4;
    vec3 F0 = m == 9. ? vec3(1.0, 0.80, 0.40) : vec3(0.95, 0.74, 0.40);
    float rough = 0.22 + 0.08 * brush;
    vec3 R = reflect(-V, N);
    vec3 hl = specGGX(N, L, V, rough, F0) * lit * uLampC;
    if (topDown) hl = min(hl, vec3(0.9));
    col = F0 * envSalon(R, rough) * (0.85 + 0.3 * brush) + hl + F0 * lit * max(dot(N, L), 0.) * 0.10;
    col += up * F0 * upK * 1.2; reflK = 0.22;
  } else if (m == 3. || m == 22.) {
    // ---- rosewood under a clear lacquer (22: ebony)
    vec2 q = vec2(vUv.x, vUv.y);
    float along = vUv.y > 1.5 ? vUv.x : (abs(vW.y) > 0.5 ? vW.y * 3. : vUv.x);
    vec3 base = m == 22. ? vec3(0.010, 0.008, 0.007) : woodAlbedo(vec2(vUv.x, vW.y + vUv.y + vW.x*0.13), along + vW.z * 0.1);
    if (vUv.y < 0.5 && abs(N.y) > 0.9) base = woodAlbedo(vec2(vW.x * 0.6, vW.z * 0.25), vW.x * 1.7 + vW.z * 0.4);
    float nl = max(dot(N, L), 0.);
    vec3 R = reflect(-V, N);
    float F = 0.04 + 0.96 * pow(1. - max(dot(N, V), 0.), 5.);
    col = base * (lit * nl + amb.r * 3.) + specGGX(N, L, V, 0.10, vec3(0.04)) * lit * uLampC + envSalon(R, 0.08) * F * 1.4;
    col += up * base * upK * 2.;
  } else if (m == 4. || m == 5.) {
    // ---- a card: coated ivory stock, rounded corners
    vec2 uv = vUv;
    vec2 cq = abs(uv - 0.5) * vec2(0.62, 0.87); vec2 cc = cq - (vec2(0.31, 0.435) - 0.045);
    float corner = length(max(cc, 0.)) - 0.045;
    if (corner > 0.) discard;
    bool front = m == 4.;
    vec4 t = cell(uCards, uv, front ? vA.x : vA.y, uCardGrid);
    vec3 alb = srgb(t.rgb);
    float burn = vB.w;
    if (!front && burn > 1.) {
      // the Raio-X's glass, for its owner's eyes only, from any camera: burn in (1, 2] frosts the back at
      // burn - 1 (so a face-up Coringa's burn never frosts its back), the face behind it in mint
      vec2 fc = vec2(mod(vA.x, uCardGrid.x), floor(vA.x / uCardGrid.x));
      vec3 face = srgb(texture(uCards, (fc + clamp(uv, 0.01, 0.99)) / uCardGrid, 0.6).rgb);
      float frost = vnoise(uv * vec2(62., 86.)) * 0.55 + vnoise(uv * vec2(19., 27.) + 4.) * 0.45;
      float inkK = 1. - smoothstep(0.3, 0.8, dot(face, vec3(0.33)));
      vec3 glass = vec3(0.035, 0.13, 0.115) + vec3(0.05, 0.11, 0.1) * frost + alb * 0.12;
      alb = mix(alb, mix(glass, vec3(0.42, 1.0, 0.84), inkK * 0.9), burn - 1.);
    } else if (topDown && !front && vB.w > 0.) {
      // Carta virada for my eyes only: the back turns to frosted glass, the face behind it in mint (blurred by the frost)
      vec2 fc = vec2(mod(vA.x, uCardGrid.x), floor(vA.x / uCardGrid.x));
      vec3 face = srgb(texture(uCards, (fc + clamp(uv, 0.01, 0.99)) / uCardGrid, 0.6).rgb);
      float frost = vnoise(uv * vec2(62., 86.)) * 0.55 + vnoise(uv * vec2(19., 27.) + 4.) * 0.45;
      // dark frosted glass; the face's ink shows through it in mint, its ivory stays glass
      float inkK = 1. - smoothstep(0.3, 0.8, dot(face, vec3(0.33)));
      vec3 glass = vec3(0.035, 0.13, 0.115) + vec3(0.05, 0.11, 0.1) * frost + alb * 0.12;
      alb = mix(alb, mix(glass, vec3(0.42, 1.0, 0.84), inkK * 0.9), vB.w);
    }
    // the wild card burns from its edges in mint fire and shows the joker under it
    if (front && burn > 0.) {
      float n = fbm(uv * 5. + vA.x) * 0.6 + length(uv - 0.5) * 0.7;
      float front_ = burn * 1.5 - 0.1;
      vec4 j = cell(uCards, uv, 53., uCardGrid);
      float under = smoothstep(front_ - 0.02, front_ - 0.08, n);
      alb = mix(alb, srgb(j.rgb), under);
      float edge = smoothstep(0.07, 0.0, abs(n - front_ + 0.04)) * step(burn, 0.98);
      alb = mix(alb, vec3(0.02, 0.012, 0.03), smoothstep(0.0, 0.05, n - front_ + 0.11) * smoothstep(0.12, 0.05, n - front_ + 0.11) * 0.8);
      col += vec3(0.2, 3.2, 2.4) * edge;
    }
    // a negative burn is the cursed card's scorch: its rim chars inward, a mint ember along the char (depth = -burn)
    if (front && burn < 0.) {
      float sk = -burn;
      float n = fbm(uv * 4. + vA.x * 0.37) * 0.45 + max(abs(uv.x - 0.5) * 1.25, abs(uv.y - 0.5) * 1.1);
      float fr = 0.9 - sk * 0.12;
      alb = mix(alb, vec3(0.025, 0.018, 0.02), smoothstep(fr - 0.03, fr + 0.05, n));
      alb = mix(alb, alb * vec3(0.62, 0.5, 0.4), smoothstep(fr - 0.14, fr, n) * 0.6);
      col += vec3(0.2, 2.6, 1.9) * smoothstep(0.035, 0.0, abs(n - fr)) * sk;
    }
    // a negative burn on a face-down card is the Queima's singe: the back's rim chars inward with a mint
    // ember, as the cursed card's front does (the 21's face-down cards, seen from above, never singe)
    if (!front && !topDown && burn < 0.) {
      float sk = -burn;
      float n = fbm(uv * 4. + vA.y * 0.37) * 0.45 + max(abs(uv.x - 0.5) * 1.25, abs(uv.y - 0.5) * 1.1);
      float fr = 0.9 - sk * 0.12;
      alb = mix(alb, vec3(0.025, 0.018, 0.02), smoothstep(fr - 0.03, fr + 0.05, n));
      alb = mix(alb, alb * vec3(0.62, 0.5, 0.4), smoothstep(fr - 0.14, fr, n) * 0.6);
      col += vec3(0.2, 2.6, 1.9) * smoothstep(0.035, 0.0, abs(n - fr)) * sk;
    }
    vec3 Nc = N;
    if (vB.y > 0.5 && gSpot < 1.) lit /= max(gSpot, 0.1);     // a winning card keeps its light under the ceremony's spot
    if (dot(Nc, V) < 0.) Nc = -Nc;
    float nl = max(dot(Nc, L), 0.);
    // a dark rim at the edge: the stock's thickness
    float rimE = smoothstep(-0.006, 0.0, corner) + smoothstep(0.012, 0.0, min(min(uv.x, 1.-uv.x)*0.62, min(uv.y, 1.-uv.y)*0.87));
    col += alb * (lit * nl * 0.92 + amb.g * 5. + max(vA.w, 0.) * 0.45) * (1. - 0.25 * clamp(rimE, 0., 1.));
    if (topDown) col += min(specGGX(Nc, L, V, 0.45, vec3(0.045)) * lit * uLampC * 0.35, vec3(0.05));   // from above the coat's highlight would wash the ink out
    else col += specGGX(Nc, L, V, 0.30, vec3(0.045)) * lit * uLampC * 1.1;
    // coated stock: a broad soft sheen, never a mirror of the lamp that would wash the ink out
    col += min(envSalon(reflect(-V, Nc), 0.95), vec3(0.4)) * 0.03;
    // highlights: a gold glow (winning cards), a mint glow (the wild card)
    float rimG = smoothstep(0.03, 0.0, min(min(uv.x, 1.-uv.x)*0.62, min(uv.y, 1.-uv.y)*0.87));
    col += vec3(0.85, 0.62, 0.24) * (rimG * 1.1 + 0.06) * vB.y;
    col += vec3(0.18, 1.0, 0.8) * (rimG * 1.2 + 0.05) * vB.z;
    if (topDown) col = mix(col, col * vec3(1.0, 0.8, 0.46) + vec3(0.16, 0.1, 0.02), clamp(vB.y - 0.45, 0., 0.8) * 0.75);   // a strong gold reads as a gold card, not as a white one
    col += up * alb * upK * 0.8; reflK = topDown ? 0.06 : 0.3;
    if (vA.w < 0.) {                              // a card stepping back into the dark (seen from above the ivory runs hot)
      if (topDown) { float dk = max(0.06, 1. + vA.w * 1.6); col *= dk * dk; }
      else col *= 1. + vA.w;
    }
    alpha = vB.x;
  } else if (m == 6.) {
    // ---- clay chip face, the art embossed by its own tones
    vec4 t = cell(uChips, vUv, vA.x, uChipGrid);
    vec3 alb = srgb(t.rgb);
    float lum = dot(t.rgb, vec3(0.3, 0.59, 0.11));
    vec3 Nb = normalize(N + vec3(dFdx(lum), 0., -dFdy(lum)) * 2.0 * vec3(1., 0., 1.));
    float clay = vnoise(vUv * 160.) * 0.06;
    float nl = max(dot(Nb, L), 0.);
    col = alb * (lit * nl * (0.94 + clay) + amb.g * 5.) + specGGX(Nb, L, V, 0.42, vec3(0.04)) * lit * uLampC * 0.8 + envSalon(reflect(-V, Nb), 0.6) * 0.04;
    col += up * alb * upK;
    col += alb * vA.z;                              // its own light: the 21's tray lies out of the lamp's cone
    alpha = vB.x;
  } else if (m == 7.) {
    // ---- the chip's edge: body colour with the six inserts, a fine ribbing
    int d = int(vA.x + 0.5);
    float a = vUv.x * 6.;                           // six inserts round the edge
    float ins = smoothstep(0.20, 0.18, abs(fract(a + 0.5) - 0.5));
    vec3 alb = srgb(mix(uChipBody[d], uChipIns[d], ins));
    float rib = 0.9 + 0.1 * sin(vUv.x * 600.);
    float nl = max(dot(N, L), 0.);
    col = alb * rib * (lit * nl + amb.g * 5.) + specGGX(N, L, V, 0.45, vec3(0.04)) * lit * uLampC * 0.6;
    col += up * alb * upK;
    alpha = vB.x;
  } else if (m == 10.) {
    // ---- the dealer's ivory disc, the blinds' bordeaux lacquer discs, a token (top printed from the chip atlas)
    bool top = N.y > 0.5 && vLoc.y > 0.02;
    vec3 alb = vA.y > 0.5 ? vec3(0.13, 0.008, 0.018) : vec3(0.82, 0.76, 0.62);
    if (top) { vec4 t = cell(uChips, vUv, vA.x, uChipGrid); alb = srgb(t.rgb); }
    float nl = max(dot(N, L), 0.);
    float rough = vA.y > 0.5 ? 0.12 : 0.30;
    col = alb * (lit * nl + amb.g * 5.) + specGGX(N, L, V, rough, vec3(0.04)) * lit * uLampC + envSalon(reflect(-V, N), rough) * 0.15;
    col += up * alb * upK;
    alpha = vB.x;
  } else if (m == 11. || m == 12.) {
    // ---- black or bordeaux lacquer
    vec3 alb = m == 11. ? vec3(0.006, 0.007, 0.007) : vec3(0.10, 0.006, 0.014);
    float nl = max(dot(N, L), 0.);
    vec3 R = reflect(-V, N);
    float F = 0.04 + 0.96 * pow(1. - max(dot(N, V), 0.), 5.);
    col = alb * (lit * nl + amb.g * 4.) + specGGX(N, L, V, 0.07, vec3(0.05)) * lit * uLampC + envSalon(R, 0.05) * (F * 1.6 + 0.04);
    col += up * upK * 0.05;
  } else if (m == 13.) {
    // ---- the medallion's portrait: the label atlas (a monogram until the portraits arrive), under a glass coat
    vec4 t = texture(uLabels, (vec2(mod(vA.x, 4.), floor(vA.x / 4.)) * 256. + vec2(0., 768.) + vUv * 256.) / vec2(1024., 1280.));
    vec3 alb = srgb(t.rgb);
    float nl = max(dot(N, L), 0.) * 0.7 + 0.3;
    if (topDown) col = alb * (min(lit, 2.5) * nl * 0.9 + 0.26 + 0.14 * min(lit, 2.5)) + min(specGGX(N, L, V, 0.10, vec3(0.04)) * lit * uLampC * 0.6, vec3(0.06)) + envSalon(reflect(-V, N), 0.06) * 0.08;
    else col = alb * (lit * nl * 0.9 + 0.26 + 0.14 * lit) + specGGX(N, L, V, 0.10, vec3(0.04)) * lit * uLampC * 0.6 + envSalon(reflect(-V, N), 0.06) * 0.08;
    col *= 1. - vB.z * 0.75;                       // a folded or eliminated seat dims
    col += vec3(1.4, 1.0, 0.45) * vB.y * 0.25;     // the seat on turn: its portrait glows warm
  } else if (m == 14.) {
    // ---- the brass name plate, letters cut and filled with black enamel
    vec2 lu = (vec2(mod(vA.x, 2.), floor(vA.x / 2.)) * vec2(512., 128.) + vec2(vUv.x * 512., vUv.y * 128.)) / vec2(1024., 1280.);
    float cut = texture(uLabels, lu).a;
    vec3 F0 = vec3(0.96, 0.70, 0.30);
    float brush = vnoise(vec2(vUv.x * 500., vUv.y * 8.));
    vec3 R = reflect(-V, N);
    // a brushed plate: a warm sheen that runs across it, darker at its ends
    float sheen = exp(-pow((vUv.x - 0.35 - 0.1 * sin(uTime * 0.2)) * 2.4, 2.));
    vec3 brass = F0 * (0.10 + 0.22 * sheen + 0.10 * brush) * (0.6 + lit * 0.8) + min(specGGX(N, L, V, 0.48, F0) * lit, vec3(0.3)) * uLampC + F0 * lit * max(dot(N, L), 0.) * 0.3;
    float lip = clamp(cut - texture(uLabels, lu + vec2(0., 1.2 / 1280.)).a, 0., 1.);
    vec3 enamel = vec3(0.012, 0.010, 0.010) + specGGX(N, L, V, 0.2, vec3(0.04)) * lit * 0.4;
    col = mix(brass, enamel, cut * 0.95) + F0 * lip * lit * 0.8;
    col *= 1. - vB.z * 0.55;
    col += F0 * vB.y * 0.22;
  } else if (m == 15.) {
    // ---- black onyx with pale veins, polished
    float vein = smoothstep(0.035, 0.0, abs(fbm(vW.xz * 4. + vW.y * 3.) - 0.5));
    vec3 alb = mix(vec3(0.010, 0.014, 0.012), vec3(0.20, 0.22, 0.20), vein * 0.6);
    vec3 R = reflect(-V, N); float F = 0.04 + 0.96 * pow(1. - max(dot(N, V), 0.), 5.);
    col = alb * (lit * max(dot(N, L), 0.) + amb.g * 4.) + specGGX(N, L, V, 0.08, vec3(0.05)) * lit * uLampC + envSalon(R, 0.06) * (F * 1.5 + 0.05);
  } else if (m == 16.) {
    // ---- the cigar: a maduro wrapper with fine veins
    float vein = smoothstep(0.03, 0.0, abs(fract(vUv.x * 7. + fbm(vUv * vec2(3., 12.)) * 0.8) - 0.5));
    vec3 alb = vec3(0.07, 0.032, 0.014) * (0.8 + 0.4 * fbm(vUv * vec2(10., 30.))) * (1. - 0.25 * vein);
    col = alb * (lit * max(dot(N, L), 0.) + amb.g * 4.) + specGGX(N, L, V, 0.5, vec3(0.04)) * lit * uLampC * 0.5;
  } else if (m == 25.) {
    // ---- cigarette paper: off-white, a faint laid line
    float laid = 0.94 + 0.06 * sin(vUv.x * 900.);
    vec3 alb = vec3(0.86, 0.84, 0.78) * laid;
    col = alb * (lit * max(dot(N, L), 0.) * 0.9 + amb.g * 5. + 0.02) + specGGX(N, L, V, 0.6, vec3(0.03)) * lit * uLampC * 0.4;
  } else if (m == 26.) {
    // ---- the lit end: an ember that breathes
    float br = 0.75 + 0.25 * sin(uTime * 2.3) * sin(uTime * 1.3 + 1.);
    col = vec3(1.8, 0.42, 0.06) * br * (0.6 + 0.4 * vnoise(vUv * 30. + uTime * 2.));
  } else if (m == 27.) {
    // ---- grey ash, with a warm edge toward the ember
    vec3 ash = vec3(0.30, 0.29, 0.27) * (0.55 + 0.6 * vnoise(vUv * vec2(40., 12.)));
    col = ash * (lit * max(dot(N, L), 0.) + amb.g * 4. + 0.01) + vec3(0.9, 0.2, 0.03) * smoothstep(0.3, 0.0, vUv.y) * 0.4;
  } else if (m == 17.) {
    // ---- ash and the lit foot
    float t = vLoc.y;   // the lathe's height: below 0 the ash and the ember
    vec3 ash = vec3(0.22, 0.21, 0.2) * (0.6 + 0.6 * vnoise(vUv * 40.));
    col = ash * (lit * max(dot(N, L), 0.) + amb.g * 4.);
    float glow = smoothstep(-0.03, 0.0, t) * (0.6 + 0.4 * sin(uTime * 3.1) * sin(uTime * 1.7 + 1.));
    col += vec3(2.2, 0.55, 0.08) * glow * (0.5 + 0.5 * vnoise(vUv * 30. + uTime));
  } else if (m == 18.) {
    // ---- the room's carpet: a dark deco fan pattern, barely there
    vec2 q = vW.xz * 0.35;
    vec2 c = fract(q) - 0.5; float r = length(c - vec2(0., -0.5));
    float fan = smoothstep(0.02, 0.0, abs(fract(atan(c.x, c.y + 0.5) * 3.) - 0.5) - 0.44) * step(r, 0.5) + smoothstep(0.02, 0.0, abs(r - 0.48));
    vec3 alb = mix(vec3(0.010, 0.004, 0.005), vec3(0.022, 0.016, 0.008), fan * 0.35);
    col = alb * (lit * 0.9 + 0.003);
  } else if (m == 19.) {
    // ---- the cigar band: gold foil on bordeaux paper
    float g = step(0.5, fract(vUv.y * 3.)) ;
    vec3 alb = mix(vec3(0.12, 0.008, 0.015), vec3(0.8, 0.6, 0.25), g);
    col = alb * (lit * max(dot(N, L), 0.) + 0.01) + specGGX(N, L, V, g > 0.5 ? 0.2 : 0.5, g > 0.5 ? vec3(0.9, 0.7, 0.35) : vec3(0.04)) * lit * uLampC;
  } else if (m == 28.) {
    // ---- white silk: a soft sheen along the folds, light through it at the edges
    vec3 Ns = N.y < 0. ? -N : N;   // both faces of the sheet
    vec3 alb = vec3(0.92, 0.91, 0.86);
    float nl = max(dot(Ns, L), 0.) * 0.85 + 0.25;
    col = alb * (lit * nl + amb.g * 5. + 0.015) + specGGX(Ns, L, V, 0.38, vec3(0.05)) * lit * uLampC * 0.5 + envSalon(reflect(-V, Ns), 0.5) * 0.05;
    col += up * alb * upK * 0.6;
  } else if (m == 35. || m == 36.) {
    // ---- the wave's silks: the Rede's ivory thread with a faint mint light (35), the Mordaça's mint ribbon (36)
    vec3 Ns = N.y < 0. ? -N : N;
    vec3 alb = m == 36. ? vec3(0.10, 0.62, 0.48) : vec3(0.92, 0.91, 0.86);
    float nl = max(dot(Ns, L), 0.) * 0.85 + 0.25;
    col = alb * (lit * nl + amb.g * 5. + 0.015) + specGGX(Ns, L, V, 0.38, vec3(0.05)) * lit * uLampC * 0.5 + envSalon(reflect(-V, Ns), 0.5) * 0.05;
    if (m == 36.) col += vec3(0.04, 0.30, 0.22) * 0.35;   // the chaos's own mint light, no halo
    else { alb *= 0.82; col = col * 0.8 + vec3(0.03, 0.24, 0.18) * (nl * 0.5 + 0.2); }
    col += up * alb * upK * 0.6;
  } else if (m == 34.) {
    // ---- crushed ice in the champagne bucket: pale, broken into bright facets
    float n = vnoise(vW.xz * 70.) * 0.6 + vnoise(vW.xz * 23. + 3.) * 0.4;
    vec3 alb = vec3(0.62, 0.70, 0.72) * (0.65 + 0.5 * n);
    vec3 Nf = normalize(N + vec3(vnoise(vW.xz * 50.) - 0.5, 0., vnoise(vW.zx * 50. + 7.) - 0.5) * 0.9);
    col = alb * (lit * max(dot(Nf, L), 0.) * 0.8 + amb.g * 6. + 0.02) + min(specGGX(Nf, L, V, 0.12, vec3(0.08)) * lit * uLampC, vec3(0.6)) + envSalon(reflect(-V, Nf), 0.2) * 0.12;
  } else if (m == 29.) {
    // ---- the peek mirror: the salon above it, a faint mint cast
    vec3 R = reflect(-V, N);
    col = envSalon(R, 0.03) * vec3(0.62, 0.78, 0.74) + specGGX(N, L, V, 0.05, vec3(0.6)) * lit * uLampC * 0.2 + vec3(0.01, 0.05, 0.04);
    reflK = 0.3;
  } else if (m == 31.) {
    // ---- whisky: amber lit from within by the lamp, a bright meniscus
    vec3 R = reflect(-V, N); float F = 0.02 + 0.98 * pow(1. - max(dot(N, V), 0.), 5.);
    col = vec3(0.32, 0.12, 0.018) * (lit * 0.85 + 0.09) * (0.8 + 0.4 * vnoise(vW.xz * 20. + uTime * 0.3)) + specGGX(N, L, V, 0.05, vec3(0.02)) * lit * uLampC + envSalon(R, 0.03) * F;
    col += vec3(0.5, 0.25, 0.05) * smoothstep(0.75, 1.0, length(vLoc.xz) / 0.244) * lit * 0.4;
  } else if (m == 32.) {
    // ---- ice: pale, cloudy at the heart, glinting edges
    vec3 R = reflect(-V, N); float F = 0.04 + 0.96 * pow(1. - max(dot(N, V), 0.), 5.);
    float cloud = fbm3(vLoc.xz * 12. + vLoc.y * 9.);
    col = vec3(0.55, 0.62, 0.66) * (lit * 0.45 + 0.04) * (0.6 + 0.6 * cloud) + specGGX(N, L, V, 0.08, vec3(0.04)) * lit * uLampC * 1.4 + envSalon(R, 0.05) * (F + 0.1);
  } else if (m == 21.) {
    // ---- sand in the hourglass
    vec3 alb = vec3(0.52, 0.40, 0.22) * (0.8 + 0.4 * vnoise(vW.xz * 300. + vW.y * 200.));
    col = alb * (lit * max(dot(N, L), 0.) * 0.9 + 0.03);
  } else if (m == 23.) {
    // ---- gold leaf: thin, crinkled, flashing as it turns
    vec3 Ng = N; if (dot(Ng, V) < 0.) Ng = -Ng;
    Ng = normalize(Ng + (vec3(vnoise(vUv * 6. + vA.w), 0., vnoise(vUv * 6. + vA.w + 4.)) - 0.5) * 0.9);
    vec3 F0 = vec3(1.0, 0.74, 0.30);
    float nl = abs(dot(Ng, L));
    // leaf is thin: it glows gold through any face that meets the lamp, and flashes when it turns into the light
    col = F0 * (max(lit, 0.18) * (0.30 + 0.70 * nl) * 0.75 + 0.03) + specGGX(Ng, L, V, 0.16, F0) * max(lit, 0.18) * uLampC * 2.2 + F0 * envSalon(reflect(-V, Ng), 0.25) * 0.35;
    alpha = vB.x;
  } else if (m == 24.) {
    // ---- cast brass letters from the stamp's distance field: a bevel, a light that runs along it
    float d = texture(uStamp, vUv).a;            // 0.5 at the letter's edge, above it inside
    // the Degrau's strike: a mint line runs across the word (vA.y = how far it has run)
    if (vA.y > 0. && abs(vUv.y - 0.5) < 0.03 && vUv.x > 0.02 && vUv.x < 0.02 + vA.y * 0.96) { o = vec4(0.30, 1.25, 1.0, vB.x); return; }
    if (d < 0.5) {
      // outside the letters: a soft dark drop under them, so brass reads over ivory cards and chips alike
      float ds = texture(uStamp, vUv + vec2(-0.005, -0.03)).a;
      float sh = max(smoothstep(0.40, 0.5, ds) * 0.7, smoothstep(0.44, 0.5, d) * 0.45) * vB.x;
      if (sh < 0.01 || vB.w > 0.5) discard;
      o = vec4(0., 0., 0., sh);
      return;
    }
    float h = smoothstep(0.5, 0.62, d);
    vec3 Nb;
    // the bevel normal in the quad's plane: built from the distance field's slope
    vec3 T = normalize(vec3(1., 0., 0.)); vec3 B = normalize(cross(N, T));
    vec2 sl = vec2(texture(uStamp, vUv + vec2(0.004, 0.)).a - texture(uStamp, vUv - vec2(0.004, 0.)).a, texture(uStamp, vUv + vec2(0., 0.004)).a - texture(uStamp, vUv - vec2(0., 0.004)).a);
    float bev = 1. - h;
    Nb = normalize(N + (T * -sl.x + B * sl.y) * 9. * bev);
    vec3 F0 = mix(mix(vec3(0.92, 0.66, 0.28), vec3(1.0, 0.80, 0.30), vB.z), vec3(0.24, 1.0, 0.80), vA.x);   // vA.x: a word in chaos mint
    vec3 R = reflect(-V, Nb);
    vec3 Ls = normalize(V + vec3(-0.45, 0.6, 0.1));                 // a key light from the upper left, for the bevel
    float key = max(dot(Nb, Ls), 0.);
    if (topDown) {
      // from straight above the flat faces would mirror the key and the lamp into the camera and burn to white
      float topK = 0.22;
      col = F0 * (0.10 + 0.55 * key * mix(1., 0.55, 1. - topK) + 0.25 * max(lit, 0.3) * max(dot(Nb, L), 0.) * topK) + F0 * envSalon(R, 0.25) * 0.8 * topK + specGGX(Nb, Ls, V, 0.22, F0) * 0.9 * topK + specGGX(Nb, L, V, 0.2, F0) * lit * uLampC * 0.8 * topK;
    } else col = F0 * (0.10 + 0.55 * key + 0.25 * max(lit, 0.3) * max(dot(Nb, L), 0.)) + F0 * envSalon(R, 0.25) * 0.8 + specGGX(Nb, Ls, V, 0.22, F0) * 0.9 + specGGX(Nb, L, V, 0.2, F0) * lit * uLampC * 0.8;
    col *= mix(0.35, 1., smoothstep(0.5, 0.56, d));                 // the cut edge reads dark against any ground
    // polished brass, not a light: it never blooms (and from above, where it runs hotter, it keeps its hue)
    if (topDown) col /= max(1., max(col.r, max(col.g, col.b)));
    else col = min(col, vec3(1.0));
    // the sweep: a band of light that runs across the letters once
    float sw = exp(-pow((vUv.x - uStampK * 1.4 + 0.2) * 6., 2.)) * smoothstep(0., 0.3, bev + 0.2);
    col += vec3(1.3, 1.05, 0.65) * sw * 0.45;
    col = mix(col, vec3(0.9, 0.2, 0.15) * (0.4 + col.r), vB.y);   // danger tint (time out)
    alpha = vB.x * smoothstep(0.5, 0.53, d);
    if (vB.w > 0.5) {
      // burned into the felt: a scorched shape, its edge glowing as embers, cooling as uStampK runs to 1
      float edge = smoothstep(0.62, 0.5, d);
      float n = vnoise(vUv * 40. + uTime * 2.);
      col = vec3(0.012, 0.010, 0.008) * (lit + 0.1);
      // kept under the bloom threshold: an ember line, not a glow
      col += vec3(1.25, 0.45, 0.1) * edge * (1. - uStampK) * (0.6 + 0.6 * n);
      col += vec3(0.9, 0.55, 0.22) * (1. - smoothstep(0., 0.35, uStampK)) * 0.5;
      alpha = vB.x * smoothstep(0.5, 0.54, d) * 0.85;
    }
  }
  col += mintAt(vW, N) * reflK;
  bool lit_ = m == 23. || m == 24. || ((m == 4. || m == 5.) && vB.y > 0.5);
  if (!lit_) col *= 1. - uDim;   // gold leaf, brass letters and the winning cards belong to the ceremony, not to the room
  o = vec4(col * alpha, alpha);
}`;

export const FS_SHADOW = `#version 300 es
precision highp float;
in vec2 vUv; flat in float vMat; in vec4 vB;
uniform sampler2D uStamp;
out vec4 o;
void main(){
  if (vMat == 4. || vMat == 5.) { vec2 cq = abs(vUv - 0.5) * vec2(0.62, 0.87) - (vec2(0.31, 0.435) - 0.045); if (length(max(cq, 0.)) > 0.045) discard; }
  if (vMat == 24. && texture(uStamp, vUv).a < 0.5) discard;
  if (vB.x < 0.35) discard;
  o = vec4(1.);
}`;

export const FS_GLASS = `#version 300 es
precision highp float;
in vec3 vW; in vec3 vN; in vec2 vUv; flat in float vMat; in vec4 vA; in vec4 vB; in vec4 vSh; in vec3 vLoc;
vec3 Q2(vec4 unused, vec3 v){ return v; }   // glasses stand upright: their local tangent is already the world's
layout(location=0) out vec4 o;
uniform sampler2D uOpaque; uniform vec2 uViewPx; uniform vec2 uLensC; uniform float uLensK;
${NOISE}
${LIGHTING}
void main(){
  vec3 N = normalize(vN); vec3 V = VDIR;
  if (dot(N, V) < 0.) { if (vMat == 33.) N = -N; else discard; }
  vec3 L; float lit = lampAt(vW, L);
  vec2 sc = gl_FragCoord.xy / uViewPx;
  float F = 0.04 + 0.96 * pow(1. - max(dot(N, V), 0.), 5.);
  vec3 col;
  if (vMat == 33.) {
    // the loupe: what is under it, magnified
    vec2 c = uLensC; vec2 q = c + (sc - c) * (1. / max(uLensK, 1.));
    col = texture(uOpaque, q).rgb * 1.04;
    col += envSalon(reflect(-V, N), 0.03) * F * 1.2 + specGGX(N, L, V, 0.04, vec3(0.04)) * lit * uLampC;
    o = vec4(col, 1.);
    return;
  }
  // cut crystal: vertical facets round the lower body, a polished rim above them
  float cutBand = 0.;
  if (false) {
    // a band of diamond cuts round the lower body: crossed diagonal facets
    float ang = atan(vLoc.z, vLoc.x);
    vec2 g = vec2(ang * 11. / 6.2832, vLoc.y * 7.5);
    vec2 f = fract(vec2(g.x + g.y, g.x - g.y)) - 0.5;
    vec3 tng = normalize(vec3(-sin(ang), 0., cos(ang)));
    N = normalize(N + (tng * (f.x + f.y) * 0.3 + vec3(0., 1., 0.) * (f.x - f.y) * 0.22) * cutBand);
  }
  vec2 off = N.xz * vec2(1., -1.) * 0.010 + N.xy * 0.004;
  vec3 refr = texture(uOpaque, sc + off).rgb;
  vec3 tint = vec3(0.92, 0.97, 0.96);
  col = refr * tint * (1. - F) + envSalon(reflect(-V, N), 0.03) * F * 1.6 + specGGX(N, L, V, 0.035, vec3(0.04)) * lit * uLampC * 1.3;
  // the glass's own edge catches light; the facets' ridges glint
  col += vec3(0.6, 0.62, 0.6) * pow(1. - abs(dot(N, V)), 3.) * 0.08 * (lit + 0.2);
  if (vMat == 30.) {
    // glints on the cuts' ridges, a bright polished rim, and the lamp drawn as a tall soft streak down the side
    // the ridges between the cut panels catch a thin line of light
    float ang = atan(vLoc.z, vLoc.x), fp = fract(ang * 14. / 6.2832);
    float ridge = smoothstep(0.07, 0., min(fp, 1. - fp)) * step(0.03, vLoc.y) * step(vLoc.y, 0.345) * step(0.255, length(vLoc.xz));
    col += vec3(0.86, 0.84, 0.78) * ridge * (0.08 + lit * 0.4);
    col += vec3(0.75, 0.72, 0.66) * smoothstep(0.585, 0.605, vLoc.y) * (0.15 + lit * 0.5);
    float side = atan(vLoc.z, vLoc.x);
    col += vec3(0.9, 0.86, 0.78) * smoothstep(0.12, 0.0, abs(side - 2.2)) * smoothstep(0.30, 0.36, vLoc.y) * smoothstep(0.58, 0.52, vLoc.y) * (0.10 + lit * 0.35);
  }
  o = vec4(col, 1.);
}`;

export const VS_PART = `#version 300 es
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 iPS;   // world x, y, z, size
layout(location=2) in vec4 iCol;  // rgba
layout(location=3) in vec4 iK;    // kind, stretch x, stretch y (screen px), rotation
uniform vec4 uCam; uniform vec2 uRes, uShake; uniform float uSE, uCE;
out vec2 vL; out vec4 vCol; flat out float vKind; out vec3 vW;
void main(){
  vec2 c = aCorner * 2. - 1.;
  vec3 w = iPS.xyz;
  vec2 s = vec2(w.x, w.z*uSE + w.y*uCE);
  float d = w.z*uCE - w.y*uSE;
  vec2 px = (s - uCam.xy) * uCam.z;
  float sz = iPS.w * uCam.z;
  vec2 st = iK.yz;
  vec2 off;
  if (length(st) > 0.5) { vec2 dd = normalize(st); vec2 n = vec2(-dd.y, dd.x); off = dd * c.x * (sz + length(st) * 0.5) + n * c.y * sz * 0.45; }
  else if (iK.x == 9.) { off = vec2(c.x, c.y * uSE) * sz; }   // a ring lies flat in the world: an ellipse squashed by the view
  else { float r = iK.w; off = mat2(cos(r), -sin(r), sin(r), cos(r)) * c * sz; }
  float cr = cos(uCam.w), sr = sin(uCam.w);
  px = mat2(cr, sr, -sr, cr) * px + off + uShake;
  vL = c; vCol = iCol; vKind = iK.x; vW = w;
  gl_Position = vec4(px.x / (uRes.x*.5), px.y / (uRes.y*.5), d / 30., 1.);
}`;

export const FS_PART = `#version 300 es
precision highp float;
in vec2 vL; in vec4 vCol; flat in float vKind; in vec3 vW; out vec4 o;
uniform float uTime;
uniform vec3 uLamp; uniform float uLampI; uniform vec2 uCone;
${NOISE}
float coneAt(vec3 P){ vec3 d = uLamp - P; float dist = length(d); vec3 L = d / dist; return smoothstep(uCone.x, uCone.y, L.y) * uLampI * 95. / (dist*dist + 30.); }
void main(){
  float r = length(vL); vec3 c = vCol.rgb; float a = vCol.a; int k = int(vKind + 0.5);
  if (k == 0) { float m = 1. - smoothstep(0.2, 1., r); o = vec4(c*a*m, a*m); }                                   // soft dust, blended
  else if (k == 1) { float m = exp(-dot(vL*vec2(1.,3.2), vL*vec2(1.,3.2))*2.2); o = vec4(c*a*m, 0.); }            // spark streak, added
  else if (k == 2) { float m = exp(-r*r*5.); o = vec4(c*a*m*(1.+exp(-r*r*40.)), 0.); }                           // ember, glow
  else if (k == 3) { float m = exp(-abs(vL.x)*26.)*exp(-abs(vL.y)*3.) + exp(-abs(vL.y)*26.)*exp(-abs(vL.x)*3.); m += exp(-r*r*30.); o = vec4(c*a*m, 0.); }  // glint
  else if (k == 5) {                                                                                              // smoke, lit only inside the cone
    float n = fbm(vL * 1.3 + vec2(0., uTime * 0.08) + vCol.a * 17.);
    float m = (1. - smoothstep(0.15, 1., r)) * smoothstep(0.30, 0.75, n + 0.25*(1. - r));
    float li = coneAt(vW);
    vec3 sc = vec3(0.55, 0.52, 0.47) * (0.04 + li * 0.85) + vec3(0.10, 0.24, 0.20) * c.g;   // chaos smoke (g): its own faint mint light
    float aa = m * (0.30 + 0.06 * c.g) * clamp(c.r, 0., 1.);
    o = vec4(sc * aa, aa);
  }
  else if (k == 6) { float n = fbm3(vL * 2.2 + c.r * 9.); float m = (1. - smoothstep(0.1, 1., r)) * smoothstep(0.35, 0.75, n + 0.2 * (1. - r)); float li = coneAt(vW); vec3 dc = vec3(0.30, 0.34, 0.28) * (0.04 + li * 0.35); o = vec4(dc * a * m * 0.7, a * m * 0.7); }   // felt dust, lit, wispy
  else if (k == 7) {                                                                                              // mint flame tongue
    vec2 q = vL; q.y += 0.3;
    float n = vnoise(vec2(q.x * 3., q.y * 2. - uTime * 6.) + c.r * 7.);
    float m = smoothstep(1., 0.2, length(q * vec2(1.6, 0.8))) * smoothstep(0.25, 0.7, n + (1. - q.y) * 0.25);
    vec3 fc = mix(vec3(0.25, 0.10, 1.0), vec3(0.35, 2.4, 1.9), smoothstep(0.2, 0.9, m));
    o = vec4(fc * m * a, 0.);
  }
  else if (k == 8) { float li = coneAt(vW); float m = exp(-r*r*4.); o = vec4(vec3(1.0, 0.9, 0.7) * li * m * a * 0.6, 0.); }   // a mote in the lamp's light
  else { float aa = fwidth(r) * 1.2; float m = smoothstep(1., 1. - aa * 2., r) * smoothstep(0.9 - aa * 2., 0.9, r); o = vec4(c*a*m, 0.); }   // a thin sharp ring
}`;

export const VS_FULL = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1,-1), vec2(3,-1), vec2(-1,3));
void main(){ gl_Position = vec4(P[gl_VertexID], 0, 1); }`;

export const FS_HAZE = `#version 300 es
precision highp float; out vec4 o;
uniform sampler2D uDepth; uniform vec2 uRes, uFull;
uniform vec4 uCam; uniform vec2 uShake; uniform float uSE, uCE, uTime;
uniform vec3 uLamp; uniform float uLampI; uniform vec2 uCone; uniform vec3 uLampC; uniform float uHaze; uniform float uCutZ;
${NOISE}
void main(){
  vec2 fc = gl_FragCoord.xy; vec2 tc = fc / uRes;
  float dz = texture(uDepth, tc).r;
  float dScene = (dz * 2. - 1.) * 30.;
  vec2 px = (tc * uFull - uFull * 0.5) - uShake;
  float cr = cos(-uCam.w), sr = sin(-uCam.w); px = mat2(cr, sr, -sr, cr) * px;
  vec2 s = px / uCam.z + uCam.xy;                 // world screen coords (x, up)
  float d0 = (s.y * uCE - (uLamp.y + 0.5)) / uSE;  // where the ray is at the lamp's height
  float d1 = min(dScene, (s.y * uCE + 0.2) / uSE);
  if (d1 <= d0) { o = vec4(0.); return; }
  // nothing in front of the table's near edge (my hand on the phone) sits in the smoke
  if (s.y * uSE + dScene * uCE < uCutZ) { o = vec4(0.); return; }
  const int NS = 8;
  float acc = 0.;
  float jit = hash12(fc + fract(uTime) * 61.);
  for (int i = 0; i < NS; i++) {
    float d = mix(d0, d1, (float(i) + jit) / float(NS));
    vec3 P = vec3(s.x, s.y * uCE - d * uSE, s.y * uSE + d * uCE);
    vec3 dl = uLamp - P; float dist = length(dl); vec3 L = dl / dist;
    float cone = smoothstep(uCone.x, uCone.y, L.y);
    float dens = 0.55 + 0.9 * vnoise(P.xz * 0.35 + vec2(uTime * 0.03, P.y * 0.25 - uTime * 0.02)) * vnoise(P.zy * 0.5 + uTime * 0.02);
    acc += cone * dens * 95. / (dist*dist + 30.);
  }
  acc *= (d1 - d0) / float(NS) * 0.016 * uLampI * uHaze;
  o = vec4(uLampC * acc, 1.);
}`;

export const FS_BRIGHT = `#version 300 es
precision highp float; out vec4 o; uniform sampler2D uS; uniform vec2 uRes; uniform float uTh;
void main(){ vec2 tc = gl_FragCoord.xy/uRes; vec3 c = vec3(0.); vec2 d = 1./uRes;
  for (int j=0;j<2;j++) for (int i=0;i<2;i++) c += texture(uS, tc + (vec2(i,j)-0.5)*d).rgb;
  c *= 0.25; float l = max(c.r, max(c.g, c.b)); o = vec4(c * smoothstep(uTh, uTh + 0.8, l), 1.); }`;

export const FS_BLUR = `#version 300 es
precision highp float; out vec4 o; uniform sampler2D uS; uniform vec2 uRes; uniform vec2 uDir;
void main(){ vec2 tc = gl_FragCoord.xy/uRes; vec2 d = uDir/uRes;
  vec3 c = texture(uS, tc).rgb*0.2270;
  c += (texture(uS, tc + d*1.3846).rgb + texture(uS, tc - d*1.3846).rgb)*0.3162;
  c += (texture(uS, tc + d*3.2308).rgb + texture(uS, tc - d*3.2308).rgb)*0.0703;
  o = vec4(c, 1.); }`;

export const FS_POST = `#version 300 es
precision highp float; out vec4 o;
uniform sampler2D uS, uB1, uB2, uHz; uniform vec2 uRes;
uniform vec4 uWave[4]; uniform int uWaveN;
uniform vec4 uFlash; uniform float uBloom, uSat, uExpo, uBars, uVig, uVigLow, uHazeOn, uSharp;
uniform vec4 uSpotPx;                 // the ceremony's spotlight in screen px (x, y, radius, k)
${NOISE}
void main(){
  vec2 fc = gl_FragCoord.xy; vec2 tc = fc/uRes;
  vec2 px = vec2(fc.x, uRes.y - fc.y);
  vec2 off = vec2(0.); float ringLight = 0.;
  for (int i = 0; i < 4; i++) { if (i >= uWaveN) break; vec4 w = uWave[i];
    vec2 d = px - w.xy; float r = length(d); float x = (r - w.z) / (16. + w.z*0.08);
    float k = exp(-x*x*2.) * w.w; off += normalize(d + 1e-4) * k * 20.; ringLight += k; }
  vec2 stc = px - off; stc = vec2(stc.x, uRes.y - stc.y)/uRes;
  vec3 c = texture(uS, stc).rgb;
  // a light contrast-adaptive sharpen: edges of print, chips and cards come into focus, no halos (clamped to the neighbours)
  { vec2 p1 = 1. / uRes;
    vec3 n = texture(uS, stc + vec2(0., p1.y)).rgb, sN = texture(uS, stc - vec2(0., p1.y)).rgb;
    vec3 e = texture(uS, stc + vec2(p1.x, 0.)).rgb, w = texture(uS, stc - vec2(p1.x, 0.)).rgb;
    vec3 mn = min(c, min(min(n, sN), min(e, w))), mx = max(c, max(max(n, sN), max(e, w)));
    vec3 sh = c + (c - (n + sN + e + w) * 0.25) * uSharp;
    c = clamp(sh, mn, mx); }
  if (uHazeOn > 0.) c += texture(uHz, stc).rgb;
  c += (texture(uB1, stc).rgb*0.6 + texture(uB2, stc).rgb*0.9) * uBloom;
  c += vec3(1.,0.9,0.7)*ringLight*0.05;
  if (uSpotPx.w > 0.) { float r = length(px - uSpotPx.xy); c *= mix(1., 0.08 + 1.1*smoothstep(uSpotPx.z*1.3, uSpotPx.z*0.7, r), uSpotPx.w); }
  float l = dot(c, vec3(0.2126,0.7152,0.0722));
  c = mix(vec3(l), c, uSat) * uExpo;
  c = c*(2.51*c + 0.03)/(c*(2.43*c + 0.59) + 0.14);         // filmic shoulder
  c = pow(clamp(c, 0., 1.), vec3(1./2.2));
  c += uFlash.rgb*uFlash.a;
  vec2 q = tc - 0.5; c *= 1. - dot(q*vec2(1., 1.15), q*vec2(1., 1.15))*uVig*(1. - uVigLow*(1. - smoothstep(0.10, 0.17, tc.y)));   // uVigLow: the bottom strip keeps its light
  c += (hash12(fc) - 0.5)/255.;
  float bars = uBars * 0.10;
  if (tc.y < bars || tc.y > 1. - bars) c = vec3(0.);
  o = vec4(clamp(c, 0., 1.), 1.);
}`;

/** The shadow pass reuses VS_MESH; its fragment shader declares the same inputs. */
export const FS_SHADOW_FULL = FS_SHADOW.replace('in vec2 vUv; flat in float vMat; in vec4 vB;', 'in vec3 vW; in vec3 vN; in vec2 vUv; flat in float vMat; in vec4 vA; in vec4 vB; in vec4 vSh; in vec3 vLoc;')
