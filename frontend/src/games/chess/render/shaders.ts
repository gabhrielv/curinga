/* GLSL for the chess table's WebGL2 renderer, carried over from the approved mockup
   (.superpowers/brainstorm/xadrez-motor/engine.js). Three passes:
   A  background target: table, board (procedural materials, live terrain), cast shadows, reflections
   B  scene target: background + lit piece sprites (crystal refracts A), shards, cracks, fog, particles
   C  screen: bloom, shockwave distortion, grading, flash, letterbox */

export const GLSL_NOISE = `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a*vnoise(p); p = p*2.03 + 17.1; a *= .5; } return s; }
float fbm3(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 3; i++){ s += a*vnoise(p); p = p*2.03 + 17.1; a *= .5; } return s * 1.14; }
// distance to voronoi cell edge (x) and cell id hash (y)
vec2 voro(vec2 p){ vec2 n = floor(p), f = fract(p); vec2 mg, mr; float md = 8.;
  for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++){ vec2 g = vec2(i,j); vec2 o = hash22(n+g); vec2 r = g+o-f; float d = dot(r,r); if (d<md){ md=d; mr=r; mg=g; } }
  md = 8.;
  for (int j=-2;j<=2;j++) for (int i=-2;i<=2;i++){ vec2 g = mg+vec2(i,j); vec2 o = hash22(n+g); vec2 r = g+o-f;
    if (dot(mr-r,mr-r)>0.00001) md = min(md, dot(0.5*(mr+r), normalize(r-mr))); }
  return vec2(md, hash12(n+mg)); }
`;

export const VS_FULL = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1,-1), vec2(3,-1), vec2(-1,3));
void main(){ gl_Position = vec4(P[gl_VertexID], 0, 1); }`;

/* ---------- board ---------- */
export const FS_BOARD = `#version 300 es
precision highp float;
out vec4 o;
uniform mat3 uInv; uniform vec2 uRes; uniform float uTime;
uniform vec3 uLamp; uniform float uLampI;
uniform sampler2D uGlyph;   // 4 x 8 cells of 256 px: rows 0-3 the engraved serif (a-h, 1-8), rows 4-7 the sans for the phone
uniform float uPx;          // board units per device pixel: keeps hairlines at least a pixel wide
uniform vec4 uTer[20]; uniform int uTerN;
uniform vec4 uMark[24]; uniform int uMarkN;
uniform uvec2 uPick;         // choosing squares: one bit per square that may be chosen
uniform float uPickK;        // how far the rest of the board is dimmed
uniform vec4 uHue;           // a card's own colours over the squares: how far the wave has come, from which side (1 bottom, -1 top), how much, its bright front
uniform vec3 uHueDark, uHueLight;
uniform vec4 uCrown;         // crowns let into two ranks: which ranks, how deep they are cut, the light in them
uniform float uDark; uniform float uSweep; uniform float uCoordIn;
uniform float uSE, uCE, uSR;
#define SE uSE
#define CE uCE
uniform float uFR, uTable;
#define B0 (-uFR)
#define B1 (8.0 + uFR)
#define TABLE uTable
${GLSL_NOISE}
// one glyph from the atlas; q is the position inside its square box (y down), box its size in board units
float glyph(float idx, float set, vec2 q, float box){
  if (q.x < 0. || q.x > 1. || q.y < 0. || q.y > 1.) return 0.;
  float cell = idx + set * 16.;
  vec2 tc = (vec2(mod(cell, 4.), floor(cell / 4.)) + q) / vec2(4., 8.);
  return textureLod(uGlyph, tc, log2(max(256. / box * uPx, 1.))).a;
}
// a hairline in a distance field: never thinner than a pixel and a half, dimmer when it has to widen
float hair(float d, float w, float scale){ float ww = max(w, uPx * scale * 1.5); return smoothstep(ww, 0., d) * min(1., w / ww * 1.4); }
#define V vec3(0., uSR, -CE)
const vec3 LAMPC = vec3(1.0, 0.88, 0.68);
const float ICEH = 0.14;
float lampAt(vec3 P, out vec3 Ln){ vec3 L = uLamp - P; float d = length(L); Ln = L/d; return uLampI * 46. / (d*d + 8.); }
float sdRBox(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q,0.)) + min(max(q.x,q.y),0.) - r; }
vec3 envDark(vec3 R){ float l = max(dot(R, normalize(uLamp - vec3(4., 0., 4.))), 0.); return vec3(0.012,0.016,0.014) + LAMPC*pow(l, 10.)*0.10; }
// what polished lacquer and brass reflect: a dark salon, the lamp, two tall soft panels
vec3 envSalon(vec3 R){
  float l = max(dot(R, normalize(uLamp - vec3(4., 0., 4.))), 0.);
  vec3 c = vec3(0.012,0.016,0.014) + LAMPC*(pow(l, 30.)*1.1 + pow(l, 5.)*0.10);
  float band = smoothstep(-0.1, 0.2, R.y) * smoothstep(0.85, 0.45, R.y);
  c += vec3(0.55,0.50,0.42) * band * (smoothstep(0.30,0.55,R.x)*smoothstep(0.95,0.70,R.x)*0.5 + smoothstep(-0.30,-0.55,R.x)*smoothstep(-0.95,-0.72,R.x)*0.3);
  return c;
}
vec3 brass(vec3 N, vec3 Ln, float a, float brush){
  vec3 H = normalize(Ln + V); float ndl = max(dot(N, Ln), 0.), ndh = max(dot(N, H), 0.);
  float th = H.x; float aniso = pow(sqrt(max(1. - th*th, 0.)), 90.);
  vec3 br = vec3(0.78, 0.62, 0.36);
  return br * (0.10 + ndl * a * 0.62) * (0.9 + 0.2*brush) + br * envSalon(reflect(-V, N)) * 1.6 + vec3(1.,0.86,0.55) * (pow(ndh, 70.) * 1.3 + aniso * 0.25 * brush) * a;
}

// dark rosewood under a clear lacquer, planks running along the table
vec3 woodTable(vec3 P){
  vec3 Ln; float a = lampAt(P, Ln);
  vec2 q = P.xz;
  float pw = 1.7;
  float row = floor(q.y / pw);
  float ph = hash12(vec2(row, 7.1));
  vec2 g = vec2(q.x * 0.22 + ph * 13., (q.y - row*pw) * 3.1);
  float warp = fbm3(g * vec2(1.0, 0.6) + ph * 5.) * 2.2;
  float fig = fract(g.y * 1.6 + warp + 0.25 * sin(g.x * 2.0 + ph * 6.));
  float ring = smoothstep(0.0, 0.16, fig) * smoothstep(0.62, 0.30, fig);
  float pore = vnoise(vec2(q.x * 3.5, q.y * 170.));
  vec3 dark = vec3(0.034, 0.012, 0.009), mid = vec3(0.105, 0.042, 0.026), red = vec3(0.16, 0.055, 0.032);
  vec3 base = mix(mid, dark, ring * 0.85);
  base = mix(base, red, smoothstep(0.55, 0.9, vnoise(g * 0.9 + 3.)) * 0.45);
  base *= 0.86 + 0.26 * pore;
  float dz = min(fract(q.y / pw), 1. - fract(q.y / pw)) * pw;
  base *= 1. - 0.6 * smoothstep(0.014, 0.0, dz);
  vec2 c = vec2(4.0); vec2 away = normalize(P.xz - uLamp.xz + 1e-4);
  vec2 bq = abs(P.xz - c - away * 0.12) - vec2(4. + uFR + 0.06);
  float sd = length(max(bq,0.)) + min(max(bq.x,bq.y),0.);
  float sh = 1. - 0.66 * smoothstep(0.5, -0.12, sd);
  vec3 H = normalize(Ln + V);
  float ndh = max(H.y, 0.);
  vec3 col = base * (0.16 + a * a * 2.1);
  col += LAMPC * (pow(ndh, 420.) * 0.55 + pow(ndh, 60.) * 0.022) * a;
  col += envDark(reflect(-V, vec3(0,1,0))) * 0.45;
  return col * sh;
}

// the field: brushed gold and green mirror lacquer, each square a separate tile
vec3 field(float x, float z, out bool dark, out float a){
  vec3 Ln; a = lampAt(vec3(x,0.,z), Ln);
  float fx = floor(x), fz = floor(z); float f = x - fx, g = z - fz;
  dark = mod(fx + fz, 2.) < 0.5;
  float hue = 0., front = 0.;
  if (uHue.z > 0.) { float far = (uHue.y > 0. ? z : 8. - z) + (vnoise(vec2(x*1.3, z*1.3)) - 0.5)*0.9;
    hue = uHue.z * smoothstep(uHue.x, uHue.x - 0.7, far); front = uHue.w * exp(-abs(far - uHue.x + 0.2)*4.5); }
  float e = min(min(f,1.-f), min(g,1.-g));
  vec3 N = vec3(0,1,0);
  float bw = 0.028;
  if (e < bw) { float k = (bw-e)/bw; vec2 dir = vec2(f<bw?-1.:(f>1.-bw?1.:0.), g<bw?-1.:(g>1.-bw?1.:0.)); N = normalize(vec3(dir.x*k*0.9, 1., dir.y*k*0.9)); }
  float ndl = max(dot(N, Ln), 0.);
  vec3 H = normalize(Ln + V);
  vec3 col;
  if (dark) {
    vec3 base = mix(vec3(0.060, 0.155, 0.118), uHueDark, hue);
    // orange peel in the lacquer, only where its cells are large on screen (a close camera). Smaller cells break the
    // lamp's glint into glitter, so there the lacquer is a clean mirror, on a 3x phone too. The cell's short side runs
    // along the depth, foreshortened by the camera
    float peel = 0.16 * smoothstep(6., 9., SE / (42. * uPx));          // the peel cell's short side in pixels
    vec3 Np = normalize(N + vec3(vnoise(vec2(x,z)*42.)-0.5, 0., vnoise(vec2(x,z)*42.+9.)-0.5)*peel);
    float spec = pow(max(dot(Np,H),0.), 420.)*0.55 + pow(max(dot(N,H),0.),30.)*0.035;
    float depth = vnoise(vec2(x,z)*3.1)*0.25;
    col = base*(0.22 + ndl*a*0.9)*(0.9+depth) + LAMPC*spec*a + vec3(0.02,0.03,0.025)*(1.-N.y)*8.;
  } else {
    vec3 base = mix(vec3(0.80, 0.60, 0.27), uHueLight, hue);
    float bf = min(190., 0.45 / uPx);
    float brush = vnoise(vec2(x*bf, z*6.))*0.6 + vnoise(vec2(x*min(55., bf), z*2.2))*0.4;
    float th = H.x;
    float aniso = pow(sqrt(max(1.-th*th,0.)), 220.)*(0.35+brush);
    col = base*(0.14 + ndl*a*0.66)*(0.84+0.26*brush) + vec3(1.,0.84,0.52)*aniso*a*0.35;
  }
  col += uHueLight * 1.6 * front;
  float hw = max(0.0045, uPx * 0.55);                      // the joint between tiles, at least a pixel
  col *= 1. - 0.65 * smoothstep(hw + uPx * 0.5, hw - uPx * 0.5, e) * min(1., 0.0045 / hw * 1.6);
  if (uCoordIn > 0.5) {
    // phone: the coordinates sit inside the edge squares, letters bottom right, numbers top left
    const float GB = 0.34; float Lm = 0.;
    if (fz < 0.5) Lm = max(Lm, glyph(fx, 1., vec2((x - fx - 0.81) / GB + 0.5, 0.5 - (z - 0.19) / GB), GB));
    if (fx < 0.5) Lm = max(Lm, glyph(8. + fz, 1., vec2((x - 0.18) / GB + 0.5, 0.5 - (z - fz - 0.80) / GB), GB));
    col = mix(col, dark ? vec3(0.95,0.78,0.42)*(0.4 + ndl*a*0.7) : vec3(0.025,0.07,0.055), clamp(Lm*1.15, 0., 1.));
  }
  return col;
}

