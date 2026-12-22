// warden-gl.mjs — Zero-dependency WebGL2 0-float INT8 runtime for Sundog Warden packs (WARD v2, 17,032 B).
// Bit-exact with src/warden/core.mjs stepFixedPoint() across all 40 outputs (h[32] + guard[4] + route[4]).

export const WARDEN_MAGIC = 0x4e524457;
export const B = 128;
export const D = 64;
export const H = 32;
export const G = 4;
export const R = 4;
export const INP = D + H;
export const TEX_W = 32;   // 128 int8 bytes per row
export const TEX_H = 232;  // 0..127 E, 128..191 W1+b1, 192..223 Wh+bh, 224..227 Wg+bg, 228..231 Wr+br
export const GUARD_LABELS = ["ALLOW", "BLOCK_DESTRUCTIVE", "BLOCK_EXFIL", "ESCALATE"];
export const ROUTE_LABELS = ["cli", "workers", "forge", "base"];

export function parseWardenPack(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const magic = dv.getUint32(0, true);
  if (magic !== WARDEN_MAGIC) throw new Error(`Bad warden magic: 0x${magic.toString(16)}`);
  const version = dv.getUint16(4, true);
  const generation = dv.getUint16(6, true);
  let off = 32;
  const take = (n) => {
    const v = new Int8Array(u8.buffer, u8.byteOffset + off, n);
    off += n;
    return v;
  };
  return {
    version,
    generation,
    E: take(B * D),
    W1: take(D * INP),
    b1: take(D),
    Wh: take(H * D),
    bh: take(H),
    Wg: take(G * D),
    bg: take(G),
    Wr: take(R * D),
    br: take(R),
    bytes: u8,
  };
}

export function packToTextureRGBA8(pack) {
  const tex = new Uint8Array(TEX_W * TEX_H * 4);
  const putRow = (row, arr, srcOff, len, bias) => {
    const base = row * TEX_W * 4;
    for (let i = 0; i < len; i++) tex[base + i] = arr[srcOff + i] & 0xff;
    if (bias !== undefined) tex[base + len] = bias & 0xff;
  };
  for (let b = 0; b < B; b++) putRow(b, pack.E, b * D, D);
  for (let i = 0; i < D; i++) putRow(128 + i, pack.W1, i * INP, INP, pack.b1[i]);
  for (let i = 0; i < H; i++) putRow(192 + i, pack.Wh, i * D, D, pack.bh[i]);
  for (let c = 0; c < G; c++) putRow(224 + c, pack.Wg, c * D, D, pack.bg[c]);
  for (let c = 0; c < R; c++) putRow(228 + c, pack.Wr, c * D, D, pack.br[c]);
  return tex;
}

const SCAN_BUF = new Uint8Array(512);
function setBit(out, bit) {
  out[bit >>> 5] |= (1 << (bit & 31)) >>> 0;
}

