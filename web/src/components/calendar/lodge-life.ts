import { fairyColors, notices } from "./lodge-magic";
import * as T from "three";
import type { Point, Workshop } from "./lodge-model";

// Keep these objects in the normal room pass and also expose them to the
// calendar foreground pass. Lantern embers and background dust stay in the room.
export const FAIRY_LAYER = 1;

// Place waypoints in the fixed camera's board plane, with real depth toward
// the viewer. The perspective projection then controls wing size and occlusion.
function fairyRoute(points: Point[]) {
  return new T.CatmullRomCurve3(
    points.map(([x, y, z]) => new T.Vector3(x * (1 - z / 1600), y * (1 - z / 1600), z)),
    true,
  );
}

function fairyRoutes() {
  return [
    // Cyan weaves between the book spines, the lantern and the brewing table.
    fairyRoute([
      [-510, 120, 255],
      [-620, 158, 95],
      [-754, 129, 104],
      [-706, 238, 245],
      [-597, 292, 420],
      [-512, 242, 382],
      [-489, 139, 245],
      [-601, 52, 115],
      [-728, 30, 145],
      [-752, -75, 355],
      [-615, -33, 642],
      [-523, -65, 704],
      [-460, -103, 418],
      [-498, 14, 206],
    ]),
    // Amber crosses above the lettering, sweeping past the lantern chains.
    fairyRoute([
      [-252, 366, 320],
      [-414, 387, 316],
      [-630, 366, 231],
      [-743, 291, 115],
      [-676, 258, 108],
      [-521, 274, 230],
      [-360, 371, 418],
      [-110, 401, 645],
      [151, 371, 709],
      [340, 372, 502],
      [429, 328, 292],
      [445, 207, 135],
      [394, 247, 256],
      [292, 368, 462],
      [54, 391, 344],
      [-96, 364, 186],
    ]),
    // Rose visits the clerk before slipping behind her to the right shelves.
    fairyRoute([
      [354, 143, 542],
      [393, 206, 629],
      [421, 278, 386],
      [573, 240, 300],
      [723, 166, 216],
      [754, 129, 103],
      [692, 79, 97],
      [745, 19, 203],
      [767, -86, 370],
      [711, -130, 247],
      [559, -50, 115],
      [395, 42, 143],
      [414, 192, 317],
      [358, 133, 507],
      [370, 34, 634],
      [403, -32, 558],
      [393, 51, 367],
    ]),
    // White makes a complete circuit, diving through the wreath at (628, 287, 150).
    fairyRoute([
      [335, -199, 127],
      [188, -316, 368],
      [-39, -368, 702],
      [-296, -324, 566],
      [-421, -213, 243],
      [-519, -60, 166],
      [-679, 14, 93],
      [-746, 129, 124],
      [-653, 206, 301],
      [-437, 342, 336],
      [-171, 386, 172],
      [77, 369, 230],
      [346, 396, 380],
      [595, 361, 350],
      [677, 324, 256],
      [693, 317, 150],
      [708, 299, 64],
      [743, 215, 66],
      [766, 136, 161],
      [717, 54, 127],
      [609, 12, 100],
      [449, -38, 95],
      [362, -97, 173],
    ]),
  ];
}

