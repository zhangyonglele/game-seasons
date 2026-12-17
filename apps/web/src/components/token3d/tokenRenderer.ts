import type { ElementType } from '@seasons/game-data';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildElementTokenRig, type TokenRig } from './tokenGeometry';
import { ELEMENT_TOKEN_THEMES } from './tokenTextures';

export type TokenSide = 'front' | 'back';

export interface TokenStageCallbacks {
  onSideChange?: (side: TokenSide) => void;
  onTurnComplete?: () => void;
}

export interface TokenStageHandle {
  setElement: (element: ElementType) => void;
  setSize: (cssSize: number) => void;
  setDragging: (dragging: boolean) => void;
  rotateByPointerDelta: (dx: number, dy: number) => void;
  setHoverOffset: (nx: number, ny: number) => void;
  setAutoSpin: (enabled: boolean) => void;
  triggerTapImpulse: () => void;
  triggerFlickSpin: () => void;
  triggerCoinFlip: () => void;
  resetView: (showBack?: boolean) => void;
  dispose: () => void;
}

interface FlipAnimState {
  startAt: number;
  durationMs: number;
  startQuat: THREE.Quaternion;
  targetQuat: THREE.Quaternion;
  axis: THREE.Vector3;
  totalAngle: number;
}

interface TapBounceState {
  startAt: number;
  durationMs: number;
}

const WORLD_X = new THREE.Vector3(1, 0, 0);
const WORLD_Y = new THREE.Vector3(0, 1, 0);
const LOCAL_Z = new THREE.Vector3(0, 0, 1);

const HERO_FRONT_QUAT = new THREE.Quaternion().setFromEuler(
  new THREE.Euler(-0.18, 0.24, 0.03, 'XYZ'),
);
const HERO_BACK_QUAT = new THREE.Quaternion().setFromEuler(
  new THREE.Euler(-0.16, Math.PI - 0.24, -0.03, 'XYZ'),
);

const _tmpQ1 = new THREE.Quaternion();
const _tmpQ2 = new THREE.Quaternion();
const _hoverQ = new THREE.Quaternion();
const _hoverEuler = new THREE.Euler();
const _tmpVec = new THREE.Vector3();

/**
 * 单例按需渲染 3D 元素标记物舞台管理器：
 * - 全局至多创建 1 个轻量化 WebGLRenderer（零上下文泄露、避免重复建销毁卡顿）
 * - 4 枚元素模型与 512px 程序化贴图按需懒构建并持久复用
 * - 严格按需驱动 RAF：静止且关闭自动盘转时完全停帧（0% CPU / GPU 空转）
 * - 关闭弹窗即从 DOM 卸载画布并取消 RAF；切换标签页不可见时自动停帧
 */
class ElementToken3DStageManager {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private accentRimLight: THREE.DirectionalLight | null = null;
  private maxAnisotropy = 8;
  private webglFailed = false;

  private rigs = new Map<ElementType, TokenRig>();
  private activeRig: TokenRig | null = null;
  private activeElement: ElementType = 'water';

  private activeSessionId = 0;
  private container: HTMLElement | null = null;
  private callbacks: TokenStageCallbacks = {};

  private cssSize = 280;
  private currentQuat = HERO_FRONT_QUAT.clone();
  private targetQuat = HERO_FRONT_QUAT.clone();
  private shouldSlerp = false;
  private isDragging = false;
  private autoSpin = false;

  // 角速度（rad/sec）
  private velX = 0;
  private velY = 0;
  private lastDragMoveAt = 0;

  // 悬停轻微视差倾斜
  private hoverTargetX = 0;
  private hoverTargetY = 0;
  private hoverCurX = 0;
  private hoverCurY = 0;

  // 抛翻与轻点弹跳动画
  private flipAnim: FlipAnimState | null = null;
  private tapBounce: TapBounceState | null = null;
  private nextFlipToBack = true;

  // 盘玩圈数累计器（每转满 2π 触发一次离散回调，不逐帧通知 React）
  private accumulatedRad = 0;
  private lastReportedSide: TokenSide = 'front';

  private dirty = false;
  private rafId: number | null = null;
  private lastFrameTime = 0;
  private visibilityBound = false;

