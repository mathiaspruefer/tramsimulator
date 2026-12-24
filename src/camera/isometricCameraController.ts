import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Camera } from '@babylonjs/core/Cameras/camera';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { computeOrthographicBounds } from '../core/engineConfig';
import {
  DEFAULT_CAMERA_CONFIG,
  type CameraOrientationDeg,
  type IsometricCameraConfig,
  type IsometricCameraState,
  type Vec2Meters,
  type ZoomPreset,
  computeCameraEyePosition,
  createInitialCameraState,
  getZoomPreset,
  orbitCameraByScreenDrag,
  panCameraByInput,
  panCameraByScreenDrag,
  resetCameraState,
  rotateCameraClockwise,
  rotateCameraCounterClockwise,
  setCameraOrientation,
  setFollowTarget,
  setZoomPresetIndex,
  stepCameraSmoothing,
  stepZoomIn,
  stepZoomOut,
} from './isometricCameraState';

export interface CameraSnapshot {
  readonly orientationDeg: CameraOrientationDeg;
  readonly yawDeg: number;
  readonly tiltDeg: number;
  readonly zoomIndex: number;
  readonly zoomPreset: ZoomPreset;
  readonly targetX: number;
  readonly targetZ: number;
  readonly isFollowing: boolean;
}

export class IsometricCameraController {
  private readonly scene: Scene;
  private readonly engine: Engine;
  private readonly canvas: HTMLCanvasElement;
  private readonly config: IsometricCameraConfig;
  private readonly state: IsometricCameraState;
  private readonly camera: FreeCamera;
  private readonly pressedKeys = new Set<string>();
  private inputActive = true;

  private dragMode: 'none' | 'pan' | 'orbit' = 'none';
  private lastPointerX = 0;
  private lastPointerY = 0;
  private currentTargetY = 0;
  private readonly sampleGroundY?: (x: number, z: number) => number;
  private readonly onStateChange?: (snapshot: CameraSnapshot) => void;

  public constructor(
    scene: Scene,
    engine: Engine,
    canvas: HTMLCanvasElement,
    config: IsometricCameraConfig = DEFAULT_CAMERA_CONFIG,
    onStateChange?: (snapshot: CameraSnapshot) => void,
    sampleGroundY?: (x: number, z: number) => number,
  ) {
    this.scene = scene;
    this.engine = engine;
    this.canvas = canvas;
    this.config = config;
    this.state = createInitialCameraState(config);
    this.onStateChange = onStateChange;
    this.sampleGroundY = sampleGroundY;
    this.currentTargetY = sampleGroundY ? sampleGroundY(this.state.currentX, this.state.currentZ) : 0;

    this.camera = new FreeCamera('isometric_ortho_camera', Vector3.Zero(), scene);
    this.camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
    this.camera.minZ = 20;
    this.camera.maxZ = 6500;
    scene.activeCamera = this.camera;

    this.applyCameraTransformAndFrustum();
    this.attachInputListeners();
    this.emitSnapshot();
  }

  public setInputActive(active: boolean): void {
    this.inputActive = active;
    if (!active) {
      this.dragMode = 'none';
      this.pressedKeys.clear();
    } else {
      this.scene.activeCamera = this.camera;
      this.applyCameraTransformAndFrustum();
    }
  }

  public getSnapshot(): CameraSnapshot {
    return {
      orientationDeg: this.state.orientationDeg,
      yawDeg: this.state.targetYawDeg,
      tiltDeg: this.state.targetTiltDeg,
      zoomIndex: this.state.zoomIndex,
      zoomPreset: getZoomPreset(this.config, this.state.zoomIndex),
      targetX: this.state.currentX,
      targetZ: this.state.currentZ,
      isFollowing: this.state.followTarget !== null,
    };
  }

  public rotateClockwise(): void {
    rotateCameraClockwise(this.state);
    this.emitSnapshot();
  }

  public rotateCounterClockwise(): void {
    rotateCameraCounterClockwise(this.state);
    this.emitSnapshot();
  }

  public setOrientation(orientationDeg: CameraOrientationDeg): void {
    setCameraOrientation(this.state, orientationDeg);
    this.emitSnapshot();
  }

