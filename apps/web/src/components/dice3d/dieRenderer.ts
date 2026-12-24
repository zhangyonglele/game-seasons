import { DIE_OF_DESTINY_FACES, type SeasonDie } from '@seasons/game-data';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  BOX_GROUP_TO_FACE_INDEX,
  createRoundedDieGeometry,
  getFrontFacingFaceIndex,
  getTargetQuaternionForFace,
} from './dieGeometry';
import { getOrCreateDestinyFaceMaterial, getOrCreateFaceMaterial } from './dieTextures';

export interface RollAnimationState {
  startAt: number;
  durationMs: number;
  axis: THREE.Vector3;
  totalAngle: number;
  targetQuat: THREE.Quaternion;
}

export type DieIdleSpinMode = 'none' | 'float' | 'shake';

export interface DieRenderHandle {
  updateDie: (die: SeasonDie, withHeroTilt: boolean, animateToFace?: boolean) => void;
  updateDestinyFace: (faceIndex: number, withHeroTilt: boolean, animateToFace?: boolean) => void;
  setSize: (pixelWidth: number, pixelHeight: number) => void;
  setDragging: (dragging: boolean) => void;
  setIdleSpinMode: (mode: DieIdleSpinMode) => void;
  rotateByPointerDelta: (dx: number, dy: number) => void;
  setHoverOffset: (nx: number, ny: number) => void;
  snapToFace: (faceIndex: number, withHeroTilt?: boolean) => void;
  triggerRoll: (faceIndex: number, withHeroTilt?: boolean, delayMs?: number) => void;
  dispose: () => void;
}

interface DieSlot {
  id: number;
  canvas: HTMLCanvasElement;
  ctx2d: CanvasRenderingContext2D;
  pixelW: number;
  pixelH: number;
  mesh: THREE.Mesh;
  currentQuat: THREE.Quaternion;
  targetQuat: THREE.Quaternion;
  springBack: boolean;
  isDragging: boolean;
  shouldSlerpToTarget: boolean;
  velX: number;
  velY: number;
  hoverTargetX: number;
  hoverTargetY: number;
  hoverCurX: number;
  hoverCurY: number;
  idleSpinMode: DieIdleSpinMode;
  floatStartedAt: number;
  floatSettled: boolean;
  lastFloatRenderAt: number;
  lastDieKey: string;
  rollAnim: RollAnimationState | null;
  dirty: boolean;
  lastFrontFace: number;
  onFrontFaceChange?: (faceIndex: number) => void;
}

const WORLD_X = new THREE.Vector3(1, 0, 0);
const WORLD_Y = new THREE.Vector3(0, 1, 0);
/** 待掷骰进入新轮时轻柔漂浮 1.5 秒后平滑停驻至 0fps，兼顾入场动感与发呆期零 GPU 消耗 */
const FLOAT_SETTLE_DURATION_MS = 1500;
const _tmpQ1 = new THREE.Quaternion();
const _tmpQ2 = new THREE.Quaternion();
const _hoverQ = new THREE.Quaternion();
const _hoverEuler = new THREE.Euler();

class Dice3DRendererManager {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private geometry: THREE.BufferGeometry | null = null;
  private maxAnisotropy = 8;
  private bufSize = 512;
  private webglFailed = false;

  private slots = new Map<number, DieSlot>();
  private nextSlotId = 1;
  private rafId: number | null = null;
  private lastFrameTime = 0;
  private visibilityBound = false;

