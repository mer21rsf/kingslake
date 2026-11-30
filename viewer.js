/* LCEM 3D Viewer — dependency-free WebGL engine for the memorial park map.
   Map mode: drag = pan, pinch / wheel = zoom, two-finger twist / right-drag = rotate.
   Street mode: drag = look around, tap ground = walk there, joystick / WASD = move. */
(function () {
  'use strict';

  /* ---------------- math ---------------- */
  function persp(fovy, aspect, n, f) {
    const t = 1 / Math.tan(fovy / 2);
    return new Float32Array([t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
  }
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norm3 = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  function lookAt(e, c, u) {
    const z = norm3(sub(e, c)), x = norm3(cross3(u, z)), y = cross3(z, x);
    return { m: new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot3(x, e), -dot3(y, e), -dot3(z, e), 1]), x, y, z };
  }
  function mul(a, b) {
    const o = new Float32Array(16);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
      o[i * 4 + j] = s;
    }
    return o;
  }
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  function rnd(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

  /* ---------------- polygon helpers ---------------- */
  function polyArea(p) { let a = 0; for (let i = 0; i < p.length; i++) { const j = (i + 1) % p.length; a += p[i][0] * p[j][1] - p[j][0] * p[i][1]; } return a / 2; }
  function centroid(p) { let x = 0, z = 0; p.forEach(q => { x += q[0]; z += q[1]; }); return [x / p.length, z / p.length]; }
  function pointInPoly(x, z, p) {
    let ins = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const xi = p[i][0], zi = p[i][1], xj = p[j][0], zj = p[j][1];
      if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) ins = !ins;
    }
    return ins;
  }
  function triangulate(pts) {
    const n = pts.length; if (n < 3) return [];
    let idx = [...Array(n).keys()];
    if (polyArea(pts) < 0) idx.reverse();
    const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const tris = []; let guard = 0;
    while (idx.length > 3 && guard++ < 1000) {
      let found = false;
      for (let i = 0; i < idx.length; i++) {
        const L = idx.length, a = idx[(i - 1 + L) % L], b = idx[i], c = idx[(i + 1) % L];
        const A = pts[a], B = pts[b], C = pts[c];
        if (cr(A, B, C) <= 1e-9) continue;
        let inside = false;
        for (const k of idx) {
          if (k === a || k === b || k === c) continue;
          const P = pts[k];
          if (cr(A, B, P) >= 0 && cr(B, C, P) >= 0 && cr(C, A, P) >= 0) { inside = true; break; }
        }
        if (inside) continue;
        tris.push([a, b, c]); idx.splice(i, 1); found = true; break;
      }
      if (!found) break;
    }
    if (idx.length === 3) tris.push(idx);
    return tris;
  }

  /* ---------------- geometry builder ---------------- */
  class Geo {
    constructor() { this.a = []; }
    v(p, n, c) { this.a.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2]); }
    tri(p1, p2, p3, n, c) { this.v(p1, n, c); this.v(p2, n, c); this.v(p3, n, c); }
    quad(p1, p2, p3, p4, n, c) { this.tri(p1, p2, p3, n, c); this.tri(p1, p3, p4, n, c); }
    box(cx, y0, cz, w, h, d, c, rot) {
      rot = rot || 0; const cs = Math.cos(rot), sn = Math.sin(rot);
      const P = (x, z, y) => [cx + x * cs - z * sn, y, cz + x * sn + z * cs];
      const N = (x, z) => [x * cs - z * sn, 0, x * sn + z * cs];
      const hw = w / 2, hd = d / 2, y1 = y0 + h;
      this.quad(P(-hw, -hd, y1), P(hw, -hd, y1), P(hw, hd, y1), P(-hw, hd, y1), [0, 1, 0], c);
      const sc = [c[0] * .86, c[1] * .86, c[2] * .86];
      this.quad(P(-hw, hd, y0), P(hw, hd, y0), P(hw, hd, y1), P(-hw, hd, y1), N(0, 1), sc);
      this.quad(P(hw, -hd, y0), P(-hw, -hd, y0), P(-hw, -hd, y1), P(hw, -hd, y1), N(0, -1), sc);
      this.quad(P(hw, hd, y0), P(hw, -hd, y0), P(hw, -hd, y1), P(hw, hd, y1), N(1, 0), sc);
      this.quad(P(-hw, -hd, y0), P(-hw, hd, y0), P(-hw, hd, y1), P(-hw, -hd, y1), N(-1, 0), sc);
    }
    roof(cx, y0, cz, w, d, h, c, rot) { // gable roof, ridge along local z
      rot = rot || 0; const cs = Math.cos(rot), sn = Math.sin(rot);
      const P = (x, z, y) => [cx + x * cs - z * sn, y, cz + x * sn + z * cs];
      const hw = w / 2, hd = d / 2, y1 = y0 + h;
      const nl = norm3([-h * cs, hw, -h * sn]), nr = norm3([h * cs, hw, h * sn]);
      this.quad(P(-hw, -hd, y0), P(-hw, hd, y0), P(0, hd, y1), P(0, -hd, y1), nl, c);
      this.quad(P(hw, hd, y0), P(hw, -hd, y0), P(0, -hd, y1), P(0, hd, y1), nr, c);
      const g = [c[0] * .8, c[1] * .8, c[2] * .8];
      this.tri(P(-hw, hd, y0), P(hw, hd, y0), P(0, hd, y1), [-sn, 0, cs], g);
      this.tri(P(hw, -hd, y0), P(-hw, -hd, y0), P(0, -hd, y1), [sn, 0, -cs], g);
    }
    cone(cx, y0, cz, r, h, seg, c, flip) {
      const L = Math.hypot(r, h);
      for (let i = 0; i < seg; i++) {
        const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2, am = (a0 + a1) / 2;
        const n = [Math.cos(am) * h / L, (flip ? -1 : 1) * r / L, Math.sin(am) * h / L];
        const tip = [cx, flip ? y0 : y0 + h, cz], yb = flip ? y0 + h : y0;
        this.tri([cx + Math.cos(a0) * r, yb, cz + Math.sin(a0) * r], tip, [cx + Math.cos(a1) * r, yb, cz + Math.sin(a1) * r], n, c);
      }
    }
    sphere(cx, cy, cz, r, c, sy) {
      sy = sy || 1; const la = 5, lo = 8;
      const pt = (i, j) => { const t = i / la * Math.PI, p = j / lo * Math.PI * 2; return [Math.sin(t) * Math.cos(p), Math.cos(t), Math.sin(t) * Math.sin(p)]; };
      for (let i = 0; i < la; i++) for (let j = 0; j < lo; j++) {
        const q = [pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)];
        const P = q.map(n => [cx + n[0] * r, cy + n[1] * r * sy, cz + n[2] * r]);
        const n = norm3([q[0][0] + q[2][0], q[0][1] + q[2][1], q[0][2] + q[2][2]]);
        const k = .9 + .1 * n[1];
        this.quad(P[0], P[1], P[2], P[3], n, [c[0] * k, c[1] * k, c[2] * k]);
      }
    }
    extrude(poly, y0, y1, c, sideC) {
      let p = poly; if (polyArea(p) < 0) p = p.slice().reverse();
      for (const t of triangulate(p)) this.tri([p[t[0]][0], y1, p[t[0]][1]], [p[t[1]][0], y1, p[t[1]][1]], [p[t[2]][0], y1, p[t[2]][1]], [0, 1, 0], c);
      if (y1 - y0 < 1e-4) return;
      const s = sideC || [c[0] * .8, c[1] * .8, c[2] * .8];
      for (let i = 0; i < p.length; i++) {
        const a = p[i], b = p[(i + 1) % p.length], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
        this.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], [dz / l, 0, -dx / l], s);
      }
    }
    seg(x1, z1, x2, z2, w, y0, h, c) { // a straight strip (road / rail)
      const dx = x2 - x1, dz = z2 - z1, L = Math.hypot(dx, dz);
      this.box((x1 + x2) / 2, y0, (z1 + z2) / 2, L, h, w, c, Math.atan2(dz, dx));
    }
    data() { return new Float32Array(this.a); }
  }

  /* ---------------- WebGL renderer ---------------- */
  const VS = `attribute vec3 p;attribute vec3 n;attribute vec3 c;uniform mat4 vp;uniform vec3 off;varying vec3 vc;varying vec3 vn;varying vec3 vw;
void main(){vw=p+off;vn=n;vc=c;gl_Position=vp*vec4(vw,1.0);}`;
  const FS = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec3 vc;varying vec3 vn;varying vec3 vw;uniform vec3 L;uniform vec3 fogC;uniform vec3 cam;uniform float fogN;uniform float fogF;
