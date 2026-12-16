import * as T from "three";

export type Point = [number, number, number];
export type Paint = string | T.Material;

export function workshop() {
  const paints = new Map<string, T.Material>();
  const sphere = new T.SphereGeometry(1, 24, 16);
  const cube = new T.BoxGeometry();
  function group(parent: T.Object3D, x = 0, y = 0, z = 0) {
    const node = new T.Group();
    node.position.set(x, y, z);
    parent.add(node);
    return node;
  }
  function mesh(parent: T.Object3D, shape: T.BufferGeometry, paint: Paint, x = 0, y = 0, z = 0) {
    if (typeof paint === "string" && !paints.has(paint)) {
      paints.set(paint, new T.MeshPhongMaterial({ color: paint, shininess: 23, specular: 0x241528 }));
    }
    const node = new T.Mesh(shape, typeof paint === "string" ? paints.get(paint)! : paint);
    node.position.set(x, y, z);
    parent.add(node);
    return node;
  }
  function oval(parent: T.Object3D, paint: Paint, x: number, y: number, z: number, w: number, h = w, d = w) {
    const node = mesh(parent, sphere, paint, x, y, z);
    node.scale.set(w, h, d);
    return node;
  }
  function box(
    parent: T.Object3D,
    paint: Paint,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    const node = mesh(parent, cube, paint, x, y, z);
    node.scale.set(w, h, d);
    return node;
  }
  function strand(parent: T.Object3D, paint: Paint, path: Point[], radius: number, end = radius) {
    const curve = new T.CatmullRomCurve3(path.map((p) => new T.Vector3(...p)));
    const geo = new T.TubeGeometry(curve, 16, 1, 10, false);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const t = Math.floor(i / 11) / 16;
      const center = curve.getPointAt(t);
      const v = new T.Vector3()
        .fromBufferAttribute(pos, i)
        .sub(center)
        .multiplyScalar(radius + (end - radius) * t)
        .add(center);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    return mesh(parent, geo, paint);
  }
  const gold = new T.MeshPhongMaterial({
    color: 0xfcb24d,
    specular: 0xffedc0,
    shininess: 32,
  });
  return { group, mesh, oval, box, strand, gold };
}
export type Workshop = ReturnType<typeof workshop>;
