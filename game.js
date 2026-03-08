import * as CANNON from 'https://cdn.jsdelivr.net/npm/cannon-es@0.20.0/dist/cannon-es.js';

const canvas = document.getElementById('game-canvas');
let scene, camera, renderer, world;
let vehicle;
let chassisMesh, wheelMeshes = [];
const objectsToUpdate = [];

const keys = { w: false, a: false, s: false, d: false, space: false, shift: false };
const keyMap = { w: 'w', a: 'a', s: 's', d: 'd', arrowup: 'w', arrowleft: 'a', arrowdown: 's', arrowright: 'd', ' ': 'space', shift: 'shift' };

window.addEventListener('keydown', (e) => {
  const k = keyMap[e.key.toLowerCase()];
  if (k) keys[k] = true;
});
window.addEventListener('keyup', (e) => {
  const k = keyMap[e.key.toLowerCase()];
  if (k) keys[k] = false;
});

function init() {
  // Three.js SCENE
  scene = new THREE.Scene();
  scene.background = new THREE.Color('#8cd6ed');
  scene.fog = new THREE.Fog('#8cd6ed', 50, 300);

  camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 1000);
  camera.position.set(0, 40, 60);

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding;

  // LIGHTS
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.65);
  scene.add(ambientLight);

  const dirLight = new THREE.DirectionalLight(0xffffff, 0.85);
  dirLight.position.set(40, 60, 40);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.width = 2048;
  dirLight.shadow.mapSize.height = 2048;
  dirLight.shadow.camera.near = 0.5;
  dirLight.shadow.camera.far = 150;
  const d = 80;
  dirLight.shadow.camera.left = -d;
  dirLight.shadow.camera.right = d;
  dirLight.shadow.camera.top = d;
  dirLight.shadow.camera.bottom = -d;
  dirLight.shadow.bias = -0.001;
  scene.add(dirLight);

  // CANNON WORLD
  world = new CANNON.World();
  world.gravity.set(0, -9.82, 0);
  world.broadphase = new CANNON.SAPBroadphase(world);
  
  // Materials
  const defaultMaterial = new CANNON.Material('default');
  const wheelMaterial = new CANNON.Material('wheel');
  
  const wheelGroundContact = new CANNON.ContactMaterial(defaultMaterial, wheelMaterial, {
    friction: 5.0, // Hugely increased friction between wheels and ground
    restitution: 0,
    contactEquationStiffness: 1000,
  });
  world.addContactMaterial(wheelGroundContact);

  // GROUND
  const groundShape = new CANNON.Box(new CANNON.Vec3(500, 1, 500));
  const groundBody = new CANNON.Body({
    mass: 0,
    material: defaultMaterial,
    shape: groundShape,
    position: new CANNON.Vec3(0, -1, 0)
  });
  world.addBody(groundBody);

  const texLoader = new THREE.TextureLoader();
  const groundGeometry = new THREE.PlaneGeometry(1000, 1000, 64, 64);
  const groundMesh = new THREE.Mesh(
    groundGeometry,
    new THREE.MeshStandardMaterial({ 
      color: '#e2dcc1', // beautiful beige/sand color
      roughness: 0.9,
      metalness: 0.1
    })
  );
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.receiveShadow = true;
  scene.add(groundMesh);

  // Decorative trees/cylinders to make it look "Bruno Simon like"
  createDecorations();

  // CHASSIS
  const chassisWidth = 1.2;
  const chassisHeight = 0.5;
  const chassisLength = 2.4;
  
  const chassisShapeInfo = new CANNON.Box(new CANNON.Vec3(chassisWidth, chassisHeight, chassisLength));
  const chassisBody = new CANNON.Body({ mass: 1500, material: defaultMaterial }); // Made very heavy
  chassisBody.angularDamping = 0.8; // Reduce arbitrary flipping
  
  // Entirely lock the physics body from rotating in pitch (X) and roll (Z).
  // Y remains 1 to allow steering (yaw).
  chassisBody.angularFactor.set(0, 1, 0); 
  
  // Offset the physics box up significantly (+Y) to place the physical center of mass very low.
  // This effectively locks out the lever arm that engine torque uses to lift the front of the car.
  chassisBody.addShape(chassisShapeInfo, new CANNON.Vec3(0, 0.8, 0));
  
  chassisBody.position.set(55, 4, 0); // Start on the ring road
  
  // Chassis Visual
  const chassisGroup = new THREE.Group();
  
  // Main body
  const bodyMaterial = new THREE.MeshStandardMaterial({ color: '#ff6259', roughness: 0.3 });
  const chassisVisual = new THREE.Mesh(
    new THREE.BoxGeometry(chassisWidth * 2, chassisHeight * 2, chassisLength * 2),
    bodyMaterial
  );
  chassisVisual.castShadow = true;
  chassisVisual.receiveShadow = true;
  
  // Cabin
  const cabinVisual = new THREE.Mesh(
    new THREE.BoxGeometry(chassisWidth * 1.8, chassisHeight * 1.4, chassisLength * 1.1),
    new THREE.MeshStandardMaterial({ color: '#f1f1f1', roughness: 0.1, transparent: true, opacity: 0.9 })
  );
  cabinVisual.position.set(0, chassisHeight * 1.5, -0.3);
  cabinVisual.castShadow = true;
  
  // Headlights
  const headlightMat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffeeaa', emissiveIntensity: 0.5 });
  const hl1 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.1), headlightMat);
  hl1.position.set(0.6, 0, chassisLength + 0.05);
  const hl2 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.1), headlightMat);
  hl2.position.set(-0.6, 0, chassisLength + 0.05);

  // Taillights
  const tailMat = new THREE.MeshStandardMaterial({ color: '#ff0000', emissive: '#ff0000', emissiveIntensity: 0.5 });
  const tl1 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.1), tailMat);
  tl1.position.set(0.6, 0.2, -chassisLength - 0.05);
  const tl2 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.1), tailMat);
  tl2.position.set(-0.6, 0.2, -chassisLength - 0.05);

  chassisGroup.add(chassisVisual, cabinVisual, hl1, hl2, tl1, tl2);
  scene.add(chassisGroup);
  
  chassisMesh = chassisGroup;

  // VEHICLE
  vehicle = new CANNON.RaycastVehicle({
    chassisBody: chassisBody,
    indexRightAxis: 0,
    indexUpAxis: 1,
    indexForwardAxis: 2
  });

  const wheelOptions = {
    radius: 0.5,
    directionLocal: new CANNON.Vec3(0, -1, 0),
    suspensionStiffness: 500, // Extremely rigid suspension
    suspensionRestLength: 0.5,
    frictionSlip: 4.0, // Allow slight drift but maintain control
    dampingRelaxation: 15.0,
    dampingCompression: 15.0,
    maxSuspensionForce: 500000,
    rollInfluence: 0.0, // Totally stop the car from rolling over when turning hard
    axleLocal: new CANNON.Vec3(-1, 0, 0),
    chassisConnectionPointLocal: new CANNON.Vec3(1, 0, 1),
    maxSuspensionTravel: 0.1, // Even less travel to stop the nose lifting
    customSlidingRotationalSpeed: -30,
    useCustomSlidingRotationalSpeed: true
  };

  const wheelX = chassisWidth + 0.3; // slightly wider stance
  const wheelZ = chassisLength - 0.6;
  const wheelY = -chassisHeight + 0.1; // lower chassis relative to wheels

  // Front Left
  wheelOptions.chassisConnectionPointLocal.set(-wheelX, wheelY, wheelZ);
  vehicle.addWheel(wheelOptions);
  
  // Front Right
  wheelOptions.chassisConnectionPointLocal.set(wheelX, wheelY, wheelZ);
  vehicle.addWheel(wheelOptions);
  
  // Back Left
  wheelOptions.chassisConnectionPointLocal.set(-wheelX, wheelY, -wheelZ);
  vehicle.addWheel(wheelOptions);
  
  // Back Right
  wheelOptions.chassisConnectionPointLocal.set(wheelX, wheelY, -wheelZ);
  vehicle.addWheel(wheelOptions);

  vehicle.addToWorld(world);

  // Wheel Visuals & Bodies
  const wheelGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.4, 20);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelMatThree = new THREE.MeshStandardMaterial({ color: '#333', roughness: 0.8 });
  
  // To see wheel rotation visually better, add a rim
  const rimGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.42, 10);
  rimGeo.rotateZ(Math.PI / 2);
  const rimMat = new THREE.MeshStandardMaterial({ color: '#ddd', roughness: 0.3 });

  vehicle.wheelInfos.forEach(() => {
    const wheelGroup = new THREE.Group();
    const tire = new THREE.Mesh(wheelGeo, wheelMatThree);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    tire.castShadow = true;
    wheelGroup.add(tire, rim);
    
    scene.add(wheelGroup);
    wheelMeshes.push(wheelGroup);
  });

  // BUILD ROAD
  createRoad();

  window.addEventListener('resize', onResize);
}

