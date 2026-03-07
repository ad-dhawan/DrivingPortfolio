const canvas = document.getElementById("game-canvas");
const minimap = document.getElementById("minimap");
const minimapCtx = minimap.getContext("2d");

const loadingScreen = document.getElementById("loading-screen");
const loadingStatus = document.getElementById("loading-status");
const splashScreen = document.getElementById("splash-screen");
const splashName = document.getElementById("splash-name");
const splashTagline = document.getElementById("splash-tagline");

const playerTitle = document.getElementById("player-title") || null;
const playerTagline = document.getElementById("player-tagline") || null;
const speedFill = document.getElementById("speed-fill") || null;

const WORLD_SIZE = 36000;
const HALF_WORLD = WORLD_SIZE / 2;
const JUNCTION_SPACING = 600;

let scene, camera, renderer;
let carMesh;

const models = {
  car: null,
  buildings: [],
  trees: [],
  road: null,
  footpath: null
};

const state = {
  running: false,
  loaded: false,
  keys: {},
  input: {
    movementCounts: { w: 0, a: 0, s: 0, d: 0 },
    movementBySource: {}
  },
  portfolioData: {},
  car: {
    x: 0,
    z: 0,
    yaw: 0,
    velocity: 0,
    maxForward: 240.0,
    maxReverse: -60.0,
    acceleration: 120.0,
    brake: 120.0,
    turnSpeed: 1.5,
    currentTurnSpeed: 0,
    friction: 0.98
  },
  billboards: [],
  interactables: [],
  socialIconMeshes: [], // for hanging sway animation
  colliders: [],
  clock: new THREE.Clock()
};

const MOVEMENT_KEY_MAP = {
  w: "w",
  a: "a",
  s: "s",
  d: "d",
  arrowup: "w",
  arrowleft: "a",
  arrowdown: "s",
  arrowright: "d"
};

const MOVEMENT_BUTTON_IDS = {
  w: ["key-w", "key-arrow-up"],
  a: ["key-a", "key-arrow-left"],
  s: ["key-s", "key-arrow-down"],
  d: ["key-d", "key-arrow-right"]
};

const sectionConfig = {
  about: { icon: "👤", title: "About Me", dataKey: "profile" },
  experience: { icon: "🏢", title: "Work Experience", dataKey: "experience" },
  education: { icon: "🎓", title: "Education", dataKey: "education" },
  projects: { icon: "💻", title: "Projects", dataKey: "projects" },
  skills: { icon: "🛠️", title: "Skills", dataKey: "skills" },
  hobbies: { icon: "🎮", title: "Hobbies", dataKey: "hobbies" },
  social: { icon: "🌐", title: "Social Media", dataKey: "social" },
  contact: { icon: "📬", title: "Contact", dataKey: "contact" }
};

function getPlatformBgColor(platform) {
  const bgMap = {
    github: '#ffffff',
    linkedin: '#ffffff',
    medium: '#ffffff',
    instagram: '#ffffff'
  };
  return bgMap[(platform || '').toLowerCase()] || '#2a2a2a';
}

// 3x3 grid layout for junctions — center is spawn
// Each non-center junction hosts a portfolio section
const junctionGrid = [
  { gx: -1, gz: -1, section: "education" },
  { gx: 0, gz: -1, section: "about" },
  { gx: 1, gz: -1, section: "experience" },
  { gx: -1, gz: 0, section: "skills" },
  { gx: 0, gz: 0, section: null }, // spawn
  { gx: 1, gz: 0, section: "projects" },
  { gx: -1, gz: 1, section: "hobbies" },
  { gx: 0, gz: 1, section: "social" },
  { gx: 1, gz: 1, section: "contact" }
];

function showLoading(text) { loadingStatus.textContent = text; }

function loadModel(url) {
  return new Promise((resolve) => {
    const loader = new THREE.GLTFLoader();
    loader.load(url, (gltf) => resolve(gltf.scene), undefined, () => resolve(null));
  });
}

async function loadAssets() {
  showLoading("Loading car model...");
  models.car = await loadModel("assets/models/car.glb");

  // Load footpath GLB
  showLoading("Loading footpath...");
  models.footpath = await loadModel("assets/models/footpaths/footpath.glb");

  showLoading("Loading trees...");
  const tree4 = await loadModel("assets/models/trees/tree-4.glb");
  if (tree4) models.trees.push(tree4);

  showLoading("Loading buildings...");
  for (let i = 1; i <= 6; i++) {
    const b = await loadModel(`assets/models/buildings/building-${i}.glb`);
    if (b) models.buildings.push(b);
  }
}

async function loadJSON(file) {
  const res = await fetch(`data/${file}.json`);
  if (!res.ok) throw new Error(`Unable to load data/${file}.json`);
  return res.json();
}

async function loadPortfolioData() {
  const files = ["profile", "experience", "education", "projects", "skills", "hobbies", "social", "contact"];
  const entries = {};
  for (const file of files) {
    showLoading(`Loading ${file}.json`);
    entries[file] = await loadJSON(file);
  }
  state.portfolioData = entries;
}

// Data Formatting for Billboards
function toBannerLinesItem(section, item, index, total) {
  const lines = [`[${index + 1}/${total}]`];
  if (section === "experience") lines.push(`${item.role}`, `@ ${item.company}`, "", `${item.duration}`, "", `${item.description}`);
  else if (section === "education") lines.push(`${item.degree}`, `${item.institution}`, "", `${item.year} | ${item.grade}`);
  else if (section === "projects") lines.push(`${item.name}`, "", `${item.description}`, "", `Tech: ${item.tech.join(", ")}`);
  else if (section === "skills") lines.push(`${item.category}`, "", `${Array.isArray(item.items) ? item.items.join(", ") : ""}`);
  else if (section === "hobbies") lines.push(`${item.icon} ${item.name}`, "", `${item.description}`);
  else if (section === "social") lines.push(`${item.platform}`, "", "Drive close and press E", "to visit link!");
  return lines;
}

