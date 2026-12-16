import { potionGlass, enchantedBoard, fairyLighting } from "./lodge-magic";
import * as T from "three";
import { lodgeBrand, lodgeParchment, plaidRunner } from "./lodge-finishes";
import { workshop } from "./lodge-model";
import { shopkeeper } from "./lodge-keeper";
import { FAIRY_LAYER, livingRoom } from "./lodge-life";

import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

type LodgeMesh = T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;

export async function loadModels(signal: AbortSignal) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return Promise.all(
    ["clerk", "pine", "slab", "iron", "mouse", "wreath"].map(async (name) => {
      const response = await fetch("/quest-board/" + name + ".glb", { signal });
      if (!response.ok) throw new Error("Missing model: " + name);
      const gltf = await loader.parseAsync(await response.arrayBuffer(), "");
      const mesh = gltf.scene.children[0];
      if (!(mesh instanceof T.Mesh) || !(mesh.material instanceof T.MeshStandardMaterial))
        throw new Error("Invalid model: " + name);
      if (name === "iron" || name === "pine") {
        // Only amber glass and saturated potion liquid emit light.
        mesh.material.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <emissivemap_fragment>",
            name === "iron"
              ? "totalEmissiveRadiance = diffuseColor.rgb * smoothstep(.26,.91,diffuseColor.r) * 1.35;"
              : "totalEmissiveRadiance = diffuseColor.rgb * smoothstep(.11,.48,diffuseColor.b - diffuseColor.g*.45) * .42;",
          );
          if (name === "pine") {
            shader.fragmentShader = shader.fragmentShader.replace(
              "#include <opaque_fragment>",
              `
              float bottle=smoothstep(.04,.19,diffuseColor.b-diffuseColor.r*.47);
              fairyGlass=max(bottle,clearGlass)*.84;
              float fresnel=pow(1.-abs(dot(normal,normalize(vViewPosition))),2.);
              float glint=pow(max(0.,dot(normal,normalize(vec3(-.46,.41,.79)))),63.);
              outgoingLight+=bottle*(vec3(.61,.75,.94)*(fresnel*.52+glint*.86)+diffuseColor.rgb*.15*abs(normal.y));
              #include <opaque_fragment>`,
            );
            // Keep the clear glass above the liquid from reading as opaque white.
            shader.fragmentShader = shader.fragmentShader.replace(
              "#include <color_fragment>",
              `
              #include <color_fragment>
              float clearGlass = smoothstep(.32,.72,min(diffuseColor.b,diffuseColor.g));
              diffuseColor.rgb *= mix(vec3(1.),vec3(.36,.38,.48),clearGlass);
            `,
            );
          }
        };
        mesh.material.customProgramCacheKey = () => name;
      }
      mesh.material.roughness = 0.73;
      return mesh as LodgeMesh;
    }),
  );
}

