import * as T from "three";
import { notices } from "./lodge-magic";
import { expression } from "./lodge-expression";

// The clerk GLB is a one-unit-tall A pose, with feet at y=0. Joint positions
// and the separation between sleeves and bodice are specific to this mesh.
export function shopkeeper(source: T.Mesh) {
  const bones: T.Bone[] = [];
  function joint(parent: T.Bone | null, x: number, y: number, z = 0) {
    const bone = new T.Bone();
    bone.position.set(x, y, z);
    parent?.add(bone);
    bones.push(bone);
    return bone;
  }
  const root = joint(null, 0, 0);
  const spine = joint(root, 0, 0.67);
  const head = joint(spine, 0, 0.177);
  const arms = [-1, 1].map((side) => {
    const shoulder = joint(spine, side * 0.082, 0.119, 0.005);
    const elbow = joint(shoulder, side * 0.051, -0.111, 0.014);
    const wrist = joint(elbow, side * 0.071, -0.11, 0.019);
    return { shoulder, elbow, wrist };
  });

  // Interpolate the elbow over a small curved section of the actual arm.
  // Linear skinning directly between two rotated bones collapses the crease.
  const radius = 0.013;
  const divisions = 6;
  const hinges = arms.map(({ shoulder, elbow, wrist }) => {
    const upper = elbow.position.clone().normalize(),
      lower = wrist.position.clone().normalize();
    const axis = upper.clone().add(lower).normalize();
    const center = shoulder.position.clone().add(elbow.position).add(spine.position);
    const controls = Array.from({ length: divisions - 1 }, (_, j) => {
      const f = (j + 1) / divisions;
      const before = upper.clone().multiplyScalar(-radius * (1 - f) ** 2);
      const after = lower.clone().multiplyScalar(radius * f * f);
      const offset = before.clone().add(after);
      const p = elbow.position.clone().add(offset);
      const bone = joint(shoulder, p.x, p.y, p.z);
      return { bone, f, before, after };
    });
    const path = [shoulder, ...controls.map((c) => c.bone), elbow].map((b) => bones.indexOf(b));
    return { axis, center, controls, elbow, path };
  });
  const section = new T.Vector3(),
    surfaceNormal = new T.Vector3();
  const geo = source.geometry;
  const pos = geo.attributes.position;
  const indices = new Uint16Array(4 * pos.count);
  const weights = new Float32Array(4 * pos.count);
  const { smoothstep } = T.MathUtils;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i);
    // Taper across the forearm's local cross-section. Preserve length and
    // fade out through the cuff so the palm and fingers keep their shape.
    const side = Math.sign(x);
    const dx = Math.abs(x) - 0.127;
    const dy = 0.69 - y;
    const along = 0.534 * dx + 0.845 * dy;
    const radial = 0.845 * dx - 0.534 * dy;
    if (along > 0.022 && along < 0.15 && Math.abs(radial) < 0.033) {
      const taper = 0.31 * smoothstep(along, 0.016, 0.094) * (1 - smoothstep(along, 0.112, 0.15));
      const inset = taper * (radial - 0.001);
      const z = pos.getZ(i);
      pos.setXYZ(i, x - side * 0.845 * inset, y - 0.534 * inset, z - taper * (z - 0.017 - 0.145 * along));
    }
    const arm = x < 0 ? 3 : 6;
    const { axis, center, path } = hinges[x < 0 ? 0 : 1];
    section.fromBufferAttribute(pos, i).sub(center);
    const distance = section.dot(axis);
    section.addScaledVector(axis, -distance);
    const width = section.length();
    if (Math.abs(distance) < 0.053 && width < 0.027) {
      // Narrow at the hinge. The fuller part of the forearm begins
      // below the joint and tapers toward the cuff.
      const mix = (1 - smoothstep(Math.abs(distance), 0.029, 0.053)) * 0.95;
      const targetRadius =
        0.0107 +
        0.0027 * smoothstep(-distance, 0.003, 0.044) +
        0.00185 * smoothstep(distance, 0.006, 0.026) -
        0.0027 * smoothstep(distance, 0.026, 0.056);
      if (width > 0.001) {
        section.normalize();
        const correction = (targetRadius - width) * mix;
        pos.setXYZ(
          i,
          pos.getX(i) + correction * section.x,
          pos.getY(i) + correction * section.y,
          pos.getZ(i) + correction * section.z,
        );
        surfaceNormal.fromBufferAttribute(geo.attributes.normal, i).lerp(section, mix).normalize();
        geo.attributes.normal.setXYZ(i, surfaceNormal.x, surfaceNormal.y, surfaceNormal.z);
      }
      const lane = T.MathUtils.clamp((distance / radius + 1) * 0.5, 0, 1) * divisions;
      const k = Math.min(divisions - 1, Math.floor(lane));
      indices.set([path[k], path[k + 1], 0, 0], i * 4);
      weights.set([1 - (lane - k), lane - k, 0, 0], i * 4);
      continue;
    }
    const sleeveEdge = Math.min(0.17, 0.061 + Math.max(0, 0.755 - y) * 0.49);
    const armWeight =
      smoothstep(Math.abs(x), sleeveEdge - 0.011, sleeveEdge + 0.009 + 0.004 * smoothstep(y, 0.705, 0.73)) *
      (1 - smoothstep(y, 0.79, 0.83)) *
      smoothstep(y, 0.42, 0.46);
    const top = smoothstep(y, 0.638, 0.722);
    if (armWeight > 0) {
      const elbow = smoothstep(y - 0.53 * (Math.abs(x) - 0.138), 0.646, 0.712);
      const wrist = smoothstep(y - 0.4 * (Math.abs(x) - 0.204), 0.552, 0.587);
      // In the waist transition the wrist has no influence. Keep both
      // torso weights here so crossing the sleeve boundary cannot snap.
      if (wrist === 1) {
        indices.set([0, 1, arm, arm + 1], 4 * i);
        weights.set(
          [(1 - top) * (1 - armWeight), top * (1 - armWeight), armWeight * elbow, armWeight * (1 - elbow)],
          4 * i,
        );
        continue;
      }
      indices.set([0, arm, arm + 1, arm + 2], 4 * i);
      weights.set(
        [1 - armWeight, armWeight * elbow, armWeight * (wrist - elbow), armWeight * (1 - wrist)],
        4 * i,
      );
    } else {
      const neck = smoothstep(y, 0.835, 0.86);
      indices.set([0, 1, 2, 0], 4 * i);
      weights.set([1 - top, top - neck, neck, 0], 4 * i);
    }
  }
  geo.setAttribute("skinIndex", new T.Uint16BufferAttribute(indices, 4));
  geo.setAttribute("skinWeight", new T.Float32BufferAttribute(weights, 4));
  // The eyelids and lashes share the face mesh. Compress each eye toward
  // the lower lash line, leaving the brows, nose and hair stationary.
  const blinkShape = new Float32Array(3 * pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    const dx = Math.abs(x) - 0.024;
    const dy = y - (x < 0 ? 0.908 : 0.912);
    const weight =
      (1 - smoothstep(Math.abs(dx), 0.01, 0.017)) *
      (1 - smoothstep(Math.abs(dy), 0.008, 0.015)) *
      smoothstep(z, 0.04, 0.047);
    blinkShape[i * 3 + 1] = weight * (0.12 * dx - 0.003 - dy) * 0.94;
    blinkShape[i * 3 + 2] = weight * (0.055 - Math.abs(x) * 0.14 - z) * 0.66;
  }
  // Three takes the sample first, unlike GLSL. Confine each expression
  // to its feature so opposite brow motions cannot split the torso.
  const falloff = (distance: number, inner: number, outer: number) =>
    1 - smoothstep(Math.abs(distance), inner, outer);
  const smile = new Float32Array(3 * pos.count);
  const brow = new Float32Array(3 * pos.count);
  const curiosity = new Float32Array(3 * pos.count);
  const cheeks = new Float32Array(3 * pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    const dx = Math.abs(x);
    if (y < 0.86 || y > 0.94 || dx > 0.042 || z <= 0.036) continue;
    const front = smoothstep(z, 0.036, 0.047);
    const mouth = front * falloff(dx, 0.008, 0.022) * falloff(y - 0.88, 0.003, 0.011);
    smile[i * 3] = mouth * x * 0.135;
    smile[i * 3 + 1] =
      mouth * (0.0038 * smoothstep(dx, 0.002, 0.013) - 0.00165 * (1 - smoothstep(y, 0.875, 0.88)));
    smile[i * 3 + 2] = mouth * 0.0014;

    const browY = y - (x < 0 ? 0.923 : 0.927);
    brow[i * 3 + 1] =
      front * 0.0029 * falloff(dx - 0.023, 0.009, 0.017) * falloff(browY, 0.002, 0.007) * (x < 0 ? 1 : 0.61);

    const skin = smoothstep(z, 0.04, 0.047);
    const cheek = skin * falloff(dx - 0.022, 0.004, 0.018) * falloff(y - 0.894, 0.003, 0.015);
    cheeks[3 * i + 1] = 0.0016 * cheek;
    cheeks[3 * i + 2] = 0.0013 * cheek;
    const corner = skin * falloff(dx - 0.011, 0.002, 0.012) * falloff(y - 0.881, 0.002, 0.009);
    const browLift = skin * falloff(dx - 0.022, 0.006, 0.017) * falloff(browY, 0.002, 0.009);
    const side = 2 * smoothstep(x, -0.006, 0.006) - 1;
    curiosity[3 * i + 1] = side * (0.0013 * corner + 0.0024 * browLift);
    curiosity[3 * i] = 0.0008 * corner;
  }
  // Only the free ends of the bob and the hem respond to body movement.
  const followThrough = new Float32Array(3 * pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i);
    const lock =
      smoothstep(Math.abs(x), 0.032, 0.045) * (1 - smoothstep(y, 0.846, 0.9)) * smoothstep(y, 0.822, 0.842);
    followThrough[i * 3] = lock * 0.0045;
    followThrough[i * 3 + 2] = lock * x * 0.052;
    if (y < 0.45 && y > 0.17) {
      const drape = smoothstep(y, 0.17, 0.25) * (1 - smoothstep(y, 0.25, 0.45));
      followThrough[i * 3] = 0.006 * drape;
      followThrough[i * 3 + 2] = Math.sin(72 * x) * 0.003 * drape;
    }
  }
  // Curl the three outer fingers into the palm, retaining the index finger.
  const point = new Float32Array(3 * pos.count);
  const halfCurl = new Float32Array(3 * pos.count);
  const curledNormals = new Float32Array(3 * pos.count);
  const foldedPoint = new Float32Array(3 * pos.count);
  const foldedArc = new Float32Array(3 * pos.count);
  const foldedNormals = new Float32Array(3 * pos.count);
  const relaxed = new Float32Array(3 * pos.count);
  const releaseIndex = new Float32Array(3 * pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    if (Math.abs(x) < 0.19 || y < 0.46 || y > 0.548) continue;
    const bend = smoothstep(0.548 - y, 0, 0.065) * smoothstep(Math.abs(x), 0.19, 0.211);
    const flex = bend * (1 - 0.66 * smoothstep(z, 0.036, 0.055));
    relaxed[i * 3] = -Math.sign(x) * 0.013 * flex;
    relaxed[i * 3 + 1] = 0.004 * flex;
    if (x > 0) continue;
    releaseIndex[i * 3] = -relaxed[i * 3];
    releaseIndex[i * 3 + 1] = -relaxed[i * 3 + 1];
    // The index occupies the frontmost strip of this mesh. Curl the
    // remaining fingers about the knuckle and two successive finger joints.
    const index = smoothstep(z, 0.051, 0.055);
    const curl = (1 - index) * smoothstep(-x, 0.206, 0.215);
    // The two longer reaches show the palm in profile. Close the knuckles
    // against the palm and lay the thumb across the folded middle finger.
    for (const compact of [false, true]) {
      const shape = compact ? foldedPoint : point;
      const arc = compact ? foldedArc : halfCurl;
      const normals = compact ? foldedNormals : curledNormals;
      const grip = (compact ? 1.04 : 0.92) - (compact ? 0.07 : 0.16) * smoothstep(z, 0.03, 0.05);
      const knuckleX = -0.22 - (compact ? 0.004 : 0.007) * smoothstep(z, 0.03, 0.048);
      let fx = x,
        fy = y,
        hx = x,
        hy = y,
        rotation = 0;
      for (const [height, angle] of [
        [0.504, compact ? 0.99 : 0.68],
        [0.516, compact ? 1.42 : 1.24],
        [0.532, compact ? 1.3 : 0.86],
      ]) {
        const flex = angle * grip * curl * (1 - smoothstep(y, height - 0.004, height + 0.004));
        rotation += flex;
        const px = knuckleX + 0.19 * (height - 0.532);
        const dx = fx - px,
          dy = fy - height;
        fx = px + dx * Math.cos(flex) - dy * Math.sin(flex);
        fy = height + dx * Math.sin(flex) + dy * Math.cos(flex);
        // Preserve the arc around each joint between open and pointing poses.
        const half = flex / 2,
          ax = hx - px,
          ay = hy - height;
        hx = px + ax * Math.cos(half) - ay * Math.sin(half);
        hy = height + ax * Math.sin(half) + ay * Math.cos(half);
      }
      arc[i * 3] = hx - (x + fx) / 2;
      arc[i * 3 + 1] = hy - (y + fy) / 2;
      const nx = geo.attributes.normal.getX(i),
        ny = geo.attributes.normal.getY(i);
      normals[3 * i] = nx * (Math.cos(rotation) - 1) - ny * Math.sin(rotation);
      normals[3 * i + 1] = nx * Math.sin(rotation) + ny * (Math.cos(rotation) - 1);
      const thumb =
        smoothstep(x, -0.218, -0.205) * smoothstep(z, 0.052, 0.061) * (1 - smoothstep(y, 0.524, 0.546));
      shape[i * 3] = fx - x + (compact ? 0.009 : 0.004) * thumb;
      const extend = index * (1 - smoothstep(y, 0.5, 0.534)) * smoothstep(-x, 0.214, 0.223);
      shape[i * 3 + 1] = fy - y + (compact ? 0.003 : 0.007) * thumb - 0.005 * extend;
      const squeeze = (0.037 - z) * 0.18 - 0.002 * smoothstep(z, 0.035, 0.041);
      shape[i * 3 + 2] = -0.016 * thumb + (compact ? squeeze * curl * (1 - smoothstep(y, 0.512, 0.536)) : 0);
    }
  }
  geo.morphTargetsRelative = true;
  geo.morphAttributes.position = [
    blinkShape,
    smile,
    brow,
    followThrough,
    point,
    curiosity,
    cheeks,
    relaxed,
    releaseIndex,
    halfCurl,
    foldedPoint,
    foldedArc,
  ].map((shape) => new T.BufferAttribute(shape, 3));
  const stationary = new T.BufferAttribute(new Float32Array(3 * pos.count), 3);
  geo.morphAttributes.normal = geo.morphAttributes.position.map((_, index) =>
    index === 4
      ? new T.BufferAttribute(curledNormals, 3)
      : index === 10
        ? new T.BufferAttribute(foldedNormals, 3)
        : stationary,
  );
  const actor = new T.SkinnedMesh(geo, source.material);
  actor.add(root);
  actor.bind(new T.Skeleton(bones));
  // Scale around the joints after binding, letting the existing wrist
  // weights blend into the cuffs and preserving the fingertip target.
  for (const { wrist } of arms) wrist.scale.setScalar(0.76);
  const vialLight = new T.PointLight(0xd438ff, 35, 105, 1.32);
  vialLight.position.set(-0.041, 0.605, 0.121);
  root.add(vialLight);
  const face = expression(source.material as T.MeshStandardMaterial);
  actor.frustumCulled = false;
  actor.castShadow = true;
  actor.receiveShadow = true;
  actor.scale.setScalar(922);
  actor.position.set(427, -743, 329);
  actor.rotation.y = -0.38;
  // Critically damped joints keep velocity when the user changes targets.
  // Eyes move first, then head, shoulders, forearm and fingers settle in turn.
  let lastTime = 0;
  function follower(rate: number) {
    let value = 0,
      velocity = 0;
    return (goal: number, dt: number) => {
      const offset = value - goal;
      const impulse = velocity + rate * offset;
      const decay = Math.exp(-rate * dt);
      value = goal + (offset + impulse * dt) * decay;
      velocity = (velocity - rate * impulse * dt) * decay;
      return value;
    };
  }
  const eyes = follower(40),
    turn = follower(18),
    lean = follower(13);
  const reach = follower(13.5),
    hand = follower(26),
    aim = follower(15),
    lowerAim = follower(13);
  const soften = follower(8),
    lookUp = follower(32);
  let active = -1,
    started = 0,
    lastTarget = 0,
    lifted = 0,
    leftAt = -Infinity;
  const [left] = arms;
  // Directions in the space of the dress. The arms pass around the belt
  // before the hands come together, even if a gesture interrupts the pose.
  const armAxes = arms.map(({ elbow, wrist }, i) => [
    elbow.position.clone().normalize(),
    wrist.position.clone().normalize(),
    new T.Vector3(i ? 0.024 : -0.024, -0.069, 0.006).normalize(),
  ]);
  const localRotation = new T.Quaternion();
  const restDirection = new T.Vector3();
  function align(bone: T.Bone, axis: T.Vector3, parent: T.Quaternion, x: number, y: number, z: number) {
    bone.quaternion.copy(parent).invert();
    localRotation.setFromUnitVectors(axis, restDirection.set(x, y, z).normalize());
    bone.quaternion.multiply(localRotation);
  }
  // Solve a two-link chain around a wrist target in dress coordinates.
  // Keep the bend on the outside of the waist as the hands rise together.
  const start = new T.Vector3(),
    line = new T.Vector3(),
    bend = new T.Vector3();
  const goal = new T.Vector3(),
    handDir = new T.Vector3(),
    elbowRotation = new T.Quaternion();
  const twist = new T.Quaternion();
  const restingUpper = new T.Quaternion(),
    restingLower = new T.Quaternion(),
    restingHand = new T.Quaternion();
  const reachUpper = new T.Quaternion(),
    reachLower = new T.Quaternion(),
    reachHand = new T.Quaternion();
  const inverse = new T.Quaternion();
  const midForearm = new T.Quaternion();
  const vertical = new T.Vector3(0, 1, 0);
  const midWrist = new T.Quaternion().setFromUnitVectors(armAxes[0][2], armAxes[0][1]);
  function solve(i: number, roll: number, handRoll: number, opening: number, outward = 0) {
    const { shoulder, elbow, wrist } = arms[i];
    const [upper, lower, fingers] = armAxes[i];
    const side = i ? 1 : -1;
    start.copy(shoulder.position).applyQuaternion(spine.quaternion).add(spine.position);
    const a = elbow.position.length(),
      b = wrist.position.length();
    line.subVectors(goal, start);
    const length = line.length();
    const limit = a + b - 0.002;
    const d = length < limit - 0.029 ? length : limit - 0.029 * Math.exp(-(length - limit + 0.029) / 0.029);
    line.normalize();
    const along = (a * a - b * b + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, a * a - along * along));
    bend.set(side * (0.78 * (1 - opening) + outward), -1, outward - 0.08 * (1 - opening));
    bend.addScaledVector(line, -bend.dot(line)).setLength(h).addScaledVector(line, along);
    align(shoulder, upper, spine.quaternion, bend.x, bend.y, bend.z);
    // Share forearm roll with the upper arm to avoid twisting the elbow seam.
    const share = roll * 0.38;
    shoulder.rotateOnAxis(upper, share);
    localRotation.multiply(twist.setFromAxisAngle(upper, share));
    bend.negate().addScaledVector(line, d);
    align(elbow, lower, localRotation, bend.x, bend.y, bend.z);
    elbow.rotateOnAxis(lower, roll);
    elbowRotation.copy(localRotation).multiply(twist.setFromAxisAngle(lower, roll));
    // Limit palm flexion relative to the solved forearm. Keep roll separate.
    bend.normalize();
    handDir.normalize();
    const flex = bend.angleTo(handDir);
    const limitFlex = 0.57 - 0.34 * opening;
    const angle = limitFlex * Math.tanh(flex / limitFlex);
    handDir
      .lerp(bend, 1 - Math.sin(angle) / Math.max(0.00001, Math.sin(angle) + Math.sin(flex - angle)))
      .normalize();
    align(wrist, fingers, elbowRotation, handDir.x, handDir.y, handDir.z);
    wrist.rotateOnAxis(fingers, handRoll);
  }
  const pointer = { tip: new T.Vector3(), seal: new T.Vector3(), intensity: 0 };
  const sin = Math.sin;
  const eyePosition = new T.Vector3();
  // Read the upper center of each page independently of the pointing hand.
  const signs = [...notices.map((x) => new T.Vector3(x, 107, 0)), new T.Vector3(-45, -154, 13)];
  const sight = new T.Vector3();
  const lookAcross = follower(37),
    lookDown = follower(35);
  const neckYaw = follower(16),
    neckPitch = follower(15);
  const offsetToFairy = new T.Vector3();
  const eyeYaw = follower(32),
    eyePitch = follower(30);
  const headYaw = follower(10),
    headPitch = follower(9);
  let watching = -1,
    glanceStart = 0,
    glanceEnd = 0,
    nextLook = 0.32;
  function watchVisitors(t: number, dt: number, visitors: readonly (T.Vector3 | null)[], busy: boolean) {
    // Measure from the resting face each frame so a glance cannot feed back into itself.
    head.localToWorld(eyePosition.set(0, 0.062, 0.06));
    if (busy) nextLook = t + 0.85;
    if (watching >= 0) {
      const target = visitors[watching];
      if (
        busy ||
        !target ||
        t >= glanceEnd ||
        target.distanceTo(eyePosition) > 355 ||
        target.z < eyePosition.z - 112
      ) {
        watching = -1;
      }
    }
    if (!busy && watching < 0 && t >= nextLook) {
      // Lock onto one visible pass. Ignore fairies hidden behind her shoulders.
      let closest = 295;
      for (const [index, target] of visitors.entries()) {
        if (!target || target.z < eyePosition.z - 56) continue;
        const distance = target.distanceTo(eyePosition);
        if (distance < closest) {
          watching = index;
          closest = distance;
        }
      }
      if (watching >= 0) {
        glanceStart = t;
        glanceEnd = t + 1.08 + 0.26 * sin(t * 2.4 + watching);
        nextLook = glanceEnd + 4.05 + 1.1 * sin(t * 1.7);
      }
    }
    let x = 0,
      y = 0;
    const target = visitors[watching];
    if (target) {
      const d = offsetToFairy.subVectors(target, eyePosition);
      // Resolve direction relative to the customer, along the camera sightline.
      const depth = Math.max(105, d.z);
      const horizontal = d.x + (d.z * eyePosition.x) / (1600 - eyePosition.z);
      x = Math.atan2(horizontal, depth);
      y = Math.atan2(d.y + (d.z * eyePosition.y) / (1600 - eyePosition.z), Math.hypot(depth, horizontal));
      const weight = smoothstep(t - glanceStart, 0, 0.09) * smoothstep(glanceEnd - t, 0, 0.21);
      x *= weight;
      y *= weight;
    }
    const glance = eyeYaw(x, dt),
      height = eyePitch(y, dt);
    const yaw = headYaw(glance, dt),
      pitch = headPitch(height, dt);
    head.rotation.y += 0.33 * yaw;
    head.rotation.x -= 0.23 * pitch;
    head.rotation.z -= 0.055 * yaw;
    // Eyes lead on acquisition and counter-rotate slightly as the head catches up.
    face.gaze.x += 2.9 * glance - 0.75 * yaw;
    face.gaze.y += 2.15 * height - 0.55 * pitch;
  }
  function animate(t: number, selected: number, visitors: readonly (T.Vector3 | null)[] = []) {
    const dt = Math.max(0, t - lastTime);
    lastTime = t;
    const phase = t % 15.7;
    const pulse = (start: number, end: number, edge: number) =>
      smoothstep(phase, start, start + edge) * (1 - smoothstep(phase, end - edge, end));
    // Allow a short crossing of the gaps between papers without dropping
    // the arm, and keep the original lift when moving straight to a new target.
    if (selected >= 0) leftAt = -Infinity;
    else if (active >= 0 && leftAt === -Infinity) leftAt = t;
    if (selected >= 0 && selected !== active) {
      if (active < 0 || t - started > 1.85) lifted = t;
      active = lastTarget = selected;
      started = t;
    } else if (selected < 0 && t - leftAt > 0.09) {
      active = -1;
    }
    const age = t - started;
    const low = lowerAim(lastTarget === 3 ? 1 : 0, dt);
    const near = aim(lastTarget === 3 ? 0.55 : lastTarget / 2, dt);
    // Look first, lead with the shoulder, then release even on a long hover.
    const engaged = active < 0 ? 0 : 1 - smoothstep(age, 1.55, 1.85);
    const gesture = reach(engaged * smoothstep(t - lifted, 0.065, 0.245), dt);
    const palm = hand(gesture, dt);
    // Keep looking through the end of the point, including quick pointer exits.
    const attention = eyes(Math.max(engaged, smoothstep(palm, 0.44, 0.86)), dt);
    const angle = turn(attention, dt);
    const shift = lean(angle, dt);
    const lift = (1 - attention) * lookUp(pulse(7.7, 8.68, 0.14) - 0.6 * pulse(13.7, 14.45, 0.16), dt);
    const warmth = soften(
      0.2 + 0.57 * attention + 0.21 * pulse(0.05, 3.5, 1.2) + 0.43 * pulse(8, 11.6, 1.1),
      dt,
    );
    let blink = 0;
    for (const start of [1.88, 4.03, 7.44, 7.77, 11.58, 14.26]) {
      const d = phase - start;
      blink = Math.max(blink, smoothstep(d, 0, 0.082) * (1 - smoothstep(d, 0.105, 0.248)));
    }
    const morph = actor.morphTargetInfluences!;
    const smileLift = pulse(0.5, 2.8, 0.74) + 0.76 * pulse(6.45, 8.65, 0.77) + 0.64 * pulse(12.8, 15.4, 0.87);
    const curiosity =
      0.6 * pulse(0.65, 2.3, 0.57) - 0.51 * pulse(5.6, 8.3, 0.74) + 0.46 * pulse(11.1, 13.5, 0.52);
    const glanceX =
      0.42 * pulse(1.18, 1.8, 0.092) - 0.51 * pulse(6.77, 7.39, 0.108) + 0.39 * pulse(9.2, 10.07, 0.086);
    const cheekLift = 0.38 * warmth + 0.51 * smileLift + 0.08 * sin(t * 2.4);
    morph[0] = blink + (1 - blink) * (0.095 * cheekLift + 0.029 * (1 + sin(2.72 * t)));
    morph[5] = curiosity + 0.38 * (attention - angle);
    morph[6] = cheekLift;
    face.time.value = t;
    vialLight.intensity = 56 + 5 * sin(t * 2.36) + 2 * sin(t * 4.8);
    morph[1] = warmth + 0.19 * smileLift + 0.038 * sin(t * 2.65);
    morph[2] = 0.26 + 0.46 * warmth + 0.38 * lift + 0.32 * (attention - angle) - 0.22 * blink;
    face.expression.set(blink, morph[1], 0.022 * sin(t * 1.5) + 0.039 * warmth);

    const right = smoothstep(near, 0.55, 1);
    const compact = (1 - right) * (1 - low);
    const pointWeight = smoothstep(0.72 * gesture + 0.28 * palm, 0.1, 0.84);
    morph[4] = pointWeight * (1 - compact);
    morph[9] = 4 * morph[4] * (1 - pointWeight);
    morph[10] = pointWeight * compact;
    morph[11] = 4 * morph[10] * (1 - pointWeight);
    morph[7] = 0.98 + 0.08 * sin(t * 1.8);
    morph[8] = morph[7] * smoothstep(gesture, 0.04, 0.78);
    morph[3] = 0.29 * sin(1.63 * t - 0.72) + 1.8 * (angle - shift);
    const breath = sin(t * 1.49 + 0.19 * sin(t * 0.81));
    const sway = sin(t * 0.76 + 0.28 * sin(t * 0.38));
    root.position.x = 0.005 * sway - 0.022 * shift;
    spine.position.y = 0.67 + 0.0026 * breath - 0.002 * shift;
    spine.rotation.set(
      0.021 + 0.019 * breath + 0.036 * shift,
      -0.024 + 0.04 * sin(0.83 * t) - (0.235 + 0.072 * near) * shift,
      -0.008 + 0.012 * sway + 0.012 * shift,
    );
    // Solve in the torso frame so the shoulder turn counts toward the look.
    // Measure at eye height without feeding the previous head pose back in.
    spine.worldToLocal(sight.copy(signs[lastTarget])).sub(head.position);
    sight.y -= 0.062;
    const yaw = lookAcross(Math.atan2(sight.x, sight.z) * attention, dt);
    const pitch = lookDown(Math.atan2(-sight.y, Math.hypot(sight.x, sight.z)) * attention, dt);
    const nod = neckPitch(0.74 * pitch, dt);
    const swivel = neckYaw(T.MathUtils.clamp(0.58 * yaw, -0.98, 0), dt);
    const idle = 1 - angle;
    head.rotation.set(
      nod + idle * (0.01 + 0.035 * sin(t * 1.58 - 0.47) - 0.09 * lift),
      swivel + idle * (0.085 + 0.046 * sin(0.92 * t)),
      -0.055 + 0.029 * sin(t * 0.93 - 0.9) + 0.021 * curiosity + 0.034 * warmth - 0.035 * angle,
      "YXZ",
    );
    // The eyes acquire a new sign first. As the head turns, carry only the
    // remaining angle in the irises and keep the pupils inside the lids.
    face.gaze.set(
      (1 - attention) * (0.16 + 0.14 * sin(t * 2.1) + glanceX) + 4.25 * Math.tanh(1.6 * (yaw - swivel)),
      (1 - attention) * (0.06 + 0.94 * lift + 0.18 * sin(t * 1.42) - 0.34 * glanceX) -
        2.75 * Math.tanh(4.5 * (pitch - nod)),
    );
    watchVisitors(t, dt, visitors, selected >= 0 || attention > 0.05);

    // Move the clasp as a unit. Neither hand drops between resting poses.
    const cycle = t % 19;
    const high = smoothstep(cycle, 3.8, 4.94) - smoothstep(cycle, 8.12, 9.35);
    const middle = smoothstep(cycle, 11.6, 12.62) - smoothstep(cycle, 16.7, 17.74);
    const raised = high + 0.49 * middle;
    const offset = 0.012 * middle - 0.009 * high + 0.003 * sway;
    const level = 0.61 + 0.08 * raised + 0.0024 * breath;
    const depth = 0.143 + 0.007 * Math.sin(raised * Math.PI);
    head.rotation.z += (1 - angle) * (0.065 * high - 0.043 * middle);
    pointer.intensity = smoothstep(palm, 0.64, 0.96);
    pointer.seal.set(-248 + 587 * near, -35, 0).lerp(restDirection.set(275, -191, 20), low);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;

      goal.set(
        offset + side * (0.016 + 0.012 * raised),
        level + side * (0.008 - 0.007 * raised),
        depth + (i ? -0.005 : 0.034),
      );
      handDir.set(-side * (0.68 + 0.23 * raised), -0.79 + 0.54 * raised, -0.12);
      const roll = side * (0.68 + 0.23 * raised);
      const handRoll = side * (1.23 + 0.17 * raised);
      if (i) {
        // Keep the supporting hand poised over the apron during a reach.
        goal.lerp(restDirection.set(0.022, 0.6, 0.153), shift);
        handDir.lerp(restDirection.set(-0.69, -0.69, -0.13), shift);
      }
      solve(i, roll, handRoll, 0);
      if (i || (gesture < 0.00001 && palm < 0.00001)) continue;
      // Keep the elbow's plane stable. Solve the two endpoints and interpolate
      // their absolute rotations, so a wrist crossing the elbow pole cannot flip it.
      restingUpper.copy(left.shoulder.quaternion);
      restingLower.copy(restingUpper).multiply(left.elbow.quaternion);
      restingHand.copy(left.wrist.quaternion);
      goal.set(-0.318 + 0.041 * near, 0.721 - 0.002 * near, -0.031 - 0.078 * near);
      handDir.set(-0.94 + 0.19 * near, 0.16 + 0.19 * near, -0.06 - 0.42 * near);
      // The rightmost seal is close in screen space but behind her hand.
      // Reach into the board plane rather than folding the arm underneath it.
      goal.lerp(restDirection.set(-0.304, 0.715, -0.195), right);
      handDir.lerp(restDirection.set(-1, 0.12, -0.22), right);
      goal.lerp(restDirection.set(-0.192, 0.61, -0.17), low);
      handDir.lerp(restDirection.set(-0.92, -0.68, -0.29), low);
      const pointRoll = 1.41 + 0.07 * compact - 0.29 * right - 0.32 * low;
      solve(0, 1.09, pointRoll, 1, 0.8 * right);
      reachUpper.copy(left.shoulder.quaternion);
      reachLower.copy(reachUpper).multiply(left.elbow.quaternion);
      reachHand.copy(left.wrist.quaternion);
      // The wrist lifts clear before the shoulder opens. Let the elbow
      // settle first on return, then let the fingers fold back in.
      restingUpper.slerp(reachUpper, 0.73 * gesture + 0.27 * palm);
      // Lead with the elbow and pass the hand forward of the belt.
      midForearm
        .copy(spine.quaternion)
        .invert()
        .multiply(
          localRotation.setFromUnitVectors(
            armAxes[0][1],
            restDirection.set(-0.55 + 0.31 * low, 0.23 + 0.39 * low, 0.81).normalize(),
          ),
        )
        .multiply(twist.setFromAxisAngle(armAxes[0][1], 0.14));
      restingLower.slerp(midForearm, gesture).slerp(midForearm.slerp(reachLower, gesture), gesture);
      // Blend in the moving forearm frame. This keeps the wrist attached
      // through the arc instead of steering the hand independently.
      const flexion = 0.68 * gesture + 0.32 * palm;
      restingHand
        .slerp(midWrist, flexion)
        .slerp(localRotation.copy(midWrist).slerp(reachHand, flexion), flexion);
      // Guide the whole arm back during the swing, leaving the wrist and
      // elbow angles intact. Fade the correction at both ends of the arc.
      const guide = 0.55 * right * 4 * gesture * (1 - gesture);
      left.shoulder.quaternion.copy(restingUpper).premultiply(twist.setFromAxisAngle(vertical, -guide));
      left.elbow.quaternion.copy(inverse.copy(restingUpper).invert()).multiply(restingLower);
      left.wrist.quaternion.copy(restingHand);
    }
    for (const [i, { elbow, controls }] of hinges.entries()) {
      const inner = face.folds[i].copy(armAxes[i][1]).applyQuaternion(elbow.quaternion).sub(armAxes[i][0]);
      for (const { bone, f, before, after } of controls) {
        bone.quaternion.identity().slerp(elbow.quaternion, f);
        bone.position.copy(after).applyQuaternion(elbow.quaternion).add(before).add(elbow.position);
        // Bias the hinge toward the outside of the bend at the ulna.
        bone.position.addScaledVector(
          inner,
          -0.0035 *
            (1 - 0.64 * smoothstep(inner.length(), 1.1, 1.52)) *
            Math.pow(1 - Math.abs(2 * f - 1), 1.18),
        );
      }
      // Express the inside of the bend in the elbow's rest frame.
      inner.applyQuaternion(inverse.copy(controls[divisions / 2 - 1].bone.quaternion).invert());
    }
    left.wrist.localToWorld(pointer.tip.set(-0.022, -0.074, 0.018));
  }
  return { actor, animate, pointer, belt: root };
}
