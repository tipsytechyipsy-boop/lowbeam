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

const lasers = `
vec3 scene(vec2 p, vec2 uv){
  float asp = uRes.x/uRes.y;
  float haze = 0.55+0.75*noise(p*3.0+vec2(uTravel*0.35,-uTravel*0.2))*noise(p*7.0-vec2(uTravel*0.5,0.0));
  vec3 col = uC0*(0.35+0.5*uv.y);
  // two fans of beams from the stage, each beam on its own slice of the music
  for(int i=0;i<14;i++){
    float k = mod(float(i),7.0);
    float side = i<7 ? -1.0 : 1.0;
    vec2 q = p-vec2(side*min(0.42*asp,0.62),-0.30);
    float open = 0.17+0.12*uMid+0.05*sin(uTravel*0.5);
    float an = -side*0.38+(k-3.0)*open+0.30*sin(uTravel*0.55+side*1.2);
    vec2 dir = vec2(sin(an),cos(an));
    float along = dot(q,dir);
    float off = abs(q.x*dir.y-q.y*dir.x);
    float s = spec(0.05+k*0.095,clamp(along*0.5,0.0,0.6));
    float w = 0.0030+0.0050*along;
    float beam = w/(off+w)*step(0.0,along);
    beam = beam*beam+0.10*beam;
    col += mix(uC1,uC2,fract(k*0.37+side*0.25+0.3))*beam*(0.38+2.6*s*s)*haze*exp(-along*0.55);
  }
  // back wall: light spilling from the stage
  col += mix(uC1,uC2,0.25)*(0.30+0.75*uBass)*exp(-length((p-vec2(0.0,-0.32))*vec2(0.55,2.4))*2.8)*haze;
  // the crowd: three rows, bouncing on the bass
  for(int r=0;r<3;r++){
    float fr = float(r);
    float size = 0.075+0.035*fr;
    float x = p.x/size+fr*0.37+3.0;
    float id = floor(x);
    float h1 = hash(vec2(id,fr+2.0)), h2 = hash(vec2(id,fr+9.0));
    float bob = (0.016+0.012*fr)*uBass*(0.5+h1)+0.05*size*sin(uTravel*2.0+h1*6.3);
    float y = p.y-(-0.335-0.062*fr+0.35*size*h2)-bob;
    vec2 q = vec2((fract(x)-0.5)*size,y);
    float head = length(q*vec2(1.12,1.0))-size*0.235;
    float body = length(vec2(q.x,max(q.y+size*0.78,0.0)))-size*0.45; // round shoulders, solid below
    float d = min(head,body);
    if(h2>0.55){ // hands in the air
      vec2 a = vec2(abs(q.x),q.y)-size*vec2(0.36,-0.50);
      vec2 up = size*vec2(0.04*sin(uTravel*2.2+h1*9.0),1.05);
      d = min(d,length(a-up*clamp(dot(a,up)/dot(up,up),0.0,1.0))-size*0.062);
    }
    float in_ = smoothstep(0.002,-0.002,d);
    vec3 rim = mix(uC1,uC2,0.35)*exp(-abs(d)*160.0)*(0.12+0.35*uBass)*(1.0-0.3*fr);
    col = mix(col,uC0*0.10*(3.0-fr),in_)+rim*in_;
  }
  return col;
}`;

const warp = `
vec3 scene(vec2 p, vec2 uv){
  p += 0.07*vec2(sin(uTravel*0.21),cos(uTravel*0.17));
  float r = length(p)+0.0001;
  float a = atan(p.y,p.x)/6.28318+0.5+uTravel*0.006;
  vec2 dir = p/r;
  // drifting gas, thicker where the music is
  float g = noise(dir*2.2+vec2(uTravel*0.15,-log(r)*1.6+uTravel*0.45))*noise(dir*5.0+vec2(-log(r)*2.4+uTravel*0.7,3.0));
  float s0 = spec(0.05+0.8*abs(fract(a*2.0)*2.0-1.0),clamp(1.0-r*1.4,0.0,1.0));
  vec3 col = uC0*0.35+mix(uC1,uC2,g)*g*(0.35+1.6*s0)*smoothstep(0.02,0.35,r)*exp(-r*0.6);
  // stars stretched by speed
  for(int i=0;i<4;i++){
    float fi = float(i);
    float n = 46.0+fi*34.0;
    float id = floor(a*n);
    float h = hash(vec2(mod(id,n),fi+1.0)), h2 = hash(vec2(mod(id,n),fi+21.0));
    float z = fract(h*9.0+uTravel*(0.20+0.22*h2));
    float at = z*z*1.15+0.015;
    float len = (0.03+0.30*uLevel+0.10*uBeat)*z+0.004;
    float tail = smoothstep(at-len,at,r)*smoothstep(at+0.006+0.01*z,at,r);
    float across = abs(fract(a*n)-0.5-(h2-0.5)*0.5)/n*6.28318*r;
    float w = 0.0009+0.0032*z;
    float e = 0.45+1.6*spec(h2*0.85,0.0);
    col += mix(vec3(1.0),mix(uC1,uC2,h),0.65)*tail*smoothstep(w,0.0,across)*e*(0.35+z);
  }
  col += mix(uC1,uC2,0.7)*(0.0014+0.0045*uBass)/(r*r+0.0035);
  return col;
}`;

