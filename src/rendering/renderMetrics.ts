import type { Engine } from '@babylonjs/core/Engines/engine';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation';
import type { Scene } from '@babylonjs/core/scene';

export interface RenderTelemetrySnapshot {
  readonly fps: number;
  readonly frameTimeMs: number;
  readonly drawCalls: number;
  readonly activeMeshes: number;
  readonly activeVertices: number;
  readonly viewportWidthPx: number;
  readonly viewportHeightPx: number;
  readonly webGLVersion: number;
}

export class RenderMetricsCollector {
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly instrumentation: SceneInstrumentation;

  public constructor(engine: Engine, scene: Scene) {
    this.engine = engine;
    this.scene = scene;
    this.instrumentation = new SceneInstrumentation(scene);
    this.instrumentation.captureFrameTime = true;
  }

  public sample(): RenderTelemetrySnapshot {
    const fps = this.engine.getFps();
    const frameTimeMs = this.engine.getDeltaTime();

    return {
      fps: Number.isFinite(fps) ? Math.round(fps) : 0,
      frameTimeMs: Number.isFinite(frameTimeMs) ? frameTimeMs : 0,
      drawCalls: this.instrumentation.drawCallsCounter.current,
      activeMeshes: this.scene.getActiveMeshes().length,
      activeVertices: this.scene.getTotalVertices(),
      viewportWidthPx: this.engine.getRenderWidth(),
      viewportHeightPx: this.engine.getRenderHeight(),
      webGLVersion: this.engine.webGLVersion,
    };
  }

  public dispose(): void {
    this.instrumentation.dispose();
  }
}
