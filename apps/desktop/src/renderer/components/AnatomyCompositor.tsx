import { createPortal } from '@react-three/fiber';
import { useEffect, useMemo, type ReactNode } from 'react';
import * as THREE from 'three';

const vertexShader = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const fragmentShader = `
  uniform sampler2D whiteColor;
  uniform sampler2D grayColor;
  uniform sampler2D scalpColor;
  uniform sampler2D whiteDepth;
  uniform sampler2D grayDepth;
  uniform sampler2D scalpDepth;
  varying vec2 vUv;

  // Sort actual surface fragments far-to-near, not whole anatomical layers.
  // A sulcus can expose WM in front of a more distant GM fold.
  void orderLayers(inout vec4 a, inout float da, inout vec4 b, inout float db) {
    if (da < db) {
      vec4 color = a; a = b; b = color;
      float depth = da; da = db; db = depth;
    }
  }
  void main() {
    vec4 wm = texture2D(whiteColor, vUv);
    vec4 gm = texture2D(grayColor, vUv);
    vec4 scalp = texture2D(scalpColor, vUv);
    float wd = wm.a > 0.0 ? texture2D(whiteDepth, vUv).r : 1.0;
    float gd = gm.a > 0.0 ? texture2D(grayDepth, vUv).r : 1.0;
    float sd = scalp.a > 0.0 ? texture2D(scalpDepth, vUv).r : 1.0;
    orderLayers(wm, wd, gm, gd);
    orderLayers(gm, gd, scalp, sd);
    orderLayers(wm, wd, gm, gd);
    // Depth-test each sorted fragment against opaque objects already in the
    // scene. A cortical optode can lie between the scalp and gray matter.
    #if LAYER_INDEX == 0
      vec4 result = wm;
      gl_FragDepth = wd;
    #elif LAYER_INDEX == 1
      vec4 result = gm;
      gl_FragDepth = gd;
    #else
      vec4 result = scalp;
      gl_FragDepth = sd;
    #endif
    if (result.a <= 0.0) discard;
    // Layer buffers contain premultiplied colors. Three blends straight alpha.
    gl_FragColor = vec4(result.rgb / result.a, result.a);
  }
`;

function makeLayer() {
  const target = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: true,
    samples: 4,
  });
  target.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  return { scene: new THREE.Scene(), target };
}

export function renderAnatomyLayers(
  layers: Array<{ scene: THREE.Scene; target: THREE.WebGLRenderTarget }>,
  renderer: THREE.WebGLRenderer, camera: THREE.Camera,
) {
  // onBeforeRender also runs for high-resolution scientific screenshots;
  // use their actual render target and camera instead of a stale frame texture.
  const previousTarget = renderer.getRenderTarget();
  const previousScissorTest = renderer.getScissorTest();
  const previousClearColor = renderer.getClearColor(new THREE.Color());
  const previousClearAlpha = renderer.getClearAlpha();
  const previousAutoClear = renderer.autoClear;
  const previousXr = renderer.xr.enabled;
  const size = previousTarget
    ? new THREE.Vector2(previousTarget.width, previousTarget.height)
    : renderer.getDrawingBufferSize(new THREE.Vector2());
  try {
    renderer.xr.enabled = false;
    renderer.autoClear = false;
    renderer.setClearColor(0, 0);
    for (const { scene, target } of layers) {
      if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
      renderer.setRenderTarget(target);
      renderer.setScissorTest(false);
      renderer.clear(true, true, true);
      renderer.render(scene, camera);
    }
  } finally {
    renderer.setScissorTest(previousScissorTest);
    // setRenderTarget restores the target's physical viewport/scissor. The
    // renderer's default viewport is CSS-sized and must not overwrite it.
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    renderer.autoClear = previousAutoClear;
    renderer.xr.enabled = previousXr;
  }
}

/** Composite anatomy per pixel in actual depth order without cutting geometry. */
export function AnatomyCompositor({ white, gray, scalp }: {
  white: ReactNode; gray: ReactNode; scalp: ReactNode;
}) {
  const layers = useMemo(() => [makeLayer(), makeLayer(), makeLayer()], []);
  const uniforms = useMemo(() => ({
    whiteColor: { value: layers[0]!.target.texture },
    grayColor: { value: layers[1]!.target.texture },
    scalpColor: { value: layers[2]!.target.texture },
    whiteDepth: { value: layers[0]!.target.depthTexture },
    grayDepth: { value: layers[1]!.target.depthTexture },
    scalpDepth: { value: layers[2]!.target.depthTexture },
  }), [layers]);
  useEffect(() => () => layers.forEach(({ target }) => target.dispose()), [layers]);

  return <>
    {createPortal(white, layers[0]!.scene)}
    {createPortal(gray, layers[1]!.scene)}
    {createPortal(scalp, layers[2]!.scene)}
    {[0, 1, 2].map(index => (
      <mesh key={index} frustumCulled={false} renderOrder={-100 + index} raycast={() => {}}
        onBeforeRender={(renderer, _scene, camera) => {
          if (index === 0) renderAnatomyLayers(layers, renderer, camera);
        }}>
        <planeGeometry args={[2, 2]} />
        <shaderMaterial defines={{ LAYER_INDEX: index }} uniforms={uniforms}
          vertexShader={vertexShader} fragmentShader={fragmentShader}
          transparent depthWrite depthTest toneMapped={false} />
      </mesh>
    ))}
  </>;
}
