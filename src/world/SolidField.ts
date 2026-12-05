import * as THREE from 'three';

/**
 * Zero clipping (effects, §2F): where the solid things of the train and the platform are, as world boxes in a coarse
 * grid, so an effect never appears inside furniture or flies through a wall. Built from every tagged object's box
 * (GeoBuilder records them as it merges, `userData.objectBoxes`) and the layouts' wall boxes; rebuilt only when the
 * meshes change (`refresh` compares a cheap signature). Visual only: nothing in play reads it.
 */
const CELL = 1;

export class SolidField {
  private boxes: Float32Array = new Float32Array(0);
  private grid = new Map<number, number[]>();
  private signature = '';
  /** Counts the rebuilds (what was fitted round the old solids is fitted again). */
  version = 0;

  /** Rebuilds from the groups' merged meshes and the extra wall boxes (world space), if anything changed. */
  refresh(groups: readonly THREE.Object3D[], walls: () => THREE.Box3[]): void {
    let sig = '';
    for (const g of groups) {
      sig += `${g.uuid}:${g.visible ? 1 : 0}:${g.position.x.toFixed(2)},${g.position.z.toFixed(2)}|`;
      // Every mesh under it (a refit or a reveal rebuilds meshes inside nested groups, a reveal drops them in).
      g.updateMatrixWorld(true);
      g.traverse((c) => {
        const mesh = c as THREE.Mesh;
        const inst = c as THREE.InstancedMesh;
        if (inst.isInstancedMesh && typeof inst.userData.stock === 'string') sig += `s${inst.id}:${inst.count}:${inst.instanceMatrix.version}:${inst.visible ? 1 : 0},`;
        else if (mesh.isMesh && (mesh.geometry?.userData.objectBoxes || typeof mesh.userData.object === 'string')) sig += `${mesh.geometry.id}${mesh.visible ? '' : '-'}@${mesh.matrixWorld.elements[13].toFixed(2)}/${mesh.matrixWorld.elements[0].toFixed(2)},`;
        else if (!c.visible) sig += `h${c.id},`;
      });
    }
    if (sig === this.signature) return;
    this.signature = sig;
    this.version++;
    const out: number[] = [];
    const box = new THREE.Box3();
    const m = new THREE.Matrix4();
    for (const g of groups) {
      if (!g.visible) continue;
      g.updateMatrixWorld(true);
      g.traverseVisible((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        // Instanced stock (towels on a shelf, bags on a rack): each piece's own box.
        const inst = o as THREE.InstancedMesh;
        if (inst.isInstancedMesh && typeof inst.userData.stock === 'string') {
          if (!inst.geometry.boundingBox) inst.geometry.computeBoundingBox();
          const gb = inst.geometry.boundingBox as THREE.Box3;
          for (let i = 0; i < inst.count; i++) {
            inst.getMatrixAt(i, m);
            m.premultiply(inst.matrixWorld);
            box.copy(gb).applyMatrix4(m);
            if (box.max.y - box.min.y < 0.05) continue;
            out.push(box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z);
          }
          return;
        }
        let list = mesh.geometry?.userData.objectBoxes as { label: string; min: number[]; max: number[] }[] | undefined;
        // A whole mesh named as one object (a guest's mess, the lobby cat, a sign): its own box.
        if ((!list || !list.length) && typeof mesh.userData.object === 'string' && mesh.geometry) {
          if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
          const bb = mesh.geometry.boundingBox as THREE.Box3;
          list = [{ label: mesh.userData.object, min: bb.min.toArray(), max: bb.max.toArray() }];
        }
        if (!list) return;
        for (const b of list) {
          if (b.label.startsWith('character')) continue;
          box.min.fromArray(b.min);
          box.max.fromArray(b.max);
          box.applyMatrix4(mesh.matrixWorld);
          // Floor dressing (a rug, litter) is walked over, and an effect may pass over it.
          if (box.max.y - box.min.y < 0.05) continue;
          out.push(box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z);
        }
      });
    }
    for (const w of walls()) out.push(w.min.x, w.min.y, w.min.z, w.max.x, w.max.y, w.max.z);
    this.boxes = new Float32Array(out);
    this.grid.clear();
    for (let i = 0; i < out.length / 6; i++) {
      const o = i * 6;
      for (let cx = Math.floor(out[o] / CELL); cx <= Math.floor(out[o + 3] / CELL); cx++) {
        for (let cz = Math.floor(out[o + 2] / CELL); cz <= Math.floor(out[o + 5] / CELL); cz++) {
          const key = cx * 100003 + cz;
          let list = this.grid.get(key);
          if (!list) this.grid.set(key, (list = []));
          list.push(i);
        }
      }
    }
  }

  /** The top of the highest solid holding this point, or NaN if it is in the open. */
  topAt(x: number, y: number, z: number): number {
    const list = this.grid.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
    if (!list) return NaN;
    const b = this.boxes;
    let top = NaN;
    for (const i of list) {
      const o = i * 6;
      if (x > b[o] && x < b[o + 3] && z > b[o + 2] && z < b[o + 5] && y > b[o + 1] && y < b[o + 4] && !(b[o + 4] <= top)) top = b[o + 4];
    }
    return top;
  }

  /** The top of the highest solid standing at (x, z) at any height, or NaN if there is none (an arc's clearance). */
  columnTop(x: number, z: number): number {
    const list = this.grid.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
    if (!list) return NaN;
    const b = this.boxes;
    let top = NaN;
    for (const i of list) {
      const o = i * 6;
      if (x > b[o] && x < b[o + 3] && z > b[o + 2] && z < b[o + 5] && !(b[o + 4] <= top)) top = b[o + 4];
    }
    return top;
  }
}