// the crown inlaid in a square of the promotion ranks: its distance, from the square's centre
float seg(vec2 p, vec2 a, vec2 b){ vec2 q = p - a, d = b - a; return length(q - d*clamp(dot(q, d)/dot(d, d), 0., 1.)); }
float crownSd(vec2 p){
  p.x = abs(p.x);
  float d = min(seg(p, vec2(0., -0.215), vec2(0.235, -0.215)), seg(p, vec2(0., -0.145), vec2(0.247, -0.145)));
  d = min(d, min(seg(p, vec2(0.235, -0.215), vec2(0.300, 0.130)), seg(p, vec2(0.300, 0.130), vec2(0.135, -0.030))));
  d = min(d, seg(p, vec2(0.135, -0.030), vec2(0., 0.215)));
  return min(d, min(abs(length(p - vec2(0., 0.258)) - 0.026), abs(length(p - vec2(0.312, 0.170)) - 0.022)));
}
// one course of dressed stone under or on a square: tone per block, joints, a chiselled face
vec3 ashlar(vec2 l, vec2 sq, float a, out float joint){
  float row = floor(l.y*4.), sh = mod(row, 2.)*0.5; vec2 c = vec2(l.x*2.5 + sh, l.y*4.), i = floor(c), q = c - i;
  float d = min(min(q.x, 1.-q.x)/2.5, min(q.y, 1.-q.y)/4.);
  joint = smoothstep(max(0.016, uPx*1.6), 0.004, d);
  vec3 tone = vec3(0.135,0.140,0.146) * (0.72 + 0.50*hash12(i + sq*7.)) * (0.80 + 0.36*vnoise(l*38. + sq*3.));
  return tone * (0.30 + a*1.15) + vec3(0.30,0.27,0.22)*smoothstep(0.045, 0.018, d)*(1. - joint)*a*0.22;
}

// carved black lacquer frame: a rounded lip, a cove, a flat band with brass plates, a brass filet, a bevel down to the field
vec3 frameCol(float x, float z){
  vec3 P = vec3(x,0.,z); vec3 Ln; float a = lampAt(P, Ln);
  float FR = uFR;
  float ex = min(x - B0, B1 - x), ez = min(z - B0, B1 - z);
  float d = min(ex, ez);
  vec2 out2 = ex < ez ? vec2(x < 4. ? -1. : 1., 0.) : vec2(0., z < 4. ? -1. : 1.);
  // carved profile, from the outer edge in: a rounded lip, a cove, the flat band, a brass filet, a bevel down to the field
  float k = 0.;
  if (d < 0.09) k = 3.0 * pow(1. - d/0.09, 1.4);
  else if (d < 0.16) k = -1.1 * sin(3.14159 * (d - 0.09)/0.07);
  else if (d > FR - 0.04) k = -1.4;
  int mat = 0;
  if (d > FR - 0.12 && d < FR - 0.095) mat = 1;
  vec3 N = normalize(vec3(out2.x * k, 1., out2.y * k));
  bool plate = false; float sdp = 1.; vec2 lp = vec2(0.); vec2 hb = vec2(1.); float gi = -1.;
  bool corner = (x < 0. || x > 8.) && (z < 0. || z > 8.);
  if (corner) { vec2 cc = vec2(x < 0. ? -FR*0.5 : 8. + FR*0.5, z < 0. ? -FR*0.5 : 8. + FR*0.5); lp = vec2(x,z) - cc; hb = vec2(FR*0.36); sdp = sdRBox(lp, hb, 0.02); }
  else if (uCoordIn < 0.5 && z < 0. && x > 0. && x < 8.) { lp = vec2(fract(x) - 0.5, z + FR*0.5); hb = vec2(0.19, FR*0.30); sdp = sdRBox(lp, hb, 0.03); gi = floor(x); }
  else if (uCoordIn < 0.5 && x < 0. && z > 0. && z < 8.) { lp = vec2(x + FR*0.5, fract(z) - 0.5); hb = vec2(FR*0.30, 0.19); sdp = sdRBox(lp, hb, 0.03); gi = 8. + floor(z); }
  float plateShadow = 0.;
  if (sdp < 0.) {
    plate = true; mat = 1;
    vec2 q = lp / hb; vec2 dir = abs(q.x) > abs(q.y) ? vec2(sign(q.x), 0.) : vec2(0., sign(q.y));
    if (corner) { float st = max(abs(q.x), abs(q.y)) < 0.45 ? 0.35 : 0.9; N = normalize(vec3(dir.x * st, 1., dir.y * st)); }   // a stepped pyramid cap
    else { float bev = smoothstep(-0.045, 0., sdp); N = normalize(vec3(dir.x * bev * 2.2, 1., dir.y * bev * 2.2)); }
  } else if (sdp < 0.05) plateShadow = smoothstep(0.05, 0.0, sdp) * 0.6;    // the raised plate shades the lacquer round it
  // the letter, cut into the plate from its own high-resolution glyph
  float L = 0., edgeL = 0.;
  if (plate && gi >= 0.) {
    // Josefin, the reading face, filling about 70% of the plate; the cut's relief shows only when the glyph has
    // enough pixels to hold it, as a one-sided bright lip below the stroke (the lamp is above)
    float gb = 2. * min(hb.x, hb.y) * 1.42;
    vec2 q = vec2(lp.x / gb + 0.5, 0.5 - lp.y / gb);
    L = glyph(gi, 1., q, gb);
    float boxPx = gb / uPx;
    float relief = smoothstep(40., 90., boxPx);
    float dq = 0.5 * uPx / gb;
    float below = glyph(gi, 1., q - vec2(0., dq * 2.), gb);
    edgeL = clamp(below - L, 0., 1.) * relief;
    N = normalize(N + vec3(0., 0., -(below - L)) * 1.2 * relief);
  }
  vec3 H = normalize(Ln + V);
  float ndl = max(dot(N, Ln), 0.), ndh = max(dot(N, H), 0.);
  vec3 R = reflect(-V, N);
  float F = 0.04 + 0.96 * pow(1. - max(dot(N, V), 0.), 5.);
  vec3 col;
  if (mat == 1) {
    col = brass(N, Ln, a, vnoise(vec2(x*160., z*8.)));
    col = mix(col, vec3(0.030,0.021,0.013), L * 0.92);            // the cut letter is filled dark
    col += vec3(1.,0.85,0.5) * edgeL * ndl * a * 0.6;             // and its edge catches the lamp
  } else {
    col = vec3(0.014,0.011,0.010) * (0.4 + ndl * a * 1.3) + LAMPC * (pow(ndh, 220.) * 2.6 + pow(ndh, 30.) * 0.08) * a + envSalon(R) * F * 2.2;
    col *= 1. - plateShadow;
  }
  return col;
}

// lava: the board breaks open into a crater; the molten surface lies below the board
vec3 lavaSurface(vec2 p){
  float t = uTime;
  vec2 q = p*2.6;
  vec2 w = vec2(fbm(q*1.3 + vec2(0., t*0.11)), fbm(q*1.3 + vec2(5.2, -t*0.09)));
  float n = fbm(q + 1.6*w + vec2(t*0.04, -t*0.06));
  vec2 vc = voro(p*4.2 + w*0.6 + vec2(0., t*0.05));
  float crust = smoothstep(0.30, 0.44, n);
  vec3 molten = mix(vec3(0.85,0.16,0.02), vec3(1.5,0.62,0.12), smoothstep(0.26, 0.08, n));
  vec3 rock = vec3(0.034,0.022,0.019)*(0.55 + 0.9*vnoise(p*22.)) * (0.7 + 0.6*vnoise(p*7. + 3.));
  float crack = hair(vc.x, 0.05, 4.2) * crust;
  float glowUnder = smoothstep(0.55, 0.30, n) * crust;
  // big, slow bubbles: a bright dome with a dark skin that swells and pops
  vec2 bc = p*2.0 + w*0.3; vec2 bi = floor(bc); vec2 bf = fract(bc) - 0.5 - (hash22(bi) - 0.5)*0.3;
  float ph = fract(t*0.30 + hash12(bi)*7.0);
  float br = 0.12 + ph*0.24;
  float bub = step(0.35, hash12(bi + 3.)) * smoothstep(br, br - 0.04, length(bf)) * smoothstep(1.0, 0.86, ph);
  vec2 hl = bf + vec2(0.05, -0.06)*br/0.3;                                                     // a dome: a hot highlight off-centre
  float dome = bub * (0.55 + 0.45*smoothstep(br*0.8, 0., length(hl)));
  float bubRim = bub * smoothstep(br - 0.06, br - 0.01, length(bf));
  vec3 col = mix(molten*1.55, rock + vec3(0.30,0.05,0.01)*glowUnder, crust) + crack*vec3(2.0,0.46,0.05);
  col = mix(col, vec3(1.5,0.55,0.10)*1.4, dome*0.85) + vec3(2.0,1.0,0.3)*smoothstep(br*0.35, 0., length(hl))*bub*0.8 + vec3(0.2,0.04,0.0)*bubRim;
  return col;
}
float craterSd(vec2 p, vec2 cell, float open){
  vec2 l = p - cell - 0.5;
  float n = vnoise(l*2.4 + cell*3.1)*0.65 + vnoise(l*5.5 + 5.)*0.35;
  return sdRBox(l, vec2(0.34*open + 0.001), 0.20) + (n - 0.5)*0.26*open;
}
vec3 lavaAt(vec2 p, vec2 cell, float prog, vec3 boardCol, float kz){
  float open = smoothstep(0.30, 1.0, prog);
  float sd = craterSd(p, cell, open);
  vec3 col = boardCol;
  float burnt = smoothstep(0.10 + 0.18*open, 0.0, sd) * smoothstep(0.0, 0.25, prog);
  col = mix(col, vec3(0.030,0.020,0.015)*(0.6 + 0.6*vnoise(p*40.)), burnt*0.9);
  vec2 vc = voro(p*5.2 + cell*1.7);
  float cr = hair(vc.x, 0.026, 5.2) * smoothstep(0.75, 0.05, length(p - cell - 0.5)) * smoothstep(0.0, 0.4, prog) * step(0., sd);
  col += vec3(2.2,0.6,0.08) * cr * (0.65 + 0.35*sin(uTime*3. + vc.y*20.));
  col += vec3(1.6,0.45,0.07) * smoothstep(0.80, 0.93, vnoise(p*24.)) * burnt * (0.3 + 0.7*vnoise(p*30. + uTime*1.5));   // embers in the char
  float lip = 0.12*open + 0.001;
  // splinters of the broken board stand up round the lip, each tilted its own way, hot gaps between them
  if (sd > -0.005 && sd < lip) {
    // shards of the broken board tipped up round the lip: each a tilted tile of the square's own lacquer or gold
    vec2 sv = voro(p*8.5 + cell*2.);
    vec3 Nn = normalize(vec3((hash12(vec2(sv.y,1.))-0.5)*2.2, 1., (hash12(vec2(sv.y,2.))-0.5)*1.6 - 0.9));
    vec3 Ln; float a = lampAt(vec3(p.x, 0.04, p.y), Ln);
    vec3 Hh = normalize(Ln + V);
    float lit = max(dot(Nn, Ln), 0.);
    vec3 tile = mix(boardCol, vec3(0.03,0.02,0.015), 0.35 + 0.35*smoothstep(lip*0.5, 0., sd));   // charred toward the lava
    col = tile * (0.25 + lit*1.6) + LAMPC * pow(max(dot(Nn, Hh), 0.), 60.) * a * 0.9;
    col += vec3(1.4,0.40,0.06) * smoothstep(lip, 0., sd) * 0.35;                                    // lit from the lava below
    col = mix(col, vec3(1.6,0.45,0.06), hair(sv.x, 0.06, 8.5) * 0.85);                              // hot seams between shards
  }
  col *= 1. - 0.45 * smoothstep(lip + 0.08, lip, sd) * step(lip, sd) * open;   // the splinters' shadow on the board
  if (sd < 0.) {
    float depth = 0.16 * open;
    vec2 pl = vec2(p.x, p.y + depth * kz);
    float sdl = craterSd(pl, cell, open);
    if (sdl < 0.) col = lavaSurface(pl);
    else {
      float t = clamp(sdl / 0.08, 0., 1.);       // the far inner wall: 0 at the lava line, 1 at the lip
      vec3 rock = vec3(0.030,0.020,0.016)*(0.6 + 0.8*vnoise(p*vec2(30., 80.)));
      col = mix(vec3(1.25,0.34,0.05), rock, smoothstep(0.0, 0.85, t)) + vec3(0.6,0.12,0.02)*(1.-t)*(0.6 + 0.4*sin(uTime*2. + p.x*9.));
    }
  }
  return col;
}

