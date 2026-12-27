import { ChevronDown, ChevronUp, Eye, EyeOff, RotateCcw, Tag } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import {
  buildAmbientDnaHelix,
  buildAnatomicalLiverGeometry,
  buildAnatomicalLungGeometry,
  buildAnatomicalStomachGeometry,
  buildCoiledSmallIntestine,
  buildFloatingHoloPanels,
  buildSculptedHeadGeometry,
  buildSculptedTorsoGeometry,
  buildSegmentedColon,
  buildVascularNetwork,
  buildWrinkledBrainHemisphere,
  createHoloShellMaterial,
  makeBokehOrbTexture,
  makeDetailedBrainTexture,
  makeMedicalLabBackdropTexture,
} from '../lib/body3dVisuals';
import type { Medicine } from '../types';

type SystemKey = 'nervous' | 'respiratory' | 'cardio' | 'digestive' | 'renal' | 'skeletal' | 'shell';

interface OrganInfo {
  id: string;
  systemKey: SystemKey;
  name: string;
  system: string;
  color: string;
  anchor: [number, number, number];
  role: string;
  medicineRelevance: string;
}

const ORGANS: OrganInfo[] = [
  {
    id: 'brain',
    systemKey: 'nervous',
    name: 'Brain',
    system: 'Nervous System',
    color: '#d98ca3',
    anchor: [0, 2.38, 0.08],
    role: 'Controls thought, pain signals, body temperature, breathing rhythm, and nerve activity.',
    medicineRelevance: 'Pain relievers (e.g., paracetamol), allergy medicines that cause sleepiness, and nerve medicines cross the blood-brain barrier differently.',
  },
  {
    id: 'lungs',
    systemKey: 'respiratory',
    name: 'Lungs & Trachea',
    system: 'Respiratory System',
    color: '#cf6d7e',
    anchor: [-0.34, 1.24, 0.14],
    role: 'Brings oxygen into the blood and removes carbon dioxide through tiny air sacs (alveoli) and airways.',
    medicineRelevance: 'Inhalers (like salbutamol) act directly in the airways for quick relief with smaller doses than tablets.',
  },
  {
    id: 'heart',
    systemKey: 'cardio',
    name: 'Heart & Great Vessels',
    system: 'Cardiovascular System',
    color: '#b82a3b',
    anchor: [0.1, 1.14, 0.2],
    role: 'Pumps oxygen-rich blood and absorbed medicines to every organ through arteries and veins.',
    medicineRelevance: 'Drives how quickly medicines reach the body. Certain antibiotics and heart drugs can affect heartbeat rhythm and need doctor guidance.',
  },
  {
    id: 'liver',
    systemKey: 'digestive',
    name: 'Liver & Gallbladder',
    system: 'Digestive System',
    color: '#7f3524',
    anchor: [-0.22, 0.72, 0.18],
    role: 'Main chemical processing center that breaks down medicines, makes bile, and balances blood sugar.',
    medicineRelevance: 'Liver enzymes break down most oral tablets (first-pass effect). Too much paracetamol or alcohol can damage liver cells.',
  },
  {
    id: 'stomach',
    systemKey: 'digestive',
    name: 'Stomach',
    system: 'Digestive System',
    color: '#c95c3c',
    anchor: [0.22, 0.65, 0.16],
    role: 'Mixes swallowed food and tablets with acid before moving them into the small intestine.',
    medicineRelevance: 'Acid-protecting coatings help drugs like omeprazole survive stomach acid. Painkillers like aceclofenac/ibuprofen can irritate the stomach lining.',
  },
  {
    id: 'intestines',
    systemKey: 'digestive',
    name: 'Intestines',
    system: 'Digestive System',
    color: '#d48263',
    anchor: [0, 0.22, 0.18],
    role: 'Long folded tubes where most oral medicines and nutrients are absorbed into the bloodstream.',
    medicineRelevance: 'Taking a tablet with food or on an empty stomach changes how fast and completely the intestine absorbs it.',
  },
  {
    id: 'kidneys',
    systemKey: 'renal',
    name: 'Kidneys & Ureters',
    system: 'Renal / Excretory System',
    color: '#8f4448',
    anchor: [-0.26, 0.5, -0.14],
    role: 'Filters waste, balances water and salts, and clears water-soluble medicines out in urine.',
    medicineRelevance: 'If kidney function is reduced, medicines such as metformin or cetirizine can build up — doctors adjust doses accordingly.',
  },
  {
    id: 'skeleton',
    systemKey: 'skeletal',
    name: 'Ribcage, Spine & Pelvis',
    system: 'Skeletal System',
    color: '#d7cfc1',
    anchor: [0, 1.55, -0.16],
    role: 'Protects the brain, heart, lungs, and spinal cord while supporting posture and storing calcium.',
    medicineRelevance: 'Long-term steroid use or prolonged high-dose acid blockers can sometimes affect bone strength.',
  },
];

// Procedural Canvas textures (zero external fetch / zero CORS risk)