uniform vec3 tint;uniform float tintA;uniform float useTex;uniform sampler2D tex;uniform vec2 mapO;uniform vec2 mapS;uniform float noiseA;
void main(){vec3 nn=normalize(vn);vec3 base=vc;
if(useTex>0.5){vec2 uv=(vw.xz-mapO)/mapS;base=texture2D(tex,uv).rgb*1.12;}
float d=max(dot(nn,L),0.0);vec3 hemi=mix(vec3(.50,.47,.42),vec3(.78,.84,.95),nn.y*.5+.5);
vec3 col=base*(hemi*.66+d*vec3(1.0,.95,.86)*.5);
float h=fract(sin(dot(floor(vw.xz*1.5),vec2(12.9898,78.233)))*43758.5453);col*=1.0-noiseA+noiseA*2.0*h;
float f=clamp((length(vw-cam)-fogN)/(fogF-fogN),0.0,1.0);col=mix(col,fogC,f*f*(3.0-2.0*f));
col=mix(col,tint,tintA);gl_FragColor=vec4(col,1.0);}`;

  class Renderer {
    constructor(canvas) {
      const o = { antialias: true, alpha: true, preserveDrawingBuffer: false };
      const gl = this.gl = canvas.getContext('webgl', o) || canvas.getContext('experimental-webgl', o);
      if (!gl) throw new Error('WebGL not supported');
      const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
      const pr = this.pr = gl.createProgram();
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
      gl.useProgram(pr);
      this.at = { p: gl.getAttribLocation(pr, 'p'), n: gl.getAttribLocation(pr, 'n'), c: gl.getAttribLocation(pr, 'c') };
      this.u = {};
      ['vp', 'off', 'L', 'fogC', 'cam', 'fogN', 'fogF', 'tint', 'tintA', 'useTex', 'tex', 'mapO', 'mapS', 'noiseA'].forEach(k => this.u[k] = gl.getUniformLocation(pr, k));
      gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
      gl.clearColor(0, 0, 0, 0);
      const l = norm3([.45, .8, .35]); gl.uniform3f(this.u.L, l[0], l[1], l[2]);
      gl.uniform1i(this.u.tex, 0);
      this.tex = null;
    }
    mesh(geo, old) {
      const gl = this.gl, d = geo.data();
      const m = old || { b: gl.createBuffer() };
      gl.bindBuffer(gl.ARRAY_BUFFER, m.b); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
      m.n = d.length / 9; return m;
    }
    setTexture(img) {
      const gl = this.gl;
      if (this.tex) { gl.deleteTexture(this.tex); this.tex = null; }
      if (!img) return;
      // resize to power of two for mipmaps (sharper at angles)
      let s = 1; const mx = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 4096);
      const big = Math.max(img.naturalWidth, img.naturalHeight);
      while (s < big && s < mx) s *= 2;
      const cv = document.createElement('canvas'); cv.width = cv.height = s;
      cv.getContext('2d').drawImage(img, 0, 0, s, s);
      const t = this.tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const ext = gl.getExtension('EXT_texture_filter_anisotropic') || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
      if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    }
    frame(vp, cam, fog) {
      const gl = this.gl, u = this.u;
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(u.vp, false, vp);
      gl.uniform3f(u.cam, cam[0], cam[1], cam[2]);
      gl.uniform3f(u.fogC, fog.c[0], fog.c[1], fog.c[2]);
      gl.uniform1f(u.fogN, fog.n); gl.uniform1f(u.fogF, fog.f);
    }
    draw(m, o) {
      if (!m || !m.n) return;
      const gl = this.gl, u = this.u, a = this.at; o = o || {};
      gl.bindBuffer(gl.ARRAY_BUFFER, m.b);
      gl.enableVertexAttribArray(a.p); gl.vertexAttribPointer(a.p, 3, gl.FLOAT, false, 36, 0);
      if (a.n >= 0) { gl.enableVertexAttribArray(a.n); gl.vertexAttribPointer(a.n, 3, gl.FLOAT, false, 36, 12); }
      if (a.c >= 0) { gl.enableVertexAttribArray(a.c); gl.vertexAttribPointer(a.c, 3, gl.FLOAT, false, 36, 24); }
      const off = o.off || [0, 0, 0]; gl.uniform3f(u.off, off[0], off[1], off[2]);
      const t = o.tint || [1, 1, 1]; gl.uniform3f(u.tint, t[0], t[1], t[2]); gl.uniform1f(u.tintA, o.tintA || 0);
      gl.uniform1f(u.noiseA, o.noise == null ? .03 : o.noise);
      if (o.tex && this.tex) {
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.uniform1f(u.useTex, 1); gl.uniform2f(u.mapO, o.mapO[0], o.mapO[1]); gl.uniform2f(u.mapS, o.mapS[0], o.mapS[1]);
      } else gl.uniform1f(u.useTex, 0);
      gl.drawArrays(gl.TRIANGLES, 0, m.n);
    }
  }

  /* ---------------- colors ---------------- */
  const COL = {
    available: [.30, .74, .42], reserved: [.96, .70, .18], sold: [.70, .68, .66], unavailable: [.42, .42, .45], pending: [.66, .82, .28],
    grass: [.40, .56, .30], lawn: [.46, .64, .36], road: [.42, .42, .44], curb: [.78, .76, .70], stone: [.80, .77, .70], wall: [.88, .86, .80],
    roofT: [.66, .33, .24], trunk: [.42, .30, .20], leaf: [.26, .50, .25], leaf2: [.32, .58, .28], pine: [.20, .42, .26], hill: [.36, .52, .34],
    marker: [.86, .20, .20], gold: [1, .82, .25], dim: [.47, .58, .42]
  };
  const statusColor = l => l.status === 'available' ? (l._pending ? COL.pending : COL.available) : (COL[l.status] || COL.available);

  /* ---------------- viewer ---------------- */
  class CemViewer {
    constructor(host, opts) {
      this.host = host; this.opts = opts || {};
      host.classList.add('cv-host');
      host.innerHTML = `<canvas class="cv-canvas"></canvas><div class="cv-labels"></div><div class="cv-tip"></div>
        <div class="cv-ctrl">
          <button data-a="zin" title="Zoom in">＋</button><button data-a="zout" title="Zoom out">－</button>
          <button data-a="rotl" title="Rotate left">⟲</button><button data-a="rotr" title="Rotate right">⟳</button>
          <button data-a="tilt" title="2D / 3D">3D</button><button data-a="home" title="Reset view">⌂</button>
        </div>
        <div class="cv-compass" title="Face north"><span>N</span></div>
        <div class="cv-joy"><div class="cv-knob"></div></div>
        <div class="cv-hint"></div>`;
      this.cv = host.querySelector('canvas'); this.lblBox = host.querySelector('.cv-labels');
      this.tip = host.querySelector('.cv-tip'); this.hint = host.querySelector('.cv-hint');
      this.compass = host.querySelector('.cv-compass'); this.joy = host.querySelector('.cv-joy'); this.knob = host.querySelector('.cv-knob');
      try { this.r = new Renderer(this.cv); } catch (e) {
        this.failed = true;
        host.insertAdjacentHTML('beforeend', '<div class="cv-fail">3D view is not supported on this device. Please use the lot list instead.</div>');
        return;
      }
      this.mode = 'map'; this.fov = 50 * Math.PI / 180;
      this.cam = { tx: 0, tz: 0, yaw: 0, pitch: 55 * Math.PI / 180, dist: 180 };
      this.walk = { x: 0, z: 0, yaw: 0, pitch: -.05, fov: 65 * Math.PI / 180 };
      this.lots = []; this.filter = null; this.sel = null; this.ptr = new Map(); this.keys = {};
      this.joyV = [0, 0]; this.dirty = true; this.t0 = performance.now();
      this._bind();
      const ro = window.ResizeObserver ? new ResizeObserver(() => this.resize()) : null;
      if (ro) ro.observe(host); else window.addEventListener('resize', () => this.resize());
      this.resize();
      const loop = () => { this._raf = requestAnimationFrame(loop); this._tick(); };
      loop();
    }

    /* ---------- data ---------- */
    setData(d) {
      if (this.failed) return;
      this.world = d.world || {}; this.groups = d.groups || []; this.lots = d.lots || []; this.siteName = d.siteName || '';
      const w = this.world;
      if (w.mapImage) {
        const img = new Image();
        img.onload = () => {
          w.mapH = w.mapW * img.naturalHeight / img.naturalWidth;
          this.r.setTexture(img); this._buildStatic(); this._buildLots(); this.dirty = true;
          if (!this._viewed) this.home(true);
        };
        img.onerror = () => { this.r.setTexture(null); };
        img.src = w.mapImage;
      } else this.r.setTexture(null);
      this._buildStatic(); this._buildLots();
      if (!this._viewed) { this.home(true); this._viewed = true; }
      if (this.sel) this.select(this.sel.id, false);
      this.dirty = true;
    }
    bounds() {
      const w = this.world || {};
      if (w.mapImage && w.mapW) { const W = +w.mapW, D = +(w.mapH || w.mapW * .75); return { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2 }; }
      if (w.boundary && w.boundary.length > 2) { const xs = w.boundary.map(p => p[0]), zs = w.boundary.map(p => p[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }; }
      const W = +w.w || 200, D = +w.d || 200; return { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2 };
    }
    setLots(lots) { this.lots = lots; this._buildLots(); if (this.sel) { const l = lots.find(x => x.id === this.sel.id); this.sel = l || null; this._buildSel(); } this.dirty = true; }
    setFilter(fn) { this.filter = fn; this._buildLots(); this.dirty = true; }

    _buildStatic() {
      const g = new Geo(), w = this.world, B = this.bounds(), R = rnd(77);
      const hasMap = !!(w.mapImage && this.r.tex);
      g.box(0, -.06, 0, 1600, .05, 1600, COL.grass); // outer ground
      // far hills
      for (let i = 0; i < 26; i++) {
        const a = i / 26 * Math.PI * 2 + R() * .2, d = 420 + R() * 160;
        g.cone(Math.cos(a) * d, -1, Math.sin(a) * d, 70 + R() * 90, 25 + R() * 45, 9, COL.hill);
      }
      const W = B.x1 - B.x0, D = B.z1 - B.z0;
      const BND = w.boundary && w.boundary.length > 2 ? w.boundary : null, inside = (x, z) => !BND || pointInPoly(x, z, BND);
      if (!hasMap) { if (BND) g.extrude(BND, -.045, .004, COL.lawn); else g.box((B.x0 + B.x1) / 2, -.04, (B.z0 + B.z1) / 2, W, .045, D, COL.lawn); }
      const occupied = []; // rects/segments to keep trees off
      const BLK = (!hasMap && w.blocks) ? w.blocks : [];
      // garden blocks traced from the site plan: lawn pad with a stone curb
      BLK.forEach(poly => {
        g.extrude(poly, -.03, .02, [.43, .66, .37]);
        for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; g.seg(a[0], a[1], b[0], b[1], .45, -.03, .1, COL.stone); }
      });
      // group walkways
      if (!hasMap && !BLK.length) {
        const bb = {};
        this.lots.forEach(l => { const b = bb[l.g] || (bb[l.g] = [1e9, 1e9, -1e9, -1e9]); l.poly.forEach(p => { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); }); });
        Object.values(bb).forEach(b => {
          g.box((b[0] + b[2]) / 2, -.03, (b[1] + b[3]) / 2, b[2] - b[0] + 2.6, .04, b[3] - b[1] + 2.6, COL.stone);
          g.box((b[0] + b[2]) / 2, -.03, (b[1] + b[3]) / 2, b[2] - b[0] + .8, .05, b[3] - b[1] + .8, [.43, .66, .37]);
        });
      }
      this.lots.forEach(l => { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; l.poly.forEach(p => { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }); occupied.push([x0 - 2, z0 - 2, x1 + 2, z1 + 2]); });
      const roads = (w.showRoads !== false && w.roads) ? w.roads : [];
      roads.forEach(rd => {
        const [x1, z1, x2, z2, rw] = rd, L = Math.hypot(x2 - x1, z2 - z1) || 1, ex = (x2 - x1) / L * rw / 2, ez = (z2 - z1) / L * rw / 2;
        g.seg(x1 - ex, z1 - ez, x2 + ex, z2 + ez, rw + 1.4, -.03, .05, COL.curb);
        g.seg(x1 - ex, z1 - ez, x2 + ex, z2 + ez, rw, -.03, .065, COL.road);
      });
      // roundabouts with a central fountain
      (w.showRoads !== false ? (w.circles || []) : []).forEach(c => {
        const N = 32, rc = c.r + c.w / 2;
        for (let i = 0; i < N; i++) {
          const a0 = i / N * Math.PI * 2, a1 = (i + 1.08) / N * Math.PI * 2;
          g.seg(c.x + Math.cos(a0) * rc, c.z + Math.sin(a0) * rc, c.x + Math.cos(a1) * rc, c.z + Math.sin(a1) * rc, c.w, -.03, .066, COL.road);
          g.seg(c.x + Math.cos(a0) * (c.r - .3), c.z + Math.sin(a0) * (c.r - .3), c.x + Math.cos(a1) * (c.r - .3), c.z + Math.sin(a1) * (c.r - .3), .6, -.03, .12, COL.stone);
        }
        const circ = (r, n) => [...Array(n)].map((_, i) => [c.x + Math.cos(i / n * Math.PI * 2) * r, c.z + Math.sin(i / n * Math.PI * 2) * r]);
        g.extrude(circ(c.r - .5, 28), -.03, .08, [.42, .64, .36]);
        g.extrude(circ(Math.min(4.6, c.r * .45), 20), .08, .75, COL.stone);
        g.extrude(circ(Math.min(4.0, c.r * .4), 20), .75, .78, [.38, .6, .8]);
        g.box(c.x, .78, c.z, .9, 2.4, .9, [.9, .88, .82]); g.sphere(c.x, 3.5, c.z, .7, [.92, .78, .35]);
        for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; g.sphere(c.x + Math.cos(a) * (c.r - 2), .5, c.z + Math.sin(a) * (c.r - 2), .7, i % 2 ? [.85, .45, .55] : [.95, .8, .35], .7); }
        occupied.push([c.x - rc - c.w, c.z - rc - c.w, c.x + rc + c.w, c.z + rc + c.w]);
      });
      const nearRoad = (x, z, m) => roads.some(([x1, z1, x2, z2, rw]) => {
        const dx = x2 - x1, dz = z2 - z1, t = clamp(((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        return Math.hypot(x - (x1 + dx * t), z - (z1 + dz * t)) < rw / 2 + m;
      });
      this.labelsDef = [];
      // fence + gate
      if (w.showFence !== false) {
        const wallC = COL.wall, gateHalf = 8;
        const side = (x1, z1, x2, z2) => {
          g.seg(x1, z1, x2, z2, .35, 0, 1.1, wallC);
          const L = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.round(L / 8));
          for (let i = 0; i <= n; i++) { const t = i / n; g.box(lerp(x1, x2, t), 0, lerp(z1, z2, t), .6, 1.5, .6, [.8, .78, .72]); }
        };
        if (BND) {
          const G = w.gate || [0, B.z1]; let gateDone = false;
          for (let i = 0; i < BND.length; i++) {
            const a = BND[i], b = BND[(i + 1) % BND.length], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L;
            const t = ((G[0] - a[0]) * ux + (G[1] - a[1]) * uz), d = Math.abs((G[0] - a[0]) * uz - (G[1] - a[1]) * ux);
            if (!gateDone && d < 6 && t > gateHalf && t < L - gateHalf) {
              gateDone = true; const px = a[0] + ux * t, pz = a[1] + uz * t, rot = Math.atan2(uz, ux);
              side(a[0], a[1], px - ux * gateHalf, pz - uz * gateHalf); side(px + ux * gateHalf, pz + uz * gateHalf, b[0], b[1]);
              g.box(px - ux * (gateHalf - .7), 0, pz - uz * (gateHalf - .7), 1.4, 5.2, 1.4, [.16, .18, .32], rot); g.box(px + ux * (gateHalf - .7), 0, pz + uz * (gateHalf - .7), 1.4, 5.2, 1.4, [.16, .18, .32], rot);
              g.box(px, 5.2, pz, gateHalf * 2 + 1, 1.2, 1.3, [.16, .18, .32], rot); g.box(px, 6.4, pz, 3, 1.4, .5, [.86, .7, .3], rot);
              this.labelsDef.push({ t: this.siteName ? '👑 ' + this.siteName : 'Main Gate', p: [px, 8.5, pz], k: 'gate' });
            } else side(a[0], a[1], b[0], b[1]);
          }
        } else {
          side(B.x0, B.z0, B.x1, B.z0); side(B.x0, B.z0, B.x0, B.z1); side(B.x1, B.z0, B.x1, B.z1);
          side(B.x0, B.z1, -gateHalf, B.z1); side(gateHalf, B.z1, B.x1, B.z1);
          g.box(-gateHalf + .6, 0, B.z1, 1.4, 5, 1.4, [.85, .82, .74]); g.box(gateHalf - .6, 0, B.z1, 1.4, 5, 1.4, [.85, .82, .74]);
          g.box(0, 5, B.z1, gateHalf * 2 + 1, 1.1, 1.2, [.32, .3, .3]);
          this.labelsDef.push({ t: this.siteName ? '⛩ ' + this.siteName : 'Main Gate', p: [0, 7, B.z1], k: 'gate' });
        }
      }
      // chapel
      if (w.showChapel !== false && w.chapel) {
        const [cx, cz] = w.chapel;
        g.box(cx, 0, cz, 16, .6, 20, COL.stone);
        g.box(cx, .6, cz, 13, 6, 17, COL.wall);
        g.roof(cx, 6.6, cz, 14.5, 18, 4.5, COL.roofT);
        g.box(cx, .6, cz + 9.2, 4.5, 13, 4.5, [.92, .9, .84]);
        g.cone(cx, 13.6, cz + 9.2, 3.4, 4, 4, COL.roofT);
        g.box(cx, 17.6, cz + 9.2, .25, 2.4, .25, COL.gold); g.box(cx, 18.6, cz + 9.2, 1.3, .25, .25, COL.gold);
        g.box(cx, .6, cz + 11.5, 2.2, 3, .2, [.35, .24, .16]);
        for (let i = 0; i < 6; i++) g.box(cx, .6, cz + 7 - i * 2.6, .1, 2, 13.1, [.55, .7, .85]);
        occupied.push([cx - 12, cz - 14, cx + 12, cz + 16]);
        this.labelsDef.push({ t: '⛪ Chapel', p: [cx, 22, cz + 9], k: 'chapel' });
        // benches
        for (let i = -1; i <= 1; i += 2) for (let j = 0; j < 3; j++) { const bx = cx + i * 11, bz = cz + 15 + j * 4; g.box(bx, .4, bz, .5, .1, 2, [.5, .35, .22]); g.box(bx, 0, bz, .4, .4, .3, [.3, .3, .3]); }
      }
      if (w.showChapel !== false && w.office) {
        const [ox, oz] = w.office;
        g.box(ox, 0, oz, 11, 3.6, 7, [.93, .92, .88]); g.box(ox, 3.6, oz, 12, .4, 8, [.45, .42, .4]);
        g.box(ox, 0, oz - 3.55, 2, 2.4, .1, [.4, .55, .7]);
        occupied.push([ox - 8, oz - 6, ox + 8, oz + 6]);
        this.labelsDef.push({ t: '🏢 Office', p: [ox, 6, oz], k: 'office' });
      }
      // lamps along first road
      if (roads.length) {
        const [x1, z1, x2, z2, rw] = roads[0], L = Math.hypot(x2 - x1, z2 - z1), nx = -(z2 - z1) / L, nz = (x2 - x1) / L;
        for (let d = 6; d < L; d += 14) for (const s of [-1, 1]) {
          const x = x1 + (x2 - x1) * d / L + nx * s * (rw / 2 + 1.2), z = z1 + (z2 - z1) * d / L + nz * s * (rw / 2 + 1.2);
          g.box(x, 0, z, .18, 4, .18, [.2, .2, .22]); g.box(x, 4, z, .5, .35, .5, [1, .95, .75]);
        }
      }
      // trees
      if (w.showTrees !== false) {
        const GP = w.gate || [0, B.z1];
        const free = (x, z, m) => inside(x, z) && !BLK.some(p => pointInPoly(x, z, p)) && !occupied.some(o => x > o[0] - m && x < o[2] + m && z > o[1] - m && z < o[3] + m) && !nearRoad(x, z, 1.8) && Math.hypot(x - GP[0], z - GP[1]) > 12;
        const tree = (x, z, s) => {
          const k = R();
          if (k < .45) { g.box(x, 0, z, .35 * s, 2.2 * s, .35 * s, COL.trunk); g.cone(x, 1.6 * s, z, 1.9 * s, 3 * s, 7, COL.pine); g.cone(x, 3.2 * s, z, 1.4 * s, 2.6 * s, 7, [.24, .48, .3]); }
          else { g.box(x, 0, z, .4 * s, 2.4 * s, .4 * s, COL.trunk); g.sphere(x, 3.4 * s, z, 1.9 * s, k < .75 ? COL.leaf : COL.leaf2, .85); }
        };
        // road-side rows
        if (!hasMap) roads.forEach(([x1, z1, x2, z2, rw], ri) => {
          if (ri === 0) return;
          const L = Math.hypot(x2 - x1, z2 - z1), nx = -(z2 - z1) / L, nz = (x2 - x1) / L;
          for (let d = 5; d < L; d += 11) for (const s of [-1, 1]) {
            const x = x1 + (x2 - x1) * d / L + nx * s * (rw / 2 + 2.2), z = z1 + (z2 - z1) * d / L + nz * s * (rw / 2 + 2.2);
            if (free(x, z, 0) && x > B.x0 + 1 && x < B.x1 - 1 && z > B.z0 + 1 && z < B.z1 - 1) tree(x, z, .9 + R() * .3);
          }
        });
        let placed = 0;
        for (let i = 0; i < 1400 && placed < 110 && !hasMap; i++) {
          const x = lerp(B.x0 + 3, B.x1 - 3, R()), z = lerp(B.z0 + 3, B.z1 - 3, R());
          if (free(x, z, 1.5)) { tree(x, z, .8 + R() * .6); placed++; }
        }
        // outside the fence
        for (let i = 0; i < 160; i++) {
          const a = R() * Math.PI * 2, d = 1 + R() * .5;
          const cx0 = (B.x0 + B.x1) / 2, cz0 = (B.z0 + B.z1) / 2;
          const x = cx0 + Math.cos(a) * (W / 2 + 6 + R() * 50) * d, z = cz0 + Math.sin(a) * (D / 2 + 6 + R() * 50) * d;
          if (BND ? (pointInPoly(x, z, BND) || nearRoad(x, z, 3) || Math.hypot(x - GP[0], z - GP[1]) < 16) : (Math.abs(x) < 14 && z > 0)) continue;
          tree(x, z, .9 + R() * .7);
        }
      }
      this.mStatic = this.r.mesh(g, this.mStatic);
      // textured map plane
      if (hasMap) {
        const m = new Geo(); m.box(0, -.04, 0, W, .045, D, [1, 1, 1]);
        this.mMap = this.r.mesh(m, this.mMap); this.mapO = [B.x0, B.z0]; this.mapS = [W, D];
      } else this.mMap = null;
      // group labels
      const sums = {};
      this.lots.forEach(l => { const c = centroid(l.poly), s = sums[l.g] || (sums[l.g] = [0, 0, 0]); s[0] += c[0]; s[1] += c[1]; s[2]++; });
      this.groups.forEach(gr => { const s = sums[gr.id]; if (s) this.labelsDef.push({ t: gr.name, p: [s[0] / s[2], 3, s[1] / s[2]], k: 'grp' }); });
      this.lblBox.innerHTML = '';
      this.labelsDef.forEach(L => { L.el = document.createElement('div'); L.el.className = 'cv-lbl cv-lbl-' + L.k; L.el.textContent = L.t; this.lblBox.appendChild(L.el); });
      this.selLbl = document.createElement('div'); this.selLbl.className = 'cv-lbl cv-lbl-sel'; this.lblBox.appendChild(this.selLbl);
      this.dirty = true;
    }

    _buildLots() {
      if (!this.r || !this.lots) return;
      const g = new Geo();
      for (const l of this.lots) {
        const on = !this.filter || this.filter(l);
        let c = statusColor(l);
        if (!on) c = [lerp(c[0], COL.dim[0], .8), lerp(c[1], COL.dim[1], .8), lerp(c[2], COL.dim[2], .8)];
        const area = Math.abs(polyArea(l.poly)), big = area > 14;
        g.extrude(l.poly, 0, big ? .16 : .12, c);
        const [p0, p1] = l.poly, ce = centroid(l.poly);
        const ex = p1[0] - p0[0], ez = p1[1] - p0[1], el = Math.hypot(ex, ez) || 1, rot = Math.atan2(ez, ex);
        if (l.status === 'sold' || l.status === 'unavailable') {
          const sc = on ? [.55, .55, .57] : COL.dim;
          if (big) {
            const s = Math.sqrt(area) * .55;
            g.box(ce[0], .16, ce[1], s, 2.6, s, on ? [.86, .84, .79] : COL.dim, rot);
            g.box(ce[0], 2.76, ce[1], s * 1.12, .3, s * 1.12, on ? [.95, .95, .93] : COL.dim, rot);
            const fx = (p0[0] + p1[0]) / 2, fz = (p0[1] + p1[1]) / 2, ddx = ce[0] - fx, ddz = ce[1] - fz, dl = Math.hypot(ddx, ddz) || 1, off = Math.min(dl, s / 2 + .05);
            g.box(fx + ddx / dl * (dl - off), .16, fz + ddz / dl * (dl - off), s * .7, 2.9, .15, on ? [.14, .14, .16] : COL.dim, rot);
          } else if (l.status === 'sold') {
            const mx = (p0[0] + p1[0]) / 2, mz = (p0[1] + p1[1]) / 2, dx = ce[0] - mx, dz = ce[1] - mz, dl = Math.hypot(dx, dz) || 1;
            g.box(mx + dx / dl * .45, .12, mz + dz / dl * .45, Math.min(el * .7, .8), .07, .45, on ? [.36, .3, .26] : COL.dim, rot); // flat lawn marker
          }
        } else if (l.status === 'reserved' && on) {
          g.box(ce[0], .12, ce[1], .08, 1.3, .08, [.4, .3, .2]); g.box(ce[0] + .25, 1, ce[1], .5, .3, .03, COL.reserved);
        }
      }
      this.mLots = this.r.mesh(g, this.mLots);
      this.dirty = true;
    }

    _buildSel() {
      if (!this.sel) { this.mSel = null; this.mPin = null; return; }
      const g = new Geo(), p = this.sel.poly;
      for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; g.seg(a[0], a[1], b[0], b[1], .14, .1, .12, COL.gold); }
      this.mSel = this.r.mesh(g, this.mSel);
      if (!this.mPin) { const q = new Geo(); q.cone(0, 0, 0, .55, 1.6, 10, COL.marker, true); q.sphere(0, 1.9, 0, .6, COL.marker); q.sphere(0, 1.9, 0, .25, [1, 1, 1]); this.mPin = this.r.mesh(q); }
    }

    /* ---------- selection ---------- */
    select(id, fly) {
      const l = id && this.lots.find(x => x.id === id);
      this.sel = l || null; this._buildSel(); this.dirty = true;
      if (l && fly !== false) this.flyTo(l);
      return l;
    }
    flyTo(l) {
      const c = centroid(l.poly), area = Math.abs(polyArea(l.poly));
      if (this.mode === 'walk') {
        const d = 7 + Math.sqrt(area);
        const dx = this.walk.x - c[0], dz = this.walk.z - c[1], dl = Math.hypot(dx, dz) || 1;
        const tx = c[0] + dx / dl * d, tz = c[1] + dz / dl * d;
        this._anim({ wx: tx, wz: tz, wyaw: Math.atan2(dx, dz), wpitch: -.25 });
      } else {
        const dist = clamp(14 + Math.sqrt(area) * 4, 14, 60), mob = this.host.clientWidth < 760 ? dist * .38 : 0;
        // on phones the details sheet covers the bottom, so aim the camera so the lot sits in the upper part
        this._anim({ tx: c[0] + Math.sin(this.cam.yaw) * mob, tz: c[1] + Math.cos(this.cam.yaw) * mob, dist, pitch: 52 * Math.PI / 180 });
      }
    }
    home(instant) {
      const B = this.bounds(), s = Math.max(B.x1 - B.x0, B.z1 - B.z0), yaw = +(this.world && this.world.homeYaw) || 0;
      const st = { tx: (B.x0 + B.x1) / 2 + Math.sin(yaw) * s * .05, tz: (B.z0 + B.z1) / 2 + Math.cos(yaw) * s * .05, yaw, pitch: 55 * Math.PI / 180, dist: s * 1.05 };
      if (instant) Object.assign(this.cam, st); else this._anim(st);
      this.dirty = true;
    }
    setMode(m) {
      if (m === this.mode) return;
      this.mode = m; this.host.classList.toggle('cv-walk', m === 'walk');
      if (m === 'walk') {
        const B = this.bounds();
        let x = this.cam.tx, z = this.cam.tz, yaw = this.cam.yaw;
        if (this.sel) { const c = centroid(this.sel.poly), k = 8 + Math.sqrt(Math.abs(polyArea(this.sel.poly))); x = c[0] + Math.sin(yaw) * k; z = c[1] + Math.cos(yaw) * k; }
        else if (this.cam.dist > 90) { const G = this.world.gate, gy = this.world.gateYaw != null ? +this.world.gateYaw : 0; if (G) { x = G[0] - Math.sin(gy) * 7; z = G[1] - Math.cos(gy) * 7; yaw = gy; } else { x = 0; z = B.z1 - 4; yaw = 0; } }
        Object.assign(this.walk, { x: clamp(x, B.x0 + 1, B.x1 - 1), z: clamp(z, B.z0 + 1, B.z1 - 1), yaw, pitch: this.sel ? -.16 : -.04 });
        this.showHint('Drag to look around • Tap the ground to walk • Tap a lot to see details');
      } else {
        Object.assign(this.cam, { tx: this.walk.x - Math.sin(this.walk.yaw) * 10, tz: this.walk.z - Math.cos(this.walk.yaw) * 10, yaw: this.walk.yaw, dist: 40, pitch: 50 * Math.PI / 180 });
        this.showHint('Drag to move • Pinch or scroll to zoom • Two fingers to rotate');
      }
      this.anim = null; this.dirty = true;
      if (this.opts.onMode) this.opts.onMode(m);
    }
    showHint(t) { this.hint.textContent = t; this.hint.classList.add('on'); clearTimeout(this._ht); this._ht = setTimeout(() => this.hint.classList.remove('on'), 3800); }

    _anim(to) {
      const from = { tx: this.cam.tx, tz: this.cam.tz, yaw: this.cam.yaw, pitch: this.cam.pitch, dist: this.cam.dist, wx: this.walk.x, wz: this.walk.z, wyaw: this.walk.yaw, wpitch: this.walk.pitch };
      for (const k of ['yaw', 'wyaw']) if (to[k] != null) { let d = to[k] - from[k]; d = Math.atan2(Math.sin(d), Math.cos(d)); to[k] = from[k] + d; }
      this.anim = { from, to, t: 0, dur: 900 };
    }

    /* ---------- camera ---------- */
    _camera() {
      const W = this.cv.width, H = this.cv.height, asp = W / Math.max(1, H);
      let eye, tgt, fov;
      if (this.mode === 'walk') {
        const w = this.walk; fov = w.fov;
        eye = [w.x, 1.65, w.z];
        tgt = [w.x - Math.sin(w.yaw) * Math.cos(w.pitch), 1.65 + Math.sin(w.pitch), w.z - Math.cos(w.yaw) * Math.cos(w.pitch)];
      } else {
        const c = this.cam; fov = this.fov;
        tgt = [c.tx, 0, c.tz];
        eye = [c.tx + c.dist * Math.cos(c.pitch) * Math.sin(c.yaw), c.dist * Math.sin(c.pitch), c.tz + c.dist * Math.cos(c.pitch) * Math.cos(c.yaw)];
      }
      const la = lookAt(eye, tgt, [0, 1, 0]);
      const P = persp(fov, asp, this.mode === 'walk' ? .1 : Math.max(.5, this.cam.dist / 200), 2200);
      return { vp: mul(P, la.m), eye, x: la.x, y: la.y, z: la.z, fov, asp };
    }
    _ray(sx, sy) {
      const c = this._c || this._camera(), r = this.cv.getBoundingClientRect();
      const nx = (sx / r.width) * 2 - 1, ny = 1 - (sy / r.height) * 2, t = Math.tan(c.fov / 2);
      const d = norm3([-c.z[0] + c.x[0] * nx * t * c.asp + c.y[0] * ny * t, -c.z[1] + c.x[1] * nx * t * c.asp + c.y[1] * ny * t, -c.z[2] + c.x[2] * nx * t * c.asp + c.y[2] * ny * t]);
      return { o: c.eye, d };
    }
    groundAt(sx, sy, y) {
      const { o, d } = this._ray(sx, sy); y = y || 0;
      if (Math.abs(d[1]) < 1e-5) return null;
      const t = (y - o[1]) / d[1]; if (t < 0) return null;
      return [o[0] + d[0] * t, o[2] + d[2] * t, t];
    }
    pick(sx, sy) {
      const g = this.groundAt(sx, sy, .12); if (!g) return null;
      if (this.mode === 'walk' && g[2] > 140) return null;
      for (const l of this.lots) {
        if (this.filter && !this.filter(l)) continue;
        if (pointInPoly(g[0], g[1], l.poly)) return l;
      }
      return null;
    }

    /* ---------- input ---------- */
    _bind() {
      const cv = this.cv, P = this.ptr;
      cv.addEventListener('contextmenu', e => e.preventDefault());
      const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      cv.addEventListener('pointerdown', e => {
        cv.setPointerCapture && cv.setPointerCapture(e.pointerId);
        const p = pos(e); P.set(e.pointerId, { x: p[0], y: p[1], sx: p[0], sy: p[1], t: performance.now(), btn: e.button, mod: e.ctrlKey || e.shiftKey || e.altKey });
        this.anim = null; this._gest = null; this.tip.style.display = 'none';
        if (P.size > 1) this._moved = true; else this._moved = false;
      });
      cv.addEventListener('pointermove', e => {
        const p = pos(e);
        if (!P.has(e.pointerId)) { // hover (mouse)
          if (e.pointerType === 'mouse') this._hover(p[0], p[1], e);
          return;
        }
        const q = P.get(e.pointerId), dx = p[0] - q.x, dy = p[1] - q.y;
        if (Math.hypot(p[0] - q.sx, p[1] - q.sy) > 7) this._moved = true;
        if (P.size === 1) {
          if (this.mode === 'walk') {
            const k = this.walk.fov / Math.max(200, cv.clientHeight);
            this.walk.yaw += dx * k; this.walk.pitch = clamp(this.walk.pitch + dy * k, -1.2, 1.1);
          } else if (q.btn === 2 || q.mod) {
            this.cam.yaw -= dx * .006; this.cam.pitch = clamp(this.cam.pitch + dy * .005, .18, 1.55);
          } else this._pan(dx, dy);
        }
        q.x = p[0]; q.y = p[1];
        if (P.size === 2) this._two();
        this.dirty = true;
      });
      const up = e => {
        const q = P.get(e.pointerId); if (!q) return;
        P.delete(e.pointerId); this._gest = null;
        if (P.size === 0 && !this._moved && performance.now() - q.t < 600) this._tap(q.x, q.y);
      };
      cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', e => { P.delete(e.pointerId); this._gest = null; });
      cv.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') this.tip.style.display = 'none'; });
      cv.addEventListener('wheel', e => {
        e.preventDefault(); const p = pos(e);
        const f = Math.exp((e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY) * .0012);
        this._zoom(f, p[0], p[1]);
      }, { passive: false });
      // buttons
      this.host.querySelector('.cv-ctrl').addEventListener('click', e => {
        const a = e.target.closest('button'); if (!a) return; const act = a.dataset.a;
        const r = cv.getBoundingClientRect();
        if (act === 'zin') this._zoom(.7, r.width / 2, r.height / 2, true);
        if (act === 'zout') this._zoom(1.4, r.width / 2, r.height / 2, true);
        if (act === 'rotl' || act === 'rotr') { const s = act === 'rotl' ? 1 : -1; if (this.mode === 'walk') this._anim({ wyaw: this.walk.yaw + s * .6 }); else this._anim({ yaw: this.cam.yaw + s * Math.PI / 4 }); }
        if (act === 'tilt') { if (this.mode === 'walk') this.setMode('map'); this._anim({ pitch: this.cam.pitch > 1.3 ? 55 * Math.PI / 180 : 1.55 }); }
        if (act === 'home') { this.setMode('map'); this.home(); }
      });
      this.compass.addEventListener('click', () => { if (this.mode === 'walk') this._anim({ wyaw: 0 }); else this._anim({ yaw: 0 }); });
      // keyboard (only when host focused or hovered)
      this.host.tabIndex = 0;
      const kd = e => { if (/INPUT|TEXTAREA|SELECT/.test((e.target.tagName || ''))) return; const k = e.key.toLowerCase(); if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'q', 'e'].includes(k) && this._hot) { this.keys[k] = true; e.preventDefault(); } };
      const ku = e => { this.keys[e.key.toLowerCase()] = false; };
      window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
      this.host.addEventListener('pointerenter', () => this._hot = true); this.host.addEventListener('pointerleave', () => { this._hot = false; this.keys = {}; });
      this.host.addEventListener('focus', () => this._hot = true);
      // joystick
      const J = this.joy; let jid = null;
      const jmove = e => { const r = J.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, R = r.width / 2; let dx = e.clientX - cx, dy = e.clientY - cy; const l = Math.hypot(dx, dy); if (l > R) { dx *= R / l; dy *= R / l; } this.knob.style.transform = `translate(${dx}px,${dy}px)`; this.joyV = [dx / R, dy / R]; };
      J.addEventListener('pointerdown', e => { e.stopPropagation(); jid = e.pointerId; J.setPointerCapture(jid); jmove(e); });
      J.addEventListener('pointermove', e => { if (e.pointerId === jid) jmove(e); });
      const jend = e => { if (e.pointerId !== jid) return; jid = null; this.joyV = [0, 0]; this.knob.style.transform = ''; };
      J.addEventListener('pointerup', jend); J.addEventListener('pointercancel', jend);
    }
    _pan(dx, dy) {
      const c = this.cam, h = Math.max(200, this.cv.clientHeight), k = 2 * c.dist * Math.tan(this.fov / 2) / h;
      const s = Math.sin(c.yaw), co = Math.cos(c.yaw), fk = k / Math.max(.45, Math.sin(c.pitch));
      c.tx -= co * dx * k;
      c.tz -= -s * dx * k;
      c.tx -= s * dy * fk; c.tz -= co * dy * fk;
      this._clampCam();
    }
    _clampCam() {
      const B = this.bounds(), m = 40;
      this.cam.tx = clamp(this.cam.tx, B.x0 - m, B.x1 + m); this.cam.tz = clamp(this.cam.tz, B.z0 - m, B.z1 + m);
      const s = Math.max(B.x1 - B.x0, B.z1 - B.z0);
      this.cam.dist = clamp(this.cam.dist, 6, Math.max(150, s * 2.2));
    }
    _zoom(f, sx, sy, animate) {
      if (this.mode === 'walk') { this.walk.fov = clamp(this.walk.fov * (f > 1 ? 1.08 : .93) ** (Math.abs(Math.log(f)) / .08 || 1), .35, 1.4); this.dirty = true; return; }
      if (animate) { this._anim({ dist: this.cam.dist * f }); return; }
      this._c = this._camera();
      const a = this.groundAt(sx, sy);
      this.cam.dist *= f; this._clampCam();
      this._c = this._camera();
      const b = this.groundAt(sx, sy);
      if (a && b) { this.cam.tx += a[0] - b[0]; this.cam.tz += a[1] - b[1]; this._clampCam(); }
      this.dirty = true;
    }
    _two() {
      const [a, b] = [...this.ptr.values()];
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, d = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
      const g = this._gest;
      if (g) {
        if (this.mode === 'walk') {
          this.walk.fov = clamp(this.walk.fov * g.d / d, .35, 1.4);
        } else {
          this._pan(cx - g.cx, cy - g.cy);
          this._zoom(g.d / d, cx, cy);
          let da = ang - g.ang; da = Math.atan2(Math.sin(da), Math.cos(da));
          this.cam.yaw -= da;
          // two-finger vertical drag (fingers moving together) tilts
          const vy = ((a.y - a._py) + (b.y - b._py)) / 2;
          if (a._py != null && Math.sign(a.y - a._py) === Math.sign(b.y - b._py) && Math.abs(d - g.d) < 4 && Math.abs(da) < .02) this.cam.pitch = clamp(this.cam.pitch + vy * .004, .18, 1.55);
        }
      }
      a._py = a.y; b._py = b.y;
      this._gest = { cx, cy, d, ang };
    }
    _tap(sx, sy) {
      this._c = this._camera();
      const l = this.pick(sx, sy);
      if (l) { this.select(l.id, true); if (this.opts.onSelect) this.opts.onSelect(l); return; }
      if (this.mode === 'walk') {
        const g = this.groundAt(sx, sy);
        if (g && g[2] < 80) { const B = this.bounds(); this._anim({ wx: clamp(g[0], B.x0 + 1, B.x1 - 1), wz: clamp(g[1], B.z0 + 1, B.z1 - 1) }); this.anim.dur = 300 + g[2] * 40; }
      } else if (this.sel) { this.select(null); if (this.opts.onSelect) this.opts.onSelect(null); }
    }
    _hover(sx, sy, e) {
      this._c = this._camera();
      const l = this.pick(sx, sy);
      this.cv.style.cursor = l ? 'pointer' : 'grab';
      if (l && this.opts.tipHTML) {
        this.tip.innerHTML = this.opts.tipHTML(l); this.tip.style.display = 'block';
        const r = this.host.getBoundingClientRect(), tw = this.tip.offsetWidth;
        this.tip.style.left = Math.min(sx + 14, r.width - tw - 6) + 'px'; this.tip.style.top = (sy + 14) + 'px';
      } else this.tip.style.display = 'none';
    }

    resize() {
      if (this.failed) return;
      const r = this.host.getBoundingClientRect(); let dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (r.width * r.height * dpr * dpr > 4.2e6) dpr = Math.sqrt(4.2e6 / (r.width * r.height));
      this.cv.width = Math.max(1, Math.round(r.width * dpr)); this.cv.height = Math.max(1, Math.round(r.height * dpr));
      this.dirty = true;
    }

    /* ---------- frame ---------- */
    _tick() {
      if (this.failed || !this.mStatic) return;
      const now = performance.now(), dt = Math.min(.05, (now - (this._last || now)) / 1000); this._last = now;
      if (this.anim) {
        const A = this.anim; A.t += dt * 1000; const t = Math.min(1, A.t / A.dur), e = t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        for (const k in A.to) {
          const v = lerp(A.from[k], A.to[k], e);
          if (k[0] === 'w') this.walk[k === 'wx' ? 'x' : k === 'wz' ? 'z' : k === 'wyaw' ? 'yaw' : 'pitch'] = v; else this.cam[k] = v;
        }
        if (t >= 1) this.anim = null; this.dirty = true;
      }
      // movement keys / joystick
      const K = this.keys, j = this.joyV;
      let mf = (K.w || K.arrowup ? 1 : 0) - (K.s || K.arrowdown ? 1 : 0) - j[1], ms = (K.d ? 1 : 0) - (K.a ? 1 : 0) + j[0], tr = (K.arrowleft || K.q ? 1 : 0) - (K.arrowright || K.e ? 1 : 0);
      if (mf || ms || tr) {
        if (this.mode === 'walk') {
          const w = this.walk, sp = 5.5 * dt, s = Math.sin(w.yaw), c = Math.cos(w.yaw), B = this.bounds();
          if (!K.a && !K.d && Math.abs(j[0]) > .25) { w.yaw -= j[0] * 1.6 * dt; ms = 0; }
          w.yaw += tr * 1.6 * dt;
          w.x = clamp(w.x - s * mf * sp + c * ms * sp, B.x0 + .5, B.x1 - .5); w.z = clamp(w.z - c * mf * sp - s * ms * sp, B.z0 + .5, B.z1 - .5);
        } else {
          const h = this.cv.clientHeight || 400; this._pan(-ms * 500 * dt, -mf * 500 * dt); this.cam.yaw += tr * 1.4 * dt;
        }
        this.dirty = true;
      }
      if (!this.dirty && !this.sel) return;
      this.dirty = false;
      const c = this._c = this._camera(), r = this.r;
      const far = this.mode === 'walk' ? [60, 420] : [Math.max(120, this.cam.dist * 1.4), Math.max(500, this.cam.dist * 4)];
      r.frame(c.vp, c.eye, { c: [.80, .87, .93], n: far[0], f: far[1] });
      r.draw(this.mStatic, { noise: .035 });
      if (this.mMap) r.draw(this.mMap, { tex: true, mapO: this.mapO, mapS: this.mapS, noise: 0 });
      r.draw(this.mLots, { noise: .015 });
      let selP = null;
      if (this.sel && this.mSel) {
        const pulse = (Math.sin((now - this.t0) / 260) + 1) / 2;
        r.draw(this.mSel, { tint: [1, 1, .85], tintA: pulse * .35, noise: 0 });
        const ce = centroid(this.sel.poly), area = Math.abs(polyArea(this.sel.poly)), lift = area > 14 ? 3.4 : 1.2;
        selP = [ce[0], lift + .5 + Math.sin((now - this.t0) / 380) * .25, ce[1]];
        if (this.mode === 'map') r.draw(this.mPin, { off: selP, noise: 0 }); else selP[1] = .4;
      }
      // labels + compass
      const W = this.cv.clientWidth, H = this.cv.clientHeight, vp = c.vp;
      const proj = p => { const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12], y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13], w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15]; if (w <= .1) return null; return [(x / w * .5 + .5) * W, (1 - (y / w * .5 + .5)) * H, w]; };
      const maxD = this.mode === 'walk' ? 90 : Math.max(160, this.cam.dist * 2.2);
      (this.labelsDef || []).forEach(L => {
        const s = proj(L.p), show = s && s[2] < maxD && s[0] > -50 && s[0] < W + 50 && s[1] > -20 && s[1] < H + 20 && !(L.k === 'grp' && this.mode === 'map' && this.cam.dist > 260);
        L.el.style.display = show ? 'block' : 'none';
        if (show) L.el.style.transform = `translate(-50%,-100%) translate(${s[0] | 0}px,${s[1] | 0}px)`;
      });
      if (this.selLbl) {
        const s = selP && proj([selP[0], selP[1] + 1.2, selP[2]]);
        if (s) { this.selLbl.textContent = this.sel.id; this.selLbl.style.display = 'block'; this.selLbl.style.transform = `translate(-50%,-100%) translate(${s[0] | 0}px,${s[1] | 0}px)`; }
        else this.selLbl.style.display = 'none';
      }
      const yaw = this.mode === 'walk' ? this.walk.yaw : this.cam.yaw;
      this.compass.firstChild.style.transform = `rotate(${yaw * 180 / Math.PI}deg)`;
      const tb = this.host.querySelector('[data-a="tilt"]'); if (tb) tb.textContent = this.mode === 'map' && this.cam.pitch > 1.3 ? '3D' : '2D';
    }
  }

  CemViewer.util = { polyArea, centroid, pointInPoly, triangulate };
  window.CemViewer = CemViewer;
})();