function wrapLine(line, limit) {
  if (!line || line.length <= limit) return [line];
  const words = line.split(" ");
  const out = [];
  let current = "";
  for (const w of words) {
    const next = current ? `${current} ${w}` : w;
    if (next.length <= limit) current = next;
    else { out.push(current); current = w; }
  }
  if (current) out.push(current);
  return out;
}

// Realistic Billboard Canvas (dark frame, white panel, top lights)
function createBillboardTexture(title, icon, rawLines) {
  const c = document.createElement("canvas");
  c.width = 1024; c.height = 512;
  const ctx = c.getContext("2d");
  const lines = [];
  for (const l of rawLines) {
    if (!l) { lines.push(""); continue; }
    lines.push(...wrapLine(l, 42));
  }

  // Dark metal frame
  ctx.fillStyle = "#2a2a2a";
  ctx.fillRect(0, 0, c.width, c.height);

  // White billboard panel
  const pad = 20;
  ctx.fillStyle = "#f5f5f5";
  ctx.fillRect(pad, pad, c.width - pad * 2, c.height - pad * 2);

  // Light cast glow from top
  const glow = ctx.createLinearGradient(0, pad, 0, pad + 80);
  glow.addColorStop(0, "rgba(255,255,220,0.35)");
  glow.addColorStop(1, "rgba(255,255,220,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(pad, pad, c.width - pad * 2, 80);

  // Top spotlights (small rectangles on top edge)
  ctx.fillStyle = "#555";
  for (let i = 0; i < 5; i++) {
    const lx = 120 + i * 200;
    ctx.fillRect(lx, 2, 30, 16);
    // light beam
    ctx.fillStyle = "rgba(255,255,200,0.15)";
    ctx.beginPath();
    ctx.moveTo(lx, 18); ctx.lineTo(lx + 30, 18);
    ctx.lineTo(lx + 50, pad + 60); ctx.lineTo(lx - 20, pad + 60);
    ctx.fill();
    ctx.fillStyle = "#555";
  }

  // Title bar
  ctx.fillStyle = "#1a1a2e";
  ctx.fillRect(pad, pad, c.width - pad * 2, 60);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 36px 'Space Grotesk', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(`${icon}  ${title.toUpperCase()}`, c.width / 2, pad + 42);

  // Content
  ctx.fillStyle = "#222";
  ctx.font = "28px 'Space Grotesk', sans-serif";
  ctx.textAlign = "left";
  let cursorY = pad + 100;
  for (const line of lines) {
    if (cursorY > c.height - 50) { ctx.fillText("...", 50, cursorY); break; }
    if (line) ctx.fillText(line, 50, cursorY);
    cursorY += 36;
  }

  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createSignTexture(text) {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 128;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#047857";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, c.width - 8, c.height - 8);
  ctx.fillStyle = "#fff";
  ctx.font = "bold 44px 'Space Grotesk', sans-serif";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(text, c.width / 2, c.height / 2);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function spawnTree(x, z, withCollider = true) {
  if (models.trees.length === 0) return;
  const src = models.trees[Math.floor(Math.random() * models.trees.length)];
  const t = src.clone();
  // Uniform size for all trees
  const s = 3;
  t.scale.set(s, s, s);
  t.position.set(x, 0, z);
  t.rotation.y = Math.random() * Math.PI * 2;
  scene.add(t);

  if (withCollider) {
    state.colliders.push({ x, z, radius: 4 * s });
  }
}

function spawnBuilding(x, z, rotY) {
  if (models.buildings.length === 0) return;
  const src = models.buildings[Math.floor(Math.random() * models.buildings.length)];
  const b = src.clone();
  const s = 1.5;
  b.scale.set(s, s, s);
  b.position.set(x, 0, z);
  b.rotation.y = rotY !== undefined ? rotY : Math.random() * Math.PI * 2;
  scene.add(b);
  state.colliders.push({ x, z, radius: 20 * s });
}

function placeRoadJunction(x, z) {
  if (!models.road) return;
  const r = models.road.clone();
  r.position.set(x, 0, z);
  r.scale.set(3, 3, 3);
  scene.add(r);
}

function placeFootpath(x, z, rotY) {
  if (!models.footpath) return;
  const fp = models.footpath.clone();
  fp.position.set(x, 0, z);
  fp.rotation.y = rotY || 0;
  fp.scale.set(3, 3, 3);
  scene.add(fp);
}

function createWelcomeBoard() {
  if (!trackCurve) return;

  // spawn a little far: tBoard was 0.006, change to 0.015
  const tBoard = 0.015;
  const ptBoard = trackCurve.getPointAt(tBoard);
  const tangent = trackCurve.getTangentAt(tBoard);
  tangent.y = 0; tangent.normalize();

  const side = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0)).normalize();
  const roadWidth = 140;
  // center of the road
  const boardPos = new THREE.Vector3().copy(ptBoard);

  const boardGroup = new THREE.Group();
  boardGroup.position.copy(boardPos);

  // Face towards the camera (which generally faces along the track at spawn)
  // To point it strongly towards the player looking down the track:
  const spawnPt = trackCurve.getPointAt(0);
  boardGroup.lookAt(spawnPt.x, 35, spawnPt.z);

  const c = document.createElement("canvas");
  c.width = 1024; c.height = 512;
  const ctx = c.getContext("2d");

  ctx.clearRect(0, 0, c.width, c.height);

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 90px 'Space Grotesk', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0,0,0,0.9)";
  ctx.shadowOffsetX = 3;
  ctx.shadowOffsetY = 3;
  ctx.shadowBlur = 8;
  ctx.fillText("Hi, I'm", c.width / 2, c.height / 2 - 50);
  ctx.font = "bold 110px 'Space Grotesk', sans-serif";
  ctx.fillText("Ankit Dhawan", c.width / 2, c.height / 2 + 60);

  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;

  // Size of the text plane
  const textWidth = 150;
  const textHeight = textWidth * 0.5; // 2:1 ratio for 1024x512
  const bGeo = new THREE.PlaneGeometry(textWidth, textHeight);

  // Create front face
  const bMatFront = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.FrontSide });
  const textMeshFront = new THREE.Mesh(bGeo, bMatFront);
  textMeshFront.position.y = 45; // Height of the floating text

  // Create back face (same texture but rotated to face the other way)
  // Since it's rotated 180 degrees around Y, the text won't be mirrored!
  const bMatBack = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.FrontSide });
  const textMeshBack = new THREE.Mesh(bGeo, bMatBack);
  textMeshBack.position.y = 45;
  textMeshBack.rotation.y = Math.PI;

  boardGroup.add(textMeshFront);
  boardGroup.add(textMeshBack);

  scene.add(boardGroup);
  // No collider so the player can drive right under/through it on the road
}