  public setZoomPreset(zoomIndex: number): void {
    setZoomPresetIndex(this.state, zoomIndex, this.config);
    this.emitSnapshot();
  }

  public zoomIn(): void {
    stepZoomIn(this.state, this.config);
    this.emitSnapshot();
  }

  public zoomOut(): void {
    stepZoomOut(this.state, this.config);
    this.emitSnapshot();
  }

  public setFollowTarget(target: Vec2Meters | null): void {
    setFollowTarget(this.state, target, this.config);
    this.emitSnapshot();
  }

  /**
   * Immediately snaps the camera directly onto the target tram and locks continuous follow,
   * avoiding slow multi-kilometer pan lag when jumping between trams across Gera.
   */
  public jumpAndFollowTarget(target: Vec2Meters): void {
    setFollowTarget(this.state, target, this.config);
    if (this.state.followTarget) {
      this.state.currentX = this.state.followTarget.x;
      this.state.currentZ = this.state.followTarget.z;
      if (this.sampleGroundY) {
        this.currentTargetY = this.sampleGroundY(this.state.currentX, this.state.currentZ);
      }
      this.applyCameraTransformAndFrustum();
    }
    this.emitSnapshot();
  }

  public focusOnPosition(xMeters: number, zMeters: number): void {
    this.state.followTarget = null;
    const clampedX = Math.max(this.config.bounds.minX, Math.min(this.config.bounds.maxX, xMeters));
    const clampedZ = Math.max(this.config.bounds.minZ, Math.min(this.config.bounds.maxZ, zMeters));
    this.state.targetX = clampedX;
    this.state.targetZ = clampedZ;
    if (Math.hypot(clampedX - this.state.currentX, clampedZ - this.state.currentZ) > 160) {
      this.state.currentX = clampedX;
      this.state.currentZ = clampedZ;
      if (this.sampleGroundY) {
        this.currentTargetY = this.sampleGroundY(this.state.currentX, this.state.currentZ);
      }
      this.applyCameraTransformAndFrustum();
    }
    this.emitSnapshot();
  }

  public reset(): void {
    resetCameraState(this.state, this.config);
    this.emitSnapshot();
  }

  public handleResize(): void {
    this.applyFrustum();
  }

  public update(deltaSeconds: number): void {
    const clampedDt = Math.min(0.1, Math.max(0, deltaSeconds));
    const { rightInput, upInput } = this.readKeyboardPanInput();

    if (rightInput !== 0 || upInput !== 0) {
      const wasFollowing = this.state.followTarget !== null;
      panCameraByInput(this.state, rightInput, upInput, clampedDt, this.config);
      if (wasFollowing) {
        this.emitSnapshot();
      }
    }

    stepCameraSmoothing(this.state, clampedDt, this.config);
    if (this.sampleGroundY) {
      const targetGroundY = this.sampleGroundY(this.state.currentX, this.state.currentZ);
      const alpha = 1 - Math.exp(-8 * clampedDt);
      this.currentTargetY += (targetGroundY - this.currentTargetY) * alpha;
    }
    this.applyCameraTransformAndFrustum();
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('wheel', this.handleWheel);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
    this.camera.dispose();
  }

  private emitSnapshot(): void {
    this.onStateChange?.(this.getSnapshot());
  }

  private applyCameraTransformAndFrustum(): void {
    const eye = computeCameraEyePosition(this.state, this.config);
    this.camera.position.set(eye.x, eye.y + this.currentTargetY, eye.z);
    this.camera.setTarget(new Vector3(this.state.currentX, this.currentTargetY, this.state.currentZ));
    this.applyFrustum();
  }

  private applyFrustum(): void {
    const width = Math.max(1, this.engine.getRenderWidth());
    const height = Math.max(1, this.engine.getRenderHeight());
    const bounds = computeOrthographicBounds(width, height, this.state.currentHalfHeightMeters);

    this.camera.orthoLeft = bounds.left;
    this.camera.orthoRight = bounds.right;
    this.camera.orthoTop = bounds.top;
    this.camera.orthoBottom = bounds.bottom;
  }

