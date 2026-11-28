// three.js draws the sky: one merged mesh per voxel chunk, the atlas from blocks.js, glowing gem
// pods, the Sky Gate portal, break particles and a held block in the corner. The camera carries the
// gravity flip as a roll, so a flipped walker really sees the sky under their boots.
//
// The whole scene is built from game files: the atlas and every glow are painted on canvases at
// boot, and the only script is the vendored three.js.

import { BLOCKS, paintAtlas, tileRect } from './blocks.js';
import { buildChunkGeometry, CHUNK, chunkKey } from './mesher.js';

const THREE = globalThis.THREE;

const SKY_DAY = { top: 0x2f5c96, horizon: 0x9cc8ee, ground: 0xe3f2fc };
const SKY_FLIP = { top: 0xc3a9ff, horizon: 0x7688bd, ground: 0x1d2b4a };

function makeGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.2, 'rgba(120,255,255,0.9)');
  grad.addColorStop(0.55, 'rgba(60,200,255,0.25)');
  grad.addColorStop(1, 'rgba(40,140,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return canvas;
}

function makeCloudTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 128);
  let seed = 9;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 26; i += 1) {
    const x = 30 + rand() * 196;
    const y = 50 + rand() * 46;
    const r = 12 + rand() * 26;
    const grad = ctx.createRadialGradient(x, y, 1, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,0.5)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return canvas;
}

export class Renderer {
  constructor(canvas, world) {
    this.canvas = canvas;
    this.world = world;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(74, 1, 0.05, 900);
    this.scene.add(this.camera);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x8fb6dd, 1);

    this.buildSky();
    this.buildVoidSea();
    this.buildLights();
    this.buildAtlas();
    this.buildChunks();
    this.buildCrystals();
    this.buildGate();
    this.buildParticles();
    this.buildHighlight();
    this.buildHeldBlock();