// ice: a thick irregular slab that overhangs its square, found by marching the view ray through its height field
float iceSd(vec2 p, vec2 cell, float prog){
  vec2 l = p - cell - 0.5;
  float n = vnoise(l*2.2 + cell*2.3)*0.65 + vnoise(l*5. + 3.)*0.35;
  return sdRBox(l, vec2(0.41), 0.16) + (n - 0.5)*0.18 + (1. - smoothstep(0.0, 1.0, prog))*0.55;
}
float iceH(vec2 p, vec2 cell, float prog){
  vec2 l = p - cell - 0.5;
  if (abs(l.x) > 0.70 || abs(l.y) > 0.70) return 0.;
  return ICEH * smoothstep(0.03, -0.06, iceSd(p, cell, prog)) * (0.84 + 0.16*vnoise(l*3.0 + 1.3)) * smoothstep(0., 0.25, prog);
}

void main(){
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = (uInv * vec3(px, 1.)).xy;
  float x = uv.x + 4.;
  float zTop = uv.y / SE + 4.;
  float zTab = (uv.y - TABLE*CE) / SE + 4.;
  vec3 col;
  bool inX = x >= B0 && x <= B1;
  if (inX && zTop >= B0 && zTop <= B1) {
    vec2 p = vec2(x, zTop);
    vec2 cell = floor(p);
    bool isField = x >= 0. && x <= 8. && zTop >= 0. && zTop <= 8.;
    vec2 shim = vec2(0.);
    for (int i = 0; i < 20; i++) { if (i >= uTerN) break; vec4 tr = uTer[i];
      if (tr.z == 3. && cell == tr.xy) shim = (vec2(vnoise(p*6.5 + vec2(0., uTime*2.4)), vnoise(p*6.5 + vec2(4.1, uTime*2.9))) - 0.5) * 0.026 * tr.w; }
    bool dk = false; float a = 0.5;
    if (isField) col = field(x + shim.x, zTop + shim.y, dk, a); else col = frameCol(x, zTop);
    if (isField && uCrown.z > 0. && (cell.y == uCrown.x || cell.y == uCrown.y)) {
      // a thin brass crown let into the lacquer. Announced it is only a cut; live it is brass with mint light under it
      vec2 c = p - cell - 0.5; float cd = crownSd(c), w = max(0.0115, uPx*0.9);
      float cut = smoothstep(w + uPx, w - uPx*0.5, cd) * uCrown.z;
      float lipL = smoothstep(w + uPx, w - uPx*0.5, crownSd(c + vec2(0.010, 0.014))) * uCrown.z * (1. - cut);
      col = mix(col, col*0.22, cut); col += vec3(1.0,0.84,0.52)*lipL*(0.10 + a*0.16);
      vec3 inlay = vec3(0.92,0.70,0.34)*(0.26 + a*0.75) + LAMPC*0.10;
      col = mix(col, inlay, cut*smoothstep(0., 0.12, uCrown.w));
      float body = smoothstep(0.02, -0.02, max(abs(c.x) - 0.245 - 0.18*(c.y + 0.215), max(-0.215 - c.y, c.y - 0.02)));
      col += vec3(0.10,1.05,0.80) * uCrown.w * (exp(-cd*26.)*0.42 + exp(-cd*7.)*0.13 + body*0.05) * (0.88 + 0.12*sin(uTime*1.7 + cell.x));
    }
    if (uPickK > 0.) {
      // choosing: what may be taken keeps its light, the rest of the table goes down
      int idx = int(cell.y)*8 + int(cell.x);
      bool open = isField && (((idx < 32 ? uPick.x >> uint(idx) : uPick.y >> uint(idx - 32)) & 1u) == 1u);
      col *= open ? 1. + 0.22*uPickK : 1. - 0.74*uPickK;
    }
    for (int i = 0; i < 20; i++) {
      if (i >= uTerN) break;
      vec4 tr = uTer[i];
      vec2 sq = tr.xy;
      vec2 l = p - sq;
      bool inside = isField && l.x >= 0. && l.x <= 1. && l.y >= 0. && l.y <= 1.;
      bool near = isField && l.x > -0.2 && l.x < 1.2 && l.y > -0.2 && l.y < 1.2;
      if (tr.z == 1.) {
        if (near) col = lavaAt(p, sq, tr.w, col, CE / SE);
        vec2 q = abs(l - 0.5) - 0.5; float d = length(max(q,0.));
        if (!near) col += vec3(1.0,0.30,0.05) * exp(-d*6.5) * 0.24 * min(tr.w, 1.);
      } else if (tr.z == 2.) {
        if (near) {   // frost on the board round the slab
          float sd = iceSd(p, sq, tr.w);
          float fr = smoothstep(0.16, 0.0, sd) * step(0., sd) * smoothstep(0.35, 0.8, fbm(p*16.)) * tr.w;
          col = mix(col, vec3(0.86,0.91,0.96)*(0.35 + a*0.7), fr*0.8);
        }
      } else if (tr.z == 3.) {
        // lava next turn: the tile scorches from the middle and a few bold seams glow through it
        if (inside) { float e = min(min(l.x, 1.-l.x), min(l.y, 1.-l.y));
          // warped cells, so the cracks wander; only stretches of them run hot, and the hot stretches creep
          vec2 wq = vec2(fbm(p*2.2 + sq*1.3), fbm(p*2.2 + sq*1.3 + 7.1)) - 0.5;
          vec2 vc = voro(p*3.3 + sq*1.7 + wq*1.1);
          float pulse = 0.65 + 0.35*sin(uTime*2.1 + sq.x*1.7 + sq.y*2.3);
          float fade = smoothstep(0.02, 0.16, e);
          float hot = smoothstep(0.30, 0.70, vnoise(p*4.6 + sq*2.3 + vec2(uTime*0.22, -uTime*0.17)));
          float crack = hair(vc.x, 0.022, 3.3) * fade;
          float seam = hair(vc.x, 0.018 + 0.026*hot, 3.3) * fade * hot;
          float halo = exp(-vc.x / 0.12) * fade * hot;
          float scorch = smoothstep(0.04, 0.45, e) * (0.70 + 0.30*vnoise(p*6.));
          vec3 charC = vec3(0.065,0.032,0.020) * (0.65 + 0.7*vnoise(p*9. + sq)) * (0.5 + a*0.7);
          col = mix(col, charC, scorch*0.66*tr.w);                                        // gold and lacquer char alike
          col = mix(col, col*vec3(1.1,0.55,0.35), smoothstep(0.30, 0.0, e)*0.25*tr.w);   // a heat tint toward the edges
          col *= 1. - 0.55*crack*tr.w;
          col += (vec3(1.8,0.48,0.07)*seam + vec3(0.55,0.12,0.01)*halo*0.6) * pulse * tr.w; }
      } else if (tr.z == 5.) {
        // a wall next turn: the joints of its stones show through the square, from the middle out
        if (inside) { float j; vec3 st = ashlar(l, sq, a, j); float e = max(abs(l.x - 0.5), abs(l.y - 0.5))*2.;
          float k = tr.w * smoothstep(1.15, 0.55, e - 0.35*tr.w);
          col = mix(col, st*1.5, 0.62*k); col *= 1. - 0.80*j*k; col += vec3(0.95,0.72,0.34)*smoothstep(0.035, 0.0, abs(e - 0.93))*0.20*tr.w*(0.4 + a); }
      } else if (tr.z == 6.) {
        // the square a wall stands on: laid stone
        if (inside) { float j; vec3 st = ashlar(l, sq, a, j); col = mix(col, st*(1. - 0.75*j)*(0.45 + 0.55*smoothstep(0.0, 0.42, abs(l.y - 0.5))), tr.w); }
      } else if (tr.z == 4.) {
        // ice next turn: rime creeps in from the edges with a crisp bright front; the rest of the tile goes cold
        if (inside) { float e = min(min(l.x, 1.-l.x), min(l.y, 1.-l.y));
          float n = fbm(p*6.5 + sq*3.1);
          float reach = (0.13 + 0.035*sin(uTime*1.3 + sq.x*1.7 + sq.y)) * tr.w;
          float fingers = fbm(p*11. + sq*5.7);                                   // frost reaches in unevenly, in fingers
          float d = e - reach*(0.55 + 0.9*fingers) - (n - 0.5)*0.22;
          float aa = uPx * 1.2;
          float rime = smoothstep(aa, -aa, d);
          float front = smoothstep(aa * 2.5, 0., abs(d));
          float fern = smoothstep(0.42, 0.78, fbm(p*13. + n*2.5));
          vec3 frost = vec3(0.80,0.88,0.96) * (0.38 + a*0.55) * (0.82 + 0.28*fern);
          col = mix(col, col*vec3(0.80,0.90,1.02) + vec3(0.025,0.035,0.045), 0.6*tr.w);
          col = mix(col, frost, rime*0.80*tr.w);
          col += vec3(0.80,0.92,1.05) * front * 0.40 * tr.w; }
      }
    }
    // ice slabs, with real thickness
    float kz = CE / SE;
    for (int i = 0; i < 20; i++) {
      if (i >= uTerN) break; vec4 tr = uTer[i]; if (tr.z != 2.) continue;
      if (x < tr.x - 0.22 || x > tr.x + 1.22 || zTop < tr.y - 0.22 || zTop > tr.y + 1.22 + ICEH*kz) continue;
      float yPrev = ICEH + 0.01, yHit = -1.;
      for (int s = 0; s < 16; s++) {
        float y = ICEH + 0.01 - float(s + 1) * (ICEH + 0.01) / 16.;
        if (iceH(vec2(x, zTop - y*kz), tr.xy, tr.w) >= y) {
          float lo = y, hi = yPrev;
          for (int b = 0; b < 4; b++) { float m = 0.5*(lo + hi); if (iceH(vec2(x, zTop - m*kz), tr.xy, tr.w) >= m) lo = m; else hi = m; }
          yHit = lo; break;
        }
        yPrev = y;
      }
      if (yHit > 0.003) {
        vec2 ph = vec2(x, zTop - yHit*kz);
        float e = 0.012;
        float hx = (iceH(ph + vec2(e,0.), tr.xy, tr.w) - iceH(ph - vec2(e,0.), tr.xy, tr.w)) / (2.*e);
        float hz = (iceH(ph + vec2(0.,e), tr.xy, tr.w) - iceH(ph - vec2(0.,e), tr.xy, tr.w)) / (2.*e);
        vec3 N = normalize(vec3(-hx, 1., -hz));
        vec2 under = ph + vec2(0., -yHit*kz*0.6) + N.xz * 0.11;
        bool d2; float a2; vec3 bcol = field(under.x, under.y, d2, a2);
        vec3 absorb = exp(-yHit * vec3(4.6, 2.5, 1.6));
        vec3 Ln; float al = lampAt(vec3(ph.x, yHit, ph.y), Ln);
        vec3 H = normalize(Ln + V);
        float fres = pow(1. - max(dot(N, V), 0.), 4.);
        vec2 vc = voro(ph * 3.6 + tr.xy * 1.9);
        float inner = hair(vc.x, 0.022, 3.6) * (0.4 + 0.6*vnoise(ph*9.));
        float frost = smoothstep(0.50, 0.85, fbm(ph * 13. + tr.xy));
        float wall = 1. - smoothstep(0.55, 0.85, N.y);
        vec3 ic = bcol * absorb * 0.90 + vec3(0.66,0.80,0.95) * (0.08 + 0.42*wall) * (0.35 + al*0.8);
        ic += vec3(0.88,0.94,1.0) * inner * 0.45 * (0.4 + al*0.6);
        ic = mix(ic, vec3(0.88,0.93,0.98) * (0.35 + al*0.7), frost * 0.30 * N.y);
        ic += (vec3(0.10,0.12,0.15) + envSalon(reflect(-V, N))) * fres * 1.4;
        ic += vec3(0.95,0.98,1.0) * smoothstep(0.75, 0.35, N.y) * smoothstep(0.15, 0.55, N.y) * 0.45 * (0.4 + al*0.6);   // a bright rim where the top turns into the wall
        ic += LAMPC * pow(max(dot(N, H), 0.), 260.) * al * 1.1;
        col = ic;
      }
    }
    if (uSweep > 0. && uSweep < 1.) { float sp = (x + zTop)/16.; float b = exp(-pow((sp - (uSweep*1.4 - 0.2))*9., 2.));
      col += (!dk && isField ? vec3(1.6,1.2,0.5) : vec3(0.7,0.55,0.25)) * b; }
    for (int i = 0; i < 24; i++) {
      if (i >= uMarkN) break;
      vec4 mk = uMark[i];
      vec2 l = p - mk.xy;
      if (l.x < -0.6 || l.x > 1.6 || l.y < -0.6 || l.y > 1.6) continue;
      vec2 c = l - 0.5; float r = length(c);
      float e = min(min(l.x, 1.-l.x), min(l.y, 1.-l.y));
      bool inside = l.x >= 0. && l.x <= 1. && l.y >= 0. && l.y <= 1.;
      if (mk.z == 1. && inside) { col = mix(col, vec3(1.0,0.85,0.45), 0.22*mk.w); col += vec3(1.0,0.82,0.4)*smoothstep(0.05,0.0,e)*0.55*mk.w; }
      else if (mk.z == 2.) { float dd = smoothstep(0.15, 0.12, r); col = mix(col, vec3(0.03,0.05,0.04), dd*0.7*mk.w); col += vec3(1.,0.84,0.45)*smoothstep(0.02,0.0,abs(r-0.135))*0.9*mk.w; }
      else if (mk.z == 3.) { col += vec3(1.,0.84,0.45)*smoothstep(0.03,0.0,abs(r-0.43))*0.9*mk.w; }
      else if (mk.z == 4. && inside) { col = mix(col, vec3(0.95,0.80,0.42), 0.26*mk.w); }
      else if (mk.z == 5.) { float ring = smoothstep(0.05, 0.0, abs(r - 0.40)); float glow = exp(-max(r-0.40,0.)*9.)*smoothstep(0.0,0.40,r);
        col += vec3(1.6,0.35,0.25)*(ring*1.2 + glow*0.08)*mk.w; }
      else if (mk.z == 6. && inside) { col = mix(col*1.25, vec3(0.10,0.80,0.62)*(0.35 + 0.5*a), 0.42*mk.w) + vec3(0.10,0.95,0.74)*exp(-e*9.)*0.10*mk.w; }   // marked by a card
    }
  } else if (inX && zTop < B0 && zTab >= B0) {
    // the frame's front face, carved like its top: lip, lacquer, a brass foot line
    float y = (uv.y - (B0-4.)*SE)/CE;
    vec3 P = vec3(x, y, B0);
    vec3 Ln; float a = lampAt(P, Ln);
    float k = (y - TABLE) / (-TABLE);
    vec3 N = normalize(vec3(0., k > 0.78 ? (k - 0.78) * 5. : 0., -1.));
    float ndl = max(dot(N, Ln), 0.);
    vec3 H = normalize(Ln + V);
    float F = 0.04 + 0.96 * pow(1. - max(dot(N, V), 0.), 5.);
    col = vec3(0.016,0.013,0.012)*(0.5 + ndl*a*1.6) + LAMPC * pow(max(dot(N, H), 0.), 150.) * a * 1.8 + envSalon(reflect(-V, N)) * F * 2.2;
    if (k < 0.16) col = brass(vec3(0., 0., -1.), Ln, a, vnoise(vec2(x*160., y*8.)));
  } else {
    col = woodTable(vec3(x, TABLE, zTab));
  }
  col *= 1. - uDark;
  o = vec4(col, 1.);
}`;

/* ---------- sprites: pieces and table objects ---------- */
export const PIECE_SHADE = `
uniform sampler2D uT0, uT1, uBg, uT2, uObj;
uniform vec3 uGlow;          // light from nearby lava
uniform int uMat;            // 0 crystal, 1 obsidian, 2 bordeaux lacquer, 3 object with per-pixel materials
uniform vec3 uL;             // light direction, camera space
uniform float uAlpha, uBurn, uGray, uLift;
uniform vec4 uTint;
uniform vec2 uRes;
uniform float uAxisPx, uTime, uLens;
uniform float uRefLen;       // reflections: the height fraction at which the mirror image has faded out
uniform int uReflect;
uniform mat3 uInv;
uniform float uFR;
uniform float uSE, uCE, uSR;
#define SE uSE
#define CE uCE
${GLSL_NOISE}
// geometric specular anti-aliasing: gNV is how far the normal turns across this pixel; a sharp lobe widens by it and
// dims as it spreads, so a corner one pixel wide shows a soft line of light instead of glittering dots
float gNV = 0.;
float lobe(float c, float s){ float s2 = 2./(2./(s + 2.) + gNV) - 2.; return pow(c, s2) * (s2 + 2.)/(s + 2.); }
vec3 env(vec3 R){
  vec3 room = vec3(0.018,0.030,0.024);
  vec3 col = mix(vec3(0.16,0.12,0.06), room, smoothstep(-0.35, 0.25, R.y));
  col += mix(vec3(0.02,0.06,0.045), vec3(0.20,0.16,0.08), 0.5) * smoothstep(0.0,-0.6,R.y) * 0.6;
  vec3 L = normalize(uL);
  float l = max(dot(R, L), 0.);
  col += vec3(1.0,0.86,0.62)*(lobe(l, 36.)*2.6 + pow(l, 5.)*0.22);
  col += vec3(1.0,0.92,0.80)*lobe(max(dot(R, normalize(vec3(0.72,0.50,0.48))),0.), 420.)*2.4;
  col += vec3(1.0,0.92,0.80)*lobe(max(dot(R, normalize(vec3(-0.78,0.36,0.50))),0.), 420.)*1.8;
  col += vec3(0.95,0.80,0.45)*pow(max(dot(R, normalize(vec3(0.15,-0.55,0.82))),0.), 8.)*0.20;
  // tall soft panels (the salon's windows and mirrors) give each vertical facet its own value
  float band = smoothstep(-0.25, 0.05, R.y) * smoothstep(0.75, 0.35, R.y);
  col += vec3(0.85,0.78,0.64) * band * (smoothstep(0.30, 0.55, R.x) * smoothstep(0.95, 0.70, R.x) * 1.1 + smoothstep(-0.30, -0.55, R.x) * smoothstep(-0.95, -0.72, R.x) * 0.6);
  col += vec3(1.0,0.90,0.72) * smoothstep(0.55, 0.85, R.y) * 0.35;                       // the chandelier above
  col += vec3(0.80,0.60,0.28) * smoothstep(-0.55, -0.9, R.y) * 0.22;                      // the gold board below
  col += vec3(0.35,0.30,0.22) * band * smoothstep(0.55, 0.95, R.z) * 0.18;
  return col;
}
uniform float uDust;         // the defeated army crumbling into sand, from the top down
uniform float uSink;         // rising out of the board: the height fraction still below it
uniform vec2 uMint;          // a piece changed for a time: the turns it has left, and its height in board units
uniform float uFrost;        // a piece locked in ice: a frosted shell, thicker toward the foot
vec4 shade(vec2 tc, vec2 fragPx, float rot){
  // sprite texels per screen pixel, taken before any branch so the derivatives are defined
  vec2 tsz = vec2(textureSize(uT0, 0));
  float tpp = max(length(dFdx(tc*tsz)), length(dFdy(tc*tsz)));
  vec4 A = texture(uT0, tc); vec4 B = texture(uT1, tc);
  // how far the normal turns around this pixel (Toksvig): the normal averaged over a footprint two pixels wide comes out
  // shorter where it turns. Screen derivatives would come per block of four pixels and leave every other corner glittering.
  // Empty texels count as no normal (divided out by coverage), and the length is taken relative to the texel's own.
  vec4 Am = textureLod(uT0, tc, log2(max(tpp * 2., 1.)));
  float nlm = length((Am.rgb / max(Am.a, 0.05))*2. - 1.), nl0 = length((A.rgb / max(A.a, 0.05))*2. - 1.);
  float nr = clamp(nlm / max(nl0, 0.05), 0.2, 1.);
  gNV = clamp(2.*(1. - nr)/nr - 0.004, 0., 0.25);
  float cov = A.a;
  if (cov < 0.003) return vec4(0.);
  // a contour about two screen pixels wide just inside the silhouette, at any zoom
  float contour = smoothstep(0.97, 0.45, textureLod(uT0, tc, log2(max(tpp * 2.4, 1.))).a);
  float rimIn = clamp(smoothstep(0.99, 0.55, textureLod(uT0, tc, log2(max(tpp * 5.0, 1.))).a) - contour, 0., 1.);   // the band just inside it
  vec3 N = normalize(A.rgb*2. - 1.);
  if (rot != 0.) { float c = cos(rot), s = sin(rot); N.xy = mat2(c,-s,s,c)*N.xy; }
  float thick = B.r, gold = B.g, ao = B.b, hf = B.a;
  float hfc = clamp(hf / max(cov, 0.05), 0., 1.);                                 // the height without the empty texels the filter mixes in
  if (uSink > 0. && hfc < uSink) return vec4(0.);
  vec3 V = vec3(0,0,1);
  vec3 L = normalize(uL);
  vec3 H = normalize(L + V);
  float ndl = max(dot(N,L), 0.), ndh = max(dot(N,H), 0.);
  vec3 R = reflect(-V, N);
  float fres = pow(1. - clamp(N.z, 0., 1.), 5.);
  vec3 lampC = vec3(1.0,0.88,0.68);
  vec3 col; float alpha = cov;
  if (uMat == 3) {                 // objects: the material and UV come from the bake
    vec4 M = texture(uT2, tc);
    float id = M.b; vec2 ouv = M.rg;
    float F = 0.04 + 0.96*fres;
    // a flat face mirrors a different part of the room at each point: bend the reflection by position
    vec3 Rp = normalize(R + vec3((tc.x - 0.5)*0.9, (0.5 - tc.y)*0.7, 0.));
    if (id < 1.5) {               // bordeaux lacquer under a clear coat
      col = vec3(0.24,0.026,0.050)*(0.10 + ndl*0.95) + env(Rp)*F*2.2 + lampC*(lobe(ndh,320.)*3.2 + pow(ndh,40.)*0.10)
          + vec3(1.0,0.9,0.78) * smoothstep(0.035, 0.0, abs(Rp.x - 0.38 - Rp.y*0.2)) * smoothstep(-0.2, 0.4, Rp.y) * 0.35;   // a window caught in the coat
    } else if (id < 2.5) {        // black glass over the time; the running side glows
      vec3 d = texture(uObj, ouv).rgb;
      float band = fract(ouv.x*2.);
      float streak = smoothstep(0.05, 0.0, abs(band - (0.22 + ouv.y*0.30))) * 0.07;
      col = d*1.6 + env(R)*F*0.7 + vec3(streak);
    } else if (id < 3.5) {        // paper and ink
      vec4 ink = texture(uObj, ouv);
      float fib = vnoise(ouv*vec2(900., 1400.))*0.5 + vnoise(ouv*vec2(240., 360.))*0.5;
      vec3 paper = vec3(0.93,0.885,0.775)*(0.92 + 0.10*fib);
      col = mix(paper, ink.rgb, ink.a)*(0.30 + ndl*0.95*lampC) + lampC*pow(ndh,30.)*0.035;
    } else if (id < 4.5) {        // page edges
      col = vec3(0.85,0.80,0.68)*(0.80 + 0.20*sin(hf*700.))*(0.30 + ndl*0.9);
    } else if (id < 5.5) {        // leather
      float gr = vnoise(tc*520.)*0.6 + vnoise(tc*130.)*0.4;
      col = vec3(0.20,0.038,0.048)*(0.85 + 0.3*gr)*(0.15 + ndl*0.9) + lampC*pow(ndh,24.)*0.06*gr + env(R)*F*0.3;
    } else {                      // satin ribbon
      col = vec3(0.46,0.06,0.10)*(0.2 + ndl*0.9) + lampC*pow(ndh,40.)*0.25;
    }
    // brushed brass, blended by the filtered gold mask so its borders stay smooth
    vec3 T = vec3(1,0,0); float th = dot(T, H); float aniso = pow(sqrt(max(1. - th*th, 0.)), 90.);
    float brush = vnoise(tc*vec2(14., 420.))*0.6 + vnoise(tc*vec2(6., 160.))*0.4;
    vec3 br = vec3(0.72,0.60,0.42);
    vec3 brassC = br*(env(Rp)*1.9 + ndl*0.30*lampC)*(0.82 + 0.36*brush) + br*lampC*(lobe(ndh,90.)*1.8 + aniso*0.45*brush)
                + vec3(1.0,0.9,0.7) * smoothstep(0.05, 0.0, abs(Rp.x - 0.30 - Rp.y*0.25)) * 0.45;
    col = mix(col, brassC, gold);
    col *= mix(0.55, 1., ao);
  } else if (uMat == 4) {          // dressed stone (the wall): dark, matt, chipped along its edges
    float grit = vnoise(tc*tsz*0.42)*0.55 + vnoise(tc*tsz*0.12)*0.45, vein = vnoise(tc*vec2(9., 7.) + 3.);
    vec3 stoneC = mix(vec3(0.125,0.128,0.134), vec3(0.205,0.196,0.182), vein) * (0.62 + 0.62*grit);
    col = stoneC * (0.20 + ndl*1.35*lampC) + lampC*pow(ndh, 18.)*0.045*grit + env(R)*0.030;
    col += stoneC * rimIn * 0.55;
    col *= mix(0.30, 1., ao);
  } else if (uMat == 2) {          // bordeaux lacquer (the clock)
    float F = 0.05 + 0.95*fres;
    col = vec3(0.30,0.035,0.065)*(0.10 + ndl*0.95) + env(R)*F*1.25 + lampC*lobe(ndh, 130.)*2.2;
    col *= mix(0.5, 1., ao);
  } else if (uMat == 1) {
    float F = 0.07 + 0.93*fres;
    col = vec3(0.012,0.011,0.016)*(0.25 + ndl) + env(R)*F*1.6 + lampC*lobe(ndh, 160.)*3.0 + lampC*pow(ndh,24.)*0.06;
    col += vec3(0.55,0.46,0.30)*pow(1. - clamp(N.z,0.,1.), 3.)*0.10;   // the gold board seen along the rim
    col *= mix(0.5, 1., ao);
    // on the dark lacquer squares a cool edge light keeps the black piece apart from the board
    if (uReflect == 0) {
      float bgL = dot(texture(uBg, vec2(fragPx.x, uRes.y - fragPx.y)/uRes).rgb, vec3(0.3,0.59,0.11));
      // a cool edge light keeps the black piece apart from the dark lacquer and from another black piece in front or behind
      col += vec3(0.30,0.33,0.36) * contour * (0.30 + 0.70*(1. - smoothstep(0.08, 0.30, bgL))) * 0.55;
    }
  } else {
    float F = 0.05 + 0.95*fres;
    if (uReflect == 1) {
      col = env(R)*0.6 + vec3(0.55,0.62,0.66)*0.18;
    } else {
      // look through the glass: the image behind flips across the axis and bends at the facets
      // the bend fades toward the top of the piece, so crowns and battlements read as solid shapes, not shards
      float bend = 1. - 0.8*smoothstep(0.55, 0.85, hf);
      float lx = mix(fragPx.x, mix(fragPx.x, uAxisPx - (fragPx.x - uAxisPx)*0.55, uLens), bend) + N.x*26.*(0.4+thick)*bend;
      float ly = fragPx.y - N.y*18.*(0.3+thick)*bend + 6.*bend;
      vec3 refr = texture(uBg, vec2(lx, uRes.y - ly)/uRes).rgb;
      vec3 absorb = mix(vec3(1.), vec3(0.74,0.86,0.94), thick);
      refr = refr*absorb*(1. - 0.22*thick)*1.12 + lampC*thick*0.05 + vec3(0.035,0.045,0.05);
      col = refr*(1. - F) + env(R)*F*1.3;
      // white crystal: a milky body that scatters the lamp, so it reads as the white army on gold and on green
      // the upper body is milkier still, so a head that stands in front of another piece reads as solid glass, not a window
      vec3 milk = vec3(0.86,0.89,0.92) * (0.16 + ndl*0.70) + env(R)*0.12;
      col = mix(col, milk, clamp(0.30 + 0.22*thick + 0.28*hf + 0.25*smoothstep(0.6, 0.85, hf), 0., 0.9));
    }
    col += (lampC*lobe(ndh, 240.)*3.6 + lampC*pow(ndh, 40.)*0.08) * (1. - 0.6*smoothstep(0.72, 0.95, hf));   // a flat crown facing the lamp would blow out
    // fire: a little dispersion where the glass is thin
    col += vec3(0.25,-0.05,-0.15)*lobe(ndh,90.)*0.6*(1.-thick);
    col *= mix(0.72, 1., ao);
    // where the glass turns away it goes dark over a bright ground and bright over a dark one:
    // the outline that keeps crystal readable on gold squares and on the dark wood alike
    float rim = smoothstep(0.46, 0.10, N.z);
    float bgL = uReflect == 1 ? 0.3 : dot(texture(uBg, vec2(fragPx.x, uRes.y - fragPx.y)/uRes).rgb, vec3(0.3,0.59,0.11));
    float onBright = smoothstep(0.10, 0.40, bgL);
    col *= 1. - 0.62*rim*onBright;
    col += (env(R)*0.9 + vec3(0.10,0.12,0.13)) * rim * (1. - onBright) * 0.9;
    col += vec3(0.05,0.06,0.065) * (1. - onBright) * (0.4 + thick);
    if (uReflect == 0) {
      col *= 1. - (0.50 + 0.30*onBright)*contour;                       // an ink line all round: over the gold and over a piece behind
      col += vec3(0.55,0.60,0.66) * rimIn * (0.35 + 0.65*(1. - onBright)) * 0.60;   // and a bright band just inside it
    }
  }
  // the gold rings, blended by the filtered mask (a coverage): a smooth border at any size, never a row of steps
  if (uMat != 3 && gold > 0.004) {
    vec3 g = vec3(0.98,0.76,0.34);
    vec3 gc = (g*(env(R)*0.85 + ndl*0.45*lampC + 0.03) + g*lampC*lobe(ndh, 70.)*1.6) * mix(0.6, 1., ao);
    col = mix(col, gc, gold);
  }
  // changed for a time: the gold turns mint, and the steps of the base light up, one for each turn left
  if (uMint.x > 0. && uReflect == 0) {
    float y = hfc * uMint.y;
    float a1 = smoothstep(0.100, 0.107, y) * smoothstep(0.140, 0.133, y) * clamp(uMint.x, 0., 1.);
    float a2 = smoothstep(0.044, 0.050, y) * smoothstep(0.066, 0.060, y) * clamp(uMint.x - 1., 0., 1.);
    float a3 = smoothstep(0.034, 0.026, y) * clamp(uMint.x - 2., 0., 1.);
    float up = gold * step(0.16, y) * clamp(uMint.x, 0., 1.);
    vec3 mintC = vec3(0.10,0.92,0.72);
    col = mix(col, mintC*(0.28 + ndl*0.75) + env(R)*0.30, up*0.85);
    float on = max(a1, max(a2, a3)) * smoothstep(0.25, 0.75, cov);
    col = mix(col, mintC*1.55 + env(R)*0.12, on*0.92);
  }
  // lava nearby lights the piece from below
  // lava nearby: an orange rim and a hot reflection from below; obsidian stays black
  if (uReflect == 0) {
    float rimG = pow(1. - clamp(N.z, 0., 1.), 3.0);
    float rwy = R.y*CE + R.z*uSR;                                     // where the reflection goes, in the world: down means the board
    float ground = smoothstep(0.05, -0.55, rwy) * (0.05 + 0.95*fres);
    col += uGlow * (rimG*0.9 + ground*1.6) * (1. - hf*0.5);
  }
  // burning in the lava: charred from below behind an ember edge
  if (uBurn > 0.) {
    float n = vnoise(tc*vec2(26., 40.) + uTime*0.6)*0.10;
    float lvl = uBurn*1.12 - 0.06;
    float d = hf - lvl + n;
    float ember = smoothstep(0.07, 0.0, abs(d));
    vec3 soot = vec3(0.025,0.018,0.014) * (0.6 + 0.6*vnoise(tc*60.));
    if (d < 0.) { col = soot; if (d < -0.22) alpha *= smoothstep(-0.55, -0.24, d); }
    col += vec3(3.0,0.9,0.18) * ember * (0.8 + 0.4*vnoise(tc*30. + uTime*4.));
  }
  if (uFrost > 0. && uReflect == 0) {
    float fr = uFrost * (0.12 + 0.55*smoothstep(0.55, 0.0, hf));                     // the frost climbs from the foot; the head stays the piece's own
    float crystals = smoothstep(0.55, 0.85, vnoise(tc*vec2(48., 70.)));
    vec3 iceC = vec3(0.76,0.87,0.98) * (0.32 + 0.75*ndl) + env(R)*0.28 + vec3(0.92,0.96,1.0)*crystals*0.30;
    col = mix(col, iceC, fr*0.55);
    col += vec3(0.55,0.72,0.90) * pow(1. - clamp(N.z, 0., 1.), 2.) * fr * 0.65;     // the cold rim of the shell
  }
  // the objects grey out with the room (kept for the table props)
  vec3 stone = vec3(0.42,0.41,0.38) * (0.22 + 0.85*ndl) * mix(0.45, 1.0, ao) * (0.80 + 0.40*vnoise(tc*vec2(70., 110.)));
  col = mix(col, stone, uGray);
  // crumbling to sand: grains loosen along a ragged line that runs down the piece; above it nothing is left
  if (uDust > 0.) {
    float gr = hash12(floor(tc*tsz*0.5));
    float hfu = clamp(hf / max(cov, 0.05), 0., 1.);    // filtering mixes the height with empty texels at the silhouette: undo it
    float d = (1.06 - uDust*1.18) - hfu + (vnoise(tc*vec2(28., 40.)) - 0.5)*0.14;
    float band = smoothstep(0.12, 0.0, d);
    vec3 sand = (uMat == 1 ? vec3(0.034,0.030,0.034) : vec3(0.58,0.62,0.66)) * (0.35 + 0.9*ndl) * (0.6 + 0.8*gr);
    col = mix(col, sand, band);
    alpha *= d < 0. ? 0. : mix(step(0.5, gr), 1., smoothstep(0.0, 0.05, d));
  }
  col = mix(col, uTint.rgb, uTint.a);
  col *= 1. + uLift;
  if (uReflect == 1) {
    vec2 uv = (uInv * vec3(fragPx, 1.)).xy;
    float x = uv.x + 4., z = uv.y/SE + 4.;
    float k = 0.15;                                                            // the lacquered table
    if (abs(x - 4.) < 4. + uFR && abs(z - 4.) < 4. + uFR) k = 0.22;              // the frame
    if (x > 0. && x < 8. && z > 0. && z < 8.) k = mod(floor(x) + floor(z), 2.) < 0.5 ? 0.46 : 0.08;
    alpha *= k * pow(1. - hf, 1.2) * smoothstep(uRefLen, uRefLen * 0.25, hf);   // a sheen at the base, gone before the next square
  }
  return vec4(col*alpha, alpha) * uAlpha;
}`;

export const VS_SPRITE = `#version 300 es
layout(location=0) in vec2 aCorner;
uniform mat3 uCam; uniform vec2 uRes;
uniform vec2 uAnchor, uAxU, uAxV, uSize, uAnc;
out vec2 vTc; out vec2 vPx;
void main(){
  vec2 sp = aCorner * uSize;
  vec2 uv = uAnchor + (sp.x - uAnc.x)*uAxU + (uAnc.y - sp.y)*uAxV;
  vec2 px = (uCam * vec3(uv, 1.)).xy;
  vPx = px; vTc = aCorner;
  gl_Position = vec4(px.x/uRes.x*2.-1., 1.-px.y/uRes.y*2., 0., 1.);
}`;
export const FS_SPRITE = `#version 300 es
precision highp float;
in vec2 vTc; in vec2 vPx; out vec4 o;
${PIECE_SHADE}
void main(){ o = shade(vTc, vPx, 0.); }`;

export const FS_SHADOW = `#version 300 es
precision highp float;
in vec2 vTc; in vec2 vPx; out vec4 o;
uniform sampler2D uT0, uT1; uniform float uA, uDust;
void main(){
  float hf = texture(uT1, vTc).a;
  float c = textureLod(uT0, vTc, 0.6 + hf*2.8).a;
  float a = c * uA * (1. - hf*0.45);
  if (uDust > 0.) { float hfu = clamp(hf / max(texture(uT0, vTc).a, 0.05), 0., 1.);
    a *= smoothstep(0.04, -0.04, hfu - (1.06 - uDust*1.18)); }                // only what is left of a crumbling piece casts
  o = vec4(0., 0., 0., a);
}`;

export const VS_BLOB = `#version 300 es
layout(location=0) in vec2 aCorner;
uniform mat3 uCam; uniform vec2 uRes; uniform vec2 uC, uR;
out vec2 vL;
void main(){ vL = aCorner*2.-1.; vec2 uv = uC + vL*uR; vec2 px = (uCam*vec3(uv,1.)).xy;
  gl_Position = vec4(px.x/uRes.x*2.-1., 1.-px.y/uRes.y*2., 0., 1.); }`;
export const FS_BLOB = `#version 300 es
precision highp float; in vec2 vL; out vec4 o; uniform float uA; uniform vec3 uCol; uniform int uKind; uniform vec2 uR; uniform float uHgt, uSE, uCE;
void main(){ float r = length(vL);
  if (uKind == 0) { float a = (1. - smoothstep(0.25, 1.0, r)) * uA; o = vec4(0,0,0,a); }
  else if (uKind == 2) {
    // a heap of sand with height: each pixel's view ray is marched down from the top of the heap until it meets the
    // surface (a rounded cone, ragged at the foot). Lit from the lamp on the left, dark on the far right side,
    // dark grains with a few warm specks; a contact shadow on the board beside it. uCol.r above 0.3 means glass sand.
    bool glass = uCol.r > 0.3;
    float R = uR.x / 1.25, Hh = uHgt;                             // the quad has a margin for the shadow
    vec2 q0 = vec2(vL.x*uR.x, vL.y*uR.y + Hh*uCE*0.5);          // board-plane offset from the base centre: (x, screen v)
    vec2 dq = vec2(fwidth(q0.x), fwidth(q0.y)) * 0.35;
    float cov = 0.; vec3 hitP = vec3(0.); bool any = false;
    for (int sIdx = 0; sIdx < 4; sIdx++) {
      vec2 q = q0 + dq * vec2(sIdx == 1 || sIdx == 3 ? 1. : -1., sIdx >= 2 ? 1. : -1.);
      for (int i = 0; i <= 18; i++) {
        float y = Hh * (1. - float(i) / 18.);
        float z = (q.y - y*uCE) / uSE;
        float sR = length(vec2(q.x, z)) / (R * (1. + 0.07*sin(atan(z, q.x)*5. + 1.3) + 0.04*sin(atan(z, q.x)*9. + 4.1)));
        float ym = Hh * max(1. - sR, 0.) * (1. + 0.6*sR);
        if (sR < 1. && y <= ym + 1e-4) { cov += 0.25; if (!any) { any = true; hitP = vec3(q.x, y, z); } break; }
      }
    }
    if (any) {
      float r = length(hitP.xz), sR = r / R;
      float dyds = Hh * (-0.4 - 1.2*sR);                           // slope of the profile
      vec2 dir = hitP.xz / max(r, 1e-4);
      vec3 n = normalize(vec3(-dyds/R * dir.x, 1., -dyds/R * dir.y));
      vec3 L = normalize(vec3(-0.70, 0.85, -0.25));                  // the lamp, to the left and a little in front
      float lit = 0.06 + 1.25*max(dot(n, L), 0.);
      vec2 gc = floor(hitP.xz / R * 7.); float g = fract(sin(dot(gc, vec2(12.9898,78.233)))*43758.5453);
      float g2 = fract(sin(dot(gc, vec2(39.3468,11.135)))*24634.6345);
      vec3 base = uCol * (0.80 + 0.40*g);
      vec3 c = base * lit;
      float spec = pow(max(dot(n, normalize(L + vec3(0., 0.6, -0.8))), 0.), 48.);
      c += vec3(1.0,0.86,0.62) * spec * (glass ? 0.45 : 0.12);                     // a narrow sheen on the lit flank
      c += vec3(1.0,0.84,0.55) * step(0.975, g2) * max(dot(n, L), 0.) * 0.45;   // a few warm specks catching the lamp
      if (glass) c += vec3(0.50,0.60,0.70) * smoothstep(0.55, 1.0, sR) * 0.25;
      float a = cov * uA;
      o = vec4(c*a, a);
    } else {
      // contact shadow on the board, away from the lamp
      vec2 g0 = vec2(q0.x, q0.y / uSE) - vec2(0.30*R, 0.10*R);
      float sh = (1. - smoothstep(0.75*R, 1.15*R, length(g0))) * 0.5 * uA;
      o = vec4(0., 0., 0., sh);
    } }
  else if (uKind == 3) {
    // a legal move: a dark dot with a brass ring (uA > 0); with uA < 0 only a faint ring, drawn over a piece standing in front
    float aa = fwidth(r) * 1.2;
    float fill = smoothstep(1.0 + aa, 1.0 - aa, r);
    float ring = smoothstep(0.17 + aa, 0.05, abs(r - 0.86));
    vec3 c = mix(vec3(0.02,0.035,0.03), vec3(1.0,0.84,0.45)*1.05, ring);
    float a = uA > 0. ? max(fill * 0.72, ring) * uA : ring * -uA;
    o = vec4(c * a, a); }
  else { float a = smoothstep(1.0, 0.82, r) * smoothstep(0.55, 0.80, r) * uA; o = vec4(uCol*a, 0.); }   // additive ring
}`;

/* shards: triangles cut from a piece sprite, lit like the piece */
export const VS_SHARD = `#version 300 es
layout(location=0) in vec2 aUv; layout(location=1) in vec2 aTc; layout(location=2) in float aRot; layout(location=3) in float aA;
uniform mat3 uCam; uniform vec2 uRes;
out vec2 vTc; out vec2 vPx; out float vRot; out float vA;
void main(){ vec2 px = (uCam*vec3(aUv,1.)).xy; vPx = px; vTc = aTc; vRot = aRot; vA = aA;
  gl_Position = vec4(px.x/uRes.x*2.-1., 1.-px.y/uRes.y*2., 0., 1.); }`;
export const FS_SHARD = `#version 300 es
precision highp float;
in vec2 vTc; in vec2 vPx; in float vRot; in float vA; out vec4 o;
${PIECE_SHADE}
void main(){ vec4 c = shade(vTc, vPx, vRot); o = c * vA; }`;

/* cracks of light across a piece before it breaks */
export const VS_LINE = `#version 300 es
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 aP;  // p0.xy p1.xy in uv
layout(location=2) in vec4 aT;  // t0.xy t1.xy sprite texcoords
layout(location=3) in vec2 aWI; // width px, intensity
uniform mat3 uCam; uniform vec2 uRes; uniform float uWMul;
out vec2 vTc; out float vAcross; out float vI;
void main(){
  vec2 a = (uCam*vec3(aP.xy,1.)).xy, b = (uCam*vec3(aP.zw,1.)).xy;
  vec2 d = normalize(b - a + 1e-5), n = vec2(-d.y, d.x);
  float s = aCorner.x, w = (aCorner.y*2.-1.);
  vec2 px = mix(a, b, s) + n*w*aWI.x*uWMul;
  vTc = mix(aT.xy, aT.zw, s); vAcross = w; vI = aWI.y;
  gl_Position = vec4(px.x/uRes.x*2.-1., 1.-px.y/uRes.y*2., 0., 1.);
}`;
export const FS_LINE = `#version 300 es
precision highp float; in vec2 vTc; in float vAcross; in float vI; out vec4 o;
uniform sampler2D uT0; uniform vec3 uCol; uniform int uMode;
void main(){ float m = texture(uT0, vTc).a;
  if (uMode == 1) { float k = exp(-vAcross*vAcross*6.) * m; o = vec4(0., 0., 0., k*0.92); }      // the dark split
  else { float k = exp(-vAcross*vAcross*2.5) * m; o = vec4(uCol*k*vI, 0.); } }`;

/* particles: instanced quads; kinds pick the shape and blend */
export const VS_PART = `#version 300 es
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 aPS;   // uv.xy, size (uv units), rotation
layout(location=2) in vec4 aCol;  // rgba
layout(location=3) in vec4 aK;    // kind, stretch.x, stretch.y, seed
uniform mat3 uCam; uniform vec2 uRes;
out vec2 vL; out vec4 vCol; out float vKind; out float vSeed;
void main(){
  vec2 c = aCorner*2.-1.;
  vec2 st = aK.yz;
  vec2 off;
  if (length(st) > 1e-5) { vec2 d = normalize(st); vec2 n = vec2(-d.y, d.x); off = d*c.x*(aPS.z + length(st)) + n*c.y*aPS.z*0.45; }
  else { float r = aPS.w; off = mat2(cos(r), -sin(r), sin(r), cos(r)) * c * aPS.z; }
  vec2 px = (uCam*vec3(aPS.xy + off, 1.)).xy;
  vL = c; vCol = aCol; vKind = aK.x; vSeed = aK.w;
  gl_Position = vec4(px.x/uRes.x*2.-1., 1.-px.y/uRes.y*2., 0., 1.);
}`;
export const FS_PART = `#version 300 es
precision highp float;
in vec2 vL; in vec4 vCol; in float vKind; in float vSeed; out vec4 o;
${GLSL_NOISE}
void main(){
  float r = length(vL); vec3 c = vCol.rgb; float a = vCol.a; int k = int(vKind + 0.5);
  if (k == 0) { float m = 1. - smoothstep(0.2, 1., r); o = vec4(c*a*m, a*m); }                       // soft, blended (dust)
  else if (k == 1) { float m = exp(-dot(vL*vec2(1.,3.2), vL*vec2(1.,3.2))*2.2); o = vec4(c*a*m, 0.); } // spark streak, additive
  else if (k == 2) { float m = exp(-r*r*5.); o = vec4(c*a*m*(1.+exp(-r*r*40.)), 0.); }              // ember / glow, additive
  else if (k == 3) { float m = exp(-abs(vL.x)*28.)*exp(-abs(vL.y)*3.) + exp(-abs(vL.y)*28.)*exp(-abs(vL.x)*3.); m += exp(-r*r*30.);
                     o = vec4(c*a*m, 0.); }                                                             // four-point glint
  else if (k == 4) { if (abs(vL.x) > 1. || abs(vL.y) > 0.55) discard; o = vec4(c*a, a); }               // confetti
  else if (k == 5) { float n = fbm(vL*1.6 + vSeed*13.); float m = (1. - smoothstep(0.1, 1., r)) * smoothstep(0.25, 0.65, n + 0.25*(1.-r));
                     o = vec4(c*a*m, a*m); }                                                            // smoke
  else if (k == 7) { float m = smoothstep(1., 0.55, r); o = vec4(c*a*m*(1.2 - 0.5*vL.y), a*m); }      // a grain of sand, lit from above
  else { float m = smoothstep(1., 0.86, r)*smoothstep(0.6, 0.85, r); o = vec4(c*a*m, 0.); }             // ring
}`;

/* fog and ice vapour: a thin volume over the board, drawn after the pieces */
export const FS_VOLUME = `#version 300 es
precision highp float;
out vec4 o;
uniform mat3 uInv; uniform vec2 uRes; uniform float uTime;
uniform float uFog; uniform float uLow;
uniform vec4 uHoles[16]; uniform int uHoleN;
uniform vec4 uIce[6]; uniform int uIceN;
uniform vec3 uLamp;
uniform float uSE, uCE, uPx;
uniform float uHalf;         // the fog covers the board from this rank line back (4 = the bot's half)
#define SE uSE
#define CE uCE
${GLSL_NOISE}
const vec3 LAMPC = vec3(1.0, 0.88, 0.68);
// the top of the fog at a ground point: a low billowing bank over the bot's half that rises into walls round my
// squares and along its front, never enters a clear square, and slopes down in front of one so the camera sees all of it.
// relief and curl come in from the caller (worked out once per pixel)
float fogTop(vec2 p, float relief, float wob, out float face, out float capK){
  face = 0.; capK = 0.;
  float outD = length(vec2(max(abs(p.x - 4.) - 4., 0.), max(abs(p.y - 4.) - 4., 0.)));
  float rim = outD + (relief - 0.5)*0.40;                         // an uneven outline at the back and sides, never a panel
  if (rim > 0.34) return -1.;
  float hAmb = (0.22 + 0.28*relief) * smoothstep(0.34, -0.05, rim);
  float dHalf = p.y - uHalf - (wob - 0.35)*0.28;                  // the front wavers, short tongues reach forward
  float dS = 9., cap = 9.;
  for (int i = 0; i < 16; i++) { if (i >= uHoleN) break; vec2 c = uHoles[i].xy; vec2 q = abs(p - c) - vec2(0.5);
    dS = min(dS, length(max(q, 0.)) + min(max(q.x, q.y), 0.));
    float fr = (c.y - 0.5) - p.y;                                  // how far in front of the square
    float side = smoothstep(1.25, 0.45, abs(p.x - c.x));           // the slope fades into the bank to the sides
    if (fr > -0.05) cap = min(cap, mix(9., max(fr, 0.) * SE / CE * 0.95 + 0.08, side)); }
  float dHole = dS - 0.015 - wob*0.09;                            // the curl only ever pushes the fog outward
  float dW = min(dHole, dHalf);
  if (dW <= 0.) return -1.;
  face = exp(-max(dHole, 0.) / 0.12);
  float wW = 0.17 + 0.16*wob;                                       // the wall's width and height change round the ring
  float rise = smoothstep(0.0, 0.22 + 0.16*relief, dW);
  float natural = (hAmb * (1. + (0.45 + 1.1*relief)*exp(-dW / wW)) + 0.06*exp(-dW / wW)) * rise;
  capK = clamp((natural - cap) / 0.30, 0., 1.);
  return min(natural, cap);
}
void main(){
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = (uInv*vec3(px,1.)).xy;
  float x = uv.x + 4.;
  float zf = uv.y / SE + 4.;                                       // the floor point under this pixel
  float zm = (uv.y - 0.30*CE)/SE + 4.;
  vec2 pm = vec2(x, zm);
  const float YMAX = 1.0; const int NS = 14; float dy = YMAX / float(NS);
  // ---- the fog's relief, curl and grain, once per pixel
  float relief = 0., wob = 0., n = 0., roll = 0., hS = -1.;
  bool fogHere = uFog > 0. && zf > uHalf - 0.8 && abs(x - 4.) < 4.8 && zf < 9.6;
  if (fogHere) {
    relief = vnoise(pm*0.85 + vec2(uTime*0.04, -uTime*0.03))*0.65 + vnoise(pm*1.9 + vec2(-uTime*0.05, uTime*0.04))*0.35;
    wob = vnoise(pm*1.3 + vec2(uTime*0.06, -uTime*0.04));
    n = fbm3(pm*2.7 + vec2(-uTime*0.05, uTime*0.035));
    float front = 9.4 - uFog*11.;
    roll = smoothstep(front - 0.2, front + 1.0, zm + (relief - 0.5)*1.6);
    float f0, c0; hS = fogTop(pm, relief, wob, f0, c0);
  }
  // the bank's own slope lights it: tops toward the lamp bright and warm, far sides and hollows dark
  float hs = max(hS, 0.);
  float dhx = dFdx(hs), dhy = dFdy(hs), dpx = dFdx(pm.x), dpy = dFdy(pm.y);
  vec2 g = vec2(dhx / (abs(dpx) > 1e-5 ? dpx : 1e-5), dhy / (abs(dpy) > 1e-5 ? dpy : 1e-5));
  g = clamp(g * 0.85, vec2(-2.2), vec2(2.2));                     // the broad slopes and the walls light by their direction
  vec3 nrm = normalize(vec3(-g.x, 1., -g.y));
  vec3 toL = uLamp - vec3(x, hs, zm);
  float li = 46. / (dot(toL, toL) + 8.);
  float lit = clamp(dot(nrm, normalize(toL)), 0., 1.);
  // ---- the ice: the slab outline, as in the board shader, so the mist lies on the real slab
  float iceN = 0., iceSdMin = 9.;
  if (uIceN > 0) {
    iceN = fbm(pm*1.7 + vec2(uTime*0.16, uTime*0.06));
    for (int i = 0; i < 6; i++) { if (i >= uIceN) break; vec2 cell = uIce[i].xy; vec2 l = pm - cell - 0.5;
      float nn = vnoise(l*2.2 + cell*2.3)*0.65 + vnoise(l*5. + 3.)*0.35;
      vec2 q = abs(l) - vec2(0.41) + 0.16; float sdb = length(max(q,0.)) + min(max(q.x,q.y),0.) - 0.16;
      iceSdMin = min(iceSdMin, sdb + (nn - 0.5)*0.18 + (1. - uIce[i].w)*0.55); }
  }
  // ---- march the view ray from the nearest point (the top) down to the floor; each step takes the share of itself
  // that lies under the fog's top, so the crest is smooth without jitter or stipple
  vec3 acc = vec3(0.); float T = 1.;
  if (fogHere || (uIceN > 0 && iceSdMin < 0.9)) {
    for (int s = 0; s < NS; s++) {
      float y = YMAX - (float(s) + 0.5) * dy;
      float z = (uv.y - y*CE)/SE + 4.;
      float dens = 0., white = 0., face = 0., capK = 0.;
      if (fogHere) {
        float ht = fogTop(vec2(x, z), relief, wob, face, capK);
        float cov = clamp((ht - (y - dy*0.5)) / dy, 0., 1.);
        float wisp = mix(1., 0.30, smoothstep(ht - 0.22, ht, y));    // the top is thin and soft, the body below is thick
        dens += (2.2 + 2.0*smoothstep(0.25, 0.8, n)) * roll * uFog * 2.3 * (1. + 2.0*capK) * cov * wisp;
      }
      if (uIceN > 0 && iceSdMin < 0.9) {
        // the mist lies on the slab, spills over its rim and creeps less than half a square
        float d = max(iceSdMin, 0.);
        float top = iceSdMin < 0. ? 0.15 : 0.0;
        float layer = exp(-max(y - top, 0.) * 14.) * step(y, top + 0.3);
        float m = exp(-d * 4.5) * layer * smoothstep(0.55, 0.20, d) * smoothstep(0.30, 0.75, iceN + 0.12*sin(uTime*0.7 + d*5.)) * 2.6;
        dens += m; white += m;
      }
      if (dens <= 0.) continue;
      vec3 body = mix(vec3(0.05,0.055,0.055), vec3(0.47,0.47,0.45), clamp(li*0.6, 0., 1.)) * (0.72 + 0.50*n);
      float wallK = smoothstep(0.05, 0.5, face);                     // on a wall the light reads harder than on the bank
      vec3 fogC = body * mix(0.60 + 0.55*lit, 0.38 + 0.95*lit, wallK) + LAMPC * pow(lit, 3.) * clamp(li, 0., 1.4) * mix(0.12, 0.26, wallK);
      fogC *= 1. - 0.16*smoothstep(0.30, 0.04, hs);                 // hollows sit a little darker
      fogC *= 1. - 0.22*face*(1. - lit);                              // the side turned from the lamp falls into shade
      vec3 mistC = mix(vec3(0.30,0.36,0.40), vec3(0.88,0.93,0.97), clamp(li*0.7, 0., 1.));
      vec3 c = mix(fogC, mistC, clamp(white / max(dens, 1e-4), 0., 1.));
      float a = 1. - exp(-dens * 0.36);
      acc += T * a * c;
      T *= 1. - a;
    }
  }
  // the walls' soft shadow on the board inside each of my squares
  if (uFog > 0.) {
    float ao = 0.;
    for (int i = 0; i < 16; i++) { if (i >= uHoleN) break; vec2 q = abs(vec2(x, zf) - uHoles[i].xy) - vec2(0.5);
      float dIn = -(length(max(q, 0.)) + min(max(q.x, q.y), 0.));
      if (dIn > 0.) ao = max(ao, exp(-dIn / 0.25)); }
    T *= 1. - 0.45*ao*uFog;
  }
  o = vec4(acc, 1. - T);
}`;

/* post: bright pass, blur, composite */
export const FS_BRIGHT = `#version 300 es
precision highp float; out vec4 o; uniform sampler2D uS; uniform vec2 uRes; uniform float uTh;
void main(){ vec2 tc = gl_FragCoord.xy/uRes; vec3 c = vec3(0.);
  vec2 d = 1./uRes;
  for (int j=0;j<2;j++) for (int i=0;i<2;i++) c += texture(uS, tc + (vec2(i,j)-0.5)*d).rgb;
  c *= 0.25; float l = max(c.r, max(c.g, c.b)); o = vec4(c * smoothstep(uTh, uTh + 0.6, l), 1.); }`;
export const FS_BLUR = `#version 300 es
precision highp float; out vec4 o; uniform sampler2D uS; uniform vec2 uRes; uniform vec2 uDir;
void main(){ vec2 tc = gl_FragCoord.xy/uRes; vec2 d = uDir/uRes;
  vec3 c = texture(uS, tc).rgb*0.2270;
  c += (texture(uS, tc + d*1.3846).rgb + texture(uS, tc - d*1.3846).rgb)*0.3162;
  c += (texture(uS, tc + d*3.2308).rgb + texture(uS, tc - d*3.2308).rgb)*0.0703;
  o = vec4(c, 1.); }`;
export const FS_POST = `#version 300 es
precision highp float; out vec4 o;
uniform sampler2D uS, uB1, uB2; uniform vec2 uRes;
uniform vec4 uWave[4]; uniform int uWaveN;
uniform vec4 uFlash; uniform float uBloom, uSat, uExpo, uBars, uVig;
uniform vec3 uSpot; uniform float uSpotK; uniform float uCere;
uniform vec4 uHeat[6]; uniform int uHeatN; uniform float uTime;
${GLSL_NOISE}
void main(){
  vec2 fc = gl_FragCoord.xy; vec2 tc = fc/uRes;
  vec2 px = vec2(fc.x, uRes.y - fc.y);
  vec2 off = vec2(0.); float ringLight = 0.;
  for (int i = 0; i < 4; i++) { if (i >= uWaveN) break; vec4 w = uWave[i];
    vec2 d = px - w.xy; float r = length(d); float x = (r - w.z) / (18. + w.z*0.08);
    float k = exp(-x*x*2.) * w.w; off += normalize(d + 1e-4) * k * 22.; ringLight += k; }
  for (int i = 0; i < 6; i++) { if (i >= uHeatN) break; vec4 hz = uHeat[i];
    vec2 d = (px - hz.xy) / hz.z; d.y = d.y * 0.65 + 0.35;               // the hot air rises above the crater
    float k = exp(-dot(d, d) * 2.2) * hz.w;
    off += (vec2(vnoise(px*0.045 + vec2(0., uTime*3.1)), vnoise(px*0.045 + vec2(7.3, uTime*2.7))) - 0.5) * k * 7.; }
  vec2 stc = (px - off); stc = vec2(stc.x, uRes.y - stc.y)/uRes;
  vec3 c = texture(uS, stc).rgb;
  c += (texture(uB1, stc).rgb*0.65 + texture(uB2, stc).rgb*0.85) * uBloom;
  c += vec3(1.,0.9,0.7)*ringLight*0.06;
  // spotlight for the checkmate: the room goes dark except the circle on the king
  if (uSpotK > 0.) { float r = length(px - uSpot.xy); float m = smoothstep(uSpot.z*1.25, uSpot.z*0.75, r); c *= mix(1., 0.10 + 1.15*m, uSpotK); }
  c *= 1. - 0.93*uCere;                       // the black field of the victory ceremony
  float l = dot(c, vec3(0.2126,0.7152,0.0722));
  c = mix(vec3(l), c, uSat) * uExpo;
  // filmic shoulder so highlights roll off instead of clipping
  c = c*(2.51*c + 0.03)/(c*(2.43*c + 0.59) + 0.14);
  c += uFlash.rgb*uFlash.a;
  vec2 q = tc - 0.5; c *= 1. - dot(q,q)*uVig;
  c += (hash12(fc) - 0.5)/255.;
  float bars = uBars * 0.11;
  if (tc.y < bars || tc.y > 1. - bars) c = vec3(0.);
  o = vec4(clamp(c, 0., 1.), 1.);
}`;

/* flat textured surfaces in the world: the score book, the clock faces */
export const VS_FLAT = `#version 300 es
layout(location=0) in vec3 aW; layout(location=1) in vec2 aTc;
uniform mat3 uCam; uniform vec2 uRes;
uniform float uSE, uCE;
#define SE uSE
#define CE uCE
out vec3 vW; out vec2 vTc;
void main(){ vW = aW; vTc = aTc; vec2 uv = vec2(aW.x - 4., (aW.z - 4.)*SE + aW.y*CE);
  vec2 px = (uCam*vec3(uv,1.)).xy; gl_Position = vec4(px.x/uRes.x*2.-1., 1.-px.y/uRes.y*2., 0., 1.); }`;
export const FS_FLAT = `#version 300 es
precision highp float; in vec3 vW; in vec2 vTc; out vec4 o;
uniform sampler2D uTex; uniform vec3 uLamp; uniform float uLampI; uniform vec3 uN; uniform float uGloss, uEmit, uAlpha, uGray;
uniform float uSE, uCE, uSR;
#define SE uSE
#define CE uCE
void main(){
  vec4 t = texture(uTex, vTc);
  vec3 L = uLamp - vW; float d = length(L); L /= d; float a = uLampI*46./(d*d + 8.);
  vec3 V = vec3(0., uSR, -CE); vec3 H = normalize(L + V);
  float ndl = max(dot(uN, L), 0.);
  vec3 c = t.rgb*(0.20 + ndl*a*0.95*vec3(1.,0.90,0.72)) + vec3(1.,0.88,0.66)*pow(max(dot(uN,H),0.), 40.)*a*uGloss + t.rgb*uEmit*vec3(1.,0.94,0.82);
  c = mix(c, vec3(dot(c, vec3(0.3,0.59,0.11)))*0.55, uGray);
  float al = t.a*uAlpha; o = vec4(c*al, al);
}`;

export const FS_BLIT = `#version 300 es
precision highp float; out vec4 o; uniform sampler2D uS; uniform vec2 uRes;
void main(){ o = texture(uS, gl_FragCoord.xy/uRes); }`;