export function livingRoom(
  scene: T.Scene,
  kit: Workshop,
  lantern: T.Mesh,
  pet: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>,
  belt: T.Bone,
) {
  const { group, oval, strand, mesh } = kit;
  const updates: ((t: number) => void)[] = [];
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const c = canvas.getContext("2d")!;
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "white");
  g.addColorStop(0.36, "#ffffff72");
  g.addColorStop(1, "#ffffff00");
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  const mist = new T.CanvasTexture(canvas);
  function glow(
    parent: T.Object3D,
    x: number,
    y: number,
    z: number,
    size: number,
    color: string,
    opacity: number,
  ) {
    const node = new T.Sprite(
      new T.SpriteMaterial({ map: mist, color, opacity, depthWrite: false, blending: T.AdditiveBlending }),
    );
    node.position.set(x, y, z);
    node.scale.setScalar(size);
    parent.add(node);
    return node;
  }
  // Halo follows the waist even as the torso turns away from the camera.
  const violet = glow(belt, -0.054, 0.607, 0.11, 0.061, "#a349ff", 0.23);
  const rose = glow(belt, -0.03, 0.601, 0.117, 0.061, "#ff43ce", 0.21);
  updates.push((t) => {
    violet.material.opacity = 0.22 + 0.034 * Math.sin(2.36 * t);
    rose.material.opacity = 0.21 + 0.03 * Math.sin(2.36 * t + 1.64);
  });
  const glass = new T.MeshPhongMaterial({
    color: 0xd4a1ff,
    specular: 0xffffff,
    shininess: 48,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
  });
  const spark = new T.MeshBasicMaterial({ color: 0xfff6ce });
  function vapor(x: number, y: number, z: number, size: number, color: string) {
    const jar = group(scene, x, y, z);
    jar.scale.setScalar(size);
    glow(jar, 0, 74, 24, 98, color, 0.28);
    for (let i = 0; i < 17; i++) {
      const bubble = oval(jar, i % 3 ? glass : spark, 0, 0, 0, 1);
      const radius = 1.2 + (i % 4);
      updates.push((t) => {
        const u = (i * 0.167 + t * (0.45 + 0.053 * (i % 6))) % 1;
        bubble.position.set(Math.sin(i * 37 + u * 3) * (7 + u * 10), 93 + u * 90, Math.cos(i * 3) * 9 + 12);
        bubble.scale.setScalar(radius * Math.sin(Math.PI * u) ** 0.45);
      });
    }
    for (let i = 0; i < 19; i++) {
      const puff = glow(jar, 0, 0, 0, 40, i % 3 ? "#e1b9ff" : color, 0.2);
      updates.push((t) => {
        const u = (i / 19 + t * 0.39) % 1;
        puff.position.set(
          39 * u * Math.sin(8 * u - 2 * t) + 12 * Math.sin(11 * u + t),
          112 + 165 * u,
          6 + u * 26,
        );
        puff.scale.set(19 + 80 * u, 32 + 62 * u, 1);
        puff.material.opacity = 0.38 * (1 - u);
      });
    }
  }
  for (const s of [-1, 1]) {
    const x = s < 0 ? -363 : 320;
    const lamp = group(scene, x, 231, 555);
    lamp.scale.setScalar(0.77);
    const fixture = lantern.clone();
    fixture.scale.setScalar(178);
    fixture.position.y = -89;
    lamp.add(fixture);
    strand(
      lamp,
      "#422136",
      [
        [0, 87, 0],
        [0, 245, 0],
      ],
      3,
    );
    const halo = glow(lamp, 0, 0, 48, 262, "#ff8b29", 0.64);
    const light = new T.PointLight(0xffc48a, 1250, 1520, 1.15);
    lamp.add(light);
    updates.push((t) => {
      halo.material.opacity = 0.32 + 0.045 * Math.sin(7 * t + s);
      light.intensity = 1250 + 65 * Math.sin(5 * t + s);
      lamp.rotation.z = 0.02 * Math.sin(t + s);
    });
  }
  vapor(-466, -170, 459, 1, "#ff32ee");
  vapor(-381, -198, 459, 0.68, "#49ffff");
  // Sparkle along the front glass, where the liquid catches the lantern light.
  for (const [x, y, z, r] of [
    [-466, -140, 491, 41],
    [-382, -169, 482, 24],
  ]) {
    for (let i = 0; i < 13; i++) {
      const dot = glow(scene, 0, 0, 0, 6 + (i % 3), "#ffefff", 1);
      updates.push((t) => {
        const u = (t * (0.45 + 0.08 * (i % 4)) + i * 0.618) % 1;
        const dx = 0.47 * Math.sin(i * 37 + u * 1.8);
        const dy = 1.46 * u - 0.81;
        dot.position.set(x + r * dx, y + r * dy, z + r * 0.58 * Math.sqrt(1 - dx * dx - dy * dy));
        dot.material.opacity = Math.sin(Math.PI * u);
      });
    }
  }
  const purple = new T.PointLight(0xad40ff, 174, 850, 1.22);
  purple.position.set(-467, -109, 516);
  scene.add(purple);
  const aqua = new T.PointLight(0x51dfff, 125, 650, 1.25);
  aqua.position.set(-384, -155, 489);
  scene.add(aqua);
  for (const x of [-665, 665]) {
    const vials = new T.PointLight(0x9243ff, 390, 780, 1.24);
    vials.position.set(x, 8, 25);
    scene.add(vials);
  }

  const mouse = group(scene);
  // Increase the fur's reflectance under the existing lanterns.
  pet.material.side = T.DoubleSide;
  pet.material.color.multiplyScalar(2.3);
  pet.material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying vec3 mousePosition;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nmousePosition=position;",
      );
    shader.fragmentShader =
      "varying vec3 mousePosition;\n" +
      shader.fragmentShader.replace(
        "#include <normal_fragment_begin>",
        `
      #include <normal_fragment_begin>
      // Both sides of a strand belong to the same outward-facing coat.
      normal *= faceDirection;
      vec3 p=mousePosition;
      float coat=smoothstep(.055,.12,p.y)*(1.-smoothstep(.34,.41,p.y))*smoothstep(-.29,-.20,p.x);
      float detail=smoothstep(.16,.22,p.x)*(1.-smoothstep(.23,.28,p.x));
      float eye=smoothstep(.32,.36,p.x)*(1.-smoothstep(.405,.45,p.x))*(1.-smoothstep(.025,.052,abs(p.y-.296)));
      float fur=coat*(1.-max(eye,detail));
      vec3 velvet=mix(vec3(.91,.67,.50),vec3(.47,.265,.156),smoothstep(.115,.31,p.y));
      diffuseColor.rgb=mix(diffuseColor.rgb,velvet,fur*.82);
      normal=normalize(normal+vec3(.0,.26,.38)*coat);
    `,
      );
  };
  pet.material.customProgramCacheKey = () => "lodge-mouse";
  // The individual tufts have steep, conflicting normals. Blend their
  // lighting toward the underlying coat, preserving the ears and paws.
  const normals = pet.geometry.attributes.normal;
  const vertices = pet.geometry.attributes.position;
  const n = new T.Vector3(),
    coat = new T.Vector3();
  for (let k = 0; k < vertices.count; k++) {
    const x = vertices.getX(k),
      y = vertices.getY(k),
      z = vertices.getZ(k);
    const face = x > 0.23;
    coat
      .set(
        face ? (x - 0.327) * 0.72 : (x + 0.045) * 0.35,
        y - (face ? 0.277 : 0.196),
        z + (face ? 0.026 : x * 0.25),
      )
      .normalize();
    const coverage =
      T.MathUtils.smoothstep(y, 0.065, 0.14) *
      (1 - T.MathUtils.smoothstep(y, 0.339, 0.394)) *
      T.MathUtils.smoothstep(x, -0.28, -0.17);
    n.fromBufferAttribute(normals, k)
      .lerp(coat, 0.92 * coverage)
      .normalize();
    normals.setXYZ(k, n.x, n.y, n.z);
  }
  // Polished dark eyes with a small lantern reflection.
  for (const sign of [-1, 1]) {
    const x = sign === 1 ? 0.374 : 0.361,
      z = sign === 1 ? 0.054 : -0.12;
    oval(pet, new T.MeshPhongMaterial({ color: 0x170e14, shininess: 75 }), x, 0.293, z, 0.021, 0.023, 0.019);
    oval(pet, new T.MeshBasicMaterial({ color: 0xffebca }), x + 0.005, 0.301, z + sign * 0.017, 0.005);
  }
  pet.scale.setScalar(112);
  mouse.add(pet);
  // The paws run in diagonal pairs. Separate targets lift only the advancing
  // pair while the other stays planted on the rug.
  const paw = pet.geometry.attributes.position;
  const gait = Array.from({ length: 4 }, () => new Float32Array(paw.count * 3));
  for (let i = 0; i < paw.count; i++) {
    const x = paw.getX(i),
      y = paw.getY(i),
      z = paw.getZ(i);
    const foot = 1 - T.MathUtils.smoothstep(y, 0.025, 0.146);
    const pair = x > 0.08 === z > 0;
    gait[0][3 * i] = (pair ? 1 : -1) * foot * 0.077;
    gait[pair ? 1 : 2][3 * i + 1] = foot * 0.043;
    gait[3][3 * i + 2] = 0.127 * T.MathUtils.smoothstep(-x, 0.22, 0.48);
  }
  pet.geometry.morphTargetsRelative = true;
  pet.geometry.morphAttributes.position = gait.map((data) => new T.BufferAttribute(data, 3));
  pet.updateMorphTargets();
  const shadow = new T.Sprite(
    new T.SpriteMaterial({ map: mist, color: 0x190524, opacity: 0.84, depthWrite: false }),
  );
  shadow.scale.set(146, 20, 1);
  mouse.add(shadow);
  // Arrival, pause and facing changes happen independently of the gait.
  // Travel distance drives footfalls so the feet plant at every stop.
  const route = [
    [0, -88, 139],
    [1.38, 183, 189],
    [3.22, 183, 189],
    [5.54, -413, 141],
    [6.1, -413, 141],
    [7.82, -900, 163],
    [11.45, -900, 163],
    [14.18, -174, 168],
    [15.14, -174, 168],
    [15.96, -51, 198],
    [17.95, -51, 198],
    [21.45, 900, 156],
    [25.02, 900, 156],
    [28.18, 74, 146],
    [28.64, 74, 146],
    [29.65, -88, 139],
    [31.3, -88, 139],
  ];
  const distance = [0];
  for (let i = 1; i < route.length; i++)
    distance.push(distance[i - 1] + Math.abs(route[i][1] - route[i - 1][1]));
  updates.push((t) => {
    const clock = t % route[route.length - 1][0];
    const i = route.findIndex((row) => row[0] > clock);
    const [start, x, z] = route[i - 1];
    const [end, nextX, nextZ] = route[i];
    const u = (clock - start) / (end - start);
    // Short acceleration ramps with a steady scamper between them.
    const ramp = 0.19;
    const edge = Math.min(u, 1 - u);
    const eased = (edge < ramp ? (edge * edge) / (2 * ramp) : edge - ramp / 2) / (1 - ramp);
    const f = u < 0.5 ? eased : 1 - eased;
    const dx = nextX - x;
    const stride = Math.min(1, edge / ramp) * Math.min(1, Math.abs(dx) / (end - start) / 170);
    const step = (distance[i - 1] + Math.abs(dx) * f) * 0.105;
    const heading = (d: number) => (d < 0 ? Math.PI : 0);
    const turn = dx
      ? heading(dx)
      : T.MathUtils.lerp(
          heading(x - route[i - 2][1]),
          heading((route[i + 1] ?? route[1])[1] - x),
          T.MathUtils.smoothstep(u, 0.46, 0.94),
        );
    mouse.position.set(x + dx * f, -379, z + (nextZ - z) * f);
    mouse.rotation.y = turn + 0.14 * Math.sin(t * 5) * (1 - stride);
    const weights = pet.morphTargetInfluences!;
    weights[0] = Math.sin(step) * stride;
    weights[1] = Math.max(0, Math.cos(step)) * stride;
    weights[2] = Math.max(0, -Math.cos(step)) * stride;
    weights[3] = Math.sin(t * 4.5) * (0.32 + 0.68 * stride);
    pet.rotation.z = 0.051 * Math.sin(t * 6.7) * (1 - stride) + 0.024 * stride * Math.sin(2 * step);
    pet.position.y = 1.4 + 1.35 * stride * Math.sin(2 * step);
  });
  let destination = -1,
    delta = 0,
    instant = false;
  const visitors: (T.Vector3 | null)[] = [];
  const routes = fairyRoutes();
  const fairyLights = fairyColors.map(() => new T.Vector4(0, 0, 0, 0));
  for (let i = 0; i < 4; i++) {
    let approach = 0;
    const fairy = group(scene);
    const color = fairyColors[i];
    const wing = new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, depthWrite: false });
    const shimmer = new T.MeshBasicMaterial({
      color: 0xfff9ec,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    strand(
      fairy,
      shimmer,
      [
        [-1, 3, 0],
        [-1, -5, 0],
        [0, -14, 0],
      ],
      2.2,
      0.3,
    );
    oval(fairy, spark, 0, 3, 0, 4);
    oval(fairy, spark, 0, -5, 0, 3, 6, 3);
    const light = fairyLights[i];
    glow(fairy, 0, 0, 1, 150, color, 0.14);
    glow(fairy, 0, 0, 3, 78, color, 0.8);
    for (const s of [-1, 1]) {
      const hinge = group(fairy);
      oval(hinge, wing, s * 10, 10, 0, 6, 16, 2).rotation.z = -s * 0.72;
      oval(hinge, wing, s * 9, -5, 0, 4, 10, 2).rotation.z = s * 1.1;
      strand(
        hinge,
        shimmer,
        [
          [s * 2, 1, 2],
          [s * 9, 10, 2],
          [s * 20, 21, 1],
        ],
        0.92,
        0.1,
      );
      strand(
        hinge,
        shimmer,
        [
          [s * 2, 0, 2],
          [s * 7, -6, 2],
          [s * 17, -9, 1],
        ],
        0.8,
        0.1,
      );
      updates.push((t) => (hinge.rotation.y = s * (0.65 + 0.78 * Math.sin(23 * t + i))));
    }
    fairy.traverse((part) => part.layers.enable(FAIRY_LAYER));
    // Offset visits so only one fairy nests in a lantern at a time.
    const lampX = i === 0 ? -363 : 320;
    // Project the glow onto the glass from just in front of the lantern frame.
    const nest = new T.Vector3(lampX, 231, 555);
    const ember = glow(scene, lampX * 0.94, 217, 618, 120, color, 0);
    function visit(t: number) {
      if (i !== 0 && i !== 2) return 0;
      const age = (t + (i === 0 ? 14 : 5)) % 17;
      return T.MathUtils.smoothstep(age, 0, 1.12) * (1 - T.MathUtils.smoothstep(age, 2.48, 3.6));
    }
    const route = routes[i];
    const period = [17, 21, 17, 24][i];
    const landing = i === 3 ? new T.Vector3(-376, -191, 31) : new T.Vector3(notices[i] * 0.98, 183, 32);
    function flight(t: number, progress: number, orbit: T.Vector3) {
      // Wrap negative times too, for the first frame of the trailing sparks.
      route.getPoint(T.MathUtils.euclideanModulo(t, period) / period, orbit);
      orbit.y += 7 * Math.sin(4.6 * t + i) + 3 * Math.cos(7 * t);
      orbit.x += 6 * Math.sin(3.4 * t + i);
      const stop = visit(t);
      orbit.lerp(nest, stop);
      orbit.x += (i === 0 ? 1 : -1) * Math.sin(stop * Math.PI) * 31;
      orbit.z += Math.sin(stop * Math.PI) * 96;
      if (progress <= 0) return;
      const f = T.MathUtils.smoothstep(progress, 0, 1);
      const arc = Math.sin(f * Math.PI);
      if (i === 3) {
        // From above, approach along the left margin. From below, skim the lower edge.
        const high = T.MathUtils.smoothstep(orbit.y, -175, 20);
        const sideways = T.MathUtils.smoothstep(orbit.x, -480, 340);
        orbit.lerp(landing, f);
        orbit.x -= arc * high * sideways * 214;
        orbit.y += arc ** 0.65 * (high * 151 - 97);
      } else {
        orbit.lerp(landing, f);
        orbit.y += arc * 65;
      }
    }
    updates.push((t) => {
      const sign = destination === i ? 1 : -1;
      approach = T.MathUtils.clamp(approach + sign * (instant ? 1 : delta / (i === 3 ? 0.72 : 0.56)), 0, 1);
      flight(t, approach, fairy.position);
      const inside =
        T.MathUtils.smoothstep(visit(t), 0.76, 1) * (1 - T.MathUtils.smoothstep(approach, 0, 0.24));
      ember.material.opacity = inside * (0.88 + 0.12 * Math.sin(t * 10));
      // Perspective supplies most of the size change. Keep distant wings delicate
      // against the shelves and give the nearest passes a little more presence.
      const depthScale = 0.88 + 0.17 * T.MathUtils.smoothstep(fairy.position.z, 65, 700);
      const visible = (1 - 0.999 * inside) * (1 - 0.999 * T.MathUtils.smoothstep(approach, 0.66, 1));
      fairy.scale.setScalar(depthScale * visible);
      visitors[i] = visible > 0.85 && approach === 0 ? fairy.position : null;
      const { x, y, z } = fairy.position;
      const power = 1 + 0.045 * Math.sin(t * 4 + 2 * i);
      // The notice shader takes over when the fairy enters its emblem.
      light.set(x, y, z, power * (1 - 0.92 * T.MathUtils.smoothstep(approach, 0.52, 1)));
      const tangent = route.getTangent(T.MathUtils.euclideanModulo(t, period) / period);
      fairy.rotation.z = -0.46 * tangent.x * (1 - approach) + 0.1 * Math.sin(5 * t + i);
      fairy.rotation.y = 0.58 * Math.sin(t * 1.37 + i);
    });
    for (let j = 1; j < 12; j++) {
      const mote = mesh(scene, new T.OctahedronGeometry(2.3 - j * 0.14), spark);
      mote.layers.enable(FAIRY_LAYER);
      updates.push((t) => {
        const progress = approach - (destination === i ? 1 : -1) * j * 0.03 * Math.sin(approach * Math.PI);
        flight(t - j * 0.038, progress, mote.position);
        mote.scale.setScalar(
          (1 - T.MathUtils.smoothstep(visit(t - j * 0.038), 0.85, 1)) *
            (1 - T.MathUtils.smoothstep(progress, 0.7, 1)),
        );
        mote.position.y -= j * 2.2 + Math.sin(j * 11) * 6;
      });
    }
  }
  const dust = new T.BufferGeometry();
  const coords = new Float32Array(270);
  for (let i = 0; i < 90; i++) {
    coords.set([Math.sin(i * 13) * 720, Math.sin(i * 31) * 376, 65 + 230 * Math.cos(i * 7)], i * 3);
  }
  dust.setAttribute("position", new T.BufferAttribute(coords, 3));
  const pollen = new T.Points(
    dust,
    new T.PointsMaterial({
      size: 7,
      map: mist,
      color: 0xffcb72,
      transparent: true,
      opacity: 0.69,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  scene.add(pollen);
  updates.push((t) => {
    pollen.position.set(17 * Math.sin(t * 0.47), 22 * Math.cos(t * 0.57), 0);
    pollen.rotation.z = 0.045 * Math.sin(t * 0.37);
  });
  const trail = Array.from({ length: 22 }, (_, i) =>
    glow(scene, 0, 0, 0, 6 + (i % 5), i % 3 ? "#ffdb73" : "#fff8ce", 0),
  );
  const highlight = glow(scene, 0, 0, 0, 119, "#ffba33", 0);
  const animate = (
    t: number,
    pointer: { tip: T.Vector3; seal: T.Vector3; intensity: number },
    selected: number,
    dt: number,
    reduced: boolean,
  ) => {
    destination = selected;
    delta = dt;
    instant = reduced;
    updates.forEach((fn) => fn(t));
    const { tip, seal, intensity } = pointer;
    highlight.position.copy(seal);
    highlight.position.z += 11;
    highlight.material.opacity = intensity * 0.39;
    trail.forEach((sparkle, i) => {
      const f = (t * 1.32 + i / trail.length) % 1;
      const arc = Math.sin(Math.PI * f);
      sparkle.position.lerpVectors(tip, seal, f);
      sparkle.position.y += arc * (9 * Math.cos(i * 17 + t * 3) - 36);
      sparkle.position.z += 9;
      sparkle.material.opacity = intensity * arc * (0.73 + 0.26 * Math.sin(8 * t + i));
    });
  };
  return { animate, visitors, fairyLights };
}