export function createLodge(
  canvas: HTMLCanvasElement,
  images: HTMLImageElement[],
  models: LodgeMesh[],
  foreground?: HTMLCanvasElement | null,
) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false });
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera((2 * Math.atan(941 / 3200) * 180) / Math.PI, 1672 / 941, 10, 3600);
  camera.position.z = 1600;
  const maps = images.map((image) => {
    const texture = new T.Texture(image);
    texture.colorSpace = T.SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
  });
  const [board, timber] = maps;
  const kit = workshop();
  const { box, mesh, oval } = kit;
  const wood = new T.MeshPhongMaterial({ map: timber, color: 0xcd8568, shininess: 12 });
  const iron = new T.MeshPhongMaterial({ color: 0x39312e, shininess: 19 });
  const rug = plaidRunner();
  scene.background = new T.Color("#090411");
  for (let i = -7; i < 8; i++) {
    box(scene, wood, i * 142, -402, 0, 140, 36, 1830);
  }
  const log = new T.CylinderGeometry(63, 63, 2100, 20);
  for (let i = -4; i <= 5; i++) {
    const beam = mesh(scene, log, wood, 0, i * 109, -238);
    beam.rotation.z = Math.PI / 2;
    beam.rotateY(i * 1.81);
  }
  box(scene, rug, 0, -382, 325, 785, 3, 850);
  for (const s of [-1, 1]) {
    box(scene, wood, s * 492, 65, -150, 68, 1030, 78);
    box(scene, wood, s * 956, 80, 30, 110, 1200, 1350);
    box(scene, wood, s * 390, -342, -53, 58, 100, 84);
  }
  const [clerk, cabinet, counter, lantern, mouse, wreath] = models;
  const brew = potionGlass(counter.material);
  const enchant = enchantedBoard(board);
  for (const side of [-1, 1]) {
    const shelf = cabinet.clone();
    if (side === 1) {
      shelf.material = cabinet.material.clone();
      shelf.material.color.setHex(0x887465);
      shelf.material.onBeforeCompile = cabinet.material.onBeforeCompile;
      shelf.material.customProgramCacheKey = cabinet.material.customProgramCacheKey;
      shelf.scale.x = -1;
    }
    shelf.scale.multiplyScalar(844);
    shelf.position.set(side * 709, -385, -106);
    shelf.rotation.y = -side * 0.31;
    scene.add(shelf);
  }
  wreath.scale.setScalar(203);
  wreath.position.set(628, 186, 150);
  wreath.rotation.y = -0.32;
  scene.add(wreath);
  counter.scale.setScalar(420);
  counter.position.set(-492, -384, 448);
  counter.rotation.y = 0.08;
  scene.add(counter);
  box(scene, wood, -45, 30, -42, 990, 745, 82);
  mesh(scene, new T.PlaneGeometry(970, 728), enchant.material, -45, 30, 0);
  for (const x of [-455, -222, -159, 71, 131, 364]) {
    for (const y of [201, -91]) oval(scene, iron, x, y, 1, 7, 7, 5);
  }
  // A branded plank and an inset sign for the daily event.
  const grain = board.clone();
  grain.repeat.set(0.3, 0.127);
  grain.offset.set(0.35, 0.126);
  // Replace the tree-painted header with a raised, branded timber sign.
  const heading = new T.MeshLambertMaterial({ map: grain, color: 0x8d543d });
  box(scene, wood, -45, 283, 5, 724, 122, 10);
  box(scene, heading, -45, 283, 12, 714, 113, 6);
  mesh(scene, new T.PlaneGeometry(625, 87), lodgeBrand(), -45, 283, 16);
  for (const x of [-382, 292]) for (const y of [247, 319]) oval(scene, iron, x, y, 17, 7, 7, 4);
  box(scene, new T.MeshLambertMaterial({ map: grain }), -45, -201, 2, 853, 157, 3);
  const { geometry, paper } = lodgeParchment(images[0]);
  mesh(scene, geometry, new T.MeshBasicMaterial({ color: 0x260c05 }), -45, -199, 6);
  enchant.lightNight(paper);
  mesh(scene, geometry, paper, -45, -193, 13);
  for (const x of [-452, 362]) for (const y of [-133, -253]) oval(scene, iron, x, y, 16, 6, 6, 4);
  // Hang the calendar just in front of the four notices. Its rippled surface
  // catches the same moving light as the notices, behind the clerk and fairies.
  const calendar = kit.group(scene, -45, -26, 23);
  calendar.visible = false;
  const sheet = lodgeParchment(images[0], true);
  mesh(calendar, sheet.geometry, new T.MeshBasicMaterial({ color: 0x270d07 }), 0, -6, -4);
  mesh(calendar, sheet.geometry, sheet.paper);
  for (const x of [-424, 424]) for (const y of [-241, 241]) oval(calendar, iron, x, y, 4, 6, 6, 4);
  const { actor, animate: keeper, pointer, belt } = shopkeeper(clerk);
  scene.add(actor);
  // Wrap direct light around curved surfaces without adding any ambient light.
  const wrapped = T.ShaderChunk.lights_physical_pars_fragment.replace(
    "reflectedLight.directDiffuse += irradiance * BRDF_Lambert",
    "reflectedLight.directDiffuse += pow(saturate((dot(geometryNormal,directLight.direction)+.46)/1.46),1.4) * directLight.color * BRDF_Lambert",
  );
  const { animate: life, visitors, fairyLights } = livingRoom(scene, kit, lantern, mouse, belt);
  const addFairyLight = fairyLighting(fairyLights);
  const lit = new Set<T.Material>();
  scene.traverse((node) => {
    if (!(node instanceof T.Mesh)) return;
    const material = node.material;
    if (
      !(
        material instanceof T.MeshStandardMaterial ||
        material instanceof T.MeshLambertMaterial ||
        material instanceof T.MeshPhongMaterial
      ) ||
      lit.has(material)
    )
      return;
    lit.add(material);
    const compile = material.onBeforeCompile.bind(material);
    const key = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      compile(shader, renderer);
      addFairyLight(shader);
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <lights_physical_pars_fragment>",
        wrapped,
      );
    };
    material.customProgramCacheKey = () => key + "-wrapped-fairies";
  });
  // Calendar buttons are real DOM controls. Render the same animated meshes
  // over their ink, cropped to the paper, without creating a second GL context.
  const overlay = foreground?.getContext("2d", { alpha: false });
  const fairyCamera = camera.clone();
  fairyCamera.layers.set(FAIRY_LAYER);
  const black = new T.Color(0);
  camera.updateMatrixWorld();
  const sheetCenter = calendar.position.clone().project(camera);
  const sheetScale = 1600 / (1600 - calendar.position.z);
  const width = (sheet.geometry.parameters.width * sheetScale) / 1672;
  const height = (sheet.geometry.parameters.height * sheetScale) / 941;
  const left = (1 + sheetCenter.x - width) / 2;
  const top = (1 - sheetCenter.y - height) / 2;
  function drawForeground() {
    if (!overlay) return;
    const w = overlay.canvas.width,
      h = overlay.canvas.height;
    const x = Math.round(canvas.width * left),
      y = Math.round(canvas.height * top);
    const background = scene.background;
    scene.background = black;
    renderer.setScissor(x, canvas.height - y - h, w, h);
    renderer.setScissorTest(true);
    renderer.render(scene, fairyCamera);
    overlay.drawImage(canvas, x, y, w, h, 0, 0, w, h);
    renderer.setScissorTest(false);
    scene.background = background;
  }
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0,
    previous = 0,
    selected = -1,
    visible = false,
    time = 0;
  let last = 0;
  function draw() {
    keeper(time, selected, visitors);
    const dt = time - last;
    last = time;
    life(time, pointer, selected, dt, media.matches);
    brew.value = enchant.clock.value = time;
    for (let i = 0; i < 4; i++) {
      const target = selected === i ? 1 : 0;
      const weight = media.matches ? 1 : 1 - Math.exp(-12 * dt);
      enchant.strength.setComponent(i, T.MathUtils.lerp(enchant.strength.getComponent(i), target, weight));
      enchant.burst.setComponent(i, Math.max(0, enchant.burst.getComponent(i) - dt * 2));
    }

    if (calendar.visible) drawForeground();
    renderer.render(scene, camera);
    if (!canvas.parentElement?.hasAttribute("data-rendered"))
      canvas.parentElement?.setAttribute("data-rendered", "");
  }
  function tick(now: number) {
    time += Math.min(0.1, Math.max(0, now - previous) * 0.001);
    previous = now;
    draw();
    if (!paused || enchant.burst.lengthSq() > 0) frame = requestAnimationFrame(tick);
  }
  let paused = false;
  function resume() {
    cancelAnimationFrame(frame);
    if ((paused && enchant.burst.lengthSq() === 0) || !visible || document.hidden) return;
    previous = performance.now();
    draw();
    if (!media.matches) frame = requestAnimationFrame(tick);
  }
  const resize = new ResizeObserver(() => {
    const w = Math.min(1672, Math.round(canvas.clientWidth * window.devicePixelRatio));
    if (!w) return;
    renderer.setSize(w, Math.round((w * 941) / 1672), false);
    if (overlay) {
      overlay.canvas.width = Math.round(canvas.width * width);
      overlay.canvas.height = Math.round(canvas.height * height);
    }
    resume();
  });
  const visibility = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    resume();
  });
  visibility.observe(canvas);
  resize.observe(canvas);
  media.addEventListener("change", resume);
  document.addEventListener("visibilitychange", resume);
  return {
    showCalendar(show: boolean) {
      calendar.visible = show;
      if (show) {
        selected = -1;
        enchant.strength.setScalar(0);
        enchant.burst.setScalar(0);
      }
      if (visible) draw();
    },
    pause(value: boolean) {
      paused = value;
      resume();
    },
    activate(index: number) {
      selected = index;
      enchant.strength.setComponent(index, 1);
      enchant.burst.setComponent(index, media.matches ? 0 : 1);
      draw();
    },
    select(index: number) {
      selected = index;
      if (media.matches && visible && !paused) draw();
    },
    dispose() {
      cancelAnimationFrame(frame);
      resize.disconnect();
      visibility.disconnect();
      media.removeEventListener("change", resume);
      document.removeEventListener("visibilitychange", resume);
      const resources = new Set<T.BufferGeometry | T.Material | T.Texture>(maps);
      scene.traverse((node) => {
        if (node instanceof T.Mesh || node instanceof T.Sprite || node instanceof T.Points) {
          resources.add(node.geometry);
          resources.add(node.material);
          if (node.material.map) resources.add(node.material.map);
        }
      });
      resources.forEach((r) => r.dispose());
      actor.skeleton.dispose();
      canvas.parentElement?.removeAttribute("data-rendered");
      renderer.dispose();
    },
  };
}
