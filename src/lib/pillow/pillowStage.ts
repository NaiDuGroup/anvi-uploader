import * as THREE from "three";
import { pillowHalfExtents } from "./pillowMesh";

/**
 * The light round the cushion: a big window on the left, a weaker one on the
 * right and a bright ceiling, so folds read softly and satin gets its long
 * highlights. Drawn once into a small reflection map; nothing is downloaded.
 */
export function pillowEnvironment(gl: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const room = new THREE.Scene();
  room.background = new THREE.Color(0.36, 0.36, 0.37);
  const trash: { dispose: () => void }[] = [];
  const panel = (w: number, h: number, at: [number, number, number], light: number): void => {
    const g = new THREE.PlaneGeometry(w, h);
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(light, light, light * 0.98), side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(...at);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
    trash.push(g, m);
  };
  panel(6, 6, [-6, 2.5, 3], 4.2);
  panel(3, 6, [6, 1.5, 2.5], 1.5);
  panel(9, 9, [0, 7, 0], 2.2);
  panel(7, 5, [1, 1.5, 8], 1.5);
  panel(5, 5, [5, 2, -6], 1.8);
  panel(12, 12, [0, -5, 0], 0.5);
  const pmrem = new THREE.PMREMGenerator(gl);
  const target = pmrem.fromScene(room, 0.03);
  pmrem.dispose();
  trash.forEach((t) => t.dispose());
  return target;
}

/** Fixed lamps on top of the reflections: one key that shapes the folds. */
export const PILLOW_KEY_LIGHT = { position: [-2.6, 2.8, 5] as [number, number, number], intensity: 1.3 };

/** Where the cushion stands and how big it is, scene units. */
export function pillowFrame(): { halfWidth: number; halfHeight: number; floorY: number; depth: number } {
  const e = pillowHalfExtents();
  return { halfWidth: e.x, halfHeight: e.y, floorY: e.bottom, depth: e.z };
}