// ─── Social Media Icon Row ──────────────────────────────────────────────────
// Creates hanging social icon panels on the right side of the road,
// placed just after the welcome board (t ≈ 0.03 on the track).
async function createSocialIconsRow() {
  if (!trackCurve) return;
  const socialData = state.portfolioData.social;
  if (!socialData || !Array.isArray(socialData) || socialData.length === 0) return;

  // Place icons CLOSE to spawn so they're within the fog/view range.
  // Welcome board is at t=0.015; icons go just beyond it on the right shoulder.
  const tStart = 0.018;
  const tStep  = 0.005; // enough spacing for up to 5 icons without overlap

  const roadHalf   = 70;  // half of roadWidth=140
  const sideOffset = roadHalf + 55; // just off the right edge of the road
  const poleHeight = 60;  // tall pole so icons visible from afar
  const iconSize   = 28;  // larger icon panel

  for (let idx = 0; idx < socialData.length; idx++) {
    const item = socialData[idx];
    const t       = tStart + idx * tStep;
    const pt      = trackCurve.getPointAt(t);
    const tangent = trackCurve.getTangentAt(t);
    tangent.y = 0; tangent.normalize();

    // side vector: cross(tangent, up) — positive = left, negative = right
    const sideVec = new THREE.Vector3()
      .crossVectors(tangent, new THREE.Vector3(0, 1, 0))
      .normalize();

    // Position on the RIGHT side of the road (negative sideVec)
    const iconPos = new THREE.Vector3()
      .copy(pt)
      .addScaledVector(sideVec, -sideOffset);
    iconPos.y = 0;

    const iconGroup = new THREE.Group();
    iconGroup.position.copy(iconPos);

    // ── Orient to face approaching traffic ──────────────────────────────
    // Build a rotation from the road tangent so the face looks toward the
    // car driving past (face the -tangent direction = car coming from behind).
    const angle = Math.atan2(tangent.x, tangent.z);
    iconGroup.rotation.y = angle + Math.PI; // 180° so front faces oncoming car

    // ── Tall vertical support pole (ground to top bar) ───────────────────
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x444444 });
    const poleGeo = new THREE.CylinderGeometry(1.2, 1.5, poleHeight, 8);
    const pole    = new THREE.Mesh(poleGeo, poleMat);
    pole.position.y = poleHeight / 2;
    iconGroup.add(pole);

    // ── Horizontal top rod ───────────────────────────────────────────────
    const rodMat = new THREE.MeshLambertMaterial({ color: 0x555555 });
    const rodGeo = new THREE.CylinderGeometry(0.7, 0.7, 26, 8);
    const rod    = new THREE.Mesh(rodGeo, rodMat);
    // Align rod along local Z so the hanging points are front/back.
    rod.rotation.x = Math.PI / 2;
    rod.position.y = poleHeight;
    iconGroup.add(rod);

    // Hanging assembly pivot: chains + icon pieces swing from the top rod.
    const hangingGroup = new THREE.Group();
    // Offset away from pole so icon does not get visually occluded.
    hangingGroup.position.set(0, poleHeight, 12);
    iconGroup.add(hangingGroup);

    // ── Single chain hanging from rod to icon center ─────────────────────
    const chainMat = new THREE.MeshLambertMaterial({ color: 0x888888 });
    const chainGeo = new THREE.CylinderGeometry(0.35, 0.35, 10, 6);
    const ch = new THREE.Mesh(chainGeo, chainMat);
    ch.position.set(0, -5, 0);
    hangingGroup.add(ch);

    // ── Icon panel ───────────────────────────────────────────────────────
    const panelGeo = new THREE.PlaneGeometry(iconSize, iconSize);
    const texture  = await loadSVGTexture(item.icon, item.platform);
    const panelMat = new THREE.MeshBasicMaterial({
      map: texture, transparent: true, side: THREE.FrontSide
    });
    const panel = new THREE.Mesh(panelGeo, panelMat);
    panel.position.y = -22;
    hangingGroup.add(panel);

    // Back face: color-only panel so the icon is hidden from the reverse side.
    const panelBackMat = new THREE.MeshBasicMaterial({
      color: getPlatformBgColor(item.platform),
      side: THREE.FrontSide
    });
    const panelBackGeo = new THREE.CircleGeometry(iconSize / 2, 48);
    const panelBack = new THREE.Mesh(panelBackGeo, panelBackMat);
    panelBack.position.y = -22;
    panelBack.rotation.y = Math.PI;
    hangingGroup.add(panelBack);

    // Second icon on the opposite side of the pole.
    const hangingGroupBack = new THREE.Group();
    hangingGroupBack.position.set(0, poleHeight, -12);
    iconGroup.add(hangingGroupBack);

    const chBack = new THREE.Mesh(chainGeo, chainMat);
    chBack.position.set(0, -5, 0);
    hangingGroupBack.add(chBack);

    // Front of this icon faces the opposite direction.
    const panel2 = new THREE.Mesh(panelGeo, panelMat);
    panel2.position.y = -22;
    panel2.rotation.y = Math.PI;
    hangingGroupBack.add(panel2);

    const panel2Back = new THREE.Mesh(panelBackGeo, panelBackMat);
    panel2Back.position.y = -22;
    hangingGroupBack.add(panel2Back);

    scene.add(iconGroup);

    // Store for hanging sway animation (pole stays stationary).
    state.socialIconMeshes.push({
      hangingGroup,
      phase: idx * (Math.PI * 2 / Math.max(socialData.length, 1))
    });

    // Register interactable (proximity 'E' to open in new tab)
    state.interactables.push({
      url:  item.url,
      name: `${item.platform} ↗`,
      x:    iconPos.x,
      z:    iconPos.z
    });
  }
}

