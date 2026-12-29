import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

const trees = new WeakMap<THREE.BufferGeometry, MeshBVH>();

export function markerOccluded(camera: THREE.Camera, point: THREE.Vector3, surfaces: THREE.BufferGeometry[]) {
  const origin = camera.getWorldPosition(new THREE.Vector3());
  const direction = point.clone().sub(origin);
  const far = direction.length() - 0.01;
  if (far <= 0) return false;
  const ray = new THREE.Ray(origin, direction.normalize());
  return surfaces.some(geometry => {
    let tree = trees.get(geometry);
    if (!tree) {
      // Keep the display index intact for anatomical correspondence.
      tree = new MeshBVH(geometry, { indirect: true, strategy: 0 });
      trees.set(geometry, tree);
    }
    return !!tree.raycastFirst(ray, THREE.DoubleSide, 0, far);
  });
}