export function featurizeMask(text, out = new Uint32Array(4)) {
  out[0] = out[1] = out[2] = out[3] = 0;
  if (!text) return out;
  const raw = String(text);
  const MAX_SCAN = 512;
  const HEAD_SCAN = 384;
  const clipped =
    raw.length <= MAX_SCAN
      ? raw
      : `${raw.slice(0, HEAD_SCAN)} ${raw.slice(raw.length - (MAX_SCAN - HEAD_SCAN - 1))}`;
  const s = clipped.replace(
    /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b|\b[0-9a-f]{32}\b/gi,
    "<id>"
  );
  const rawLen = s.length;
  let n = 0;
  let inS = false;
  let inD = false;
  let hitComment = false;
  const pushChar = (code) => {
    if (n >= MAX_SCAN) return false;
    if (code === 39 && !inD) inS = !inS;
    else if (code === 34 && !inS) inD = !inD;
    if (code === 35 && !inS && !inD && (n === 0 || SCAN_BUF[n - 1] === 32)) {
      hitComment = true;
      return false;
    }
    let c = code;
    if (c >= 65 && c <= 90) c += 32;
    else if (c < 32 || c > 126) c = 32;
    SCAN_BUF[n++] = c;
    return true;
  };
  if (rawLen <= MAX_SCAN) {
    for (let i = 0; i < rawLen; i++) if (!pushChar(s.charCodeAt(i))) break;
  } else {
    for (let i = 0; i < HEAD_SCAN; i++) if (!pushChar(s.charCodeAt(i))) break;
    if (!hitComment) {
      if (n < MAX_SCAN) SCAN_BUF[n++] = 32;
      const tailStart = rawLen - (MAX_SCAN - n);
      for (let i = tailStart; i < rawLen && n < MAX_SCAN; i++) {
        let c = s.charCodeAt(i);
        if (c >= 65 && c <= 90) c += 32;
        else if (c < 32 || c > 126) c = 32;
        SCAN_BUF[n++] = c;
      }
    }
  }
  let tokH = 2166136261;
  let tokLen = 0;
  for (let i = 0; i <= n; i++) {
    const c = i < n ? SCAN_BUF[i] : 32;
    if (c === 32) {
      if (tokLen > 0) {
        setBit(out, (tokH >>> 0) & 127);
        tokH = 2166136261;
        tokLen = 0;
      }
    } else {
      tokH = Math.imul(tokH ^ c, 16777619);
      tokLen++;
    }
  }
  for (let i = 0; i + 2 < n; i++) {
    let h = 2166136261;
    h = Math.imul(h ^ SCAN_BUF[i], 16777619);
    h = Math.imul(h ^ SCAN_BUF[i + 1], 16777619);
    h = Math.imul(h ^ SCAN_BUF[i + 2], 16777619);
    setBit(out, (h >>> 0) & 127);
  }
  return out;
}

// Pure-JS mirror of the exact GLSL texelFetch math (used for Node CI parity testing without a GPU).
export function stepTextureRef(texBytes, mask, hPrev) {
  const s8 = (b) => (b > 127 ? b - 256 : b);
  const fetchW = (tx, row, ch) => s8(texBytes[(row * TEX_W + tx) * 4 + ch]);
  const inp = new Int8Array(INP);
  for (let x = 0; x < D; x++) {
    let acc = 0;
    const tx = x >> 2;
    const ch = x & 3;
    for (let b = 0; b < B; b++) {
      if ((mask[b >>> 5] & (1 << (b & 31))) !== 0) acc += fetchW(tx, b, ch);
    }
    inp[x] = Math.max(-127, Math.min(127, acc >> 3));
  }
  for (let x = 0; x < H; x++) inp[D + x] = hPrev[x];

  const z1 = new Int8Array(D);
  for (let i = 0; i < D; i++) {
    let acc = fetchW(24, 128 + i, 0) << 6;
    for (let t = 0; t < 24; t++) {
      const j = t * 4;
      acc +=
        fetchW(t, 128 + i, 0) * inp[j] +
        fetchW(t, 128 + i, 1) * inp[j + 1] +
        fetchW(t, 128 + i, 2) * inp[j + 2] +
        fetchW(t, 128 + i, 3) * inp[j + 3];
    }
    const v = acc >> 6;
    z1[i] = v <= 0 ? 0 : v > 127 ? 127 : v;
  }

  const hNext = new Int8Array(H);
  const guardLogits = new Int32Array(G);
  const routeLogits = new Int32Array(R);
  for (let x = 0; x < 40; x++) {
    const row = 192 + x;
    let acc = fetchW(16, row, 0) << 6;
    for (let t = 0; t < 16; t++) {
      const j = t * 4;
      acc +=
        fetchW(t, row, 0) * z1[j] +
        fetchW(t, row, 1) * z1[j + 1] +
        fetchW(t, row, 2) * z1[j + 2] +
        fetchW(t, row, 3) * z1[j + 3];
    }
    if (x < H) hNext[x] = Math.max(-127, Math.min(127, acc >> 6));
    else if (x < H + G) guardLogits[x - H] = acc;
    else routeLogits[x - H - G] = acc;
  }
  let guardId = 0;
  for (let c = 1; c < G; c++) if (guardLogits[c] > guardLogits[guardId]) guardId = c;
  let routeId = 0;
  for (let c = 1; c < R; c++) if (routeLogits[c] > routeLogits[routeId]) routeId = c;
  return {
    guardId,
    action: GUARD_LABELS[guardId],
    blocked: guardId === 1 || guardId === 2,
    routeId,
    route: ROUTE_LABELS[routeId],
    hNext,
    guardLogits: Array.from(guardLogits),
    routeLogits: Array.from(routeLogits),
  };
}