  private readKeyboardPanInput(): { rightInput: number; upInput: number } {
    let rightInput = 0;
    let upInput = 0;

    if (this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight')) {
      rightInput += 1;
    }
    if (this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft')) {
      rightInput -= 1;
    }
    if (this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp')) {
      upInput += 1;
    }
    if (this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown')) {
      upInput -= 1;
    }

    return { rightInput, upInput };
  }

  private attachInputListeners(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.handleContextMenu);
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.inputActive) return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }

    this.pressedKeys.add(event.code);

    if (event.repeat) {
      return;
    }

    switch (event.code) {
      case 'KeyQ':
        this.rotateCounterClockwise();
        break;
      case 'KeyE':
        this.rotateClockwise();
        break;
      case 'Digit1':
        this.setZoomPreset(0);
        break;
      case 'Digit2':
        this.setZoomPreset(1);
        break;
      case 'Digit3':
        this.setZoomPreset(2);
        break;
      case 'Digit4':
        this.setZoomPreset(3);
        break;
      case 'Digit5':
        this.setZoomPreset(4);
        break;
      case 'Equal':
      case 'NumpadAdd':
        this.zoomIn();
        break;
      case 'Minus':
      case 'NumpadSubtract':
        this.zoomOut();
        break;
      case 'KeyR':
        this.reset();
        break;
      default:
        break;
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.pressedKeys.delete(event.code);
  };

  private readonly handleWindowBlur = (): void => {
    this.pressedKeys.clear();
    this.dragMode = 'none';
  };

  private activePointerId: number | null = null;

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (!this.inputActive) return;
    // Ctrl (Strg) + Mouse drag = Google Maps 3D style free orbit (yaw + tilt).
    // Plain left/middle/right drag = 1:1 ground panning across the map.
    if (event.button === 0 || event.button === 1 || event.button === 2) {
      this.dragMode = event.ctrlKey ? 'orbit' : 'pan';
      this.activePointerId = event.pointerId;
      this.lastPointerX = event.clientX;
      this.lastPointerY = event.clientY;
      this.canvas.style.cursor = this.dragMode === 'orbit' ? 'move' : 'grabbing';
      try {
        this.canvas.setPointerCapture(event.pointerId);
      } catch {
        // Ignore capture errors in synthetic test environments
      }
    }
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (this.dragMode === 'none') {
      return;
    }

    const dx = event.clientX - this.lastPointerX;
    const dy = event.clientY - this.lastPointerY;
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) {
      return;
    }
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;

    // Allow seamlessly toggling between pan and Google Maps 3D orbit by pressing/releasing Ctrl mid-drag.
    const activeMode = event.ctrlKey ? 'orbit' : 'pan';
    if (activeMode !== this.dragMode) {
      this.dragMode = activeMode;
      this.canvas.style.cursor = this.dragMode === 'orbit' ? 'move' : 'grabbing';
    }

    if (this.dragMode === 'orbit') {
      orbitCameraByScreenDrag(this.state, dx, dy, this.config);
      this.emitSnapshot();
      return;
    }

    const wasFollowing = this.state.followTarget !== null;
    const viewportHeight = Math.max(1, this.canvas.clientHeight);
    panCameraByScreenDrag(this.state, dx, dy, viewportHeight, this.config);
    if (wasFollowing) {
      this.emitSnapshot();
    }
  };

  private readonly handlePointerUp = (): void => {
    if (this.dragMode !== 'none') {
      if (this.activePointerId !== null) {
        try {
          this.canvas.releasePointerCapture(this.activePointerId);
        } catch {
          // Ignore if already released
        }
        this.activePointerId = null;
      }
      this.dragMode = 'none';
      this.canvas.style.cursor = 'grab';
    }
  };

  private readonly handleWheel = (event: WheelEvent): void => {
    if (!this.inputActive) return;
    event.preventDefault();
    if (event.deltaY < 0) {
      this.zoomIn();
    } else if (event.deltaY > 0) {
      this.zoomOut();
    }
  };

  private readonly handleContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };
}