function makeTissueCanvasTexture(baseHex: string, veinHex: string, moteCount = 120): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < moteCount; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
    ctx.beginPath();
    ctx.arc(Math.random() * size, Math.random() * size, 3 + Math.random() * 14, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = veinHex;
  ctx.lineWidth = 1.5;
  for (let v = 0; v < 22; v++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + (Math.random() - 0.5) * 40, y + (Math.random() - 0.5) * 40, x + (Math.random() - 0.5) * 60, y + (Math.random() - 0.5) * 60);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeBoneTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ddd4c5';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(130,115,96,0.08)';
    ctx.fillRect(Math.random() * size, Math.random() * size, 4, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function Body3DPage() {
  const { route, t } = useApp();
  const mountRef = useRef<HTMLDivElement>(null);
  const labelElsRef = useRef<Record<string, HTMLButtonElement | null>>({});

  const [mode, setMode] = useState<'3d' | '2d'>('3d');
  const [webglError, setWebglError] = useState<string | null>(null);
  const [selectedOrganId, setSelectedOrganId] = useState<string>('liver');
  const [dockOpen, setDockOpen] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [cameraView, setCameraView] = useState<'front' | 'back' | 'reset'>('front');
  const [systemsVisible, setSystemsVisible] = useState<Record<SystemKey, boolean>>({
    nervous: true,
    respiratory: true,
    cardio: true,
    digestive: true,
    renal: true,
    skeletal: true,
    shell: true,
  });

  const [admeStep, setAdmeStep] = useState<number>(0);
  const [playingAdme, setPlayingAdme] = useState(false);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [selectedMed, setSelectedMed] = useState<Medicine | null>(null);

  const selectedOrganRef = useRef<string>(selectedOrganId);
  selectedOrganRef.current = selectedOrganId;
  const systemsRef = useRef(systemsVisible);
  systemsRef.current = systemsVisible;
  const showLabelsRef = useRef(showLabels);
  showLabelsRef.current = showLabels;

  const setCameraTargetRef = useRef<((view: 'front' | 'back' | 'reset') => void) | null>(null);
  const syncSceneStateRef = useRef<(() => void) | null>(null);

  const admeStages = [
    { id: 'administration', title: `1. ${t.admeStepAdmin}`, detail: 'Medicine enters by mouth, inhaler, injection, drops, or skin cream.' },
    { id: 'absorption', title: `2. ${t.admeStepAbsorb}`, detail: 'The active ingredient passes into your bloodstream (IV injections enter right away).' },
    { id: 'distribution', title: `3. ${t.admeStepDistrib}`, detail: 'The heart pumps blood carrying the medicine to target tissues and organs.' },
    { id: 'metabolism', title: `4. ${t.admeStepMetab}`, detail: 'Liver enzymes break down most medicines into active or inactive forms.' },
    { id: 'excretion', title: `5. ${t.admeStepExcrete}`, detail: 'Kidneys (through urine) and the gut/bile clear the medicine from your body.' },
  ];

  const systemMeta: Array<{ key: SystemKey; label: string }> = [
    { key: 'nervous', label: t.bodySysNervous },
    { key: 'respiratory', label: t.bodySysRespiratory },
    { key: 'cardio', label: t.bodySysCardio },
    { key: 'digestive', label: t.bodySysDigestive },
    { key: 'renal', label: t.bodySysRenal },
    { key: 'skeletal', label: t.bodySysSkeletal },
    { key: 'shell', label: t.bodySysShell },
  ];

  useEffect(() => {
    void apiFetch<{ medicines: Medicine[] }>('/api/medicines')
      .then((d) => {
        const list = d.medicines || [];
        setMedicines(list);
        if (route.medicineName) {
          const found = list.find((m) => m.name.toLowerCase().includes(route.medicineName!.toLowerCase()));
          if (found) setSelectedMed(found);
        }
      })
      .catch(() => {});
  }, [route.medicineName]);

  useEffect(() => {
    if (!playingAdme) return;
    const timer = setInterval(() => {
      setAdmeStep((s) => (s + 1) % 5);
    }, 1800);
    return () => clearInterval(timer);
  }, [playingAdme]);

  useEffect(() => {
    syncSceneStateRef.current?.();
  }, [selectedOrganId, systemsVisible, showLabels]);

  useEffect(() => {
    if (mode !== '3d' || !mountRef.current) return;
    const container = mountRef.current;

    let renderer: THREE.WebGLRenderer;
    try {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2');
      if (!gl) {
        setWebglError(t.bodyFallbackNote);
        setMode('2d');
        return;
      }
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);

      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.setClearColor(0x0c1a2c, 1);

      const width = container.clientWidth || 800;
      const height = container.clientHeight || 560;
      renderer.setSize(width, height);
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.fog = new THREE.FogExp2(0x0c1a2c, 0.042);

      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();

      const camera = new THREE.PerspectiveCamera(37, width / height, 0.1, 100);
      camera.position.set(0, 1.08, 4.95);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.set(0, 0.96, 0);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.06;
      controls.minDistance = 2.0;
      controls.maxDistance = 8.8;
      controls.maxPolarAngle = Math.PI * 0.72;
      controls.minPolarAngle = Math.PI * 0.16;

      // Futuristic medical lab lighting rig
      scene.add(new THREE.HemisphereLight(0xaadfff, 0x162436, 1.15));
      const key = new THREE.DirectionalLight(0xfff1dc, 1.9);
      key.position.set(3.2, 4.8, 4.8);
      scene.add(key);
      const fill = new THREE.DirectionalLight(0x88ccf7, 0.95);
      fill.position.set(-4.0, 2.2, 3.2);
      scene.add(fill);
      const rimLeft = new THREE.DirectionalLight(0x38bdf8, 1.4);
      rimLeft.position.set(-3.8, 3.0, -3.5);
      scene.add(rimLeft);
      const rimRight = new THREE.DirectionalLight(0x7dd3fc, 1.15);
      rimRight.position.set(3.8, 2.8, -3.5);
      scene.add(rimRight);
      const coreGlow = new THREE.PointLight(0xffb878, 1.35, 3.0);
      coreGlow.position.set(0, 0.42, 0.62);
      scene.add(coreGlow);
      // Warm amber rim light behind the segmented colon for reference-matched halo
      const colonHaloLight = new THREE.PointLight(0xffb64d, 1.25, 1.2);
      colonHaloLight.position.set(0, 0.22, -0.08);
      scene.add(colonHaloLight);

      // Curved futuristic medical lab backdrop cylinder (always visible smoothly)
      const labTex = makeMedicalLabBackdropTexture();
      labTex.wrapS = THREE.RepeatWrapping;
      labTex.repeat.x = -1;
      labTex.offset.x = 1;
      const backdropMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(11.5, 11.5, 10.5, 48, 1, true),
        new THREE.MeshBasicMaterial({ map: labTex, side: THREE.BackSide, fog: false, depthWrite: false })
      );
      backdropMesh.position.y = 1.1;
      scene.add(backdropMesh);

      // Floating 3D holographic telemetry panels (parallax depth left & right)
      const holoPanels = buildFloatingHoloPanels();
      scene.add(holoPanels);

      // Floating holographic DNA double helix on the right flank
      const dnaHelix = buildAmbientDnaHelix();
      scene.add(dnaHelix);

      // Ambient drifting cellular bokeh orbs (never blocking central torso)
      const redOrbTex = makeBokehOrbTexture('rgba(255,175,155,0.9)', 'rgba(225,105,95,0.68)');
      const cyanOrbTex = makeBokehOrbTexture('rgba(165,235,255,0.85)', 'rgba(80,190,245,0.62)');
      const redOrbCoords = new Float32Array([
        -1.55, 2.05, -0.8,
        -1.38, 1.15, 0.35,
        -2.25, 0.72, -1.6,
        -1.95, 2.48, -1.9,
        1.15, 2.38, -0.5,
        1.65, 1.62, 0.2,
        1.98, 0.65, -0.9,
        1.28, 0.28, -1.4,
        2.62, 1.05, -1.2,
        -2.6, 1.55, -1.4,
        0.85, 2.65, -1.8,
        -0.95, 2.75, -1.6,
      ]);
      const redOrbGeo = new THREE.BufferGeometry();
      redOrbGeo.setAttribute('position', new THREE.BufferAttribute(redOrbCoords, 3));
      const redOrbs = new THREE.Points(
        redOrbGeo,
        new THREE.PointsMaterial({ map: redOrbTex, size: 0.26, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending })
      );
      scene.add(redOrbs);

      const cyanOrbCoords = new Float32Array([
        -1.92, 0.36, -0.45,
        1.55, 0.42, -0.3,
        2.25, 1.98, -1.2,
        -2.35, 1.88, -1.5,
        1.85, 0.12, -0.8,
        -1.15, 0.08, -1.1,
      ]);
      const cyanOrbGeo = new THREE.BufferGeometry();
      cyanOrbGeo.setAttribute('position', new THREE.BufferAttribute(cyanOrbCoords, 3));
      const cyanOrbs = new THREE.Points(
        cyanOrbGeo,
        new THREE.PointsMaterial({ map: cyanOrbTex, size: 0.22, transparent: true, opacity: 0.78, depthWrite: false, blending: THREE.AdditiveBlending })
      );
      scene.add(cyanOrbs);

      // Subtle holographic ring plinth beneath the feet
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(1.42, 1.54, 0.04, 56),
        new THREE.MeshStandardMaterial({ color: 0x0f253c, roughness: 0.55, metalness: 0.4, transparent: true, opacity: 0.75 })
      );
      base.position.y = -1.62;
      scene.add(base);
      const baseRing = new THREE.Mesh(
        new THREE.RingGeometry(1.18, 1.24, 64),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.48, side: THREE.DoubleSide })
      );
      baseRing.rotation.x = -Math.PI / 2;
      baseRing.position.y = -1.595;
      scene.add(baseRing);

      // Procedural textures (tracked for disposal)
      const brainTex = makeDetailedBrainTexture();
      const lungTex = makeTissueCanvasTexture('#e8afa9', 'rgba(195,95,88,0.28)', 180);
      const heartTex = makeTissueCanvasTexture('#c93424', 'rgba(38,110,205,0.42)', 110);
      const liverTex = makeTissueCanvasTexture('#5c251c', 'rgba(32,10,8,0.34)', 120);
      const stomachTex = makeTissueCanvasTexture('#d4a290', 'rgba(145,78,56,0.26)', 110);
      const colonTex = makeTissueCanvasTexture('#d89c59', 'rgba(130,78,24,0.32)', 140);
      const gutTex = makeTissueCanvasTexture('#e6a285', 'rgba(155,78,50,0.24)', 150);
      const kidneyTex = makeTissueCanvasTexture('#8f4048', 'rgba(55,15,20,0.28)', 80);
      const boneTex = makeBoneTexture();
      const textures = [
        labTex,
        redOrbTex,
        cyanOrbTex,
        brainTex.map,
        brainTex.bump,
        lungTex,
        heartTex,
        liverTex,
        stomachTex,
        colonTex,
        gutTex,
        kidneyTex,
        boneTex,
      ];

      // System Groups
      const systemGroups: Record<SystemKey, THREE.Group> = {
        nervous: new THREE.Group(),
        respiratory: new THREE.Group(),
        cardio: new THREE.Group(),
        digestive: new THREE.Group(),
        renal: new THREE.Group(),
        skeletal: new THREE.Group(),
        shell: new THREE.Group(),
      };
      (Object.values(systemGroups) as THREE.Group[]).forEach((g) => scene.add(g));

      const organMeshes = new Map<string, THREE.Mesh[]>();
      const clickable: THREE.Mesh[] = [];

      const registerOrganMesh = (organId: string, mesh: THREE.Mesh, sysKey: SystemKey) => {
        mesh.userData = { organId };
        systemGroups[sysKey].add(mesh);
        clickable.push(mesh);
        const arr = organMeshes.get(organId) || [];
        arr.push(mesh);
        organMeshes.set(organId, arr);
      };

      const makeOrganMat = (
        color: number,
        map: THREE.Texture,
        bump?: THREE.Texture,
        rough = 0.44,
        opts?: { emissiveIntensity?: number; opacity?: number; transparent?: boolean; depthWrite?: boolean }
      ) =>
        new THREE.MeshPhysicalMaterial({
          color,
          map,
          bumpMap: bump || map,
          bumpScale: bump ? 0.042 : 0.015,
          roughness: rough,
          metalness: 0.03,
          clearcoat: 0.32,
          clearcoatRoughness: 0.35,
          emissive: new THREE.Color(color),
          emissiveIntensity: opts?.emissiveIntensity ?? 0.08,
          transparent: opts?.transparent ?? false,
          opacity: opts?.opacity ?? 1,
          depthWrite: opts?.depthWrite ?? true,
        });

      // ---- 1. OUTER HOLOGRAPHIC BLUE-GLASS HUMAN SHELL (Sculpted anatomy + crisp Fresnel glass rim) ----
      const shellMat = createHoloShellMaterial({ power: 2.1, opacity: 1.0 });
      const torso = new THREE.Mesh(buildSculptedTorsoGeometry(), shellMat);
      torso.renderOrder = 10;
      systemGroups.shell.add(torso);

      const head = new THREE.Mesh(buildSculptedHeadGeometry(), shellMat);
      head.renderOrder = 10;
      systemGroups.shell.add(head);

      // Sculpted ears for recognizable head silhouette
      for (const dir of [-1, 1]) {
        const ear = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), shellMat);
        ear.position.set(dir * 0.255, 2.34, -0.02);
        ear.scale.set(0.45, 1.35, 0.72);
        ear.renderOrder = 10;
        systemGroups.shell.add(ear);
      }

      for (const dir of [-1, 1]) {
        const deltoid = new THREE.Mesh(new THREE.SphereGeometry(0.175, 20, 16), shellMat);
        deltoid.position.set(dir * 0.62, 1.46, 0.01);
        deltoid.scale.set(0.95, 1.12, 0.88);
        deltoid.renderOrder = 10;
        systemGroups.shell.add(deltoid);

        const armCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(dir * 0.64, 1.42, 0.01),
          new THREE.Vector3(dir * 0.78, 0.92, 0.04),
          new THREE.Vector3(dir * 0.89, 0.34, 0.09),
          new THREE.Vector3(dir * 0.95, -0.1, 0.12),
        ]);
        const armMesh = new THREE.Mesh(new THREE.TubeGeometry(armCurve, 24, 0.112, 16, false), shellMat);
        armMesh.renderOrder = 10;
        systemGroups.shell.add(armMesh);

        const legCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(dir * 0.26, -0.22, 0.01),
          new THREE.Vector3(dir * 0.28, -0.88, 0.03),
          new THREE.Vector3(dir * 0.25, -1.58, 0.01),
        ]);
        const legMesh = new THREE.Mesh(new THREE.TubeGeometry(legCurve, 24, 0.165, 16, false), shellMat);
        legMesh.renderOrder = 10;
        systemGroups.shell.add(legMesh);
      }

      // ---- 2. SKELETAL SYSTEM (Subtle translucent pearly-blue structure) ----
      const boneMat = makeOrganMat(0xb8d4e8, boneTex, undefined, 0.65, {
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        emissiveIntensity: 0.04,
      });
      for (let i = 0; i < 18; i++) {
        const y = -0.15 + i * 0.115;
        const r = i < 5 ? 0.062 : i < 14 ? 0.052 : 0.04;
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.05, 0.064, 12), boneMat);
        disc.position.set(0, y, -0.21 + Math.sin((i / 18) * Math.PI) * -0.025);
        registerOrganMesh('skeleton', disc, 'skeletal');
      }
      for (let r = 0; r < 8; r++) {
        const y = 0.86 + r * 0.095;
        const spread = 0.42 + Math.sin((r / 7) * Math.PI) * 0.11;
        for (const dir of [-1, 1]) {
          const ribCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(dir * 0.04, y + 0.03, -0.21),
            new THREE.Vector3(dir * (spread * 0.82), y + 0.01, -0.12),
            new THREE.Vector3(dir * spread, y - 0.04, 0.08),
            new THREE.Vector3(dir * (r < 2 ? 0.24 : 0.08), y - 0.07, 0.26),
          ]);
          const rib = new THREE.Mesh(new THREE.TubeGeometry(ribCurve, 18, 0.012, 8, false), boneMat);
          registerOrganMesh('skeleton', rib, 'skeletal');
        }
      }
      const sternum = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.54, 0.024), boneMat);
      sternum.position.set(0, 1.24, 0.265);
      sternum.rotation.x = -0.08;
      registerOrganMesh('skeleton', sternum, 'skeletal');
      for (const dir of [-1, 1]) {
        const clavCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(dir * 0.04, 1.56, 0.22),
          new THREE.Vector3(dir * 0.26, 1.6, 0.15),
          new THREE.Vector3(dir * 0.54, 1.55, 0.03),
        ]);
        registerOrganMesh('skeleton', new THREE.Mesh(new THREE.TubeGeometry(clavCurve, 12, 0.015, 8, false), boneMat), 'skeletal');
      }
      for (const dir of [-1, 1]) {
        const ilium = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.05, 10, 22, Math.PI * 1.1), boneMat);
        ilium.position.set(dir * 0.21, -0.14, 0);
        ilium.rotation.set(Math.PI * 0.42, dir * 0.35, dir * 0.4);
        registerOrganMesh('skeleton', ilium, 'skeletal');
      }

      // ---- 3. NERVOUS SYSTEM (Wrinkled 3D Peach-Coral Brain + Cerebellum + Stem) ----
      const brainMat = makeOrganMat(0xf2b99e, brainTex.map, brainTex.bump, 0.42, { emissiveIntensity: 0.14 });
      for (const dir of [-1, 1] as const) {
        const hemi = new THREE.Mesh(buildWrinkledBrainHemisphere(dir), brainMat);
        hemi.position.set(dir * 0.088, 2.44, 0.015);
        hemi.userData.baseEmissive = 0.14;
        registerOrganMesh('brain', hemi, 'nervous');

        const cerebellum = new THREE.Mesh(new THREE.SphereGeometry(0.074, 22, 18), brainMat);
        cerebellum.position.set(dir * 0.06, 2.24, -0.095);
        cerebellum.scale.set(1.12, 0.72, 0.86);
        cerebellum.userData.baseEmissive = 0.12;
        registerOrganMesh('brain', cerebellum, 'nervous');
      }
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.022, 0.25, 12), brainMat);
      stem.position.set(0, 2.15, -0.045);
      stem.rotation.x = 0.22;
      stem.userData.baseEmissive = 0.1;
      registerOrganMesh('brain', stem, 'nervous');

      // ---- 4. RESPIRATORY (Ringed Trachea + Bronchial Tree + Sculpted Translucent Teardrop Lungs) ----
      const tracheaMat = new THREE.MeshStandardMaterial({ color: 0xeddcd2, roughness: 0.52 });
      const trachea = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.036, 0.58, 16), tracheaMat);
      trachea.position.set(0, 1.66, 0.025);
      registerOrganMesh('lungs', trachea, 'respiratory');
      for (let tIdx = 0; tIdx < 10; tIdx++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.006, 8, 16), tracheaMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(0, 1.4 + tIdx * 0.052, 0.025);
        registerOrganMesh('lungs', ring, 'respiratory');
      }
      // Subtle visible bronchial branches inside translucent lungs
      for (const dir of [-1, 1] as const) {
        const bronchus = new THREE.Mesh(
          new THREE.TubeGeometry(
            new THREE.CatmullRomCurve3([
              new THREE.Vector3(0, 1.38, 0.02),
              new THREE.Vector3(dir * 0.14, 1.28, 0.01),
              new THREE.Vector3(dir * 0.27, 1.15, 0.01),
            ]),
            14,
            0.018,
            8,
            false
          ),
          tracheaMat
        );
        registerOrganMesh('lungs', bronchus, 'respiratory');
      }
      const lungMat = makeOrganMat(0xf2bdb8, lungTex, undefined, 0.52, {
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        emissiveIntensity: 0.12,
      });
      for (const dir of [-1, 1] as const) {
        const lung = new THREE.Mesh(buildAnatomicalLungGeometry(dir), lungMat);
        lung.position.set(dir * 0.28, 1.16, 0.01);
        lung.rotation.z = dir * -0.05;
        lung.renderOrder = 4;
        lung.userData.baseEmissive = 0.12;
        registerOrganMesh('lungs', lung, 'respiratory');
      }

      // ---- 5. CARDIOVASCULAR (Heroic Heart + Aortic Arch & Neck Trunks + Coronary Vessels + Dense Vascular Network) ----
      const { group: vascularGroup } = buildVascularNetwork();
      systemGroups.cardio.add(vascularGroup);

      const heartGroup = new THREE.Group();
      heartGroup.position.set(0.065, 1.12, 0.145);
      systemGroups.cardio.add(heartGroup);

      const heartMat = makeOrganMat(0xd43828, heartTex, undefined, 0.28, { emissiveIntensity: 0.24 });
      const ventricle = new THREE.Mesh(new THREE.SphereGeometry(0.165, 34, 28), heartMat);
      ventricle.scale.set(0.86, 1.24, 0.84);
      ventricle.rotation.set(0.14, 0, -0.4);
      ventricle.userData = { organId: 'heart', baseEmissive: 0.24 };
      heartGroup.add(ventricle);
      clickable.push(ventricle);
      organMeshes.set('heart', [ventricle]);

      const aortaMat = new THREE.MeshStandardMaterial({
        color: 0xff5232,
        emissive: new THREE.Color(0xe0341a),
        emissiveIntensity: 0.65,
        roughness: 0.3,
        metalness: 0.06,
      });
      const aorticArch = new THREE.Mesh(
        new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3([
            new THREE.Vector3(-0.02, 0.1, 0.02),
            new THREE.Vector3(-0.03, 0.29, 0.01),
            new THREE.Vector3(0.055, 0.31, -0.04),
            new THREE.Vector3(0.055, 0.13, -0.14),
            new THREE.Vector3(0.01, -0.36, -0.16),
          ]),
          32,
          0.036,
          12,
          false
        ),
        aortaMat
      );
      aorticArch.userData = { organId: 'heart' };
      heartGroup.add(aorticArch);
      clickable.push(aorticArch);

      // 3 classic aortic arch neck trunks (brachiocephalic, L carotid, L subclavian)
      for (const tx of [-0.035, 0.008, 0.048]) {
        const stub = new THREE.Mesh(
          new THREE.TubeGeometry(
            new THREE.CatmullRomCurve3([
              new THREE.Vector3(tx, 0.28, -0.01),
              new THREE.Vector3(tx * 1.6, 0.42, -0.01),
            ]),
            8,
            0.013,
            8,
            false
          ),
          aortaMat
        );
        stub.userData = { organId: 'heart' };
        heartGroup.add(stub);
      }

      // Fine anterior coronary artery trace across ventricle
      const coronary = new THREE.Mesh(
        new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3([
            new THREE.Vector3(-0.02, 0.11, 0.125),
            new THREE.Vector3(0.02, 0.01, 0.142),
            new THREE.Vector3(0.085, -0.1, 0.115),
          ]),
          14,
          0.0065,
          6,
          false
        ),
        aortaMat
      );
      heartGroup.add(coronary);

      const veinMat = new THREE.MeshStandardMaterial({
        color: 0x2b90ff,
        emissive: new THREE.Color(0x1166e0),
        emissiveIntensity: 0.62,
        roughness: 0.32,
        metalness: 0.06,
      });
      const venaCava = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.033, 0.46, 14), veinMat);
      venaCava.position.set(-0.095, 0.16, -0.01);
      venaCava.userData = { organId: 'heart' };
      heartGroup.add(venaCava);
      clickable.push(venaCava);

      const pulmonary = new THREE.Mesh(
        new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3([
            new THREE.Vector3(-0.01, 0.08, 0.09),
            new THREE.Vector3(-0.075, 0.19, 0.05),
            new THREE.Vector3(-0.19, 0.2, -0.03),
          ]),
          16,
          0.026,
          10,
          false
        ),
        veinMat
      );
      pulmonary.userData = { organId: 'heart' };
      heartGroup.add(pulmonary);
      clickable.push(pulmonary);

      // ---- 6. DIGESTIVE (Anatomical Wedge Liver + J-Stomach + Golden Glowing Colon + Coiled Small Intestine) ----
      const liverMat = makeOrganMat(0x5e251b, liverTex, undefined, 0.28, { emissiveIntensity: 0.06 });
      const liverWedge = new THREE.Mesh(buildAnatomicalLiverGeometry(), liverMat);
      liverWedge.position.set(-0.08, 0.72, 0.115);
      liverWedge.rotation.set(0.06, 0.08, 0.08);
      liverWedge.userData.baseEmissive = 0.06;
      registerOrganMesh('liver', liverWedge, 'digestive');

      const gallMat = new THREE.MeshStandardMaterial({ color: 0x3b844f, roughness: 0.36 });
      const gallbladder = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.055, 6, 12), gallMat);
      gallbladder.position.set(-0.13, 0.56, 0.175);
      gallbladder.rotation.z = -0.5;
      registerOrganMesh('liver', gallbladder, 'digestive');

      const stomachMat = makeOrganMat(0xd6a694, stomachTex, undefined, 0.4, { emissiveIntensity: 0.1 });
      const stomachMesh = new THREE.Mesh(buildAnatomicalStomachGeometry(), stomachMat);
      stomachMesh.position.set(0.11, 0.62, 0.115);
      stomachMesh.userData.baseEmissive = 0.1;
      registerOrganMesh('stomach', stomachMesh, 'digestive');

      // Golden-tan segmented large colon (haustra) with soft warm glow framing coiled peach small intestine
      const colonMat = makeOrganMat(0xe5aa5a, colonTex, undefined, 0.42, { emissiveIntensity: 0.26 });
      const colonCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.28, 0.03, 0.105),
        new THREE.Vector3(-0.295, 0.44, 0.125),
        new THREE.Vector3(-0.08, 0.48, 0.145),
        new THREE.Vector3(0.14, 0.46, 0.135),
        new THREE.Vector3(0.3, 0.43, 0.105),
        new THREE.Vector3(0.288, 0.02, 0.09),
        new THREE.Vector3(0.12, -0.09, 0.05),
        new THREE.Vector3(0.0, -0.19, -0.01),
      ]);
      const colonGroup = buildSegmentedColon(colonCurve, 34, 0.068, colonMat);
      colonGroup.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.userData = { organId: 'intestines', baseEmissive: 0.26 };
          clickable.push(child);
          const arr = organMeshes.get('intestines') || [];
          arr.push(child);
          organMeshes.set('intestines', arr);
        }
      });
      systemGroups.digestive.add(colonGroup);

      const smallIntMat = makeOrganMat(0xeba387, gutTex, undefined, 0.46, { emissiveIntensity: 0.15 });
      const smallInt = buildCoiledSmallIntestine(smallIntMat);
      smallInt.userData.baseEmissive = 0.15;
      registerOrganMesh('intestines', smallInt, 'digestive');

      // ---- 7. RENAL SYSTEM (Bean Kidneys + Adrenals + Ureters) ----
      const kidneyMat = makeOrganMat(0x94434b, kidneyTex, undefined, 0.38);
      const adrenalMat = new THREE.MeshStandardMaterial({ color: 0xe0aa44, roughness: 0.5 });
      const ureterMat = new THREE.MeshStandardMaterial({ color: 0xe6cdb9, roughness: 0.5 });
      for (const dir of [-1, 1]) {
        const ky = dir === -1 ? 0.48 : 0.54;
        const kMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.088, 10, 16), kidneyMat);
        kMesh.position.set(dir * 0.21, ky, -0.14);
        kMesh.rotation.z = dir * -0.18;
        registerOrganMesh('kidneys', kMesh, 'renal');

        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.05, 12), adrenalMat);
        cap.position.set(dir * 0.2, ky + 0.095, -0.14);
        registerOrganMesh('kidneys', cap, 'renal');

        const uCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(dir * 0.16, ky - 0.02, -0.12),
          new THREE.Vector3(dir * 0.14, 0.15, -0.09),
          new THREE.Vector3(dir * 0.06, -0.18, 0.02),
        ]);
        registerOrganMesh('kidneys', new THREE.Mesh(new THREE.TubeGeometry(uCurve, 18, 0.009, 8, false), ureterMat), 'renal');
      }
      const bladder = new THREE.Mesh(new THREE.SphereGeometry(0.085, 18, 16), ureterMat);
      bladder.position.set(0, -0.2, 0.05);
      bladder.scale.set(1.1, 0.8, 0.9);
      registerOrganMesh('kidneys', bladder, 'renal');

      // Reusable vectors for zero-GC label projection
      const projVec = new THREE.Vector3();
      const targetCamPos = new THREE.Vector3();
      const targetLook = new THREE.Vector3(0, 1.04, 0);
      let isTransitioning = false;
      let frameId = 0;
      let renderBusy = false;
      let renderDirty = false;
      let lastTime = performance.now();
      let beatPhase = 0;

      const projectLabels = () => {
        const w = container.clientWidth || 800;
        const h = container.clientHeight || 560;
        for (const o of ORGANS) {
          const el = labelElsRef.current[o.id];
          if (!el) continue;
          const visible = showLabelsRef.current && systemsRef.current[o.systemKey];
          if (!visible) {
            el.style.opacity = '0';
            el.style.pointerEvents = 'none';
            continue;
          }
          projVec.set(o.anchor[0], o.anchor[1], o.anchor[2]).project(camera);
          if (projVec.z > 1) {
            el.style.opacity = '0';
            continue;
          }
          const x = (projVec.x * 0.5 + 0.5) * w;
          const y = (-projVec.y * 0.5 + 0.5) * h;
          el.style.opacity = '1';
          el.style.pointerEvents = 'auto';
          el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
        }
      };

      const applyState = () => {
        (Object.keys(systemGroups) as SystemKey[]).forEach((k) => {
          systemGroups[k].visible = systemsRef.current[k];
        });
        organMeshes.forEach((meshes, organId) => {
          meshes.forEach((m) => {
            const mat = m.material as THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial;
            if ('emissiveIntensity' in mat) {
              const baseE = typeof m.userData.baseEmissive === 'number' ? m.userData.baseEmissive : 0.1;
              mat.emissiveIntensity = organId === selectedOrganRef.current ? Math.max(0.45, baseE + 0.25) : baseE;
            }
          });
        });
        projectLabels();
        requestRender();
      };

      function afterDraw(cb: () => void) {
        const ctx = renderer.getContext() as WebGL2RenderingContext;
        const sync = ctx.fenceSync?.(ctx.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (!sync) {
          frameId = window.setTimeout(cb, 80);
          return;
        }
        ctx.flush();
        const poll = () => {
          const st = ctx.getSyncParameter(sync, ctx.SYNC_STATUS);
          if (st === ctx.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            ctx.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      }

      const requestRender = () => {
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        renderBusy = true;
        frameId = requestAnimationFrame(() => {
          renderDirty = false;
          const now = performance.now();
          const dt = Math.min((now - lastTime) / 1000, 0.05);
          lastTime = now;

          // Subtle realistic heartbeat + gentle DNA & panel float on hardware GL
          if (!isSoftwareGl) {
            beatPhase += dt * 4.2;
            if (systemsRef.current.cardio) {
              const pulse = 1 + Math.pow(Math.max(0, Math.sin(beatPhase)), 8) * 0.048;
              heartGroup.scale.setScalar(pulse);
            }
            dnaHelix.rotation.y += dt * 0.22;
            holoPanels.position.y = Math.sin(beatPhase * 0.18) * 0.035;
            renderDirty = true;
          }

          if (isTransitioning) {
            const alpha = isSoftwareGl ? 1 : 0.14;
            camera.position.lerp(targetCamPos, alpha);
            controls.target.lerp(targetLook, alpha);
            if (camera.position.distanceTo(targetCamPos) < 0.025) {
              isTransitioning = false;
            } else {
              renderDirty = true;
            }
          }
          controls.update();
          renderer.render(scene, camera);
          projectLabels();

          const done = () => {
            renderBusy = false;
            if (renderDirty) requestRender();
          };
          if (isSoftwareGl) afterDraw(done);
          else done();
        });
      };

      syncSceneStateRef.current = applyState;
      setCameraTargetRef.current = (view: 'front' | 'back' | 'reset') => {
        if (view === 'back') targetCamPos.set(0, 1.08, -5.05);
        else if (view === 'reset') targetCamPos.set(0, 0.92, 6.05);
        else targetCamPos.set(0, 1.08, 4.95);
        targetLook.set(0, view === 'reset' ? 0.65 : 0.96, 0);
        isTransitioning = true;
        requestRender();
      };

      controls.addEventListener('start', () => {
        isTransitioning = false;
      });
      controls.addEventListener('change', requestRender);

      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      const onPointerDown = (ev: PointerEvent) => {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const visibleClickables = clickable.filter((c) => {
          let obj: THREE.Object3D | null = c;
          while (obj) {
            if (!obj.visible) return false;
            obj = obj.parent;
          }
          return true;
        });
        const hits = raycaster.intersectObjects(visibleClickables, false);
        if (hits.length > 0 && hits[0].object.userData?.organId) {
          setSelectedOrganId(hits[0].object.userData.organId);
        }
      };
      renderer.domElement.addEventListener('pointerdown', onPointerDown);

      const onResize = () => {
        if (!container) return;
        const w = container.clientWidth || 800;
        const h = container.clientHeight || 560;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      };
      window.addEventListener('resize', onResize);

      applyState();

      return () => {
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        window.removeEventListener('resize', onResize);
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        controls.dispose();
        textures.forEach((tx) => tx.dispose());
        scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
            obj.geometry?.dispose();
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            mats.forEach((m) => {
              if (!m) return;
              if ('map' in m && m.map && typeof (m.map as THREE.Texture).dispose === 'function') {
                (m.map as THREE.Texture).dispose();
              }
              m.dispose();
            });
          }
        });
        renderer.dispose();
      };
    } catch {
      setWebglError(t.bodyFallbackNote);
      setMode('2d');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const activeOrgan = ORGANS.find((o) => o.id === selectedOrganId) || ORGANS[0];

  const handleViewPreset = (view: 'front' | 'back' | 'reset') => {
    setCameraView(view);
    setCameraTargetRef.current?.(view);
  };

  const toggleSystem = (k: SystemKey) => {
    setSystemsVisible((prev) => ({ ...prev, [k]: !prev[k] }));
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">{t.bodyTitle}</h1>
          <p className="mt-1.5 text-sm text-slate-600">{t.bodySubtitle}</p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => {
              setWebglError(null);
              setMode('3d');
            }}
            className={`cursor-pointer rounded-md px-3.5 py-1.5 text-xs font-semibold ${
              mode === '3d' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            3D
          </button>
          <button
            type="button"
            onClick={() => setMode('2d')}
            className={`cursor-pointer rounded-md px-3.5 py-1.5 text-xs font-semibold ${
              mode === '2d' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            2D SVG
          </button>
        </div>
      </div>

      {webglError && (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">{webglError}</div>
      )}

      {/* System Visibility Switches */}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs font-semibold text-slate-600">{t.bodySystems}:</span>
        {systemMeta.map((sys) => {
          const on = systemsVisible[sys.key];
          return (
            <button
              key={sys.key}
              type="button"
              onClick={() => toggleSystem(sys.key)}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                on ? 'border-teal-700 bg-teal-50 text-teal-900' : 'border-slate-200 bg-white text-slate-500'
              }`}
            >
              {on ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
              {sys.label}
            </button>
          );
        })}
        {mode === '3d' && (
          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            className={`ml-auto inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium ${
              showLabels ? 'border-[#0f4c75] bg-sky-50 text-[#0f4c75]' : 'border-slate-200 bg-white text-slate-600'
            }`}
          >
            <Tag className="h-3 w-3" />
            {t.bodyLabels}
          </button>
        )}
      </div>

      {/* Main Viewport Stage */}
      <div className="relative mt-4 h-[560px] overflow-hidden rounded-xl border border-slate-700/80 bg-[#0c1a2c]">
        {mode === '3d' ? (
          <>
            <div ref={mountRef} className="h-full w-full cursor-grab active:cursor-grabbing" />
            {/* Projected 3D Labels (solid bg, zero backdrop-blur) */}
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              {ORGANS.map((o) => (
                <button
                  key={o.id}
                  ref={(el) => {
                    labelElsRef.current[o.id] = el;
                  }}
                  type="button"
                  onClick={() => setSelectedOrganId(o.id)}
                  style={{ opacity: 0 }}
                  className={`absolute left-0 top-0 cursor-pointer rounded border px-2 py-0.5 text-[10px] font-semibold shadow-sm transition-colors whitespace-nowrap ${
                    selectedOrganId === o.id
                      ? 'border-sky-300 bg-sky-600 text-white'
                      : 'border-sky-400/50 bg-[#0c1a2c]/90 text-sky-50 hover:border-sky-300'
                  }`}
                >
                  {o.name.split(' ')[0]}
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-[#0c1a2c] p-6">
            <svg viewBox="0 0 300 460" className="h-full max-h-[480px] w-auto" role="img" aria-label="Interactive 2D Human Anatomy Diagram">
              {/* Outer body silhouette */}
              <path d="M150 18 C126 18 118 38 122 58 C124 72 132 78 134 86 L92 98 C76 104 68 126 64 160 L54 240 L76 244 L88 156 L92 248 L112 252 L114 430 L142 430 L150 282 L158 430 L186 430 L188 252 L208 248 L212 156 L224 244 L246 240 L236 160 C232 126 224 104 208 98 L166 86 C168 78 176 72 178 58 C182 38 174 18 150 18 Z" fill="#132c47" stroke="#67c8ff" strokeWidth="1.8" />
              {/* Spine */}
              <g className="cursor-pointer" opacity={systemsVisible.skeletal ? 1 : 0.1} onClick={() => setSelectedOrganId('skeleton')}>
                <rect x="145" y="92" width="10" height="162" rx="4" fill={selectedOrganId === 'skeleton' ? '#475569' : '#cbd5e1'} stroke="#94a3b8" />
                {[114, 128, 142, 156, 170].map((y) => (
                  <path key={y} d={`M108 ${y + 6} Q150 ${y - 6} 192 ${y + 6}`} fill="none" stroke="#cbd5e1" strokeWidth="3.5" strokeLinecap="round" />
                ))}
              </g>
              {/* Brain */}
              <g className="cursor-pointer" opacity={systemsVisible.nervous ? (selectedOrganId === 'brain' ? 1 : 0.85) : 0.08} onClick={() => setSelectedOrganId('brain')}>
                <path d="M132 46 C126 32 138 22 149 26 L149 58 C140 60 130 56 132 46 Z" fill="#d98ca3" stroke="#9d4d65" strokeWidth="1.2" />
                <path d="M168 46 C174 32 162 22 151 26 L151 58 C160 60 170 56 168 46 Z" fill="#d98ca3" stroke="#9d4d65" strokeWidth="1.2" />
              </g>
              {/* Lungs */}
              <g className="cursor-pointer" opacity={systemsVisible.respiratory ? (selectedOrganId === 'lungs' ? 1 : 0.82) : 0.08} onClick={() => setSelectedOrganId('lungs')}>
                <rect x="146" y="88" width="8" height="32" rx="3" fill="#e6e0da" stroke="#a8a29e" />
                <path d="M142 118 C116 116 102 142 104 176 C116 184 134 176 142 160 Z" fill="#cf6d7e" stroke="#9b3e4f" strokeWidth="1.2" />
                <path d="M158 118 C184 116 198 142 196 176 C184 184 166 176 158 160 Z" fill="#cf6d7e" stroke="#9b3e4f" strokeWidth="1.2" />
              </g>
              {/* Heart */}
              <g className="cursor-pointer" opacity={systemsVisible.cardio ? (selectedOrganId === 'heart' ? 1 : 0.9) : 0.08} onClick={() => setSelectedOrganId('heart')}>
                <path d="M152 134 C144 128 138 140 146 152 L158 166 C168 154 172 136 160 132 Z" fill="#b82a3b" stroke="#7f1d1d" strokeWidth="1.2" />
              </g>
              {/* Liver */}
              <path d="M110 186 Q132 172 162 184 Q142 198 114 206 Z" fill="#7f3524" stroke="#451a03" strokeWidth="1.2" opacity={systemsVisible.digestive ? (selectedOrganId === 'liver' ? 1 : 0.85) : 0.08} className="cursor-pointer" onClick={() => setSelectedOrganId('liver')} />
              {/* Stomach */}
              <path d="M154 186 C176 180 186 202 170 214 C156 220 146 210 148 198 Z" fill="#c95c3c" stroke="#7c2d12" strokeWidth="1.2" opacity={systemsVisible.digestive ? (selectedOrganId === 'stomach' ? 1 : 0.85) : 0.08} className="cursor-pointer" onClick={() => setSelectedOrganId('stomach')} />
              {/* Kidneys */}
              <g className="cursor-pointer" opacity={systemsVisible.renal ? (selectedOrganId === 'kidneys' ? 1 : 0.85) : 0.08} onClick={() => setSelectedOrganId('kidneys')}>
                <ellipse cx="122" cy="216" rx="9" ry="14" fill="#8f4448" stroke="#4c1d24" />
                <ellipse cx="178" cy="212" rx="9" ry="14" fill="#8f4448" stroke="#4c1d24" />
              </g>
              {/* Intestines */}
              <rect x="118" y="218" width="64" height="44" rx="16" fill="#d48263" stroke="#9a3412" strokeWidth="1.4" opacity={systemsVisible.digestive ? (selectedOrganId === 'intestines' ? 1 : 0.82) : 0.08} className="cursor-pointer" onClick={() => setSelectedOrganId('intestines')} />
            </svg>
          </div>
        )}

        {/* Collapsible Bottom Dock */}
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex flex-col items-center px-4">
          <button
            type="button"
            onClick={() => setDockOpen((v) => !v)}
            className="pointer-events-auto mb-1 inline-flex cursor-pointer items-center gap-1 rounded-t-lg border border-b-0 border-sky-400/35 bg-[#0e2036]/95 px-3 py-1 text-[11px] font-semibold text-sky-100 shadow-sm"
          >
            {dockOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          </button>

          {dockOpen && (
            <div className="pointer-events-auto flex max-w-[min(920px,96vw)] flex-wrap items-center justify-center gap-2 rounded-xl border border-sky-400/35 bg-[#0e2036]/95 p-2.5 shadow-lg">
              {mode === '3d' && (
                <div className="flex items-center gap-1 border-r border-slate-600/70 pr-2">
                  <button
                    type="button"
                    onClick={() => handleViewPreset('front')}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium ${cameraView === 'front' ? 'bg-sky-600 text-white' : 'bg-slate-800/90 text-sky-100 hover:bg-slate-700'}`}
                  >
                    {t.bodyFront}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleViewPreset('back')}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium ${cameraView === 'back' ? 'bg-sky-600 text-white' : 'bg-slate-800/90 text-sky-100 hover:bg-slate-700'}`}
                  >
                    {t.bodyBack}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleViewPreset('reset')}
                    title={t.bodyReset}
                    className="cursor-pointer rounded-md bg-slate-800/90 p-1.5 text-sky-100 hover:bg-slate-700"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-1">
                {ORGANS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => setSelectedOrganId(o.id)}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                      selectedOrganId === o.id ? 'bg-sky-600 text-white' : 'bg-slate-800/90 text-sky-100 hover:bg-slate-700'
                    }`}
                  >
                    {o.name.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Organ Information & Separate Interactive ADME Module */}
      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <div className="text-xs font-semibold text-teal-700">{activeOrgan.system}</div>
          <h2 className="font-display mt-1 text-2xl font-bold text-slate-900">{activeOrgan.name}</h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-700">{activeOrgan.role}</p>
          <div className="mt-4 border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-600">
            <strong className="text-slate-800">{t.medHowItWorks}:</strong> {activeOrgan.medicineRelevance}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900">{t.admeTitle}</h2>
              <p className="mt-1 text-xs text-slate-500">{t.admeSubtitle}</p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={selectedMed?.slug || ''}
                onChange={(e) => setSelectedMed(medicines.find((m) => m.slug === e.target.value) || null)}
                aria-label="Choose medicine for ADME notes"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
              >
                <option value="">General Overview</option>
                {medicines.map((m) => (
                  <option key={m.slug} value={m.slug}>{m.name}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setPlayingAdme((p) => !p)}
                className="cursor-pointer rounded-lg bg-[#0f4c75] px-3 py-1.5 text-xs font-semibold text-white"
              >
                {playingAdme ? 'Pause' : 'Play'}
              </button>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-5">
            {admeStages.map((stage, idx) => (
              <button
                key={stage.id}
                type="button"
                onClick={() => {
                  setPlayingAdme(false);
                  setAdmeStep(idx);
                }}
                className={`cursor-pointer rounded-lg border p-2.5 text-left text-xs transition-colors ${
                  admeStep === idx
                    ? 'border-teal-700 bg-teal-50 font-semibold text-teal-900'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300'
                }`}
              >
                {stage.title}
              </button>
            ))}
          </div>

          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">
            <div className="font-semibold text-slate-900">{admeStages[admeStep].title}</div>
            <p className="mt-1">
              {selectedMed?.adme_notes
                ? (selectedMed.adme_notes as Record<string, any>)[admeStages[admeStep].id] || admeStages[admeStep].detail
                : admeStages[admeStep].detail}
            </p>
            {selectedMed && (
              <p className="mt-2 border-t border-slate-200 pt-2 text-xs text-slate-600">
                <strong>{selectedMed.name}:</strong> {selectedMed.mechanism_of_action}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