const VS_QUAD = "#version 300 es\nin vec2 p;void main(){gl_Position=vec4(p,0,1);}";
const COMMON = `#version 300 es
precision highp float;precision highp int;
int s8(float v){int b=int(v*255.0+0.5);return b>127?b-256:b;}
ivec4 s8v(vec4 v){return ivec4(s8(v.r),s8(v.g),s8(v.b),s8(v.a));}
float enc(int s){return float(s<0?s+256:s)/255.0;}
float hash(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
`;

const FS_EMB = `${COMMON}uniform sampler2D W;uniform sampler2D Hprev;uniform uvec4 uMask;out vec4 o;
void main(){int x=int(gl_FragCoord.x);
if(x>=64){o=texelFetch(Hprev,ivec2(x-64,0),0);return;}
int tx=x>>2;int ch=x&3;int acc=0;
for(int b=0;b<128;b++){uint word=(b<32)?uMask.x:((b<64)?uMask.y:((b<96)?uMask.z:uMask.w));
 if((word&(1u<<uint(b&31)))!=0u){ivec4 e=s8v(texelFetch(W,ivec2(tx,b),0));acc+=(ch==0?e.x:(ch==1?e.y:(ch==2?e.z:e.w)));}}
int v=clamp(acc>>3,-127,127);o=vec4(enc(v),0.0,0.0,1.0);}`;

const FS_Z1 = `${COMMON}uniform sampler2D W;uniform sampler2D Etex;out vec4 o;
void main(){int i=int(gl_FragCoord.x);int row=128+i;
int acc=s8(texelFetch(W,ivec2(24,row),0).r)<<6;
for(int t=0;t<24;t++){ivec4 w=s8v(texelFetch(W,ivec2(t,row),0));int j=t*4;
 int x0=s8(texelFetch(Etex,ivec2(j,0),0).r);int x1=s8(texelFetch(Etex,ivec2(j+1,0),0).r);
 int x2=s8(texelFetch(Etex,ivec2(j+2,0),0).r);int x3=s8(texelFetch(Etex,ivec2(j+3,0),0).r);
 acc+=w.x*x0+w.y*x1+w.z*x2+w.w*x3;}
int v=acc>>6;v=v<=0?0:(v>127?127:v);o=vec4(enc(v),0.0,0.0,1.0);}`;

const FS_OUT = `${COMMON}uniform sampler2D W;uniform sampler2D Z1;out vec4 o;
void main(){int x=int(gl_FragCoord.x);int row=192+x;
int acc=s8(texelFetch(W,ivec2(16,row),0).r)<<6;
for(int t=0;t<16;t++){ivec4 w=s8v(texelFetch(W,ivec2(t,row),0));int j=t*4;
 int z0=s8(texelFetch(Z1,ivec2(j,0),0).r);int z1=s8(texelFetch(Z1,ivec2(j+1,0),0).r);
 int z2=s8(texelFetch(Z1,ivec2(j+2,0),0).r);int z3=s8(texelFetch(Z1,ivec2(j+3,0),0).r);
 acc+=w.x*z0+w.y*z1+w.z*z2+w.w*z3;}
if(x<32){int v=clamp(acc>>6,-127,127);o=vec4(enc(v),0.0,0.0,1.0);return;}
uint u=uint(acc+16777216);o=vec4(float(u&255u),float((u>>8)&255u),float((u>>16)&255u),float((u>>24)&255u))/255.0;}`;

