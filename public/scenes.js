// Every scene is one GLSL function: vec3 scene(vec2 p, vec2 uv).
// p is centred and aspect-corrected (y runs -0.5..0.5), uv is 0..1.
// To add a scene, append { name, glsl } to SCENES. Nothing else needs changing.

export const VERT = `
attribute vec2 a;
void main(){ gl_Position = vec4(a, 0.0, 1.0); }`;

const HEAD = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;    // seconds
uniform float uTravel;  // distance driven: moves faster when the music is louder
uniform float uBass, uMid, uTreb, uLevel; // 0..1
uniform float uBeat;    // jumps to 1 on a beat, then decays
uniform float uLean;    // -1..1, car turning
uniform float uFade;    // crossfade between scenes
uniform float uHead, uFrac;
uniform vec3 uC0, uC1, uC2; // night, main, accent
uniform sampler2D uSpec, uWave, uPrev;

float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){
  vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y);
}
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
// Spectrum: f 0 (bass)..1 (treble). age 0 (now)..1 (about 1.5 s ago).
float spec(float f, float age){
  return texture2D(uSpec, vec2(clamp(f,0.01,0.99), (uHead + 0.5 - clamp(age,0.0,1.0)*60.0 - 1.0 + uFrac)/64.0)).r;
}
float wave(float x){ return texture2D(uWave, vec2(x,0.5)).r*2.0-1.0; }
vec3 ramp(float t){
  t = clamp(t,0.0,1.0);
  return t<0.5 ? mix(uC0,uC1,t*2.0) : mix(uC1,uC2,t*2.0-1.0);
}
`;

const TAIL = `
void main(){
  vec2 uv = gl_FragCoord.xy/uRes;
  vec2 p = (gl_FragCoord.xy-0.5*uRes)/uRes.y;
  p = rot(uLean*0.22)*p;
  vec3 c = scene(p, uv);
  c = c/(1.0+max(max(c.r,c.g),c.b)*0.28);
  gl_FragColor = vec4(mix(texture2D(uPrev,uv).rgb, c, uFade), 1.0);
}`;

const nightRoad = `
vec3 skyline(vec2 q){
  float ax = abs(q.x);
  float n = 26.0;
  float id = floor(ax*n);
  float f = id/n/1.05;
  float h = 0.035 + 0.05*hash(vec2(id,3.0)) + 0.36*spec(f,0.0)*(1.0-0.25*f);
  float cx = fract(ax*n);
  float body = step(0.07,cx)*step(cx,0.93)*step(q.y,h);
  vec2 w = vec2(cx*3.0, q.y*62.0);
  float pane = smoothstep(0.12,0.24,fract(w.x))*smoothstep(0.88,0.76,fract(w.x))
             * smoothstep(0.15,0.3,fract(w.y))*smoothstep(0.85,0.7,fract(w.y));
  float lit = 0.35+0.65*step(0.35,hash(vec2(id*7.0+floor(w.x),floor(w.y))));
  vec3 col = ramp(0.45+q.y*1.7)*pane*lit*1.5;
  col += uC2*smoothstep(0.012,0.0,abs(q.y-h))*0.9;
  return col*body + uC0*0.3*body;
}
vec3 scene(vec2 p, vec2 uv){
  p.y += 0.06;
  vec3 col = uC0*0.35 + uC1*0.42*exp(-abs(p.y)*6.5)*(0.45+0.75*uBass);
  if(p.y > 0.0){
    col += step(0.9965,hash(floor(p*170.0)))*0.45*smoothstep(0.1,0.4,p.y);
    col += skyline(p);
  } else {
    float d = -p.y;
    float z = 0.16/(d+0.004);
    float x = p.x*z;
    // wet tarmac: the skyline mirrored and broken up by ripples
    vec2 r = vec2(p.x + (noise(vec2(p.x*22.0, z*5.0+uTravel*3.0))-0.5)*0.54*d, d*1.15);
    col = col*0.4 + skyline(r)*(0.42*exp(-d*3.2));
    float dash = smoothstep(0.022,0.008,abs(x))*step(0.5,fract(z*0.55+uTravel*1.1));
    float edge = smoothstep(0.03,0.01,abs(abs(x)-0.62));
    float far = exp(-z*0.09);
    col += (uC2*dash*1.3 + uC1*edge*0.9)*far;
  }
  // streetlamps sweeping past, each one tied to its own slice of the music
  for(int i=0;i<6;i++){
    float fi = float(i);
    float z = mod(fi*1.5 - uTravel*1.5, 9.0)+0.28;
    float e = 0.35+1.5*spec(mod(fi*0.15,0.8),0.0);
    float fog = exp(-z*0.24)*smoothstep(0.28,0.7,z)*smoothstep(9.28,8.0,z);
    vec2 a = vec2(0.62,0.42)/z;
    vec2 q = vec2(abs(p.x),p.y)-a;
    float g = 0.0022/(dot(q,q)*z*z*0.5+0.0011);
    float pole = smoothstep(0.012/z,0.0,abs(abs(p.x)-0.70/z))*step(p.y,a.y)*step(-0.16/z,p.y);
    vec2 m = vec2(abs(p.x),p.y)-vec2(0.62,-0.60)/z;
    float refl = 0.0014/(m.x*m.x*z*z*5.0+m.y*m.y*z*z*0.35+0.004)*step(p.y,0.0);
    col += (uC2*g*0.55 + uC1*refl*0.7)*e*fog + uC0*pole*0.5*fog;
  }
  return col;
}`;

const tunnel = `
vec3 scene(vec2 p, vec2 uv){
  p += 0.05*vec2(sin(uTravel*0.31),cos(uTravel*0.23));
  float r = length(p)+0.0001;
  float a = abs(atan(p.x,-p.y)/3.14159);      // 0 at the bottom, 1 at the top
  float z = 0.32/r;
  float seg = 18.0;
  float id = floor(a*seg);
  // sound enters at the far end and rushes out to the viewer
  float age = clamp(1.0-z/3.6,0.0,1.0);
  float s = spec((id+0.5)/seg*0.92,age);
  float gz = z*3.0 + uTravel*2.4;
  vec2 g = vec2(fract(a*seg), fract(gz));
  float edge = smoothstep(0.04,0.13,g.x)*smoothstep(0.96,0.87,g.x)*smoothstep(0.05,0.16,g.y)*smoothstep(0.95,0.84,g.y);
  float vary = 0.65+0.35*hash(vec2(id,mod(floor(gz),64.0)));
  float fog = exp(-z*0.26)*smoothstep(0.0,0.10,r);
  vec3 col = ramp(0.22+s*0.95)*edge*vary*(0.10+1.75*s*s)*fog;
  col += uC1*(1.0-edge)*0.10*fog*(0.5+uMid);
  // light at the end
  col += mix(uC1,uC2,0.6)*(0.006+0.018*uBass+0.010*uBeat)/(r*r+0.012);
  return col;
}`;

const oil = `
float fbm(vec2 p){ float v=0.0,a=0.5; for(int i=0;i<3;i++){ v+=a*noise(p); p=rot(0.6)*p*2.03+7.1; a*=0.5; } return v; }
vec3 scene(vec2 p, vec2 uv){
  float t = uTravel*0.16;
  vec2 q = p*2.1;
  float r = length(p);
  q += normalize(p+0.0001)*0.16*spec(0.06,clamp(r*0.8,0.0,1.0)); // bass ripples out from the middle
  vec2 w = vec2(fbm(q+vec2(0.0,t)), fbm(q+vec2(5.2,-t*0.8)));
  vec2 v = vec2(fbm(q+2.6*w+vec2(1.7,9.2)+t*0.6), fbm(q+2.6*w+vec2(8.3,2.8)-t*0.5));
  float f = fbm(q+(2.2+1.1*uBass)*v);
  float bands = f*5.0+length(v)*2.0;
  float film = 0.5+0.5*sin(bands*3.0+uTravel*0.5);
  float s = spec(clamp(f*1.5-0.25,0.0,1.0),0.0);
  vec3 col = mix(uC0*0.5, uC1, smoothstep(0.25,0.75,f+0.30*film*w.x));
  col = mix(col, uC2, pow(film,3.0)*smoothstep(0.35,0.75,v.y)*0.85);
  col *= 0.75+1.5*s+0.6*uLevel;
  // hard glints, like street light on a wet surface
  float gl = pow(smoothstep(0.62,1.0,film)*smoothstep(0.45,0.75,v.x),2.0);
  col += (uC2*0.5+0.5)*gl*(0.25+1.2*uTreb);
  return col*(1.12-0.55*r);
}`;

const bloom = `
vec3 scene(vec2 p, vec2 uv){
  // last frame, pushed outward and turned, so every shape leaves a trail
  vec2 q = rot(0.006+0.016*(uMid-0.3))*p*(0.978-0.014*uBass);
  vec2 pu = q*uRes.y/uRes+0.5;
  vec3 col = max(texture2D(uPrev,pu).rgb*0.974-0.002,0.0);
  float r = length(p);
  float a = atan(p.y,p.x)+uTravel*0.22;
  float k = abs(fract(a/6.28318*6.0)*2.0-1.0);   // six mirrored petals
  float s = spec(k*0.85,0.0);
  float rad = 0.105+0.05*uBass+0.20*s*(0.55+0.45*k)+0.02*wave(k);
  float line = 0.0045/(abs(r-rad)+0.0045);
  vec3 ink = ramp(0.55+0.45*(0.5+0.5*sin(k*4.0+uTravel*0.4)));
  col += ink*line*line*(0.50+1.3*s);
  // sparks from the treble
  float ring = 0.27+0.05*sin(uTravel*0.7);
  float cell = floor((a/6.28318)*72.0);
  float ca = (cell+0.5)/72.0*6.28318-uTravel*0.22;
  float ts = spec(0.55+0.4*hash(vec2(mod(cell,72.0),1.0)),0.0);
  vec2 sp = p-vec2(cos(ca),sin(ca))*(ring+0.16*ts);
  col += uC2*0.00004*ts/(dot(sp,sp)+0.00005);
  col *= smoothstep(0.0,0.10,r)*0.9+0.1;
  return col;
}`;

const swell = `
vec3 scene(vec2 p, vec2 uv){
  float asp = uRes.x/uRes.y;
  vec2 m = p-vec2(0.0,0.20);
  float md = length(m);
  float disc = smoothstep(0.118,0.112,md);
  vec3 col = uC0*(0.55+0.7*uv.y) + uC1*0.30*exp(-md*3.2)*(0.7+1.2*uBass);
  col += mix(uC1,uC2,smoothstep(-0.12,0.12,m.y))*disc*(0.75+0.35*uBass);
  // 16 waves, back to front. Each is the music from a moment ago.
  for(int i=0;i<16;i++){
    float k = float(i)/15.0;
    float kk = k*k;
    float base = 0.085-0.62*(0.25*k+0.75*kk);
    float persp = 0.35+1.25*kk;
    float x = p.x/(0.55+0.75*k);
    float fx = abs(x)/(asp*0.5)*0.72;
    float s = spec(fx,k);
    float env = 1.0-0.55*smoothstep(0.0,1.0,fx);
    float h = base + persp*(0.17*s*env + 0.010*sin(x*16.0+uTravel*1.3+float(i)*1.9) + 0.006*sin(x*37.0-uTravel*1.9+float(i)));
    float below = smoothstep(0.0,2.0/uRes.y,h-p.y);
    vec3 body = uC0*(0.10+0.16*(1.0-k)) + uC1*0.12*s*exp(-max(h-p.y,0.0)*14.0);
    body += uC2*0.10*exp(-abs(p.x)*9.0)*(1.0-k*0.6); // moonlight on the water
    col = mix(col, body, below);
    float w = 0.0011+0.0016*kk;
    float line = w/(abs(p.y-h)+w);
    col += ramp(0.42+0.6*s)*line*line*(0.5+1.5*s)*(0.55+0.45*k);
  }
  return col;
}`;

export const SCENES = [
  { name: 'Night road', glsl: nightRoad },
  { name: 'Tunnel', glsl: tunnel },
  { name: 'Swell', glsl: swell },
  { name: 'Bloom', glsl: bloom },
  { name: 'Oil', glsl: oil },
].map((s) => ({ ...s, frag: HEAD + s.glsl + TAIL }));

export const COPY = `
precision highp float;
uniform sampler2D uTex; uniform vec2 uRes; uniform float uTime;
void main(){
  vec2 uv = gl_FragCoord.xy/uRes;
  vec2 d = uv-0.5;
  vec3 c = vec3(texture2D(uTex,uv+d*0.0025).r, texture2D(uTex,uv).g, texture2D(uTex,uv-d*0.0025).b);
  c *= 1.0-0.75*dot(d,d);
  // a little grain hides banding on cheap dashboard screens
  c += (fract(sin(dot(gl_FragCoord.xy+fract(uTime)*61.0,vec2(12.9898,78.233)))*43758.5453)-0.5)/90.0;
  gl_FragColor = vec4(c,1.0);
}`;

// night, main, accent
export const PALETTES = [
  { name: 'Tail light', c: ['#1a0610', '#ff2a2f', '#ffc36b'] },
  { name: 'Monsoon', c: ['#04141c', '#0fa58f', '#d8ff7a'] },
  { name: 'Neon sign', c: ['#0d0726', '#e81f8f', '#5ff0ff'] },
  { name: 'High beam', c: ['#060b1e', '#2f6bff', '#f2f6ff'] },
];