// Renders an SVG icon on a coloured circle background — readable in-world.
function loadSVGTexture(iconPath, platform) {
  return new Promise((resolve) => {
    const SIZE = 256;
    const c   = document.createElement('canvas');
    c.width = SIZE; c.height = SIZE;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, SIZE, SIZE);

    const bg = getPlatformBgColor(platform);

    // Draw filled circle background so icon is always visible
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 4, 0, Math.PI * 2);
    ctx.fill();

    // Draw SVG icon on top, white-tinted for dark backgrounds
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const pad  = SIZE * 0.18;
      const maxW = SIZE - pad * 2;
      const maxH = SIZE - pad * 2;
      const imgW = img.naturalWidth  || SIZE;
      const imgH = img.naturalHeight || SIZE;
      const sc   = Math.min(maxW / imgW, maxH / imgH);
      const drawW = imgW * sc;
      const drawH = imgH * sc;
      const dx = (SIZE - drawW) / 2;
      const dy = (SIZE - drawH) / 2;
      // Tint to white so dark SVG paths show on dark backgrounds
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(img, dx, dy, drawW, drawH);
      // White overlay for dark-icon SVGs so they are visible
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.beginPath();
      ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 4, 0, Math.PI * 2);
      ctx.fill();
      // Redraw SVG a second time over the white overlay
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(img, dx, dy, drawW, drawH);
      ctx.globalCompositeOperation = 'source-over';
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      resolve(tex);
    };
    img.onerror = () => {
      // Fallback: just the coloured circle with platform initial
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${SIZE * 0.55}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((platform || '?')[0].toUpperCase(), SIZE / 2, SIZE / 2);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      resolve(tex);
    };
    img.src = iconPath;
  });
}

function initThreeJS() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color("#8be3f5");
  scene.fog = new THREE.Fog("#8be3f5", 400, 2000);

  camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1500);

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputEncoding = THREE.sRGBEncoding;

  const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, 0.6);
  hemiLight.position.set(0, 200, 0);
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
  dirLight.position.set(200, 300, 200);
  scene.add(dirLight);

  // Ground — grassy texture
  const planeGeo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE);
  const grassTex = createGrassTexture();
  const planeMat = new THREE.MeshLambertMaterial({ map: grassTex });
  const plane = new THREE.Mesh(planeGeo, planeMat);
  plane.rotation.x = -Math.PI / 2;
  scene.add(plane);

  // === PLACE CIRCULAR ROAD ===
  buildCircularTrack();

  // === WELCOME BOARD ===
  createWelcomeBoard();

  // === SOCIAL ICONS (placed after welcome board on right side of road) ===
  // Loaded async because each icon fetches an SVG
  createSocialIconsRow();

  // Buildings have been removed


  // Car
  if (models.car) {
    carMesh = models.car;
    carMesh.scale.set(3, 3, 3);
    scene.add(carMesh);
  } else {
    const carGroup = new THREE.Group();
    const bodyGeo = new THREE.BoxGeometry(4, 2, 8);
    const bodyMat = new THREE.MeshLambertMaterial({ color: 0x0ea5e9 });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = 1; carGroup.add(body);
    const roofGeo = new THREE.BoxGeometry(3, 1.5, 4);
    const roofMat = new THREE.MeshLambertMaterial({ color: 0x0284c7 });
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.position.y = 2.75; roof.position.z = -0.5; carGroup.add(roof);
    scene.add(carGroup);
    carMesh = carGroup;
  }

  if (trackCurve) {
    const startPt = trackCurve.getPointAt(0);
    const startTang = trackCurve.getTangentAt(0);
    state.car.x = startPt.x;
    state.car.z = startPt.z;
    state.car.yaw = Math.atan2(startTang.x, startTang.z);
    carMesh.position.set(state.car.x, 0, state.car.z);
    carMesh.rotation.y = state.car.yaw + Math.PI / 2;
  }
}