  private handleVisibilityChange = () => {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      return;
    }
    if (this.slots.size > 0) {
      this.ensureLoopRunning();
    }
  };

  private buildDieVisualKey(die: SeasonDie, withHeroTilt: boolean): string {
    return `${die.id}|${die.season}|${die.currentFaceIndex}|${withHeroTilt ? 1 : 0}`;
  }

  private ensureInitialized(): boolean {
    if (this.webglFailed) return false;
    if (this.renderer) return true;

    try {
      const renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(1);
      renderer.setSize(this.bufSize, this.bufSize, false);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.setClearColor(0x000000, 0);

      const scene = new THREE.Scene();

      // 程序化工作室柔光反射环境（无外部贴图网络请求，让树脂圆角有逼真高光反射）
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;
      pmrem.dispose();

      // 三点工作室布光：暖白主光 + 冰蓝轮廓光 + 柔和半球环境光
      const hemi = new THREE.HemisphereLight(0xf1f5f9, 0x0f172a, 0.9);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xfffbeb, 2.1);
      keyLight.position.set(2.8, 3.8, 4.2);
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0x93c5fd, 1.15);
      rimLight.position.set(-3.4, -2.0, 2.5);
      scene.add(rimLight);

      const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
      camera.position.set(0, 0, 3.35);
      camera.lookAt(0, 0, 0);

      this.renderer = renderer;
      this.scene = scene;
      this.camera = camera;
      this.geometry = createRoundedDieGeometry(1.0, 0.145, 5);
      this.maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      return true;
    } catch {
      this.webglFailed = true;
      return false;
    }
  }

  public isSupported(): boolean {
    return this.ensureInitialized();
  }

  private buildMaterialsForDie(die: SeasonDie): THREE.MeshPhysicalMaterial[] {
    return BOX_GROUP_TO_FACE_INDEX.map((faceIdx) => {
      const face = die.faces[faceIdx] ?? die.faces[0]!;
      return getOrCreateFaceMaterial(die.season, face, this.maxAnisotropy);
    });
  }

  private buildMaterialsForDestinyDie(): THREE.MeshPhysicalMaterial[] {
    return BOX_GROUP_TO_FACE_INDEX.map((faceIdx) => {
      const face = DIE_OF_DESTINY_FACES[faceIdx] ?? DIE_OF_DESTINY_FACES[0]!;
      return getOrCreateDestinyFaceMaterial(face, this.maxAnisotropy);
    });
  }

  public register(options: {
    canvas: HTMLCanvasElement;
    die?: SeasonDie;
    destinyFaceIndex?: number;
    pixelWidth: number;
    pixelHeight: number;
    springBack: boolean;
    withHeroTilt: boolean;
    onFrontFaceChange?: (faceIndex: number) => void;
  }): DieRenderHandle | null {
    if (!this.ensureInitialized() || !this.geometry) {
      return null;
    }

    const ctx2d = options.canvas.getContext('2d');
    if (!ctx2d) return null;

    const isDestiny = options.destinyFaceIndex !== undefined && !options.die;
    const initFaceIndex = isDestiny
      ? Math.max(0, Math.min(5, options.destinyFaceIndex ?? 0))
      : (options.die?.currentFaceIndex ?? 0);
    const materials = isDestiny
      ? this.buildMaterialsForDestinyDie()
      : this.buildMaterialsForDie(options.die!);
    const mesh = new THREE.Mesh(this.geometry, materials);

    const initQuat = getTargetQuaternionForFace(initFaceIndex, options.withHeroTilt);

    const id = this.nextSlotId++;
    const slot: DieSlot = {
      id,
      canvas: options.canvas,
      ctx2d,
      pixelW: Math.max(1, Math.round(options.pixelWidth)),
      pixelH: Math.max(1, Math.round(options.pixelHeight)),
      mesh,
      currentQuat: initQuat.clone(),
      targetQuat: initQuat.clone(),
      springBack: options.springBack,
      isDragging: false,
      shouldSlerpToTarget: false,
      velX: 0,
      velY: 0,
      hoverTargetX: 0,
      hoverTargetY: 0,
      hoverCurX: 0,
      hoverCurY: 0,
      idleSpinMode: 'none',
      floatStartedAt: 0,
      floatSettled: false,
      lastFloatRenderAt: 0,
      lastDieKey: isDestiny
        ? `DESTINY|${initFaceIndex}|${options.withHeroTilt ? 1 : 0}`
        : this.buildDieVisualKey(options.die!, options.withHeroTilt),
      rollAnim: null,
      dirty: true,
      lastFrontFace: initFaceIndex,
      onFrontFaceChange: options.onFrontFaceChange,
    };

    if (!this.visibilityBound && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      this.visibilityBound = true;
    }

    this.slots.set(id, slot);
    this.ensureLoopRunning();

    return {
      updateDie: (die, withHeroTilt, animateToFace = false) => {
        const nextKey = this.buildDieVisualKey(die, withHeroTilt);
        if (nextKey === slot.lastDieKey) {
          return;
        }
        slot.lastDieKey = nextKey;
        slot.mesh.material = this.buildMaterialsForDie(die);
        slot.targetQuat.copy(getTargetQuaternionForFace(die.currentFaceIndex, withHeroTilt));
        if (!slot.isDragging && !slot.rollAnim) {
          if (animateToFace) {
            slot.shouldSlerpToTarget = true;
          } else {
            slot.currentQuat.copy(slot.targetQuat);
          }
        }
        slot.dirty = true;
        this.ensureLoopRunning();
      },
      updateDestinyFace: (faceIndex, withHeroTilt, animateToFace = false) => {
        const clamped = Math.max(0, Math.min(5, faceIndex));
        const nextKey = `DESTINY|${clamped}|${withHeroTilt ? 1 : 0}`;
        if (nextKey === slot.lastDieKey) {
          return;
        }
        slot.lastDieKey = nextKey;
        slot.mesh.material = this.buildMaterialsForDestinyDie();
        slot.targetQuat.copy(getTargetQuaternionForFace(clamped, withHeroTilt));
        if (!slot.isDragging && !slot.rollAnim) {
          if (animateToFace) {
            slot.shouldSlerpToTarget = true;
          } else {
            slot.currentQuat.copy(slot.targetQuat);
          }
        }
        slot.dirty = true;
        this.ensureLoopRunning();
      },

      setSize: (pixelWidth, pixelHeight) => {
        const w = Math.max(1, Math.round(pixelWidth));
        const h = Math.max(1, Math.round(pixelHeight));
        if (slot.pixelW !== w || slot.pixelH !== h) {
          slot.pixelW = w;
          slot.pixelH = h;
          slot.dirty = true;
          this.ensureLoopRunning();
        }
      },

      setDragging: (dragging) => {
        slot.isDragging = dragging;
        if (dragging) {
          slot.rollAnim = null;
          slot.shouldSlerpToTarget = false;
          slot.velX = 0;
          slot.velY = 0;
        } else if (slot.springBack) {
          slot.shouldSlerpToTarget = true;
        }
        slot.dirty = true;
        this.ensureLoopRunning();
      },

      setIdleSpinMode: (mode) => {
        if (slot.idleSpinMode === mode) return;
        slot.idleSpinMode = mode;
        if (mode === 'float') {
          slot.floatStartedAt = performance.now();
          slot.floatSettled = false;
          slot.lastFloatRenderAt = 0;
        } else {
          slot.floatSettled = false;
          if (mode === 'none' && !slot.rollAnim && !slot.isDragging) {
            slot.shouldSlerpToTarget = true;
          }
        }
        slot.dirty = true;
        this.ensureLoopRunning();
      },

      rotateByPointerDelta: (dx, dy) => {
        // 轨迹球世界轴增量旋转：无论骰子转到什么角度，左右上下拖动永远符合屏幕直觉
        const speed = 0.0115;
        const rotY = dx * speed;
        const rotX = dy * speed;
        _tmpQ1.setFromAxisAngle(WORLD_Y, rotY);
        _tmpQ2.setFromAxisAngle(WORLD_X, rotX);
        slot.currentQuat.premultiply(_tmpQ1).premultiply(_tmpQ2).normalize();
        slot.velX = rotX;
        slot.velY = rotY;
        slot.shouldSlerpToTarget = false;
        slot.dirty = true;
        this.notifyFrontFaceIfChanged(slot);
        this.ensureLoopRunning();
      },

      setHoverOffset: (nx, ny) => {
        slot.hoverTargetX = nx;
        slot.hoverTargetY = ny;
        slot.dirty = true;
        this.ensureLoopRunning();
      },

      snapToFace: (faceIndex, withHeroTilt = false) => {
        slot.rollAnim = null;
        slot.velX = 0;
        slot.velY = 0;
        slot.targetQuat.copy(getTargetQuaternionForFace(faceIndex, withHeroTilt));
        slot.shouldSlerpToTarget = true;
        slot.dirty = true;
        this.ensureLoopRunning();
      },

      triggerRoll: (faceIndex, withHeroTilt = true, delayMs = 0) => {
        const target = getTargetQuaternionForFace(faceIndex, withHeroTilt);
        slot.targetQuat.copy(target);
        // 随机对角翻滚轴，让每颗骰子落桌轨迹自然且彼此不同
        const axis = new THREE.Vector3(
          (Math.random() - 0.5) * 2 || 0.7,
          (Math.random() - 0.5) * 2 || 0.6,
          (Math.random() - 0.5) * 1.1,
        ).normalize();
        slot.rollAnim = {
          startAt: performance.now() + delayMs,
          durationMs: 880 + Math.random() * 160,
          axis,
          totalAngle: Math.PI * (4.6 + Math.random() * 1.6),
          targetQuat: target.clone(),
        };
        slot.shouldSlerpToTarget = false;
        slot.velX = 0;
        slot.velY = 0;
        slot.dirty = true;
        this.ensureLoopRunning();
      },

      dispose: () => {
        this.slots.delete(id);
        if (this.slots.size === 0 && this.rafId !== null) {
          cancelAnimationFrame(this.rafId);
          this.rafId = null;
        }
      },
    };
  }

  private notifyFrontFaceIfChanged(slot: DieSlot) {
    if (!slot.onFrontFaceChange) return;
    const front = getFrontFacingFaceIndex(slot.currentQuat);
    if (front !== slot.lastFrontFace) {
      slot.lastFrontFace = front;
      slot.onFrontFaceChange(front);
    }
  }

  private ensureLoopRunning() {
    if (this.rafId !== null) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    let anyActive = false;

    for (const slot of this.slots.values()) {
      let animating = false;

      // 1. 掷骰 3D 翻滚抛物线动画
      if (slot.rollAnim) {
        const elapsed = now - slot.rollAnim.startAt;
        if (elapsed < 0) {
          // 错峰延迟等待期：保持预备旋转
          animating = true;
          slot.dirty = true;
        } else {
          const t = Math.min(1, elapsed / slot.rollAnim.durationMs);
          // 三次缓出减速，结尾带轻微弹性落定
          const eased = 1 - Math.pow(1 - t, 3);
          const remaining = (1 - eased) * slot.rollAnim.totalAngle;
          _tmpQ1.setFromAxisAngle(slot.rollAnim.axis, remaining);
          slot.currentQuat.copy(_tmpQ1).multiply(slot.rollAnim.targetQuat).normalize();

          // 抛起多段衰减弹跳与缩放冲击感（模拟树脂骰落入丝绒木盘）
          const bounceEnvelope = Math.pow(1 - t, 1.55);
          const bounceY = Math.abs(Math.sin(t * Math.PI * 2.85)) * bounceEnvelope * 0.56;
          const scalePop = 1 + Math.sin(t * Math.PI) * 0.11;
          slot.mesh.position.set(0, bounceY, 0);
          slot.mesh.scale.setScalar(scalePop);

          slot.dirty = true;
          this.notifyFrontFaceIfChanged(slot);

          if (t >= 1) {
            slot.currentQuat.copy(slot.rollAnim.targetQuat);
            slot.mesh.position.set(0, 0, 0);
            slot.mesh.scale.setScalar(1);
            slot.rollAnim = null;
            this.notifyFrontFaceIfChanged(slot);
          } else {
            animating = true;
          }
        }
      } else if (
        (slot.idleSpinMode === 'shake' || (slot.idleSpinMode === 'float' && !slot.floatSettled)) &&
        !slot.isDragging
      ) {
        // 待掷骰盅：新轮入场轻柔漂浮 1.5 秒后自动平滑停驻（0fps 零烤机）；摇骰蓄力全帧率翻滚
        const isShake = slot.idleSpinMode === 'shake';
        const floatElapsed = isShake ? 0 : now - slot.floatStartedAt;
        if (!isShake && floatElapsed >= FLOAT_SETTLE_DURATION_MS) {
          slot.floatSettled = true;
          slot.shouldSlerpToTarget = true;
          slot.mesh.position.set(0, 0, 0);
          slot.mesh.scale.setScalar(1);
          slot.dirty = true;
          animating = true;
        } else if (!isShake && slot.lastFloatRenderAt > 0 && now - slot.lastFloatRenderAt < 33) {
          animating = true;
        } else {
          const stepDt = isShake
            ? dt
            : slot.lastFloatRenderAt > 0
              ? Math.min(0.08, Math.max(0.001, (now - slot.lastFloatRenderAt) / 1000))
              : dt;
          if (!isShake) {
            slot.lastFloatRenderAt = now;
          }
          const progress = isShake ? 0 : Math.min(1, Math.max(0, floatElapsed / FLOAT_SETTLE_DURATION_MS));
          const envelope = isShake ? 1 : Math.max(0.15, 1 - progress * progress);
          const rx = (isShake ? 9.5 : 0.75 * envelope) * stepDt;
          const ry = (isShake ? 12.2 : 1.05 * envelope) * stepDt;
          _tmpQ1.setFromAxisAngle(WORLD_Y, ry);
          _tmpQ2.setFromAxisAngle(WORLD_X, rx);
          slot.currentQuat.premultiply(_tmpQ1).premultiply(_tmpQ2).normalize();
          const phase = now * (isShake ? 0.032 : 0.0026) + slot.id * 1.3;
          const bobY = isShake ? Math.sin(phase) * 0.13 : Math.sin(phase) * 0.055 * envelope;
          const jitterX = isShake ? Math.cos(phase * 1.4) * 0.08 : 0;
          slot.mesh.position.set(jitterX, bobY, 0);
          slot.mesh.scale.setScalar(isShake ? 1.04 : 1);
          slot.dirty = true;
          animating = true;
        }
      } else {
        slot.mesh.position.set(0, 0, 0);
        slot.mesh.scale.setScalar(1);

        // 2. 松手平滑复位 / 点击面按钮平滑转向
        if (!slot.isDragging && slot.shouldSlerpToTarget) {
          const alpha = 1 - Math.exp(-10.5 * dt);
          slot.currentQuat.slerp(slot.targetQuat, alpha);
          slot.dirty = true;
          this.notifyFrontFaceIfChanged(slot);
          if (slot.currentQuat.angleTo(slot.targetQuat) < 0.004) {
            slot.currentQuat.copy(slot.targetQuat);
            slot.shouldSlerpToTarget = false;
            this.notifyFrontFaceIfChanged(slot);
          } else {
            animating = true;
          }
        }

        // 3. 自由预览模式松手惯性滑行阻尼
        if (!slot.isDragging && !slot.springBack && !slot.shouldSlerpToTarget) {
          const speedSq = slot.velX * slot.velX + slot.velY * slot.velY;
          if (speedSq > 1e-6) {
            const damping = Math.exp(-6.5 * dt);
            slot.velX *= damping;
            slot.velY *= damping;
            _tmpQ1.setFromAxisAngle(WORLD_Y, slot.velY);
            _tmpQ2.setFromAxisAngle(WORLD_X, slot.velX);
            slot.currentQuat.premultiply(_tmpQ1).premultiply(_tmpQ2).normalize();
            slot.dirty = true;
            animating = true;
            this.notifyFrontFaceIfChanged(slot);
          } else {
            slot.velX = 0;
            slot.velY = 0;
          }
        }
      }

      // 4. 柔和悬停视差倾斜
      const hoverLerp = 1 - Math.exp(-10 * dt);
      const dxHover = slot.hoverTargetX - slot.hoverCurX;
      const dyHover = slot.hoverTargetY - slot.hoverCurY;
      if (Math.abs(dxHover) > 0.001 || Math.abs(dyHover) > 0.001) {
        slot.hoverCurX += dxHover * hoverLerp;
        slot.hoverCurY += dyHover * hoverLerp;
        slot.dirty = true;
        animating = true;
      } else {
        slot.hoverCurX = slot.hoverTargetX;
        slot.hoverCurY = slot.hoverTargetY;
      }

      if (slot.dirty) {
        this.renderSlot(slot);
        slot.dirty = false;
      }

      if (animating || slot.isDragging) {
        anyActive = true;
      }
    }

    if (anyActive) {
      this.rafId = requestAnimationFrame(this.tick);
    } else {
      this.rafId = null;
    }
  };

  private renderSlot(slot: DieSlot) {
    if (!this.renderer || !this.scene || !this.camera) return;

    const w = slot.pixelW;
    const h = slot.pixelH;
    const needed = Math.max(w, h);
    if (needed > this.bufSize) {
      this.bufSize = Math.min(1024, Math.ceil(needed / 64) * 64);
      this.renderer.setSize(this.bufSize, this.bufSize, false);
    }

    const renderW = Math.min(w, this.bufSize);
    const renderH = Math.min(h, this.bufSize);

    if (slot.canvas.width !== renderW || slot.canvas.height !== renderH) {
      slot.canvas.width = renderW;
      slot.canvas.height = renderH;
    }

    // 合成最终展示四元数（基础姿态 + 悬停微倾）
    if (!slot.isDragging && !slot.rollAnim && (slot.hoverCurX !== 0 || slot.hoverCurY !== 0)) {
      _hoverEuler.set(-slot.hoverCurY * 0.22, slot.hoverCurX * 0.26, 0, 'XYZ');
      _hoverQ.setFromEuler(_hoverEuler);
      slot.mesh.quaternion.copy(_hoverQ).multiply(slot.currentQuat);
    } else {
      slot.mesh.quaternion.copy(slot.currentQuat);
    }

    this.camera.aspect = renderW / renderH;
    this.camera.updateProjectionMatrix();

    // WebGL 视口原点在左下角，将内容渲染至画布顶部 [bufSize - renderH, bufSize]
    this.renderer.setViewport(0, this.bufSize - renderH, renderW, renderH);
    this.renderer.setScissor(0, this.bufSize - renderH, renderW, renderH);
    this.renderer.setScissorTest(true);

    this.scene.add(slot.mesh);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.scene.remove(slot.mesh);

    slot.ctx2d.clearRect(0, 0, renderW, renderH);
    slot.ctx2d.drawImage(
      this.renderer.domElement,
      0,
      0,
      renderW,
      renderH,
      0,
      0,
      renderW,
      renderH,
    );
  }
}

export const dice3DManager = new Dice3DRendererManager();