const palms = `
vec3 sky(vec2 p){
  vec3 col = mix(uC0*0.9+uC1*0.26,uC0*0.25,smoothstep(0.0,0.42,p.y));
  col += step(0.9965,hash(floor(p*170.0)))*0.5*smoothstep(0.05,0.3,p.y);
  // aurora: three curtains, folded and lit by the music
  for(int i=0;i<3;i++){
    float fi = float(i);
    float x = p.x*(1.0+0.25*fi)+fi*1.7;
    float base = 0.10+0.075*fi+0.045*sin(x*2.6+uTravel*0.35+fi)+0.030*sin(x*6.1-uTravel*0.5);
    float s = spec(0.06+0.26*fi+0.22*(0.5+0.5*sin(x*3.1)),0.05);
    float up = p.y-base;
    float ray = 0.55+0.45*noise(vec2(x*26.0+sin(p.y*7.0)*0.6,uTravel*0.9+fi*5.0));
    float curtain = smoothstep(-0.018,0.012,up)*exp(-up*(9.0-5.5*s));
    col += mix(uC1,uC2,clamp(up*3.6+0.15*fi,0.0,1.0))*curtain*ray*(0.22+1.35*s);
  }
  return col;
}
float palm(vec2 q, float sway){
  // trunk curves toward the road, q is in tree units with the ground at y = 0
  float bend = 0.10*q.y*q.y;
  float trunk = max(abs(q.x+bend)-(0.026-0.010*q.y),abs(q.y-0.5)-0.5);
  vec2 c = q-vec2(-0.10+sway*0.03,1.0);
  float r = length(c);
  c.y += r*r*0.95;                       // fronds droop
  float a = atan(c.y,c.x);
  float leaf = abs(sin(a*4.5+0.6+sway*0.25));
  float edge = 0.50*(0.35+0.65*pow(leaf,0.7))*(0.96+0.04*sin(r*70.0));
  float width = r*(1.0-leaf)-0.060*(1.0-r*1.3);
  float frond = max(r-edge,width);
  return min(trunk,min(frond,r-0.045));
}
vec3 scene(vec2 p, vec2 uv){
  p.y += 0.13;
  vec3 col;
  if(p.y>0.0) col = sky(p);
  else {
    float d = -p.y, z = 0.17/(d+0.004), x = p.x*z;
    float rip = (noise(vec2(p.x*16.0,z*4.0+uTravel*2.5))-0.5)*0.35*d;
    col = sky(vec2(p.x+rip,d*0.95))*(0.50*exp(-d*2.2))+uC0*0.12;
    float far = exp(-z*0.10);
    col += uC2*smoothstep(0.024,0.008,abs(x))*step(0.5,fract(z*0.5+uTravel*0.9))*far*1.2;
    col += uC1*smoothstep(0.030,0.008,abs(abs(x)-0.60))*far*0.9;
    col += mix(uC1,uC2,0.8)*0.20*exp(-x*x*3.0)*smoothstep(0.42,0.10,d)*far; // our own headlights
  }
  vec3 mist = uC0*0.8+uC1*0.22*(0.6+uBass);
  float roll = fract(uTravel*0.42), whole = floor(uTravel*0.42);
  for(int i=0;i<6;i++){
    float z = (6.0-float(i)-roll)*0.62+0.12;
    float n = mod(whole-float(i),97.0);
    float side = p.x<0.0 ? -1.0 : 1.0;
    float h = hash(vec2(n,side+4.0));
    float size = (0.80+0.30*h)/z*0.52;
    vec2 q = vec2(p.x*side-(0.80+0.25*h)/z*0.62,p.y+0.17/z)/size;
    if(abs(q.x)>0.85||q.y>1.6||q.y<0.0) continue;
    float d = palm(q,sin(uTravel*0.9+h*6.3)+1.5*uBass);
    float in_ = smoothstep(0.006,-0.006,d);
    vec3 dark = mix(uC0*0.08,mist,1.0-exp(-max(z-0.5,0.0)*0.30));
    dark += mix(uC1,uC2,0.4)*exp(-abs(d)*70.0)*(0.08+0.45*uBass); // rim light on the beat
    col = mix(col,dark,in_*smoothstep(0.12,0.30,z));
  }
  return col;
}`;