    this.flipMix = 0;
    this.time = 0;
    this.shotMode = false;
    // Colours are lerped every frame; keep one instance of each rather than building them anew.
    this.palette = {
      dayTop: new THREE.Color(SKY_DAY.top),
      flipTop: new THREE.Color(SKY_FLIP.top),
      dayHorizon: new THREE.Color(SKY_DAY.horizon),
      flipHorizon: new THREE.Color(SKY_FLIP.horizon),
      dayGround: new THREE.Color(SKY_DAY.ground),
      flipGround: new THREE.Color(SKY_FLIP.ground),
      dayHemiGround: new THREE.Color(0x5d6a94),
      flipHemiGround: new THREE.Color(0x7b6fa8),
    };
    this.resize();
    globalThis.addEventListener('resize', () => this.resize());
  }

  /** Swap in a freshly generated world: new chunks, gems and gate, same renderer. */
  setWorld(world) {
    for (const mesh of this.chunks.values()) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
    }
    this.chunks.clear();
    for (const entry of this.crystalMeshes) {
      this.scene.remove(entry.group);
      entry.core.geometry.dispose();
      entry.core.material.dispose();
      entry.sprite.material.dispose();
    }
    this.crystalMeshes = [];
    if (this.portal) {
      this.scene.remove(this.portal);
      this.portal.geometry.dispose();
      this.portal.material.dispose();
      this.portal = null;
    }
    if (this.gateHalo) {
      this.scene.remove(this.gateHalo);
      this.gateHalo.material.map?.dispose();
      this.gateHalo.material.dispose();
      this.gateHalo = null;
    }
    if (this.gateLabel) {
      this.scene.remove(this.gateLabel);
      this.gateLabel.material.map?.dispose();
      this.gateLabel.material.dispose();
      this.gateLabel = null;
    }
    this.world = world;
    this.buildChunks();
    this.buildCrystals();
    this.buildGate();
    this.time = 0;
    this.flipMix = 0;
    this.highlight.visible = false;
  }

  resize() {
    const width = this.canvas.clientWidth || globalThis.innerWidth;
    const height = this.canvas.clientHeight || globalThis.innerHeight;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  buildSky() {
    const uniforms = {
      topColor: { value: new THREE.Color(SKY_DAY.top) },
      horizonColor: { value: new THREE.Color(SKY_DAY.horizon) },
      groundColor: { value: new THREE.Color(SKY_DAY.ground) },
      flip: { value: 0 },
    };
    this.skyUniforms = uniforms;
    const material = new THREE.ShaderMaterial({
      uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 groundColor;
        uniform float flip;
        varying vec3 vDir;
        void main() {
          float h = normalize(vDir).y;
          // flip bends the gradient so the bright band sits below the horizon when gravity does.
          float band = mix(h, -h, flip);
          vec3 low = mix(groundColor, horizonColor, smoothstep(-0.55, 0.06, band));
          vec3 col = mix(low, topColor, smoothstep(0.0, 0.78, band));
          float glow = pow(max(0.0, dot(normalize(vDir), normalize(vec3(-0.45, 0.55, -0.7)))), 24.0);
          col += vec3(1.0, 0.86, 0.66) * glow * 0.55;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(460, 24, 16), material);
    dome.frustumCulled = false;
    this.scene.add(dome);

    // Stars, faint by day and doubled when the sky is flipped.
    const positions = [];
    const colors = [];
    const rand = (() => {
      let s = 1234;
      return () => {
        s = (s * 16807) % 2147483647;
        return s / 2147483647;
      };
    })();
    for (let i = 0; i < 420; i += 1) {
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(1 - rand() * 1.4);
      const r = 420;
      positions.push(Math.sin(phi) * Math.cos(theta) * r, Math.cos(phi) * r, Math.sin(phi) * Math.sin(theta) * r);
      const b = 0.6 + rand() * 0.4;
      colors.push(b, b, b * 1.1);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    starGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    this.stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ size: 2.4, vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false, fog: false }),
    );
    this.scene.add(this.stars);

    // Far cloud banks under the islands, for depth.
    const cloudTexture = new THREE.CanvasTexture(makeCloudTexture());
    this.cloudTexture = cloudTexture;
    const bankGeo = new THREE.PlaneGeometry(150, 55);
    const bankMat = new THREE.MeshBasicMaterial({
      map: cloudTexture, transparent: true, opacity: 0.32, depthWrite: false, fog: false,
    });
    this.banks = new THREE.Group();
    for (let i = 0; i < 9; i += 1) {
      const plate = new THREE.Mesh(bankGeo, bankMat);
      plate.position.set(-150 + (i % 3) * 130 + (i * 37) % 60, -55 - (i % 3) * 20, -170 + Math.floor(i / 3) * 150);
      plate.rotation.z = (i * 0.7) % 1;
      this.banks.add(plate);
    }
    this.scene.add(this.banks);
  }

  buildVoidSea() {
    // A pale cloud sea far below the isles: it gives the empty sky a floor and a sense of height.
    const texture = new THREE.CanvasTexture(makeCloudTexture());
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(5, 5);
    const material = new THREE.MeshBasicMaterial({
      map: texture, transparent: true, opacity: 0.34, depthWrite: false, fog: false, color: 0xdbe9ff,
    });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), material);
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -58;
    this.scene.add(sea);
    this.voidSea = sea;
    this.voidSeaTexture = texture;
  }

  buildLights() {
    const hemi = new THREE.HemisphereLight(0xd9ecff, 0x5d6a94, 1.15);
    this.scene.add(hemi);
    this.hemi = hemi;
    const sun = new THREE.DirectionalLight(0xfff0d6, 1.25);
    sun.position.set(-70, 110, -90);
    this.scene.add(sun);
    this.sun = sun;
  }

  buildAtlas() {
    const canvas = paintAtlas();
    const texture = new THREE.CanvasTexture(canvas);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    texture.colorSpace = THREE.SRGBColorSpace;
    this.atlas = texture;
    this.blockMaterial = new THREE.MeshLambertMaterial({ map: texture, vertexColors: true });
  }

  buildChunks() {
    this.chunks = new Map();
    const visible = new Set();
    for (const key of this.world.blocks.keys()) {
      const [x, y, z] = key.split(',').map(Number);
      const cx = Math.floor(x / CHUNK);
      const cy = Math.floor(y / CHUNK);
      const cz = Math.floor(z / CHUNK);
      visible.add(chunkKey(cx, cy, cz));
    }
    for (const key of visible) {
      this.rebuildChunkKey(key);
    }
  }

  rebuildChunkKey(key) {
    const [cx, cy, cz] = key.split(',').map(Number);
    const geometry = buildChunkGeometry(this.world, cx, cy, cz);
    const existing = this.chunks.get(key);
    if (existing) {
      this.scene.remove(existing);
      existing.geometry.dispose();
      this.chunks.delete(key);
    }
    if (!geometry) return;
    const mesh = new THREE.Mesh(geometry, this.blockMaterial);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.scene.add(mesh);
    this.chunks.set(key, mesh);
  }

  /** Rebuild the chunk holding (x,y,z) and any neighbour chunk the block sits on the edge of. */
  rebuildAround(x, y, z) {
    const cx = Math.floor(x / CHUNK);
    const cy = Math.floor(y / CHUNK);
    const cz = Math.floor(z / CHUNK);
    const lx = x - cx * CHUNK;
    const ly = y - cy * CHUNK;
    const lz = z - cz * CHUNK;
    const xs = lx === 0 ? [cx - 1, cx] : lx === CHUNK - 1 ? [cx, cx + 1] : [cx];
    const ys = ly === 0 ? [cy - 1, cy] : ly === CHUNK - 1 ? [cy, cy + 1] : [cy];
    const zs = lz === 0 ? [cz - 1, cz] : lz === CHUNK - 1 ? [cz, cz + 1] : [cz];
    for (const ax of xs) for (const ay of ys) for (const az of zs) this.rebuildChunkKey(chunkKey(ax, ay, az));
  }

  buildCrystals() {
    if (!this.glowTexture) this.glowTexture = new THREE.CanvasTexture(makeGlowTexture());
    const glow = this.glowTexture;
    this.crystalMeshes = [];
    for (const crystal of this.world.crystals) {
      const group = new THREE.Group();
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.4, 0),
        new THREE.MeshBasicMaterial({ color: 0x8ff9ff, transparent: true, opacity: 0.95 }),
      );
      core.scale.set(0.85, 1.5, 0.85);
      group.add(core);
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glow, color: 0x7ff6ff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }),
      );
      sprite.scale.set(1.3, 1.3, 1);
      group.add(sprite);
      group.position.set(crystal.x, crystal.y, crystal.z);
      this.scene.add(group);
      this.crystalMeshes.push({ group, core, sprite, crystal });
    }
  }

  buildGate() {
    const gate = this.world.gate;
    const uniforms = { time: { value: 0 }, open: { value: 0 }, flip: { value: 0 }, fade: { value: 0.7 } };
    this.gateUniforms = uniforms;
    const material = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform float time;
        uniform float open;
        uniform float flip;
        uniform float fade;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv - 0.5;
          p.y = p.y * 0.9;
          float r = length(p * vec2(1.0, 1.35));
          float swirl = sin(r * 26.0 - time * 2.4 + atan(p.y, p.x) * 3.0);
          float ring = smoothstep(0.42, 0.1, r);
          float edge = smoothstep(0.5, 0.34, r) * smoothstep(0.1, 0.2, r);
          // Past the flip the portal cools to violet, as if seen from the far side of the sky.
          vec3 deep = mix(vec3(0.16, 0.62, 0.92), vec3(0.38, 0.34, 0.95), flip);
          vec3 bright = mix(vec3(0.72, 1.0, 1.0), vec3(0.86, 0.78, 1.0), flip);
          vec3 col = mix(deep, bright, 0.5 + 0.5 * swirl);
          float a = (0.10 + 0.26 * open) * ring + (0.22 + 0.55 * open) * edge;
          a *= 0.7 + 0.3 * sin(time * 3.0 + vUv.y * 9.0);
          gl_FragColor = vec4(col, a * fade);
        }`,
    });
    const portal = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 4.7), material);
    portal.position.set(gate.x, gate.y + 0.4, gate.z + 1.02);
    portal.renderOrder = 5;
    this.scene.add(portal);
    this.portal = portal;

    // A sign of light above the arch that brightens as the crystals come in.
    const haloTexture = new THREE.CanvasTexture(makeGlowTexture());
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: haloTexture, color: 0x8f7bff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.55 }),
    );
    halo.position.set(gate.x, gate.y + 4.2, gate.z + 0.4);
    halo.scale.set(7, 3.2, 1);
    this.scene.add(halo);
    this.gateHalo = halo;

    // An in-world name for the arch, so the goal is legible from across the island.
    const label = document.createElement('canvas');
    label.width = 512;
    label.height = 128;
    const ctx = label.getContext('2d');
    ctx.font = '700 58px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(120,240,255,0.95)';
    ctx.shadowBlur = 22;
    ctx.fillStyle = '#eaffff';
    ctx.fillText('SKY GATE', 256, 64);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(140,220,255,0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(6, 22, 500, 84);
    const labelTexture = new THREE.CanvasTexture(label);
    labelTexture.colorSpace = THREE.SRGBColorSpace;
    const labelSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: labelTexture, transparent: true, depthWrite: false, opacity: 0.95 }),
    );
    labelSprite.position.set(gate.x, gate.y + 6.4, gate.z + 0.6);
    labelSprite.scale.set(7.4, 1.85, 1);
    labelSprite.visible = true;
    this.scene.add(labelSprite);
    this.gateLabel = labelSprite;
  }

  buildParticles() {
    const capacity = 420;
    const geometry = new THREE.BoxGeometry(0.16, 0.16, 0.16);
    const material = new THREE.MeshBasicMaterial({ vertexColors: false });
    this.particles = new THREE.InstancedMesh(geometry, material, capacity);
    this.particles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < capacity; i += 1) {
      this.particles.setMatrixAt(i, zero);
      this.particles.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.particles.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.particles.frustumCulled = false;
    this.scene.add(this.particles);
    this.particleState = Array.from({ length: capacity }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 1 }));
    this.particleCursor = 0;
    this.particleCapacity = capacity;
    this.dummy = new THREE.Object3D();
    this.zeroMatrix = zero;
  }

  burst(x, y, z, colorHex, count, dirY, strength = 3.6) {
    const color = new THREE.Color(colorHex);
    for (let i = 0; i < count; i += 1) {
      const index = this.particleCursor;
      this.particleCursor = (this.particleCursor + 1) % this.particleCapacity;
      const p = this.particleState[index];
      p.life = 0.45 + Math.random() * 0.55;
      p.max = p.life;
      p.x = x + (Math.random() - 0.5) * 0.7;
      p.y = y + (Math.random() - 0.5) * 0.7;
      p.z = z + (Math.random() - 0.5) * 0.7;
      p.vx = (Math.random() - 0.5) * strength;
      p.vy = (Math.random() - 0.2) * strength * 0.9 - dirY * 1.4;
      p.vz = (Math.random() - 0.5) * strength;
      p.size = 0.6 + Math.random() * 0.9;
      this.particles.setColorAt(index, color);
    }
    this.particles.instanceColor.needsUpdate = true;
  }

  updateParticles(dt, dirY) {
    const d = this.dummy;
    for (let i = 0; i < this.particleCapacity; i += 1) {
      const p = this.particleState[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vy -= 18 * dirY * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const scale = p.life <= 0 ? 0 : Math.max(0.01, p.size * Math.min(1, p.life / p.max + 0.2));
      d.position.set(p.x, p.y, p.z);
      d.rotation.set(p.life * 5, p.life * 3, 0);
      d.scale.setScalar(scale);
      d.updateMatrix();
      this.particles.setMatrixAt(i, d.matrix);
      if (p.life <= 0) this.particles.setMatrixAt(i, this.zeroMatrix);
    }
    this.particles.instanceMatrix.needsUpdate = true;
  }

  buildHighlight() {
    const geometry = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.005, 1.005, 1.005));
    const material = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 });
    this.highlight = new THREE.LineSegments(geometry, material);
    this.highlight.visible = false;
    this.scene.add(this.highlight);
  }

  setHighlight(hit, mining = 0) {
    if (!hit) {
      this.highlight.visible = false;
      return;
    }
    this.highlight.visible = true;
    this.highlight.position.set(hit.block.x + 0.5, hit.block.y + 0.5, hit.block.z + 0.5);
    // The outline warms from white to gold as a block gives way under the pick.
    const progress = Math.min(1, Math.max(0, mining));
    this.highlight.material.color.setRGB(1, 1 - progress * 0.18, 1 - progress * 0.62);
    this.highlight.material.opacity = 0.62 + progress * 0.3;
  }

  buildHeldBlock() {
    const geometry = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    const material = new THREE.MeshLambertMaterial({ map: this.atlas });
    this.held = new THREE.Mesh(geometry, material);
    this.held.position.set(0.43, -0.34, -0.84);
    this.held.rotation.set(0.18, -0.62, 0.08);
    this.camera.add(this.held);
    this.heldUv = geometry.attributes.uv;
    this.heldBlockId = -1;
  }

  setHeldBlock(id) {
    if (this.heldBlockId === id) return;
    this.heldBlockId = id;
    const def = BLOCKS[id];
    if (!def || !def.tiles) return;
    const uv = this.heldUv;
    const faceTiles = [def.tiles[1], def.tiles[1], def.tiles[0], def.tiles[2], def.tiles[1], def.tiles[1]];
    for (let face = 0; face < 6; face += 1) {
      const rect = tileRect(faceTiles[face]);
      const verts = [[0, 0], [1, 0], [1, 1], [0, 1]];
      for (let v = 0; v < 4; v += 1) {
        const [u, w] = verts[v];
        uv.setXY(face * 4 + v, rect.u0 + u * (rect.u1 - rect.u0), rect.v0 + (1 - w) * (rect.v1 - rect.v0));
      }
    }
    uv.needsUpdate = true;
  }

  update(dt, player, hit, crystalsCollected, options = {}) {
    this.time += dt;
    const target = player.flipped ? 1 : 0;
    this.flipMix += (target - this.flipMix) * Math.min(1, dt * 4.5);
    const u = this.skyUniforms;
    u.flip.value = this.flipMix;
    const palette = this.palette;
    u.topColor.value.lerpColors(palette.dayTop, palette.flipTop, this.flipMix);
    u.horizonColor.value.lerpColors(palette.dayHorizon, palette.flipHorizon, this.flipMix);
    u.groundColor.value.lerpColors(palette.dayGround, palette.flipGround, this.flipMix);
    this.stars.material.opacity = 0.18 + this.flipMix * 0.5;
    this.banks.rotation.y = Math.sin(this.time * 0.02) * 0.05;
    this.banks.position.y = this.flipMix * 40;
    // Turned over, the sun sinks toward the horizon and the fill light rises: the island bellies a
    // flipped walker builds on stay readable, without the sky going flat and dark.
    this.sun.intensity = 1.25 - this.flipMix * 0.12;
    this.sun.position.set(-70, 110 - this.flipMix * 165, -90);
    this.hemi.intensity = 1.15 + this.flipMix * 0.3;
    this.hemi.groundColor.lerpColors(palette.dayHemiGround, palette.flipHemiGround, this.flipMix);

    if (options.orbit) {
      // The title screen drifts around Home Isle while the world lives behind it.
      const angle = this.time * 0.075 + 0.7;
      this.camera.position.set(Math.cos(angle) * 58, 44 + Math.sin(this.time * 0.25) * 2.5, Math.sin(angle) * 58);
      this.camera.lookAt(0, 30, -4);
      this.held.visible = false;
    } else {
      const eye = player.eye();
      this.camera.position.set(eye.x, eye.y + player.eyeLift, eye.z);
      this.camera.rotation.set(player.pitch, player.yaw, player.roll, 'YXZ');
      this.held.visible = !player.dead && !player.won && !options.frozen && !this.shotMode;
      // A slight bob keeps the held block moving with the walk.
      this.held.position.y = -0.34 + Math.sin(player.walkTime * 2.4) * 0.008;
      this.setHeldBlock(player.block);
    }

    for (const { group, core, sprite, crystal } of this.crystalMeshes) {
      group.visible = !crystal.collected;
      if (crystal.collected) continue;
      const bob = Math.sin(this.time * 1.8 + crystal.bob) * 0.16;
      group.position.y = crystal.y + bob;
      group.rotation.y = this.time * 1.2 + crystal.bob;
      core.rotation.z = this.time * 0.8;
      // A slow breath on the glow makes a gem easy to spot against a busy underside.
      const pulse = 1 + Math.sin(this.time * 2.6 + crystal.bob) * 0.08;
      sprite.scale.set(1.3 * pulse, 1.3 * pulse, 1);
    }

    this.portal.visible = true;
    this.gateUniforms.time.value = this.time;
    const openness = Math.min(1, crystalsCollected / 12);
    this.gateUniforms.open.value = openness;
    this.gateUniforms.flip.value = this.flipMix;
    this.gateUniforms.fade.value = 0.55 + openness * 0.45;
    this.gateHalo.material.opacity = 0.25 + openness * 0.65 + Math.sin(this.time * 2.2) * 0.05 * openness;
    // Grow the halo with the gate while keeping its wide, arch-shaped proportions.
    const haloScale = 6 + openness * 3;
    this.gateHalo.scale.set(haloScale, haloScale * 0.46, 1);

    this.setHighlight(hit, options.mining ?? 0);
    this.updateParticles(dt, player.flipped ? 1 : -1);
    if (this.voidSea) this.voidSeaTexture.offset.set(this.time * 0.003, this.time * 0.0016);
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}

