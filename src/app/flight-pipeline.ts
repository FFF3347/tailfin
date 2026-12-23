import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import type { AtmosphereCloudsHandle } from '@/contracts';
import * as THREE from 'three/webgpu';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import { fxaa } from 'three/examples/jsm/tsl/display/FXAANode.js';
import { motionBlur } from 'three/examples/jsm/tsl/display/MotionBlur.js';
import { traa } from 'three/examples/jsm/tsl/display/TRAANode.js';
import {
  convert,
  convertToTexture,
  max,
  mix,
  mrt,
  output,
  pass,
  renderOutput,
  screenSize,
  screenUV,
  velocity,
  vec2,
  vec4,
} from 'three/tsl';

export function createFlightPipeline(
  ctx: ThreeWebGPUContext,
  atmosphere: AtmosphereCloudsHandle,
  options: { temporalEffects?: boolean } = {},
) {
  const { renderer, scene, camera, disposables } = ctx;
  const renderPipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const sceneColor = scenePass.getTextureNode('output');
  const sceneDepth = scenePass.getTextureNode('depth');
  let temporalAA: ReturnType<typeof traa> | undefined;
  let sceneBeauty: THREE.Node<'vec4'> = sceneColor;

  if (options.temporalEffects) {
    // TRAA requires MSAA to be disabled at renderer creation. The viewport uses
    // temporal reprojection on desktop and keeps its lightweight mobile path.
    scenePass.setMRT(mrt({ output, velocity }));
    const velocityTexture = scenePass.getTextureNode('velocity');
    temporalAA = traa(sceneColor, sceneDepth, velocityTexture, camera);
    temporalAA.maxVelocityLength = 96;
    const size = ctx.getSize();
    temporalAA.setSize(Math.round(size.width * size.dpr), Math.round(size.height * size.dpr));
    // Keep motion blur restrained: the flight camera moves quickly and a full
    // velocity blur would soften the entire landscape rather than add realism.
    sceneBeauty = motionBlur(temporalAA, velocityTexture.mul(0.14), 8);
  }

  const cloudComposite = atmosphere.createVolumetricCloudCompositeNode(
    sceneBeauty,
    sceneDepth,
    camera,
  );
  const cloudTex = convertToTexture(cloudComposite);
  const bloomPass = bloom(cloudTex, 0.14, 0.4, 1.55);
  // Cloud compositing remains depth-aware; final FXAA cleans edges introduced
  // by the cloud layer and preserves the map/instrument detail.
  renderPipeline.outputColorTransform = false;
  const output = renderOutput(
    vec4(cloudTex.rgb.add(bloomPass.rgb), 1),
    renderer.toneMapping,
    renderer.outputColorSpace,
  );
  const display = convertToTexture(vec4(output.rgb, cloudTex.a));
  const antialiased = convert(fxaa(display), 'vec4') as THREE.Node<'vec4'>;
  const mask = (x: number, y: number) => display.sample(screenUV.add(vec2(x, y).div(screenSize))).a;
  const silhouette = max(
    max(mask(-0.8, -0.8), mask(0.8, -0.8)),
    max(mask(-0.8, 0.8), mask(0.8, 0.8)),
  );
  renderPipeline.outputNode = vec4(
    mix(display.rgb, antialiased.rgb, max(display.a, silhouette)),
    1,
  );

  disposables.add(() => {
    display.dispose();
    bloomPass.dispose();
    cloudTex.dispose();
    temporalAA?.dispose();
    scenePass.dispose();
    renderPipeline.dispose();
  });

  // Match the live sample count, lights and depth format while compiling
  // transient materials, without presenting the preparation frame.
  function drawOffscreen() {
    const target = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(scenePass.renderTarget);
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(target);
    }
  }
  return {
    drawOffscreen,
    render: () => renderPipeline.render(),
    resize(width: number, height: number, dpr = 1) {
      temporalAA?.setSize(Math.round(width * dpr), Math.round(height * dpr));
    },
  };
}