let trackCurve;
function buildCircularTrack() {
  const scale = 4.0;
  const trackPoints = [
    // Main Straight
    new THREE.Vector3(700 * scale, 0, -1000 * scale),
    new THREE.Vector3(600 * scale, 0, -200 * scale), // Start/Finish line area
    new THREE.Vector3(450 * scale, 0, 800 * scale),
    new THREE.Vector3(300 * scale, 0, 1400 * scale), // Braking for T1

    // Turn 1
    new THREE.Vector3(200 * scale, 0, 1700 * scale), // Entry
    new THREE.Vector3(0, 0, 1600 * scale),   // Apex (Right Hairpin)
    new THREE.Vector3(100 * scale, 0, 1300 * scale), // Exit heading North

    // Turns 2 & 3
    new THREE.Vector3(300 * scale, 0, 900 * scale),  // T2 Right Bend
    new THREE.Vector3(400 * scale, 0, 750 * scale),  // T2-T3 Transition
    new THREE.Vector3(200 * scale, 0, 600 * scale),  // T3 Left Bend apex

    // Turns 4, 5, 6 (Esses)
    new THREE.Vector3(-100 * scale, 0, 700 * scale), // Short straight West
    new THREE.Vector3(-300 * scale, 0, 850 * scale), // T4 Left
    new THREE.Vector3(-600 * scale, 0, 650 * scale), // T5 Right
    new THREE.Vector3(-900 * scale, 0, 850 * scale), // T6 Left

    // Approaching T7
    new THREE.Vector3(-1200 * scale, 0, 600 * scale),

    // Turns 7, 8, 9 (Huge Right Parabolica)
    new THREE.Vector3(-1700 * scale, 0, 300 * scale), // T7 Entry
    new THREE.Vector3(-1500 * scale, 0, -500 * scale),// T8 Top of loop
    new THREE.Vector3(-900 * scale, 0, -400 * scale), // T9 Coming back South-East

    // Turn 10
    new THREE.Vector3(-700 * scale, 0, 100 * scale),  // Dip SE towards T10
    new THREE.Vector3(-1100 * scale, 0, 450 * scale), // T10 Left Hairpin (Loops back NE)

    // Approach T11
    new THREE.Vector3(-600 * scale, 0, 250 * scale),  // Exit T10 going NE
    new THREE.Vector3(-200 * scale, 0, -50 * scale),  // Straight before T11

    // Turns 11 & 12 (Right-Left complex)
    new THREE.Vector3(-50 * scale, 0, 200 * scale),   // T11 Right
    new THREE.Vector3(150 * scale, 0, 300 * scale),   // T11-T12 Transition
    new THREE.Vector3(300 * scale, 0, 50 * scale),    // T12 Left (Hairpin back North)

    // Long straight to T13
    new THREE.Vector3(100 * scale, 0, -400 * scale),
    new THREE.Vector3(150 * scale, 0, -1000 * scale),

    // Turns 13 & 14 (Final Loop)
    new THREE.Vector3(200 * scale, 0, -1600 * scale), // T13 turn-in
    new THREE.Vector3(500 * scale, 0, -1700 * scale), // Loop top
    new THREE.Vector3(750 * scale, 0, -1400 * scale)  // T14 joining main straight
  ];

  trackCurve = new THREE.CatmullRomCurve3(trackPoints, true, 'centripetal', 0.5);

  const roadWidth = 140;
  const segments = 800;
  const curvePts = trackCurve.getSpacedPoints(segments);

  const roadGeo = new THREE.BufferGeometry();
  const vertices = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segments; i++) {
    const pt = curvePts[i % segments];
    let tangent = i < segments ? trackCurve.getTangentAt(i / segments) : trackCurve.getTangentAt(1.0);
    tangent.y = 0; tangent.normalize();

    // Calculate the rightward normal on the XZ plane
    const side = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0)).normalize();
    const leftPt = new THREE.Vector3().copy(pt).addScaledVector(side, roadWidth / 2);
    const rightPt = new THREE.Vector3().copy(pt).addScaledVector(side, -roadWidth / 2);

    // Slight elevation to avoid z-fighting with the ground
    vertices.push(leftPt.x, 0.5, leftPt.z);
    vertices.push(rightPt.x, 0.5, rightPt.z);

    const v = (i / segments) * 150;
    uvs.push(0, v, 1, v);
  }

  for (let i = 0; i < segments; i++) {
    const n = i * 2;
    indices.push(n, n + 2, n + 1);
    indices.push(n + 1, n + 2, n + 3);
  }

  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  roadGeo.setIndex(indices);
  roadGeo.computeVertexNormals();

  const roadTex = createRoadTexture();
  const roadMat = new THREE.MeshLambertMaterial({ map: roadTex });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  scene.add(roadMesh);

  // Place footpaths along the edges
  const trackLength = trackCurve.getLength();
  const fpStep = 90;
  const fpCount = Math.floor(trackLength / fpStep);

  for (let i = 0; i < fpCount; i++) {
    const t = i / fpCount;
    const pt = trackCurve.getPointAt(t);
    const tangent = trackCurve.getTangentAt(t);
    tangent.y = 0; tangent.normalize();
    const side = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0)).normalize();

    placeFootpathAlongEdge(pt, tangent, side, 1, roadWidth);
    placeFootpathAlongEdge(pt, tangent, side, -1, roadWidth);
  }

  addTrackSideBarriers(roadWidth);
}

function createGrassTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d');

  // Base dark grass
  ctx.fillStyle = '#3a873e';
  ctx.fillRect(0, 0, 512, 512);

  // Draw some procedural grass blades / noise
  for (let i = 0; i < 4000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;

    // Vary between light green, yellow-green, and darker forest green
    const colorType = Math.random();
    if (colorType > 0.8) ctx.fillStyle = '#56a75a'; // lighter
    else if (colorType > 0.5) ctx.fillStyle = '#459649'; // medium-light
    else ctx.fillStyle = '#2c7330'; // darker shadow

    // Tiny grass spots
    const w = 2 + Math.random() * 4;
    const h = 4 + Math.random() * 8;
    ctx.fillRect(x, y, w, h);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  // Repeat perfectly over the giant WORLD_SIZE plane
  tex.repeat.set(WORLD_SIZE / 200, WORLD_SIZE / 200);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}


function createRoadTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d');

  // Dark asphalt surface
  ctx.fillStyle = '#18181b';
  ctx.fillRect(0, 0, 512, 512);

  // Outer white lane borders
  ctx.fillStyle = '#e5e5e5';
  ctx.fillRect(15, 0, 15, 512);
  ctx.fillRect(482, 0, 15, 512);

  // Broken center dividing line
  ctx.fillRect(250, 0, 12, 180);
  ctx.fillRect(250, 256, 12, 180);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function placeFootpathAlongEdge(pt, tangent, side, sideMult, roadWidth) {
  if (!models.footpath) return;
  const fp = models.footpath.clone();

  // Shift out to the precise border edge
  const offset = (roadWidth / 2) + 14;
  fp.position.copy(pt).addScaledVector(side, offset * sideMult);

  // Align to track segment tangent
  fp.rotation.y = Math.atan2(tangent.x, tangent.z);

  fp.scale.set(8, 4, 8); // Scaled appropriately for fpStep = 160
  scene.add(fp);

  // Provide physical collision volume to the path piece
  state.colliders.push({ x: fp.position.x, z: fp.position.z, radius: 28 });
}