export const SCENES = [
  { name: 'Night road', glsl: nightRoad },
  { name: 'Palms', glsl: palms },
  { name: 'Lasers', glsl: lasers },
  { name: 'Warp', glsl: warp },
  { name: 'Tunnel', glsl: tunnel },
  { name: 'Swell', glsl: swell },
  { name: 'Bloom', glsl: bloom },
  { name: 'Oil', glsl: oil },
].map((s) => ({ ...s, frag: HEAD + s.glsl + TAIL }));

// Glow: keep the bright parts, blur them small, add them back
export const BRIGHT = `
precision highp float;
uniform sampler2D uTex; uniform vec2 uRes;
void main(){
  vec2 uv = gl_FragCoord.xy/uRes, o = 0.5/uRes;
  vec3 c = (texture2D(uTex,uv+vec2(o.x,o.y)).rgb+texture2D(uTex,uv+vec2(-o.x,o.y)).rgb
          + texture2D(uTex,uv+vec2(o.x,-o.y)).rgb+texture2D(uTex,uv-vec2(o.x,o.y)).rgb)*0.25;
  gl_FragColor = vec4(c*smoothstep(0.16,0.62,max(max(c.r,c.g),c.b)),1.0);
}`;
export const BLUR = `
precision highp float;
uniform sampler2D uTex; uniform vec2 uRes, uDir;
void main(){
  vec2 uv = gl_FragCoord.xy/uRes, d = uDir/uRes;
  vec3 c = texture2D(uTex,uv).rgb*0.227;
  c += (texture2D(uTex,uv+d*1.385).rgb+texture2D(uTex,uv-d*1.385).rgb)*0.316;
  c += (texture2D(uTex,uv+d*3.231).rgb+texture2D(uTex,uv-d*3.231).rgb)*0.0703;
  gl_FragColor = vec4(c,1.0);
}`;

export const COPY = `
precision highp float;
uniform sampler2D uTex, uGlow; uniform vec2 uRes; uniform float uTime, uShock, uBass, uTense, uDrop;
void main(){
  vec2 uv = gl_FragCoord.xy/uRes;
  // build-up: creep closer, drain the colour. The drop lets it all go
  vec2 d = (uv-0.5)*(1.0-0.16*uTense);
  uv = d+0.5;
  // big hits send a ripple through the picture
  vec2 q = d*vec2(uRes.x/uRes.y,1.0);
  float r = length(q)+0.0001;
  float ring = exp(-pow((r-uShock*1.15)*8.0,2.0))*max(0.0,1.0-uShock);
  uv -= q/r*ring*0.030;
  float ab = 0.0025+0.006*ring;
  vec3 c = vec3(texture2D(uTex,uv+d*ab).r, texture2D(uTex,uv).g, texture2D(uTex,uv-d*ab).b);
  c += texture2D(uGlow,uv).rgb*(0.75+0.35*uBass);
  if(uDrop>0.02){ // light streaming out from the middle
    vec3 s = vec3(0.0);
    for(int i=1;i<7;i++) s += texture2D(uGlow,0.5+d*(1.0-float(i)*0.11)).rgb;
    c += s*0.30*uDrop;
  }
  c = mix(c,vec3(dot(c,vec3(0.3,0.55,0.15))),0.75*uTense)*(1.0-0.35*uTense);
  c = c/(1.0+0.18*max(max(c.r,c.g),c.b));
  c *= 1.0-(0.75+1.1*uTense)*dot(d,d);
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
  { name: 'Sundowner', c: ['#1d0a30', '#ff5a36', '#ffe066'] },
  { name: 'Ultraviolet', c: ['#0c0422', '#7b3dff', '#ff9ee8'] },
];
