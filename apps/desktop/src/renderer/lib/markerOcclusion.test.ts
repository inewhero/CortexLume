import { expect, it } from 'vitest';
import * as THREE from 'three';
import { markerOccluded } from './markerOcclusion';

it('tests only enabled surfaces between the camera and marker and follows the view', () => {
  const camera = new THREE.PerspectiveCamera();
  const gray = new THREE.SphereGeometry(3);
  const white = new THREE.SphereGeometry(2);
  const back = new THREE.Vector3(0, 0, -5);
  camera.position.z = 10;
  expect(markerOccluded(camera, back, [])).toBe(false);
  for (const layers of [[gray], [white], [gray, white]]) {
    expect(markerOccluded(camera, back, layers)).toBe(true);
    expect(markerOccluded(camera, new THREE.Vector3(0, 0, 5), layers)).toBe(false);
    expect(markerOccluded(camera, new THREE.Vector3(7, 0, -5), layers)).toBe(false);
  }
  camera.position.z = -10;
  expect(markerOccluded(camera, back, [gray, white])).toBe(false);
});