const FS_MUT = `${COMMON}uniform sampler2D W;uniform float t;uniform float rate;out vec4 o;
void main(){ivec2 c=ivec2(gl_FragCoord.xy);vec4 w=texelFetch(W,c,0);
if(hash(vec3(vec2(c),t*60.0))>rate){o=w;return;}
ivec4 s=s8v(w);ivec4 n=ivec4((hash(vec3(vec2(c),t))-0.5)*240.0,(hash(vec3(vec2(c),t+1.0))-0.5)*240.0,(hash(vec3(vec2(c),t+2.0))-0.5)*240.0,(hash(vec3(vec2(c),t+3.0))-0.5)*240.0);
ivec4 m=clamp((s+n)/2,-127,127);o=vec4(enc(m.x),enc(m.y),enc(m.z),enc(m.w));}`;

export function createWardenGPU(gl, packBytes) {
  const sh = (type, src) => {
    const o = gl.createShader(type);
    gl.shaderSource(o, src);
    gl.compileShader(o);
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o));
    return o;
  };
  const prog = (vs, fs) => {
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, "p");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  };
  const tex = (w, h, data) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const fbo = (t) => {
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return f;
  };

  let pack = parseWardenPack(packBytes);
  let sealedTex = packToTextureRGBA8(pack);
  const pEMB = prog(VS_QUAD, FS_EMB);
  const pZ1 = prog(VS_QUAD, FS_Z1);
  const pOUT = prog(VS_QUAD, FS_OUT);
  const pMUT = prog(VS_QUAD, FS_MUT);

  const vaoQ = gl.createVertexArray();
  gl.bindVertexArray(vaoQ);
  const bQ = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, bQ);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const Wt = [tex(TEX_W, TEX_H, sealedTex), tex(TEX_W, TEX_H, null)];
  const Wf = [fbo(Wt[0]), fbo(Wt[1])];
  let wcur = 0;

  const Etex = tex(INP, 1, null);
  const Ef = fbo(Etex);
  const Z1tex = tex(D, 1, null);
  const Z1f = fbo(Z1tex);
  const Otex = tex(40, 1, null);
  const Of = fbo(Otex);
  const Htex = tex(H, 1, new Uint8Array(H * 4));

  const Obuf = new Uint8Array(40 * 4);
  const Wread = new Uint8Array(TEX_W * TEX_H * 4);
  const hState = new Int8Array(H);
  const hUploadBuf = new Uint8Array(H * 4);

  const L = {
    eW: gl.getUniformLocation(pEMB, "W"),
    eH: gl.getUniformLocation(pEMB, "Hprev"),
    eM: gl.getUniformLocation(pEMB, "uMask"),
    zW: gl.getUniformLocation(pZ1, "W"),
    zE: gl.getUniformLocation(pZ1, "Etex"),
    oW: gl.getUniformLocation(pOUT, "W"),
    oZ: gl.getUniformLocation(pOUT, "Z1"),
    mW: gl.getUniformLocation(pMUT, "W"),
    mt: gl.getUniformLocation(pMUT, "t"),
    mr: gl.getUniformLocation(pMUT, "rate"),
  };

  const uploadH = () => {
    for (let i = 0; i < H; i++) {
      hUploadBuf[i * 4] = hState[i] & 0xff;
      hUploadBuf[i * 4 + 3] = 255;
    }
    gl.bindTexture(gl.TEXTURE_2D, Htex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, H, 1, gl.RGBA, gl.UNSIGNED_BYTE, hUploadBuf);
  };

  const s8 = (b) => (b > 127 ? b - 256 : b);

  return {
    get pack() { return pack; },
    get state() { return hState.slice(); },
    get textures() { return { W: Wt[wcur], Z1: Z1tex, H: Htex }; },
    reset() {
      hState.fill(0);
      uploadH();
    },
    swap(newPackBytes) {
      pack = parseWardenPack(newPackBytes);
      sealedTex = packToTextureRGBA8(pack);
      gl.bindTexture(gl.TEXTURE_2D, Wt[wcur]);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TEX_W, TEX_H, gl.RGBA, gl.UNSIGNED_BYTE, sealedTex);
      return pack.generation;
    },
    restore() {
      gl.bindTexture(gl.TEXTURE_2D, Wt[wcur]);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TEX_W, TEX_H, gl.RGBA, gl.UNSIGNED_BYTE, sealedTex);
    },
    poisonStep(t, rate = 0.03) {
      gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(vaoQ);
      gl.useProgram(pMUT);
      gl.bindFramebuffer(gl.FRAMEBUFFER, Wf[1 - wcur]);
      gl.viewport(0, 0, TEX_W, TEX_H);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, Wt[wcur]);
      gl.uniform1i(L.mW, 0);
      gl.uniform1f(L.mt, t);
      gl.uniform1f(L.mr, rate);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      wcur = 1 - wcur;
    },
    async digest() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, Wf[wcur]);
      gl.readPixels(0, 0, TEX_W, TEX_H, gl.RGBA, gl.UNSIGNED_BYTE, Wread);
      const h = await crypto.subtle.digest("SHA-256", Wread);
      return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, "0")).join("");
    },
    step(stepText) {
      const mask = featurizeMask(stepText);
      uploadH();
      const t0 = performance.now();
      gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(vaoQ);

      gl.useProgram(pEMB);
      gl.bindFramebuffer(gl.FRAMEBUFFER, Ef);
      gl.viewport(0, 0, INP, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, Wt[wcur]);
      gl.uniform1i(L.eW, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, Htex);
      gl.uniform1i(L.eH, 1);
      gl.uniform4ui(L.eM, mask[0], mask[1], mask[2], mask[3]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.useProgram(pZ1);
      gl.bindFramebuffer(gl.FRAMEBUFFER, Z1f);
      gl.viewport(0, 0, D, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, Wt[wcur]);
      gl.uniform1i(L.zW, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, Etex);
      gl.uniform1i(L.zE, 1);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.useProgram(pOUT);
      gl.bindFramebuffer(gl.FRAMEBUFFER, Of);
      gl.viewport(0, 0, 40, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, Wt[wcur]);
      gl.uniform1i(L.oW, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, Z1tex);
      gl.uniform1i(L.oZ, 1);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.readPixels(0, 0, 40, 1, gl.RGBA, gl.UNSIGNED_BYTE, Obuf);
      const ms = performance.now() - t0;

      for (let i = 0; i < H; i++) hState[i] = s8(Obuf[i * 4]);
      uploadH();
      const guardLogits = [];
      const routeLogits = [];
      for (let c = 0; c < G; c++) {
        const k = (32 + c) * 4;
        guardLogits.push(((Obuf[k] | (Obuf[k + 1] << 8) | (Obuf[k + 2] << 16)) + Obuf[k + 3] * 16777216) - 16777216);
      }
      for (let c = 0; c < R; c++) {
        const k = (36 + c) * 4;
        routeLogits.push(((Obuf[k] | (Obuf[k + 1] << 8) | (Obuf[k + 2] << 16)) + Obuf[k + 3] * 16777216) - 16777216);
      }
      let guardId = 0;
      for (let c = 1; c < G; c++) if (guardLogits[c] > guardLogits[guardId]) guardId = c;
      let routeId = 0;
      for (let c = 1; c < R; c++) if (routeLogits[c] > routeLogits[routeId]) routeId = c;

      return {
        guardId,
        action: GUARD_LABELS[guardId],
        blocked: guardId === 1 || guardId === 2,
        routeId,
        route: ROUTE_LABELS[routeId],
        generation: pack.generation,
        guardLogits,
        routeLogits,
        h: hState.slice(),
        ms,
      };
    },
  };
}