function createDecorations() {
  const treeMat = new THREE.MeshStandardMaterial({ color: '#7ab87d', roughness: 0.6 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#7d5c4b', roughness: 0.8 });

  for(let i=0; i<60; i++) {
    let r = 20 + Math.random() * 80;
    
    // Avoid spawning trees on the road (road ring is 40 to 70)
    if (r > 32 && r < 78) {
      r = Math.random() > 0.5 ? 15 + Math.random() * 15 : 78 + Math.random() * 30;
    }
    
    const theta = Math.random() * Math.PI * 2;
    const x = Math.cos(theta) * r;
    const z = Math.sin(theta) * r;
    
    // Some simple stylistic "bubble trees"
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 2, 8), trunkMat);
    trunk.position.y = 1;
    trunk.castShadow = true;
    group.add(trunk);

    const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(2 + Math.random(), 1), treeMat);
    leaves.position.y = 3 + Math.random();
    leaves.castShadow = true;
    group.add(leaves);

    // subtle rotation
    leaves.rotation.set(Math.random(), Math.random(), Math.random());

    scene.add(group);
  }
}

function createRoad() {
  const roadMat = new THREE.MeshStandardMaterial({ color: '#2a2a2a', roughness: 0.8 });
  
  // A simple circular track (Ring)
  const roadGeo = new THREE.RingGeometry(40, 70, 64);
  roadGeo.rotateX(-Math.PI / 2);
  
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.position.y = 0.05; // slightly above ground to prevent z-fighting
  roadMesh.receiveShadow = true;
  
  scene.add(roadMesh);
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

const clock = new THREE.Clock();
let oldTime = 0;

function tick() {
  requestAnimationFrame(tick);

  const elapsedTime = clock.getElapsedTime();
  const deltaTime = elapsedTime - oldTime;
  oldTime = elapsedTime;

  // Input
  // Bruno Simon style arcade tuning
  const baseEngineForce = 12000; // Increased to handle the 1500 mass
  const engineForce = keys.shift ? baseEngineForce * 2.0 : baseEngineForce; // x2 Boost when shift is pressed
  const maxSteerVal = 0.65; // Back down steering angle so it isn't twitchy
  const breakForce = 1500;

  if (keys.w) {
    vehicle.applyEngineForce(-engineForce, 0); // Front Right
    vehicle.applyEngineForce(-engineForce, 1); // Front Left
    vehicle.applyEngineForce(-engineForce, 2); // Back Left
    vehicle.applyEngineForce(-engineForce, 3); // Back Right
  } else if (keys.s) {
    vehicle.applyEngineForce(engineForce, 0);
    vehicle.applyEngineForce(engineForce, 1);
    vehicle.applyEngineForce(engineForce, 2);
    vehicle.applyEngineForce(engineForce, 3);
  } else {
    vehicle.applyEngineForce(0, 0);
    vehicle.applyEngineForce(0, 1);
    vehicle.applyEngineForce(0, 2);
    vehicle.applyEngineForce(0, 3);
  }

  // Forcefully zero out any angular velocity for pitch and roll
  vehicle.chassisBody.angularVelocity.x = 0; 
  vehicle.chassisBody.angularVelocity.z = 0;
  
  // Explicitly reset the physical rotation to keep the car perfectly flat.
  // We extract the current Y rotation (steering) and re-apply it with 0 pitch and roll.
  const euler = new CANNON.Vec3();
  vehicle.chassisBody.quaternion.toEuler(euler);
  vehicle.chassisBody.quaternion.setFromEuler(0, euler.y, 0);

  // Strong artificial downforce
  const speed = vehicle.chassisBody.velocity.length();
  const downforce = new CANNON.Vec3(0, -speed * 8, 0); 
  vehicle.chassisBody.applyLocalForce(downforce, new CANNON.Vec3(0, 0, 0));

  if (keys.a) {
    vehicle.setSteeringValue(maxSteerVal, 0);
    vehicle.setSteeringValue(maxSteerVal, 1);
  } else if (keys.d) {
    vehicle.setSteeringValue(-maxSteerVal, 0);
    vehicle.setSteeringValue(-maxSteerVal, 1);
  } else {
    vehicle.setSteeringValue(0, 0);
    vehicle.setSteeringValue(0, 1);
  }

  if (keys.space) {
    vehicle.setBrake(breakForce, 0);
    vehicle.setBrake(breakForce, 1);
    vehicle.setBrake(breakForce, 2);
    vehicle.setBrake(breakForce, 3);
  } else {
    vehicle.setBrake(0, 0);
    vehicle.setBrake(0, 1);
    vehicle.setBrake(0, 2);
    vehicle.setBrake(0, 3);
  }

  // Step physics
  world.step(1 / 60, deltaTime, 3);

  // Manual transform copy for wheels
  for (let i = 0; i < vehicle.wheelInfos.length; i++) {
      vehicle.updateWheelTransform(i);
      const t = vehicle.wheelInfos[i].worldTransform;
      wheelMeshes[i].position.copy(t.position);
      wheelMeshes[i].quaternion.copy(t.quaternion);
  }

  // Update chassis visual
  chassisMesh.position.copy(vehicle.chassisBody.position);
  chassisMesh.quaternion.copy(vehicle.chassisBody.quaternion);

  // Update obstacles
  objectsToUpdate.forEach(obj => {
    obj.mesh.position.copy(obj.body.position);
    obj.mesh.quaternion.copy(obj.body.quaternion);
  });

  // Camera Follow
  const targetPos = new THREE.Vector3().copy(chassisMesh.position);
  // Smooth isometric offset
  const offset = new THREE.Vector3(25, 25, 30);
  const idealPos = targetPos.clone().add(offset);
  
  camera.position.lerp(idealPos, 0.08); // smooth damp

  // Look directly at chassis but slightly higher up
  const lookPos = targetPos.clone().add(new THREE.Vector3(0, 2, 0));
  camera.lookAt(lookPos);

  renderer.render(scene, camera);
}

init();
tick();


