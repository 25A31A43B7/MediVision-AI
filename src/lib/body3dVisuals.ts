import * as THREE from 'three';

/**
 * Dual-response GLSL Fresnel holographic glass shader for the outer human shell.
 * Center stays crystal-clear so internal organs and glowing vessels remain vivid,
 * while grazing edges produce a crisp icy-white/cyan glass outline matching the reference.
 */
export function createHoloShellMaterial(opts?: {
  rimColor?: number;
  edgeHighlight?: number;
  power?: number;
  opacity?: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uRimColor: { value: new THREE.Color(opts?.rimColor ?? 0x62ccff) },
      uEdgeHighlight: { value: new THREE.Color(opts?.edgeHighlight ?? 0xf0fbff) },
      uCoreColor: { value: new THREE.Color(0x0f3b60) },
      uPower: { value: opts?.power ?? 2.15 },
      uOpacity: { value: opts?.opacity ?? 1.0 },
    },
    vertexShader: `
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uRimColor;
      uniform vec3 uEdgeHighlight;
      uniform vec3 uCoreColor;
      uniform float uPower;
      uniform float uOpacity;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;
      void main() {
        float ndv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
        float fresnel = pow(1.0 - ndv, uPower);
        float crispOutline = smoothstep(0.68, 0.98, 1.0 - ndv);
        float fineScan = 0.94 + 0.06 * sin(vWorldPos.y * 70.0);
        vec3 col = mix(uCoreColor * 0.22, uRimColor, fresnel);
        col = mix(col, uEdgeHighlight, crispOutline * 0.9);
        float alpha = (0.032 + fresnel * 0.56 + crispOutline * 0.58) * uOpacity * fineScan;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * Generates an anatomically sculpted outer head geometry (cranium, cheekbones,
 * slight brow ridge, nose contour, and tapered jawline/chin).
 */
export function buildSculptedHeadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.275, 42, 34);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Elongate head slightly vertically & front-to-back
    y *= 1.32;
    z *= 1.08;
    x *= 0.88;

    // Taper lower jaw & chin
    if (y < 0.02) {
      const jawT = Math.min(1, (-y + 0.02) / 0.36);
      x *= 1.0 - jawT * 0.34;
      // Forward chin projection
      if (z > 0) z += (1.0 - jawT * 0.6) * jawT * 0.045;
      else z *= 1.0 - jawT * 0.35;
    }

    // Broaden cranium slightly at upper back
    if (y > 0.08) {
      const crT = Math.min(1, (y - 0.08) / 0.25);
      x *= 1.0 + Math.sin(crT * Math.PI) * 0.07;
      if (z < 0) z -= Math.sin(crT * Math.PI) * 0.045;
    }

    // Subtle facial brow & nose ridge (+Z front)
    if (z > 0.14) {
      const centerFace = Math.exp(-(x * x) / 0.008);
      const brow = Math.exp(-Math.pow(y - 0.08, 2) / 0.003);
      const nose = Math.exp(-Math.pow(y + 0.02, 2) / 0.0055) * Math.exp(-(x * x) / 0.0014);
      const eyeSocket =
        Math.exp(-Math.pow(y - 0.035, 2) / 0.0022) *
        (Math.exp(-Math.pow(x - 0.08, 2) / 0.002) + Math.exp(-Math.pow(x + 0.08, 2) / 0.002));
      z += brow * centerFace * 0.022 + nose * 0.045 - eyeSocket * 0.02;
    }

    pos.setXYZ(i, x, y + 2.38, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an anatomically contoured torso geometry with pectoral depth,
 * tapered athletic waist, subtle clavicle/trapezius slope, and iliac hip curve.
 */
export function buildSculptedTorsoGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.45, 0.42, 2.36, 52, 48, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const ox = pos.getX(i);
    const oy = pos.getY(i);
    const oz = pos.getZ(i);
    const ny = (oy + 1.18) / 2.36; // 0 = pelvis bottom (-0.34), 1 = neck top (2.02)
    const angle = Math.atan2(oz, ox);
    const r = Math.hypot(ox, oz) / 0.45;
    if (r < 0.001) {
      pos.setXYZ(i, ox, oy + 0.84, oz);
      continue;
    }

    // Width profile across torso height
    let rx = 0.42;
    let rz = 0.28;
    if (ny < 0.14) {
      // Hips / pelvis flare
      const t = ny / 0.14;
      rx = THREE.MathUtils.lerp(0.38, 0.47, t);
      rz = THREE.MathUtils.lerp(0.26, 0.31, t);
    } else if (ny < 0.36) {
      // Taper inward toward waist
      const t = (ny - 0.14) / 0.22;
      rx = THREE.MathUtils.lerp(0.47, 0.41, Math.sin(t * Math.PI * 0.5));
      rz = THREE.MathUtils.lerp(0.31, 0.28, t);
    } else if (ny < 0.68) {
      // Ribcage widening to broad shoulders
      const t = (ny - 0.36) / 0.32;
      rx = THREE.MathUtils.lerp(0.41, 0.64, Math.pow(t, 0.82));
      rz = THREE.MathUtils.lerp(0.28, 0.36, Math.sin(t * Math.PI * 0.78));
    } else if (ny < 0.84) {
      // Trapezius slope into neck base
      const t = (ny - 0.68) / 0.16;
      const smooth = t * t * (3 - 2 * t);
      rx = THREE.MathUtils.lerp(0.64, 0.205, smooth);
      rz = THREE.MathUtils.lerp(0.36, 0.21, smooth);
    } else {
      // Neck column
      const t = (ny - 0.84) / 0.16;
      rx = THREE.MathUtils.lerp(0.205, 0.185, t);
      rz = THREE.MathUtils.lerp(0.21, 0.195, t);
    }

    // Subtle pectoral fullness (+Z front chest) and gentle upper-back curve (-Z)
    const frontFactor = Math.max(0, Math.sin(angle));
    const pec = frontFactor * Math.exp(-Math.pow(ny - 0.62, 2) / 0.012) * 0.055;
    const sternumDip = Math.exp(-Math.pow(Math.cos(angle), 2) / 0.025) * frontFactor * 0.022;
    const backCurve = -Math.max(0, -Math.sin(angle)) * Math.sin(ny * Math.PI) * 0.03;

    const nx = Math.cos(angle) * rx * Math.min(1, r);
    const nz = Math.sin(angle) * (rz + pec - sternumDip) * Math.min(1, r) + backCurve;

    pos.setXYZ(i, nx, oy + 0.84, nz);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a wrinkled 3D cerebral hemisphere mesh with genuine gyri/sulci displacement.
 */
export function buildWrinkledBrainHemisphere(side: -1 | 1): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.168, 42, 34);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Flatten medial wall facing opposite hemisphere
    if (side === -1 && x > 0.02) x = 0.02 + (x - 0.02) * 0.28;
    if (side === 1 && x < -0.02) x = -0.02 + (x + 0.02) * 0.28;

    // Gyri & sulci cortical wave displacement
    const wave =
      Math.sin(x * 46 + z * 22) * Math.cos(y * 42 - z * 18) * 0.011 +
      Math.sin(y * 62 + x * 30) * 0.005;
    const len = Math.hypot(x, y, z) || 1;
    x += (x / len) * wave;
    y += (y / len) * wave;
    z += (z / len) * wave;

    // Classic elongated ovoid hemisphere proportions
    x *= 0.8;
    y *= 0.88;
    z *= 1.18;

    // Gentle temporal lobe tuck underneath
    if (y < -0.04 && z > -0.06 && z < 0.09) y -= 0.012;

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a realistic anatomical teardrop lung geometry (tapered apex,
 * concave medial notch facing the heart, broad flattened base over the diaphragm).
 */
export function buildAnatomicalLungGeometry(side: -1 | 1): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.24, 34, 28);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const ny = (y + 0.24) / 0.48; // 0 = bottom, 1 = apex
    // Taper narrow at top apex, widen smoothly toward base
    const widthCurve = THREE.MathUtils.lerp(1.06, 0.42, Math.pow(ny, 1.35));
    x *= widthCurve * (side === 1 ? 0.94 : 1.04);
    y *= 1.56;
    z *= THREE.MathUtils.lerp(0.92, 0.56, Math.pow(ny, 1.25));

    // Flatten medial face toward trachea/heart
    const isMedial = side === -1 ? x > 0 : x < 0;
    if (isMedial) {
      x *= 0.52;
      // Extra cardiac notch on left lung (+X anatomical left)
      if (side === 1 && y < 0.06 && y > -0.3) {
        x += 0.075 * Math.sin(((y + 0.3) / 0.36) * Math.PI);
      }
    }

    // Concave underside hugging diaphragm/liver dome
    if (ny < 0.22) {
      const dome = Math.max(0, 1 - Math.abs(x) / 0.22);
      y += (0.22 - ny) * 0.22 * dome;
    }

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an anatomical triangular wedge liver geometry (broad dome on anatomical
 * right tapering gracefully diagonally across the upper abdomen).
 */
export function buildAnatomicalLiverGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.24, 34, 24);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    x *= 1.55;
    // Taper smoothly toward anatomical left (+X)
    const tx = (x + 0.37) / 0.74; // 0 = far right (-X), 1 = far left (+X)
    y *= THREE.MathUtils.lerp(0.88, 0.26, Math.pow(Math.max(0, tx), 1.1));
    z *= THREE.MathUtils.lerp(0.76, 0.42, Math.max(0, tx));

    // Flatten underside diagonally & round dome upward
    if (y < 0) y *= 0.65;
    y += Math.max(0, tx - 0.1) * 0.095;
    // Subtle anterior fullness
    if (z > 0) z *= 1.08;

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a realistic anatomical J-shaped stomach pouch.
 */
export function buildAnatomicalStomachGeometry(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.04, 0.26, -0.02),
    new THREE.Vector3(0.11, 0.19, 0.02),
    new THREE.Vector3(0.17, 0.03, 0.03),
    new THREE.Vector3(0.08, -0.08, 0.035),
    new THREE.Vector3(-0.06, -0.07, 0.02),
    new THREE.Vector3(-0.14, -0.03, -0.01),
  ]);
  const geo = new THREE.TubeGeometry(curve, 36, 0.085, 20, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const center = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const ringVerts = 21;
  for (let s = 0; s <= 36; s++) {
    const t = s / 36;
    curve.getPointAt(t, center);
    // Widen dramatically at fundus/body (t=0.28..0.58), taper at cardia & pylorus
    const bulge = 0.46 + Math.sin(Math.pow(t, 0.78) * Math.PI) * 0.92;
    for (let r = 0; r < ringVerts; r++) {
      const idx = s * ringVerts + r;
      dir.set(pos.getX(idx) - center.x, pos.getY(idx) - center.y, pos.getZ(idx) - center.z);
      dir.multiplyScalar(bulge);
      dir.z *= 0.84;
      pos.setXYZ(idx, center.x + dir.x, center.y + dir.y, center.z + dir.z);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an anatomical segmented golden-tan large colon (haustra pouches).
 */
export function buildSegmentedColon(
  curve: THREE.CatmullRomCurve3,
  segments: number,
  baseRadius: number,
  material: THREE.Material
): THREE.Group {
  const group = new THREE.Group();
  const core = new THREE.Mesh(new THREE.TubeGeometry(curve, 72, baseRadius * 0.74, 12, false), material);
  group.add(core);

  const beadGeo = new THREE.SphereGeometry(baseRadius, 14, 12);
  const tangent = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const quat = new THREE.Quaternion();

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const p = curve.getPoint(t);
    curve.getTangent(t, tangent);
    quat.setFromUnitVectors(up, tangent);

    const bead = new THREE.Mesh(beadGeo, material);
    const taper = t > 0.86 ? 0.8 : t < 0.08 ? 1.18 : 0.95 + Math.sin(i * 1.65) * 0.12;
    bead.scale.set(taper * 1.12, taper * 0.68, taper * 1.04);
    bead.quaternion.copy(quat);
    bead.position.copy(p);
    group.add(bead);
  }
  return group;
}

/**
 * Generates tightly packed multi-layered organic small-intestine loops
 * matching the dense coiled center inside the golden colon frame.
 */
export function buildCoiledSmallIntestine(material: THREE.Material): THREE.Mesh {
  const pts: THREE.Vector3[] = [];
  const rows = 9;
  const cols = 8;
  for (let r = 0; r < rows; r++) {
    const tRow = r / (rows - 1);
    const yBase = 0.39 - tRow * 0.44;
    const widthFactor = r === 0 || r === rows - 1 ? 0.145 : r === rows - 2 ? 0.175 : 0.215;
    const dir = r % 2 === 0 ? 1 : -1;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const x = dir * (-widthFactor + u * widthFactor * 2);
      const yJitter = Math.sin(u * Math.PI * 2.5 + r * 1.7) * 0.028;
      const zJitter = Math.cos(u * Math.PI * 2.0 + r * 2.3) * 0.032 + (r % 2 === 0 ? 0.018 : -0.008);
      pts.push(new THREE.Vector3(x, yBase + yJitter, 0.125 + zJitter));
    }
  }
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
  return new THREE.Mesh(new THREE.TubeGeometry(curve, 220, 0.035, 10, false), material);
}

/**
 * Builds the dark futuristic medical lab backdrop texture (deep navy gradient,
 * subtle vertical glass ribs, out-of-focus benches & glowing flasks).
 */
export function makeMedicalLabBackdropTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#091525');
  bg.addColorStop(0.48, '#142a42');
  bg.addColorStop(1, '#091320');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Brighter cyan-blue studio backlight halo behind the body
  const halo = ctx.createRadialGradient(w * 0.5, h * 0.45, 25, w * 0.5, h * 0.45, w * 0.38);
  halo.addColorStop(0, 'rgba(62, 148, 210, 0.38)');
  halo.addColorStop(0.5, 'rgba(26, 74, 118, 0.18)');
  halo.addColorStop(1, 'rgba(9, 21, 37, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, w, h);

  // Distant dark lab architecture & horizontal beam
  ctx.fillStyle = 'rgba(8, 18, 30, 0.45)';
  ctx.fillRect(0, h * 0.64, w, h * 0.36);
  ctx.strokeStyle = 'rgba(130, 195, 240, 0.09)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const lx = i * (w / 7);
    ctx.beginPath();
    ctx.moveTo(lx, 0);
    ctx.lineTo(lx, h * 0.64);
    ctx.stroke();
  }

  // Subtle out-of-focus lab benches left & right with glowing glassware
  const drawBench = (bx: number, by: number, bw: number) => {
    ctx.fillStyle = 'rgba(26, 48, 72, 0.65)';
    ctx.fillRect(bx, by, bw, 12);
    ctx.fillStyle = 'rgba(11, 22, 36, 0.62)';
    ctx.fillRect(bx + 12, by + 12, bw - 24, h - by);
  };
  drawBench(20, 396, 260);
  drawBench(744, 396, 260);

  const drawFlask = (fx: number, fy: number, r: number, color: string) => {
    const fg = ctx.createRadialGradient(fx, fy, 4, fx, fy, r * 1.45);
    fg.addColorStop(0, color);
    fg.addColorStop(0.68, 'rgba(175, 218, 250, 0.14)');
    fg.addColorStop(1, 'rgba(175, 218, 250, 0)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.arc(fx, fy, r * 1.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(200, 232, 255, 0.14)';
    ctx.fillRect(fx - 6, fy - r * 1.65, 12, r * 1.15);
  };
  drawFlask(116, 380, 28, 'rgba(168, 80, 220, 0.56)');
  drawFlask(198, 385, 18, 'rgba(225, 185, 62, 0.45)');
  drawFlask(158, 388, 13, 'rgba(56, 189, 248, 0.36)');
  drawFlask(856, 378, 24, 'rgba(120, 195, 240, 0.30)');
  drawFlask(912, 382, 18, 'rgba(168, 222, 255, 0.24)');

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates crisp translucent 3D holographic telemetry panels floating at mid-depth
 * flanking left and right of the body for authentic parallax while orbiting.
 */
export function buildFloatingHoloPanels(): THREE.Group {
  const group = new THREE.Group();

  // Left panel: waveforms + circular gauge ring
  const lc = document.createElement('canvas');
  lc.width = 384;
  lc.height = 240;
  const lctx = lc.getContext('2d')!;
  lctx.fillStyle = 'rgba(14, 48, 78, 0.28)';
  lctx.fillRect(0, 0, 384, 240);
  lctx.strokeStyle = 'rgba(130, 218, 255, 0.65)';
  lctx.lineWidth = 4;
  lctx.strokeRect(4, 4, 376, 232);

  // Header lines
  lctx.fillStyle = 'rgba(165, 228, 255, 0.4)';
  lctx.fillRect(24, 26, 120, 6);
  lctx.fillRect(24, 40, 82, 5);
  // Multi-ring radial widget
  const rings = [
    [306, 86, 46, 0, Math.PI * 1.4, 'rgba(244, 114, 128, 0.65)'],
    [306, 86, 46, Math.PI * 1.45, Math.PI * 2, 'rgba(86, 214, 255, 0.65)'],
    [306, 86, 32, 0.2, Math.PI * 1.25, 'rgba(130, 220, 255, 0.5)'],
    [306, 86, 32, Math.PI * 1.35, Math.PI * 1.95, 'rgba(255, 195, 120, 0.55)'],
  ] as const;
  for (const [cx, cy, r, a0, a1, col] of rings) {
    lctx.strokeStyle = col;
    lctx.lineWidth = 8;
    lctx.beginPath();
    lctx.arc(cx, cy, r, a0, a1);
    lctx.stroke();
  }
  // Waveform bar array
  for (let i = 0; i < 20; i++) {
    const bh = 12 + Math.abs(Math.sin(i * 0.72)) * 42;
    lctx.fillStyle = i % 5 === 0 ? 'rgba(244, 130, 120, 0.6)' : 'rgba(120, 218, 255, 0.52)';
    lctx.fillRect(26 + i * 11, 168 - bh / 2, 6, bh);
  }
  // Bottom circular node
  lctx.strokeStyle = 'rgba(145, 225, 255, 0.5)';
  lctx.lineWidth = 3;
  lctx.beginPath();
  lctx.arc(298, 188, 26, 0, Math.PI * 2);
  lctx.stroke();

  const lTex = new THREE.CanvasTexture(lc);
  lTex.colorSpace = THREE.SRGBColorSpace;
  const leftPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(2.15, 1.35),
    new THREE.MeshBasicMaterial({ map: lTex, transparent: true, opacity: 0.78, depthWrite: false, side: THREE.DoubleSide })
  );
  leftPanel.position.set(-2.35, 1.92, -1.85);
  leftPanel.rotation.set(0.04, 0.34, 0);
  group.add(leftPanel);

  // Lower subtle secondary left panel
  const leftSub = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 0.76),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide })
  );
  leftSub.position.set(-2.22, 0.68, -2.5);
  leftSub.rotation.y = 0.3;
  group.add(leftSub);

  // Right panel: glowing red-coral cell cluster scan
  const rc = document.createElement('canvas');
  rc.width = 384;
  rc.height = 256;
  const rctx = rc.getContext('2d')!;
  rctx.fillStyle = 'rgba(14, 48, 78, 0.25)';
  rctx.fillRect(0, 0, 384, 256);
  rctx.strokeStyle = 'rgba(130, 218, 255, 0.62)';
  rctx.lineWidth = 4;
  rctx.strokeRect(4, 4, 376, 248);

  const cellG = rctx.createRadialGradient(168, 128, 12, 168, 128, 76);
  cellG.addColorStop(0, 'rgba(255, 150, 140, 0.78)');
  cellG.addColorStop(0.55, 'rgba(218, 95, 102, 0.45)');
  cellG.addColorStop(0.82, 'rgba(120, 210, 255, 0.28)');
  cellG.addColorStop(1, 'rgba(120, 210, 255, 0)');
  rctx.fillStyle = cellG;
  rctx.beginPath();
  rctx.arc(168, 128, 76, 0, Math.PI * 2);
  rctx.fill();
  rctx.strokeStyle = 'rgba(165, 228, 255, 0.55)';
  rctx.lineWidth = 2.5;
  rctx.beginPath();
  rctx.arc(168, 128, 74, 0, Math.PI * 2);
  rctx.stroke();

  // Readout ticks right side
  rctx.fillStyle = 'rgba(165, 228, 255, 0.35)';
  for (let i = 0; i < 6; i++) {
    rctx.fillRect(268, 66 + i * 22, 54 + (i % 3) * 14, 6);
  }

  const rTex = new THREE.CanvasTexture(rc);
  rTex.colorSpace = THREE.SRGBColorSpace;
  const rightPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(2.1, 1.4),
    new THREE.MeshBasicMaterial({ map: rTex, transparent: true, opacity: 0.72, depthWrite: false, side: THREE.DoubleSide })
  );
  rightPanel.position.set(2.05, 1.52, -2.15);
  rightPanel.rotation.set(0.02, -0.32, 0);
  group.add(rightPanel);

  return group;
}

/**
 * Soft glowing cell bokeh texture (red blood cells & cyan immune rings).
 */
export function makeBokehOrbTexture(innerHex: string, outerHex: string): THREE.CanvasTexture {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;

  const g = ctx.createRadialGradient(half, half, 4, half, half, half - 2);
  g.addColorStop(0, innerHex);
  g.addColorStop(0.32, outerHex);
  g.addColorStop(0.7, outerHex.replace(/[\d.]+\)$/, '0.26)'));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(half, half, half - 2, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = outerHex;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(half, half, half * 0.56, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Rich peach-coral cerebral cortex texture with sharp dark sulci grooves & bright ridges.
 */
export function makeDetailedBrainTexture(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 512;
  const col = document.createElement('canvas');
  col.width = size;
  col.height = size;
  const ctx = col.getContext('2d')!;
  ctx.fillStyle = '#eab094';
  ctx.fillRect(0, 0, size, size);

  const bmp = document.createElement('canvas');
  bmp.width = size;
  bmp.height = size;
  const bctx = bmp.getContext('2d')!;
  bctx.fillStyle = '#b4b4b4';
  bctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 80; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,226,204,0.18)' : 'rgba(165,78,56,0.12)';
    ctx.beginPath();
    ctx.arc(Math.random() * size, Math.random() * size, 10 + Math.random() * 26, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 120; i++) {
    const x0 = Math.random() * size;
    const y0 = Math.random() * size;
    const cx = x0 + (Math.random() - 0.5) * 100;
    const cy = y0 + (Math.random() - 0.5) * 80;
    const x1 = cx + (Math.random() - 0.5) * 95;
    const y1 = cy + (Math.random() - 0.5) * 75;

    ctx.strokeStyle = i % 3 === 0 ? '#7d3324' : '#aa503e';
    ctx.lineWidth = 5 + Math.random() * 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.stroke();

    bctx.strokeStyle = '#181818';
    bctx.lineWidth = 8.5;
    bctx.lineCap = 'round';
    bctx.beginPath();
    bctx.moveTo(x0, y0);
    bctx.quadraticCurveTo(cx, cy, x1, y1);
    bctx.stroke();

    ctx.strokeStyle = 'rgba(255, 232, 214, 0.48)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(x0 + 3.5, y0 + 3.5);
    ctx.quadraticCurveTo(cx + 3.5, cy + 3.5, x1 + 3.5, y1 + 3.5);
    ctx.stroke();
  }

  const map = new THREE.CanvasTexture(col);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const bump = new THREE.CanvasTexture(bmp);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  return { map, bump };
}

/**
 * Builds the ultra-rich, densely branching arterial (red-orange) and venous
 * (electric cobalt-blue) vascular tree across head, neck, chest, shoulders,
 * arms, forearms, flanks, pelvis, and legs matching the holographic reference.
 */
export function buildVascularNetwork(): {
  group: THREE.Group;
  arteryMat: THREE.MeshStandardMaterial;
  veinMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();

  const arteryMat = new THREE.MeshStandardMaterial({
    color: 0xff5232,
    emissive: new THREE.Color(0xe0341a),
    emissiveIntensity: 0.92,
    roughness: 0.28,
    metalness: 0.08,
  });

  const veinMat = new THREE.MeshStandardMaterial({
    color: 0x2b90ff,
    emissive: new THREE.Color(0x1166e0),
    emissiveIntensity: 0.88,
    roughness: 0.3,
    metalness: 0.08,
  });

  const addVessel = (pts: [number, number, number][], radius: number, mat: THREE.Material, segs = 20) => {
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, segs, radius, 6, false), mat);
    group.add(mesh);
  };

  // Seeded organic capillary twig generator along any parent curve
  let seed = 42;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const addCapillaries = (
    pts: [number, number, number][],
    count: number,
    spread: number,
    baseRad: number,
    mat: THREE.Material,
    outDir = 0
  ) => {
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    for (let i = 0; i < count; i++) {
      const t = 0.08 + (i / count) * 0.84;
      const p0 = curve.getPoint(t);
      const sx = (outDir || (rand() > 0.5 ? 1 : -1)) * (spread * (0.4 + rand() * 0.7));
      const sy = -spread * (0.65 + rand() * 0.9);
      const sz = (rand() - 0.35) * spread * 0.65;
      addVessel(
        [
          [p0.x, p0.y, p0.z],
          [p0.x + sx * 0.48, p0.y + sy * 0.42, p0.z + sz * 0.6],
          [p0.x + sx, p0.y + sy, p0.z + sz],
        ],
        baseRad * (0.55 + rand() * 0.4),
        mat,
        8
      );
    }
  };

  // Central Descending Aorta & Vena Cava
  addVessel(
    [
      [0.02, 1.38, 0.02],
      [0.05, 1.15, -0.04],
      [0.04, 0.62, -0.05],
      [0.03, 0.14, -0.04],
      [0.02, -0.16, -0.03],
    ],
    0.024,
    arteryMat
  );
  addVessel(
    [
      [-0.06, 1.72, 0.04],
      [-0.07, 1.36, 0.03],
      [-0.06, 0.85, -0.03],
      [-0.05, 0.25, -0.04],
      [-0.05, -0.17, -0.03],
    ],
    0.023,
    veinMat
  );

  for (const dir of [-1, 1]) {
    // Carotid Artery + Dense Cranial & Facial Web
    const carotidPts: [number, number, number][] = [
      [dir * 0.035, 1.4, 0.02],
      [dir * 0.07, 1.66, 0.05],
      [dir * 0.088, 1.94, 0.07],
      [dir * 0.125, 2.18, 0.09],
      [dir * 0.16, 2.42, 0.04],
    ];
    addVessel(carotidPts, 0.0125, arteryMat);
    addCapillaries(carotidPts, 5, 0.075, 0.0042, arteryMat, dir);

    // Facial & cranial red loops
    addVessel(
      [
        [dir * 0.085, 1.9, 0.08],
        [dir * 0.16, 2.08, 0.14],
        [dir * 0.2, 2.34, 0.07],
        [dir * 0.12, 2.58, 0.08],
      ],
      0.0062,
      arteryMat,
      16
    );
    addVessel(
      [
        [dir * 0.06, 1.88, 0.11],
        [dir * 0.11, 2.05, 0.22],
        [dir * 0.04, 2.24, 0.24],
      ],
      0.0045,
      arteryMat,
      12
    );

    // Internal Jugular Vein + Dense Facial/Jaw Blue Plexus
    const jugularPts: [number, number, number][] = [
      [dir * 0.062, 1.45, 0.045],
      [dir * 0.11, 1.72, 0.04],
      [dir * 0.125, 1.98, 0.05],
      [dir * 0.165, 2.24, 0.04],
      [dir * 0.145, 2.5, -0.01],
    ];
    addVessel(jugularPts, 0.0128, veinMat);
    addCapillaries(jugularPts, 6, 0.085, 0.0042, veinMat, dir);

    addVessel(
      [
        [dir * 0.12, 1.96, 0.07],
        [dir * 0.2, 2.16, 0.1],
        [dir * 0.18, 2.45, -0.04],
      ],
      0.006,
      veinMat,
      16
    );
    addVessel(
      [
        [dir * 0.07, 1.92, 0.11],
        [dir * 0.13, 2.06, 0.21],
        [dir * 0.08, 2.22, 0.25],
        [dir * 0.01, 2.34, 0.22],
      ],
      0.0046,
      veinMat,
      14
    );

    // Subclavian → Axillary → Brachial → Radial Artery + Forearm Capillaries
    const armArtPts: [number, number, number][] = [
      [dir * 0.04, 1.48, 0.03],
      [dir * 0.28, 1.56, 0.06],
      [dir * 0.54, 1.5, 0.04],
      [dir * 0.67, 1.18, 0.03],
      [dir * 0.77, 0.78, 0.05],
      [dir * 0.85, 0.36, 0.08],
      [dir * 0.92, -0.06, 0.11],
    ];
    addVessel(armArtPts, 0.013, arteryMat, 26);
    addCapillaries(armArtPts, 9, 0.095, 0.0042, arteryMat, dir);

    // Ulnar forearm artery
    const ulnarArtPts: [number, number, number][] = [
      [dir * 0.65, 1.1, 0.02],
      [dir * 0.71, 0.72, 0.02],
      [dir * 0.79, 0.3, 0.05],
      [dir * 0.86, -0.07, 0.08],
    ];
    addVessel(ulnarArtPts, 0.0072, arteryMat, 18);

    // Outer shoulder/deltoid arterial web
    const deltArtPts: [number, number, number][] = [
      [dir * 0.5, 1.51, 0.05],
      [dir * 0.69, 1.32, 0.07],
      [dir * 0.78, 0.94, 0.08],
      [dir * 0.88, 0.45, 0.1],
    ];
    addVessel(deltArtPts, 0.006, arteryMat, 18);

    // Subclavian → Cephalic & Basilic Veins + Dense Arm Capillaries
    const armVeinPts: [number, number, number][] = [
      [dir * 0.07, 1.51, 0.045],
      [dir * 0.31, 1.59, 0.045],
      [dir * 0.58, 1.53, 0.02],
      [dir * 0.72, 1.22, 0.06],
      [dir * 0.82, 0.82, 0.07],
      [dir * 0.9, 0.38, 0.09],
      [dir * 0.95, -0.06, 0.11],
    ];
    addVessel(armVeinPts, 0.013, veinMat, 26);
    addCapillaries(armVeinPts, 9, 0.09, 0.0042, veinMat, -dir);

    // Inner brachial vein
    addVessel(
      [
        [dir * 0.54, 1.48, 0.01],
        [dir * 0.63, 1.12, -0.01],
        [dir * 0.73, 0.74, 0.01],
        [dir * 0.82, 0.34, 0.04],
      ],
      0.0074,
      veinMat,
      18
    );

    // Pectoral & Thoracic branching web framing lungs
    const pecArtPts: [number, number, number][] = [
      [dir * 0.18, 1.56, 0.13],
      [dir * 0.41, 1.37, 0.2],
      [dir * 0.57, 1.16, 0.15],
      [dir * 0.64, 0.88, 0.09],
    ];
    addVessel(pecArtPts, 0.006, arteryMat, 16);
    addCapillaries(pecArtPts, 4, 0.08, 0.0038, arteryMat, dir);

    const pecVeinPts: [number, number, number][] = [
      [dir * 0.15, 1.53, 0.15],
      [dir * 0.37, 1.43, 0.21],
      [dir * 0.54, 1.24, 0.13],
      [dir * 0.61, 0.96, 0.07],
    ];
    addVessel(pecVeinPts, 0.0058, veinMat, 16);
    addCapillaries(pecVeinPts, 4, 0.08, 0.0038, veinMat, dir);

    // Lateral flank intercostal sweeps
    const flankArt: [number, number, number][] = [
      [dir * 0.33, 1.24, 0.14],
      [dir * 0.48, 0.94, 0.15],
      [dir * 0.44, 0.56, 0.13],
      [dir * 0.37, 0.18, 0.1],
      [dir * 0.33, -0.18, 0.06],
    ];
    addVessel(flankArt, 0.0054, arteryMat, 18);
    addCapillaries(flankArt, 5, 0.075, 0.0034, arteryMat, -dir);

    const flankVein: [number, number, number][] = [
      [dir * 0.36, 1.18, 0.11],
      [dir * 0.51, 0.88, 0.11],
      [dir * 0.46, 0.48, 0.1],
      [dir * 0.39, 0.12, 0.08],
      [dir * 0.35, -0.22, 0.05],
    ];
    addVessel(flankVein, 0.0054, veinMat, 18);
    addCapillaries(flankVein, 5, 0.075, 0.0034, veinMat, dir);

    // Iliac → Femoral → Tibial Artery + Thigh Capillaries
    const legArtPts: [number, number, number][] = [
      [dir * 0.02, -0.1, -0.02],
      [dir * 0.19, -0.26, 0.02],
      [dir * 0.25, -0.62, 0.05],
      [dir * 0.24, -1.08, 0.03],
      [dir * 0.22, -1.56, 0.02],
    ];
    addVessel(legArtPts, 0.0135, arteryMat, 22);
    addCapillaries(legArtPts, 6, 0.085, 0.0042, arteryMat, dir);

    addVessel(
      [
        [dir * 0.2, -0.34, 0.05],
        [dir * 0.32, -0.68, 0.02],
        [dir * 0.29, -1.16, 0.0],
        [dir * 0.26, -1.54, 0.0],
      ],
      0.007,
      arteryMat,
      16
    );

    // Iliac → Saphenous & Femoral Vein + Thigh Capillaries
    const legVeinPts: [number, number, number][] = [
      [dir * 0.05, -0.12, -0.02],
      [dir * 0.23, -0.28, 0.04],
      [dir * 0.29, -0.66, 0.03],
      [dir * 0.28, -1.12, 0.01],
      [dir * 0.26, -1.56, 0.01],
    ];
    addVessel(legVeinPts, 0.0135, veinMat, 22);
    addCapillaries(legVeinPts, 6, 0.085, 0.0042, veinMat, -dir);

    addVessel(
      [
        [dir * 0.16, -0.32, 0.05],
        [dir * 0.19, -0.78, 0.04],
        [dir * 0.2, -1.24, 0.03],
      ],
      0.0068,
      veinMat,
      16
    );
  }

  return { group, arteryMat, veinMat };
}

/**
 * Builds the drifting translucent cyan DNA double helix visible on the right flank.
 */
export function buildAmbientDnaHelix(): THREE.Group {
  const group = new THREE.Group();
  const strandPtsA: THREE.Vector3[] = [];
  const strandPtsB: THREE.Vector3[] = [];
  const height = 4.0;
  const steps = 48;
  const radius = 0.28;
  const turns = 2.8;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = t * Math.PI * 2 * turns;
    const y = (t - 0.5) * height;
    strandPtsA.push(new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius));
    strandPtsB.push(new THREE.Vector3(Math.cos(angle + Math.PI) * radius, y, Math.sin(angle + Math.PI) * radius));
  }

  const strandMat = new THREE.MeshStandardMaterial({
    color: 0xa2e8ff,
    emissive: new THREE.Color(0x38bdf8),
    emissiveIntensity: 0.78,
    roughness: 0.26,
    transparent: true,
    opacity: 0.76,
  });

  group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(strandPtsA), 68, 0.025, 8, false), strandMat));
  group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(strandPtsB), 68, 0.025, 8, false), strandMat));

  const rungMat = new THREE.MeshStandardMaterial({
    color: 0xd0f2ff,
    emissive: new THREE.Color(0x38bdf8),
    emissiveIntensity: 0.55,
    roughness: 0.35,
    transparent: true,
    opacity: 0.56,
  });

  const rungGeo = new THREE.CylinderGeometry(0.01, 0.01, radius * 2, 6);
  rungGeo.rotateZ(Math.PI / 2);
  for (let i = 2; i < steps - 1; i += 2) {
    const t = i / steps;
    const angle = t * Math.PI * 2 * turns;
    const y = (t - 0.5) * height;
    const rung = new THREE.Mesh(rungGeo, rungMat);
    rung.position.set(0, y, 0);
    rung.rotation.y = -angle;
    group.add(rung);
  }

  group.position.set(2.58, 1.48, -2.05);
  group.rotation.set(0.18, 0.25, -0.32);
  return group;
}