  private ensureInitialized(): boolean {
    if (this.webglFailed) return false;
    if (this.renderer) return true;

    try {
      const renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
      });
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.1;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.setClearColor(0x000000, 0);
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.pointerEvents = 'none';

      const scene = new THREE.Scene();

      // 程序化工作室柔光反射环境（零外部贴图请求）
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;
      pmrem.dispose();

      // 三点工作室布光 + 元素主题边缘轮廓光
      const hemi = new THREE.HemisphereLight(0xf8fafc, 0x0f172a, 0.95);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xfffbeb, 2.25);
      keyLight.position.set(2.8, 3.6, 4.4);
      scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight(0xe2e8f0, 0.75);
      fillLight.position.set(-3.2, 1.4, 2.8);
      scene.add(fillLight);

      const accentRimLight = new THREE.DirectionalLight(0x38bdf8, 1.45);
      accentRimLight.position.set(-2.6, -2.8, 2.2);
      scene.add(accentRimLight);

      const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
      camera.position.set(0, 0, 4.55);
      camera.lookAt(0, 0, 0);

      this.renderer = renderer;
      this.scene = scene;
      this.camera = camera;
      this.accentRimLight = accentRimLight;
      this.maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      return true;
    } catch {
      this.webglFailed = true;
      return false;
    }
  }

  private getOrBuildRig(element: ElementType): TokenRig {
    let rig = this.rigs.get(element);
    if (!rig) {
      rig = buildElementTokenRig(element, this.maxAnisotropy);
      this.rigs.set(element, rig);
    }
    return rig;
  }

  private mountElement(element: ElementType, resetPose: boolean) {
    if (!this.scene) return;
    if (this.activeRig) {
      this.scene.remove(this.activeRig.group);
    }
    const rig = this.getOrBuildRig(element);
    this.activeElement = element;
    this.activeRig = rig;
    this.scene.add(rig.group);

    if (this.accentRimLight) {
      this.accentRimLight.color.setHex(ELEMENT_TOKEN_THEMES[element].rimLightHex);
    }

    if (resetPose) {
      this.flipAnim = null;
      this.tapBounce = null;
      this.velX = 0;
      this.velY = 2.4; // 切换/打开时带一点轻盈入场余旋，更有手把件灵动感
      this.currentQuat.copy(HERO_FRONT_QUAT);
      this.targetQuat.copy(HERO_FRONT_QUAT);
      this.shouldSlerp = false;
      this.nextFlipToBack = true;
      this.notifySideIfChanged(true);
    }
    this.dirty = true;
    this.ensureLoopRunning();
  }

  private applyCanvasSize(cssSize: number) {
    if (!this.renderer || !this.camera) return;
    this.cssSize = Math.max(120, Math.round(cssSize));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.cssSize, this.cssSize, false);
    this.camera.aspect = 1;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
    this.ensureLoopRunning();
  }

  private handleVisibilityChange = () => {
    if (document.hidden) {
      this.stopLoop();
    } else if (this.container) {
      this.dirty = true;
      this.ensureLoopRunning();
    }
  };

  public attach(
    container: HTMLElement,
    element: ElementType,
    cssSize: number,
    callbacks: TokenStageCallbacks = {},
  ): TokenStageHandle | null {
    if (!this.ensureInitialized() || !this.renderer) {
      return null;
    }

    const sessionId = ++this.activeSessionId;
    this.container = container;
    this.callbacks = callbacks;
    this.isDragging = false;
    this.autoSpin = false;
    this.hoverTargetX = 0;
    this.hoverTargetY = 0;
    this.hoverCurX = 0;
    this.hoverCurY = 0;
    this.accumulatedRad = 0;

    if (this.renderer.domElement.parentElement !== container) {
      container.innerHTML = '';
      container.appendChild(this.renderer.domElement);
    }

    if (!this.visibilityBound && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      this.visibilityBound = true;
    }

    this.applyCanvasSize(cssSize);
    this.mountElement(element, true);

    const isOwner = () => this.activeSessionId === sessionId;

    return {
      setElement: (nextEl) => {
        if (!isOwner() || nextEl === this.activeElement) return;
        this.mountElement(nextEl, true);
      },

      setSize: (nextSize) => {
        if (!isOwner() || Math.round(nextSize) === this.cssSize) return;
        this.applyCanvasSize(nextSize);
      },

      setDragging: (dragging) => {
        if (!isOwner()) return;
        this.isDragging = dragging;
        if (dragging) {
          this.flipAnim = null;
          this.shouldSlerp = false;
          this.velX = 0;
          this.velY = 0;
          this.lastDragMoveAt = performance.now();
        } else {
          // 如果松手前停顿超过 90ms，则视为稳手停放而非甩转
          if (performance.now() - this.lastDragMoveAt > 90) {
            this.velX = 0;
            this.velY = 0;
          }
        }
        this.dirty = true;
        this.ensureLoopRunning();
      },

      rotateByPointerDelta: (dx, dy) => {
        if (!isOwner()) return;
        const now = performance.now();
        const dt = Math.max(0.008, Math.min(0.05, (now - this.lastDragMoveAt) / 1000));
        this.lastDragMoveAt = now;

        const speed = 0.0125;
        const rotY = dx * speed;
        const rotX = dy * speed;
        _tmpQ1.setFromAxisAngle(WORLD_Y, rotY);
        _tmpQ2.setFromAxisAngle(WORLD_X, rotX);
        this.currentQuat.premultiply(_tmpQ1).premultiply(_tmpQ2).normalize();

        // 平滑速度估计，甩手盘转更跟手丝滑
        const instVelX = THREE.MathUtils.clamp(rotX / dt, -26, 26);
        const instVelY = THREE.MathUtils.clamp(rotY / dt, -26, 26);
        this.velX = this.velX * 0.45 + instVelX * 0.55;
        this.velY = this.velY * 0.45 + instVelY * 0.55;

        this.recordAngularTravel(Math.hypot(rotX, rotY));
        this.notifySideIfChanged(false);
        this.dirty = true;
        this.ensureLoopRunning();
      },

      setHoverOffset: (nx, ny) => {
        if (!isOwner()) return;
        this.hoverTargetX = nx;
        this.hoverTargetY = ny;
        this.dirty = true;
        this.ensureLoopRunning();
      },

      setAutoSpin: (enabled) => {
        if (!isOwner() || this.autoSpin === enabled) return;
        this.autoSpin = enabled;
        this.dirty = true;
        if (enabled) {
          this.ensureLoopRunning();
        }
      },

      triggerTapImpulse: () => {
        if (!isOwner()) return;
        this.flipAnim = null;
        this.shouldSlerp = false;
        this.tapBounce = {
          startAt: performance.now(),
          durationMs: 360,
        };
        // 轻点给一个清脆偏转拨动，越点越想盘
        const dir = this.velY >= 0 ? 1 : -1;
        this.velY = THREE.MathUtils.clamp(this.velY + dir * (6.5 + Math.random() * 2.5), -24, 24);
        this.velX = THREE.MathUtils.clamp(this.velX + (Math.random() - 0.5) * 4.2, -16, 16);
        this.dirty = true;
        this.ensureLoopRunning();
      },

      triggerFlickSpin: () => {
        if (!isOwner()) return;
        this.flipAnim = null;
        this.shouldSlerp = false;
        const dir = Math.random() > 0.2 ? 1 : -1;
        this.velY = dir * (17.5 + Math.random() * 5.0);
        this.velX = (Math.random() - 0.5) * 3.2;
        this.dirty = true;
        this.ensureLoopRunning();
      },

      triggerCoinFlip: () => {
        if (!isOwner()) return;
        const landBack = this.nextFlipToBack;
        this.nextFlipToBack = !landBack;
        const target = landBack ? HERO_BACK_QUAT.clone() : HERO_FRONT_QUAT.clone();
        const flips = landBack ? 3.5 : 4.0;
        this.flipAnim = {
          startAt: performance.now(),
          durationMs: 740,
          startQuat: this.currentQuat.clone(),
          targetQuat: target,
          axis: new THREE.Vector3(1.0, (Math.random() - 0.5) * 0.28, 0.08).normalize(),
          totalAngle: Math.PI * 2 * flips,
        };
        this.shouldSlerp = false;
        this.velX = 0;
        this.velY = 0;
        this.dirty = true;
        this.ensureLoopRunning();
      },

      resetView: (showBack = false) => {
        if (!isOwner()) return;
        this.flipAnim = null;
        this.velX = 0;
        this.velY = 0;
        this.targetQuat.copy(showBack ? HERO_BACK_QUAT : HERO_FRONT_QUAT);
        this.shouldSlerp = true;
        this.dirty = true;
        this.ensureLoopRunning();
      },

      dispose: () => {
        if (!isOwner()) return;
        this.stopLoop();
        this.container = null;
        this.callbacks = {};
        if (this.renderer?.domElement.parentElement) {
          this.renderer.domElement.parentElement.removeChild(this.renderer.domElement);
        }
        if (this.visibilityBound && typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', this.handleVisibilityChange);
          this.visibilityBound = false;
        }
      },
    };
  }

  private recordAngularTravel(rad: number) {
    if (rad <= 0) return;
    this.accumulatedRad += rad;
    const TWO_PI = Math.PI * 2;
    while (this.accumulatedRad >= TWO_PI) {
      this.accumulatedRad -= TWO_PI;
      this.callbacks.onTurnComplete?.();
    }
  }

  private notifySideIfChanged(force: boolean) {
    _tmpVec.copy(LOCAL_Z).applyQuaternion(this.currentQuat);
    const side: TokenSide = _tmpVec.z >= 0 ? 'front' : 'back';
    if (force || side !== this.lastReportedSide) {
      this.lastReportedSide = side;
      this.callbacks.onSideChange?.(side);
    }
  }

  private ensureLoopRunning() {
    if (this.rafId !== null || !this.container) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  private stopLoop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private tick = (now: number) => {
    this.rafId = null;
    if (!this.container || !this.activeRig) return;

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    let animating = false;
    let posY = 0;
    let scale = 1;
    let speedMagnitude = Math.hypot(this.velX, this.velY);

    // 1. 抛翻硬币抛物线动画
    if (this.flipAnim) {
      const elapsed = now - this.flipAnim.startAt;
      const t = Math.min(1, Math.max(0, elapsed / this.flipAnim.durationMs));
      const eased = 1 - Math.pow(1 - t, 3);
      const remaining = (1 - eased) * this.flipAnim.totalAngle;

      _tmpQ1.setFromAxisAngle(this.flipAnim.axis, remaining);
      this.currentQuat.copy(_tmpQ1).multiply(this.flipAnim.targetQuat).normalize();

      // 抛物线腾空 + 结尾轻微落手回弹
      if (t < 0.86) {
        const arcT = t / 0.86;
        posY = Math.sin(arcT * Math.PI) * 0.62;
        scale = 1 + Math.sin(arcT * Math.PI) * 0.14;
      } else {
        const landT = (t - 0.86) / 0.14;
        posY = -Math.sin(landT * Math.PI) * 0.06;
        scale = 1 - Math.sin(landT * Math.PI) * 0.04;
      }
      speedMagnitude = (1 - eased) * 18;
      this.dirty = true;
      this.notifySideIfChanged(false);

      if (t >= 1) {
        this.currentQuat.copy(this.flipAnim.targetQuat);
        this.recordAngularTravel(Math.PI * 2);
        this.flipAnim = null;
        this.notifySideIfChanged(false);
      } else {
        animating = true;
      }
    } else if (!this.isDragging) {
      // 2. 平滑复位到指定正面/背面
      if (this.shouldSlerp) {
        const alpha = 1 - Math.exp(-10.5 * dt);
        this.currentQuat.slerp(this.targetQuat, alpha);
        this.dirty = true;
        this.notifySideIfChanged(false);
        if (this.currentQuat.angleTo(this.targetQuat) < 0.004) {
          this.currentQuat.copy(this.targetQuat);
          this.shouldSlerp = false;
          this.notifySideIfChanged(false);
        } else {
          animating = true;
        }
      } else {
        // 3. 自由陀螺惯性滑行（自然指数阻尼）
        const speedSq = this.velX * this.velX + this.velY * this.velY;
        if (speedSq > 0.0009) {
          const damping = Math.exp(-2.15 * dt);
          this.velX *= damping;
          this.velY *= damping;
          const dRotX = this.velX * dt;
          const dRotY = this.velY * dt;
          _tmpQ1.setFromAxisAngle(WORLD_Y, dRotY);
          _tmpQ2.setFromAxisAngle(WORLD_X, dRotX);
          this.currentQuat.premultiply(_tmpQ1).premultiply(_tmpQ2).normalize();
          this.recordAngularTravel(Math.hypot(dRotX, dRotY));
          this.notifySideIfChanged(false);
          this.dirty = true;
          animating = true;
        } else {
          this.velX = 0;
          this.velY = 0;
        }

        // 4. 可选的缓慢自动展台盘转（默认关闭，开启才持续渲染）
        if (this.autoSpin) {
          const dRotY = 0.72 * dt;
          const dRotX = Math.sin(now * 0.0012) * 0.14 * dt;
          _tmpQ1.setFromAxisAngle(WORLD_Y, dRotY);
          _tmpQ2.setFromAxisAngle(WORLD_X, dRotX);
          this.currentQuat.premultiply(_tmpQ1).premultiply(_tmpQ2).normalize();
          this.recordAngularTravel(Math.abs(dRotY));
          this.notifySideIfChanged(false);
          this.dirty = true;
          animating = true;
        }
      }
    }

    // 5. 轻点弹跳微动效
    if (this.tapBounce) {
      const elapsed = now - this.tapBounce.startAt;
      const t = Math.min(1, elapsed / this.tapBounce.durationMs);
      const decay = Math.pow(1 - t, 1.8);
      scale *= 1 + Math.sin(t * Math.PI * 2.2) * decay * 0.085;
      posY += Math.sin(t * Math.PI) * decay * 0.08;
      this.dirty = true;
      if (t >= 1) {
        this.tapBounce = null;
      } else {
        animating = true;
      }
    }

    // 6. 柔和悬停视差倾斜
    const hoverLerp = 1 - Math.exp(-9.5 * dt);
    const dxH = this.hoverTargetX - this.hoverCurX;
    const dyH = this.hoverTargetY - this.hoverCurY;
    if (Math.abs(dxH) > 0.001 || Math.abs(dyH) > 0.001) {
      this.hoverCurX += dxH * hoverLerp;
      this.hoverCurY += dyH * hoverLerp;
      this.dirty = true;
      animating = true;
    } else {
      this.hoverCurX = this.hoverTargetX;
      this.hoverCurY = this.hoverTargetY;
    }

    // 7. 盘转速度联动微光（“越盘越亮”手感，静止自然回落）
    const speedBoost = Math.min(0.45, speedMagnitude * 0.022);
    const targetEmissive = this.activeRig.baseEmissiveIntensity + speedBoost;
    if (Math.abs(this.activeRig.emblemMaterial.emissiveIntensity - targetEmissive) > 0.004) {
      this.activeRig.emblemMaterial.emissiveIntensity +=
        (targetEmissive - this.activeRig.emblemMaterial.emissiveIntensity) *
        (1 - Math.exp(-10 * dt));
      this.dirty = true;
      animating = true;
    } else {
      this.activeRig.emblemMaterial.emissiveIntensity = targetEmissive;
    }

    // 8. 仅当画面脏时执行 1 次 WebGL 渲染
    if (this.dirty) {
      this.activeRig.group.position.set(0, posY, 0);
      this.activeRig.group.scale.setScalar(scale);

      if (!this.isDragging && !this.flipAnim && (this.hoverCurX !== 0 || this.hoverCurY !== 0)) {
        _hoverEuler.set(-this.hoverCurY * 0.18, this.hoverCurX * 0.22, 0, 'XYZ');
        _hoverQ.setFromEuler(_hoverEuler);
        this.activeRig.group.quaternion.copy(_hoverQ).multiply(this.currentQuat);
      } else {
        this.activeRig.group.quaternion.copy(this.currentQuat);
      }

      this.renderer!.render(this.scene!, this.camera!);
      this.dirty = false;
    }

    if (animating || this.isDragging) {
      this.rafId = requestAnimationFrame(this.tick);
    }
  };
}

export const elementToken3DManager = new ElementToken3DStageManager();