function addTrackSideBarriers(roadWidth) {
  if (!trackCurve) return;

  // Dense, overlapping colliders along both sides act as continuous no-cross walls.
  const barrierSpacing = 26;
  const barrierRadius = 14;
  const barrierOffset = (roadWidth / 2) + 12;
  const trackLength = trackCurve.getLength();
  const count = Math.max(1, Math.floor(trackLength / barrierSpacing));

  for (let i = 0; i < count; i++) {
    const t = i / count;
    const pt = trackCurve.getPointAt(t);
    const tangent = trackCurve.getTangentAt(t);
    tangent.y = 0;
    tangent.normalize();
    const side = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0)).normalize();

    const left = new THREE.Vector3().copy(pt).addScaledVector(side, barrierOffset);
    const right = new THREE.Vector3().copy(pt).addScaledVector(side, -barrierOffset);

    state.colliders.push({ x: left.x, z: left.z, radius: barrierRadius });
    state.colliders.push({ x: right.x, z: right.z, radius: barrierRadius });
  }
}

function placeBuildingsBetweenJunctions(S) {
  // For horizontal roads: place buildings on both sides (offset in Z)
  for (let gz = -1; gz <= 1; gz++) {
    for (let gx = -1; gx < 1; gx++) {
      const x1 = gx * S;
      const x2 = (gx + 1) * S;
      const z = gz * S;
      const midX = (x1 + x2) / 2;

      // 2 buildings on each side of this road segment
      for (let b = 0; b < 2; b++) {
        const bx = midX + (b - 0.5) * 120;
        spawnBuilding(bx, z - 100, 0); // north side
        spawnBuilding(bx, z + 100, Math.PI); // south side
      }
    }
  }

  // For vertical roads: place buildings on both sides (offset in X)
  for (let gx = -1; gx <= 1; gx++) {
    for (let gz = -1; gz < 1; gz++) {
      const z1 = gz * S;
      const z2 = (gz + 1) * S;
      const x = gx * S;
      const midZ = (z1 + z2) / 2;

      for (let b = 0; b < 2; b++) {
        const bz = midZ + (b - 0.5) * 120;
        spawnBuilding(x - 100, bz, Math.PI / 2); // west side
        spawnBuilding(x + 100, bz, -Math.PI / 2); // east side
      }
    }
  }
}

function placeJunctionSignboards(S) {
  // At center (spawn) junction: signs pointing to all neighbors
  createStreetSign(0, -40, "About Me  ↑");
  createStreetSign(-40, 0, "←  Skills");
  createStreetSign(40, 0, "Projects  →");
  createStreetSign(0, 40, "Social Media  ↓");

  // Corner & edge hints — at each section junction, point back or to neighbors
  for (const junc of junctionGrid) {
    if (!junc.section) continue;
    const jx = junc.gx * S;
    const jz = junc.gz * S;
    const cfg = sectionConfig[junc.section];
    if (!cfg) continue;

    // Place a sign at the junction indicating what section is here
    createStreetSign(jx, jz - 40, `${cfg.icon} ${cfg.title}`);

    // Point back to center
    const dx = -junc.gx;
    const dz = -junc.gz;
    let arrow = "";
    if (dx < 0) arrow = "← Spawn";
    else if (dx > 0) arrow = "Spawn →";
    else if (dz < 0) arrow = "Spawn ↑";
    else if (dz > 0) arrow = "Spawn ↓";
    if (arrow) {
      createStreetSign(jx + dx * 40, jz + dz * 40, arrow);
    }
  }
}

function spawnBillboardsAtJunction(section, cx, cz) {
  const cfg = sectionConfig[section];
  if (!cfg) return;
  const dataList = state.portfolioData[cfg.dataKey];
  if (!dataList || !Array.isArray(dataList)) return;

  // Arrange billboards in a semicircle around the junction
  const radius = 180;
  const angleStart = -Math.PI / 2;
  const angleSpan = Math.PI;

  for (let i = 0; i < dataList.length; i++) {
    const item = dataList[i];
    const lines = toBannerLinesItem(section, item, i, dataList.length);
    const tex = createBillboardTexture(cfg.title, cfg.icon, lines);

    const angle = angleStart + (angleSpan * i) / Math.max(dataList.length - 1, 1);
    const bx = cx + Math.cos(angle) * radius;
    const bz = cz + Math.sin(angle) * radius;

    // Realistic billboard structure: wider than tall
    const bGeo = new THREE.PlaneGeometry(70, 35);
    const bMat = new THREE.MeshLambertMaterial({ map: tex, side: THREE.FrontSide });

    // Front + Back (readable from both sides)
    const front = new THREE.Mesh(bGeo, bMat);
    const back = new THREE.Mesh(bGeo, bMat);
    back.rotation.y = Math.PI;

    const bMesh = new THREE.Group();
    bMesh.add(front); bMesh.add(back);
    bMesh.position.set(bx, 30, bz);

    // Face center of junction
    bMesh.lookAt(cx, 30, cz);

    // Dark metal frame around billboard
    const frameMat = new THREE.MeshLambertMaterial({ color: "#333" });
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(72, 1.5, 2), frameMat);
    topBar.position.y = 17.5;
    bMesh.add(topBar);
    const botBar = new THREE.Mesh(new THREE.BoxGeometry(72, 1.5, 2), frameMat);
    botBar.position.y = -17.5;
    bMesh.add(botBar);
    const leftBar = new THREE.Mesh(new THREE.BoxGeometry(1.5, 37, 2), frameMat);
    leftBar.position.x = -35.75;
    bMesh.add(leftBar);
    const rightBar = new THREE.Mesh(new THREE.BoxGeometry(1.5, 37, 2), frameMat);
    rightBar.position.x = 35.75;
    bMesh.add(rightBar);

    // Spotlight boxes on top
    for (let s = 0; s < 5; s++) {
      const spot = new THREE.Mesh(new THREE.BoxGeometry(4, 2, 3), frameMat);
      spot.position.set(-28 + s * 14, 19.5, 0);
      bMesh.add(spot);
      const lightMat = new THREE.MeshBasicMaterial({ color: "#ffffcc" });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.6), lightMat);
      bulb.position.set(-28 + s * 14, 18.2, 1.5);
      bMesh.add(bulb);
    }

    // Poles (two thick dark pillars)
    const poleMat = new THREE.MeshLambertMaterial({ color: "#333" });
    const pGeo = new THREE.CylinderGeometry(2, 2.5, 30);
    const p1 = new THREE.Mesh(pGeo, poleMat);
    const p2 = new THREE.Mesh(pGeo, poleMat);

    // Place poles relative to billboard world position
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    const perpX = -dirZ;
    const perpZ = dirX;
    p1.position.set(bx + perpX * 25, 15, bz + perpZ * 25);
    p2.position.set(bx - perpX * 25, 15, bz - perpZ * 25);

    // Pole bases
    const baseMat = new THREE.MeshLambertMaterial({ color: "#222" });
    const baseGeo = new THREE.CylinderGeometry(4, 4.5, 3);
    const b1 = new THREE.Mesh(baseGeo, baseMat);
    b1.position.copy(p1.position); b1.position.y = 1.5;
    const b2 = new THREE.Mesh(baseGeo, baseMat);
    b2.position.copy(p2.position); b2.position.y = 1.5;

    scene.add(bMesh); scene.add(p1); scene.add(p2); scene.add(b1); scene.add(b2);
    state.billboards.push({ section, mesh: bMesh, x: bx, z: bz });
    state.colliders.push({ x: bx, z: bz, radius: 8 });

    // Link Interactable
    const linkUrl = item.url || item.live || item.github;
    if (linkUrl) {
      state.interactables.push({
        url: linkUrl,
        name: item.name || item.platform || "Link",
        x: bx,
        z: bz
      });
    }
  }
}

function scatterTrees() {
  // Removing tree scattering to improve performance and per user request
}

function scatterBuildingsInside() {
  // Removing buildings scattering to improve performance and per user request
}

function createStreetSign(x, z, text) {
  const tex = createSignTexture(text);
  const geo = new THREE.PlaneGeometry(30, 7.5);
  const mat = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, 15, z);
  if (Math.abs(x) > Math.abs(z)) mesh.rotation.y = Math.PI / 2;

  const pGeo = new THREE.CylinderGeometry(0.5, 0.5, 15);
  const pMat = new THREE.MeshLambertMaterial({ color: "#aaa" });
  const p1 = new THREE.Mesh(pGeo, pMat);
  p1.position.set(x, 7.5, z);
  scene.add(mesh); scene.add(p1);
  state.colliders.push({ x, z, radius: 2 });
}

function updateCar(dt) {
  const car = state.car;
  const movingInput = state.keys.w || state.keys.s;

  const boostMult = state.keys.shift ? 1.2 : 1.0;
  const currentMaxForward = car.maxForward * boostMult;
  const currentAcceleration = state.keys.shift ? car.acceleration * 3.5 : car.acceleration;

  if (state.keys.w) car.velocity += currentAcceleration * dt;
  if (state.keys.s) car.velocity -= car.brake * dt;

  car.velocity *= Math.pow(car.friction, dt * 60);

  if (car.velocity > currentMaxForward) {
    car.velocity = Math.max(currentMaxForward, car.velocity - 60 * dt);
  }
  car.velocity = Math.max(car.velocity, car.maxReverse);
  if (Math.abs(car.velocity) < 0.1) car.velocity = 0;

  let targetTurn = 0;
  if (Math.abs(car.velocity) > 0.5) {
    const rf = car.velocity >= 0 ? 1 : -1;
    if (state.keys.a) targetTurn += car.turnSpeed * rf;
    if (state.keys.d) targetTurn -= car.turnSpeed * rf;
  }

  car.currentTurnSpeed += (targetTurn - car.currentTurnSpeed) * 5 * dt;
  car.yaw += car.currentTurnSpeed * dt;

  car.x += Math.sin(car.yaw) * car.velocity * dt;
  car.z += Math.cos(car.yaw) * car.velocity * dt;

  // World Bounds
  const limit = HALF_WORLD - 20;
  if (car.x > limit) { car.x = limit; car.velocity *= 0.5; }
  if (car.x < -limit) { car.x = -limit; car.velocity *= 0.5; }
  if (car.z > limit) { car.z = limit; car.velocity *= 0.5; }
  if (car.z < -limit) { car.z = -limit; car.velocity *= 0.5; }

  // Collisions
  for (const col of state.colliders) {
    if (col.isWallX) {
      const dx = Math.abs(car.x - col.x);
      if (dx < col.radius + 5) {
        car.x = col.x + (car.x > col.x ? 1 : -1) * (col.radius + 5.1);
        car.velocity *= -0.3;
      }
      continue;
    }
    const dx = col.x - car.x;
    const dz = col.z - car.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    if (dist < col.radius + 5) {
      const nx = dx / dist;
      const nz = dz / dist;
      car.x = col.x - nx * (col.radius + 5.1);
      car.z = col.z - nz * (col.radius + 5.1);
      car.velocity *= -0.5;
    }
  }

  carMesh.position.set(car.x, 0, car.z);
  carMesh.rotation.y = car.yaw + Math.PI * 2; // 90° model offset to see the back

  // Chase Cam
  const chaseDist = state.keys.shift ? 20 : 25;
  const chaseHeight = 15;

  const orbitYaw = car.yaw;
  const camX = car.x - Math.sin(orbitYaw) * chaseDist;
  const camZ = car.z - Math.cos(orbitYaw) * chaseDist;
  const camY = carMesh.position.y + chaseHeight;

  camera.position.x += (camX - camera.position.x) * 5 * dt;
  camera.position.z += (camZ - camera.position.z) * 5 * dt;
  camera.position.y += (camY - camera.position.y) * 5 * dt;

  const lookX = carMesh.position.x;
  const lookY = carMesh.position.y + 4;
  camera.lookAt(lookX, lookY, carMesh.position.z);
}

function checkInteractables() {
  const proxyAlert = document.getElementById("proximity-alert");
  if (!proxyAlert) return;
  const DIST = 120;
  let nearest = null;
  let minDist = Infinity;
  for (const int of state.interactables) {
    const dx = int.x - state.car.x;
    const dz = int.z - state.car.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    if (dist < DIST && dist < minDist) { minDist = dist; nearest = int; }
  }
  state.activeInteractable = nearest;
  if (nearest) {
    proxyAlert.textContent = `Press 'E' to open ${nearest.name}`;
    proxyAlert.classList.remove("hidden");
  } else {
    proxyAlert.classList.add("hidden");
  }
}

function updateMinimap() {
  const w = minimap.width; const h = minimap.height; const pad = 12;
  minimapCtx.clearRect(0, 0, w, h);
  const scale = (w - pad * 2) / WORLD_SIZE;
  const cx = w / 2; const cz = h / 2;

  // Draw track
  if (typeof trackCurve !== 'undefined' && trackCurve) {
    minimapCtx.strokeStyle = "rgba(150,150,150,0.8)";
    minimapCtx.lineWidth = 4;
    minimapCtx.beginPath();
    const mapPts = trackCurve.getSpacedPoints(100);
    mapPts.forEach((pt, i) => {
      const px = cx + pt.x * scale;
      const pz = cz + pt.z * scale;
      if (i === 0) minimapCtx.moveTo(px, pz);
      else minimapCtx.lineTo(px, pz);
    });
    minimapCtx.closePath();
    minimapCtx.stroke();
  }

  // Draw billboards
  state.billboards.forEach(b => {
    minimapCtx.fillStyle = "#fcd34d";
    minimapCtx.beginPath();
    minimapCtx.arc(cx + b.x * scale, cz + b.z * scale, 1.5, 0, Math.PI * 2);
    minimapCtx.fill();
  });

  // Player
  const mx = cx + state.car.x * scale;
  const mz = cz + state.car.z * scale;
  minimapCtx.fillStyle = "#ef4444";
  minimapCtx.beginPath();
  minimapCtx.arc(mx, mz, 4, 0, Math.PI * 2);
  minimapCtx.fill();
}

function updateSpeedHUD() {
  if (!speedFill) return;
  const normalized = Math.min(Math.abs(state.car.velocity) / state.car.maxForward, 1);
  speedFill.style.width = `${normalized * 100}%`;
}

function loop() {
  if (!state.running) return;
  const dt = state.clock.getDelta();
  updateCar(dt);
  checkInteractables();
  updateSpeedHUD();
  updateMinimap();
  animateSocialIcons();
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

function animateSocialIcons() {
  const t = performance.now() / 1000;
  for (const entry of state.socialIconMeshes) {
    // Hanging motion in front/back axis (not left/right).
    entry.hangingGroup.rotation.x = Math.sin(t * 2.2 + entry.phase) * 0.08;
  }
}

function syncMovementButtons(canonicalKey) {
  const ids = MOVEMENT_BUTTON_IDS[canonicalKey] || [];
  const isActive = Boolean(state.keys[canonicalKey]);
  for (const id of ids) {
    const btn = document.getElementById(id);
    if (!btn) continue;
    btn.classList.toggle("active", isActive);
  }
}

function setMovementSource(sourceId, canonicalKey, isDown) {
  const activeSource = state.input.movementBySource[sourceId];
  if (isDown) {
    if (activeSource) return;
    state.input.movementBySource[sourceId] = canonicalKey;
    state.input.movementCounts[canonicalKey] += 1;
  } else {
    if (!activeSource) return;
    delete state.input.movementBySource[sourceId];
    state.input.movementCounts[activeSource] = Math.max(
      0,
      state.input.movementCounts[activeSource] - 1
    );
  }

  state.keys[canonicalKey] = state.input.movementCounts[canonicalKey] > 0;
  syncMovementButtons(canonicalKey);
}

function bindMovementButtons() {
  const buttons = document.querySelectorAll("[data-move-key]");
  buttons.forEach((btn) => {
    const canonicalKey = btn.dataset.moveKey;
    if (!canonicalKey || !MOVEMENT_BUTTON_IDS[canonicalKey]) return;

    const sourcePrefix = `btn:${btn.id || canonicalKey}`;
    btn.addEventListener("pointerdown", (e) => {
      if (!state.running && state.loaded) startGame();
      e.preventDefault();
      btn.setPointerCapture(e.pointerId);
      setMovementSource(`${sourcePrefix}:${e.pointerId}`, canonicalKey, true);
    });

    const release = (e) => {
      setMovementSource(`${sourcePrefix}:${e.pointerId}`, canonicalKey, false);
    };

    btn.addEventListener("pointerup", release);
    btn.addEventListener("pointercancel", release);
  });
}

function startGame() {
  splashScreen.classList.add("hidden");
  canvas.style.cursor = "none";
  state.running = true;
  state.clock.start();
  requestAnimationFrame(loop);
}

async function init() {
  try {
    await loadAssets();
    showLoading("Loading portfolio logic...");
    await loadPortfolioData();
    initThreeJS();
    renderer.render(scene, camera);
    updateMinimap();
    state.loaded = true;
    loadingScreen.classList.add("hidden");
    splashScreen.classList.remove("hidden");
  } catch (error) {
    loadingStatus.textContent = `Error: ${error.message}`;
    console.error(error);
  }
}

window.addEventListener("resize", () => {
  if (camera && renderer) {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }
});

canvas.addEventListener("click", () => {
  if (!state.running && state.loaded) {
    startGame();
  }
});

window.addEventListener("keydown", (e) => {
  const key = e.key.toLowerCase();
  const movementKey = MOVEMENT_KEY_MAP[key];
  if (!state.running && state.loaded) { startGame(); return; }
  if ((key === "e" || key === "enter") && state.activeInteractable) {
    window.open(state.activeInteractable.url, "_blank");
    return;
  }
  if (key === "shift") state.keys.shift = true;
  if (movementKey) {
    e.preventDefault();
    setMovementSource(`key:${key}`, movementKey, true);
  }
});

window.addEventListener("keyup", (e) => {
  const key = e.key.toLowerCase();
  const movementKey = MOVEMENT_KEY_MAP[key];
  if (key === "shift") state.keys.shift = false;
  if (movementKey) {
    e.preventDefault();
    setMovementSource(`key:${key}`, movementKey, false);
  }
});

bindMovementButtons();
init();
