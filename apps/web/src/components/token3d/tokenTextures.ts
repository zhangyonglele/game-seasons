import type { ElementType } from '@seasons/game-data';
import * as THREE from 'three';

const TEX_SIZE = 512;

export interface ElementTokenTheme {
  id: ElementType;
  zhName: string;
  enName: string;
  craftTitle: string;
  materialNote: string;
  lore: string;
  // Color palette for 3D materials & lighting
  coreHex: number;
  coreDarkHex: string;
  coreMidHex: string;
  coreLightHex: string;
  rimHex: number;
  rimAccentHex: string;
  emblemHex: number;
  emblemEmissiveHex: number;
  rimLightHex: number;
  glowCss: string;
  // Physical material tuning
  coreRoughness: number;
  coreMetalness: number;
  coreClearcoat: number;
  coreClearcoatRoughness: number;
  coreIridescence: number;
  rimRoughness: number;
  rimMetalness: number;
  emblemRoughness: number;
  emblemMetalness: number;
  emblemClearcoat: number;
}

export const ELEMENT_TOKEN_THEMES: Record<ElementType, ElementTokenTheme> = {
  water: {
    id: 'water',
    zhName: '水能量标记',
    enName: 'Water Energy',
    craftTitle: '深海琉璃 · 潮汐徽章',
    materialNote: '钴蓝琉璃釉面 + 霜银波纹边环',
    lore: '流转于冬春两季的丰沛魔力，待秋风起时化作三倍稀缺水晶。',
    coreHex: 0x0b3b66,
    coreDarkHex: '#04182e',
    coreMidHex: '#0c4374',
    coreLightHex: '#38bdf8',
    rimHex: 0xb8dcf5,
    rimAccentHex: '#7dd3fc',
    emblemHex: 0x67e8f9,
    emblemEmissiveHex: 0x0ea5e9,
    rimLightHex: 0x38bdf8,
    glowCss: 'rgba(56, 189, 248, 0.32)',
    coreRoughness: 0.14,
    coreMetalness: 0.12,
    coreClearcoat: 1.0,
    coreClearcoatRoughness: 0.06,
    coreIridescence: 0.18,
    rimRoughness: 0.22,
    rimMetalness: 0.86,
    emblemRoughness: 0.12,
    emblemMetalness: 0.18,
    emblemClearcoat: 1.0,
  },
  earth: {
    id: 'earth',
    zhName: '土能量标记',
    enName: 'Earth Energy',
    craftTitle: '琥珀岩印 · 八棱石章',
    materialNote: '温润陶褐矿石 + 锻打古铜八棱框',
    lore: '沉稳厚重的原初大地结晶，在万物封冻的严冬价值连城。',
    coreHex: 0x4b2812,
    coreDarkHex: '#231005',
    coreMidHex: '#593017',
    coreLightHex: '#c98850',
    rimHex: 0xc98a4b,
    rimAccentHex: '#e4b484',
    emblemHex: 0xdca574,
    emblemEmissiveHex: 0x92400e,
    rimLightHex: 0xd99b62,
    glowCss: 'rgba(201, 136, 80, 0.3)',
    coreRoughness: 0.42,
    coreMetalness: 0.08,
    coreClearcoat: 0.34,
    coreClearcoatRoughness: 0.28,
    coreIridescence: 0.0,
    rimRoughness: 0.32,
    rimMetalness: 0.78,
    emblemRoughness: 0.34,
    emblemMetalness: 0.24,
    emblemClearcoat: 0.45,
  },
  fire: {
    id: 'fire',
    zhName: '火能量标记',
    enName: 'Fire Energy',
    craftTitle: '熔金日轮 · 炽焰徽章',
    materialNote: '黑曜绯红珐琅 + 锻金日芒齿边',
    lore: '炽烈奔涌的夏秋之火，在万物萌发的初春最为稀缺珍贵。',
    coreHex: 0x521015,
    coreDarkHex: '#280608',
    coreMidHex: '#70141c',
    coreLightHex: '#fb7185',
    rimHex: 0xf4b64c,
    rimAccentHex: '#fde08a',
    emblemHex: 0xff924c,
    emblemEmissiveHex: 0xe11d48,
    rimLightHex: 0xfb923c,
    glowCss: 'rgba(251, 113, 133, 0.32)',
    coreRoughness: 0.18,
    coreMetalness: 0.15,
    coreClearcoat: 0.92,
    coreClearcoatRoughness: 0.09,
    coreIridescence: 0.12,
    rimRoughness: 0.2,
    rimMetalness: 0.9,
    emblemRoughness: 0.18,
    emblemMetalness: 0.35,
    emblemClearcoat: 0.95,
  },
  air: {
    id: 'air',
    zhName: '风能量标记',
    enName: 'Air Energy',
    craftTitle: '苍穹云珀 · 银翼徽章',
    materialNote: '月光青白蛋白石 + 秘银双槽环边',
    lore: '轻盈迅捷的秋冬疾风，在酷暑难耐的盛夏一缕难求。',
    coreHex: 0x164247,
    coreDarkHex: '#0a2126',
    coreMidHex: '#1d565c',
    coreLightHex: '#ccf7f2',
    rimHex: 0xd9f3f2,
    rimAccentHex: '#f0fdfa',
    emblemHex: 0xe6fffc,
    emblemEmissiveHex: 0x5eead4,
    rimLightHex: 0x99f6e4,
    glowCss: 'rgba(153, 246, 228, 0.3)',
    coreRoughness: 0.14,
    coreMetalness: 0.12,
    coreClearcoat: 1.0,
    coreClearcoatRoughness: 0.05,
    coreIridescence: 0.72,
    rimRoughness: 0.18,
    rimMetalness: 0.88,
    emblemRoughness: 0.14,
    emblemMetalness: 0.3,
    emblemClearcoat: 1.0,
  },
};

export interface TokenTextureSet {
  frontMap: THREE.CanvasTexture;
  frontBump: THREE.CanvasTexture;
  backMap: THREE.CanvasTexture;
  backBump: THREE.CanvasTexture;
  edgeBump: THREE.CanvasTexture;
}

const textureCache = new Map<ElementType, TokenTextureSet>();

/** 确定性伪随机噪声，保证每次生成的矿石/釉面纹理完全一致且零闪烁 */
function hash2d(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function createCanvas(size = TEX_SIZE): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  wrapRepeat = false,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = Math.min(8, anisotropy);
  if (wrapRepeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

/** 在指定画布上绘制元素的精致底盘纹理（含微粒质感、同心奥术刻环、元素专属暗纹） */
function paintFaceBase(
  cCtx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  element: ElementType,
  isBack: boolean,
) {
  const theme = ELEMENT_TOKEN_THEMES[element];
  const cx = TEX_SIZE / 2;
  const cy = TEX_SIZE / 2;
  const radius = TEX_SIZE * 0.49;

  // 1. 径向基底色 + 高度场底色
  const grad = cCtx.createRadialGradient(
    cx - 32,
    cy - 36,
    12,
    cx,
    cy,
    radius,
  );
  grad.addColorStop(0, theme.coreLightHex);
  grad.addColorStop(0.28, theme.coreMidHex);
  grad.addColorStop(0.84, theme.coreDarkHex);
  grad.addColorStop(1, '#04060b');
  cCtx.fillStyle = grad;
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // 2. 元素专属内部微纹理（水波涟漪 / 岩石裂纹 / 太阳放射芒 / 旋风流线）
  cCtx.save();
  bCtx.save();
  if (element === 'water') {
    // 同心潮汐水波纹
    for (let r = 46; r <= 212; r += 26) {
      cCtx.beginPath();
      cCtx.arc(cx, cy, r, 0, Math.PI * 2);
      cCtx.strokeStyle = 'rgba(125, 211, 252, 0.14)';
      cCtx.lineWidth = 3;
      cCtx.stroke();

      bCtx.beginPath();
      bCtx.arc(cx, cy, r, 0, Math.PI * 2);
      bCtx.strokeStyle = 'rgba(220, 220, 220, 0.35)';
      bCtx.lineWidth = 4;
      bCtx.stroke();
    }
    // 柔光折射斑点
    for (let i = 0; i < 24; i++) {
      const a = hash2d(i, 1, 1) * Math.PI * 2;
      const dist = 50 + hash2d(i, 2, 1) * 145;
      const rr = 6 + hash2d(i, 3, 1) * 16;
      const x = cx + Math.cos(a) * dist;
      const y = cy + Math.sin(a) * dist;
      const g = cCtx.createRadialGradient(x, y, 0, x, y, rr);
      g.addColorStop(0, 'rgba(186, 230, 253, 0.22)');
      g.addColorStop(1, 'rgba(186, 230, 253, 0)');
      cCtx.fillStyle = g;
      cCtx.beginPath();
      cCtx.arc(x, y, rr, 0, Math.PI * 2);
      cCtx.fill();
    }
  } else if (element === 'earth') {
    // 温润矿石颗粒 + 天然几何晶脉
    for (let i = 0; i < 420; i++) {
      const x = hash2d(i, 1, 2) * TEX_SIZE;
      const y = hash2d(i, 2, 2) * TEX_SIZE;
      const sz = 1.5 + hash2d(i, 3, 2) * 3.5;
      const light = hash2d(i, 4, 2) > 0.5;
      cCtx.fillStyle = light ? 'rgba(228, 180, 132, 0.12)' : 'rgba(20, 8, 2, 0.2)';
      cCtx.fillRect(x, y, sz, sz);
      bCtx.fillStyle = light ? 'rgba(210, 210, 210, 0.25)' : 'rgba(55, 55, 55, 0.28)';
      bCtx.fillRect(x, y, sz, sz);
    }
    // 八边形内嵌石刻纹
    for (const r of [188, 166]) {
      cCtx.beginPath();
      bCtx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4 + Math.PI / 8;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (k === 0) {
          cCtx.moveTo(x, y);
          bCtx.moveTo(x, y);
        } else {
          cCtx.lineTo(x, y);
          bCtx.lineTo(x, y);
        }
      }
      cCtx.closePath();
      bCtx.closePath();
      cCtx.strokeStyle = 'rgba(228, 180, 132, 0.34)';
      cCtx.lineWidth = r === 188 ? 4 : 2;
      cCtx.stroke();
      bCtx.strokeStyle = 'rgba(35, 35, 35, 0.75)';
      bCtx.lineWidth = r === 188 ? 6 : 3;
      bCtx.stroke();
    }
  } else if (element === 'fire') {
    // 太阳放射芒纹
    const rays = 24;
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * Math.PI * 2;
      cCtx.beginPath();
      cCtx.moveTo(cx + Math.cos(a) * 58, cy + Math.sin(a) * 58);
      cCtx.lineTo(cx + Math.cos(a) * 204, cy + Math.sin(a) * 204);
      cCtx.strokeStyle = i % 2 === 0 ? 'rgba(253, 186, 116, 0.26)' : 'rgba(251, 113, 133, 0.14)';
      cCtx.lineWidth = i % 2 === 0 ? 3.5 : 1.5;
      cCtx.stroke();

      bCtx.beginPath();
      bCtx.moveTo(cx + Math.cos(a) * 62, cy + Math.sin(a) * 62);
      bCtx.lineTo(cx + Math.cos(a) * 200, cy + Math.sin(a) * 200);
      bCtx.strokeStyle = i % 2 === 0 ? 'rgba(225, 225, 225, 0.45)' : 'rgba(170, 170, 170, 0.25)';
      bCtx.lineWidth = i % 2 === 0 ? 4 : 2;
      bCtx.stroke();
    }
  } else {
    // 风：优雅螺旋流线弧
    for (let i = 0; i < 6; i++) {
      const baseAngle = (i / 6) * Math.PI * 2;
      cCtx.beginPath();
      bCtx.beginPath();
      cCtx.arc(cx, cy, 128 + (i % 2) * 38, baseAngle, baseAngle + Math.PI * 0.65);
      bCtx.arc(cx, cy, 128 + (i % 2) * 38, baseAngle, baseAngle + Math.PI * 0.65);
      cCtx.strokeStyle = 'rgba(204, 247, 242, 0.22)';
      cCtx.lineWidth = 3;
      cCtx.stroke();
      bCtx.strokeStyle = 'rgba(220, 220, 220, 0.4)';
      bCtx.lineWidth = 3.5;
      bCtx.stroke();
    }
  }
  cCtx.restore();
  bCtx.restore();

  // 3. 外圈精密刻度环（正反面共有，增强硬币/手把件精致感）
  cCtx.save();
  bCtx.save();
  cCtx.beginPath();
  cCtx.arc(cx, cy, 206, 0, Math.PI * 2);
  cCtx.strokeStyle = theme.rimAccentHex;
  cCtx.globalAlpha = 0.55;
  cCtx.lineWidth = 4;
  cCtx.stroke();

  bCtx.beginPath();
  bCtx.arc(cx, cy, 206, 0, Math.PI * 2);
  bCtx.strokeStyle = '#e8e8e8';
  bCtx.lineWidth = 6;
  bCtx.stroke();

  // 36 个星盘微刻点
  const dots = element === 'earth' ? 16 : 36;
  for (let i = 0; i < dots; i++) {
    const a = (i / dots) * Math.PI * 2;
    const x = cx + Math.cos(a) * 192;
    const y = cy + Math.sin(a) * 192;
    const isCardinal = i % (dots / 4) === 0;
    const r = isCardinal ? 4.8 : 2.3;

    cCtx.beginPath();
    cCtx.arc(x, y, r, 0, Math.PI * 2);
    cCtx.fillStyle = theme.rimAccentHex;
    cCtx.globalAlpha = isCardinal ? 0.85 : 0.45;
    cCtx.fill();

    bCtx.beginPath();
    bCtx.arc(x, y, r + 0.6, 0, Math.PI * 2);
    bCtx.fillStyle = isCardinal ? '#f5f5f5' : '#c8c8c8';
    bCtx.fill();
  }
  cCtx.restore();
  bCtx.restore();

  // 4. 背面专属：《四季物语》奥术星盘铭纹 + 四季转化徽印（翻转盘玩时背面同样精致！）
  if (isBack) {
    cCtx.save();
    bCtx.save();

    // 背面内凹奥术双环
    for (const [r, w] of [
      [158, 3.5],
      [134, 2],
      [88, 2.5],
    ] as const) {
      cCtx.beginPath();
      cCtx.arc(cx, cy, r, 0, Math.PI * 2);
      cCtx.strokeStyle = theme.rimAccentHex;
      cCtx.globalAlpha = 0.65;
      cCtx.lineWidth = w;
      cCtx.stroke();

      bCtx.beginPath();
      bCtx.arc(cx, cy, r, 0, Math.PI * 2);
      bCtx.strokeStyle = '#ececec';
      bCtx.lineWidth = w + 2;
      bCtx.stroke();
    }

    // 四象限星芒连接线
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const r0 = i % 2 === 0 ? 88 : 134;
      const r1 = 158;
      cCtx.beginPath();
      cCtx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      cCtx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      cCtx.strokeStyle = theme.rimAccentHex;
      cCtx.globalAlpha = 0.55;
      cCtx.lineWidth = i % 2 === 0 ? 3 : 2;
      cCtx.stroke();

      bCtx.beginPath();
      bCtx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      bCtx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      bCtx.strokeStyle = '#dcdcdc';
      bCtx.lineWidth = 4;
      bCtx.stroke();
    }

    // 背面环绕小字铭文（SEASONS · ELEMENT）
    const title = `• SEASONS • ${theme.enName.toUpperCase()} `;
    const chars = (title + title).split('');
    cCtx.font = '700 18px ui-sans-serif, system-ui, sans-serif';
    cCtx.textAlign = 'center';
    cCtx.textBaseline = 'middle';
    cCtx.fillStyle = theme.rimAccentHex;
    cCtx.globalAlpha = 0.78;
    bCtx.font = '700 18px ui-sans-serif, system-ui, sans-serif';
    bCtx.textAlign = 'center';
    bCtx.textBaseline = 'middle';
    bCtx.fillStyle = '#e5e5e5';

    const ringR = 146;
    const step = (Math.PI * 2) / chars.length;
    chars.forEach((ch, idx) => {
      const angle = idx * step - Math.PI / 2;
      cCtx.save();
      cCtx.translate(cx + Math.cos(angle) * ringR, cy + Math.sin(angle) * ringR);
      cCtx.rotate(angle + Math.PI / 2);
      cCtx.fillText(ch, 0, 0);
      cCtx.restore();

      bCtx.save();
      bCtx.translate(cx + Math.cos(angle) * ringR, cy + Math.sin(angle) * ringR);
      bCtx.rotate(angle + Math.PI / 2);
      bCtx.fillText(ch, 0, 0);
      bCtx.restore();
    });

    // 中心徽印底衬星盘
    cCtx.beginPath();
    cCtx.arc(cx, cy, 82, 0, Math.PI * 2);
    const centerGrad = cCtx.createRadialGradient(cx, cy, 6, cx, cy, 82);
    centerGrad.addColorStop(0, theme.coreLightHex);
    centerGrad.addColorStop(0.65, theme.coreMidHex);
    centerGrad.addColorStop(1, theme.coreDarkHex);
    cCtx.globalAlpha = 0.75;
    cCtx.fillStyle = centerGrad;
    cCtx.fill();

    // 中央元素汉字水印
    cCtx.globalAlpha = 0.9;
    cCtx.font = '900 72px "Songti SC", "Noto Serif SC", serif';
    cCtx.fillStyle = theme.rimAccentHex;
    cCtx.fillText(theme.zhName.slice(0, 1), cx, cy + 3);

    bCtx.font = '900 72px "Songti SC", "Noto Serif SC", serif';
    bCtx.fillStyle = '#ffffff';
    bCtx.fillText(theme.zhName.slice(0, 1), cx, cy + 3);

    cCtx.restore();
    bCtx.restore();
  }
}

/** 侧面滚花/棱纹法线贴图（让边缘转到侧光时呈现细腻金属拉丝与防滑齿纹） */
function createEdgeBumpCanvas(element: ElementType): HTMLCanvasElement {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);

  if (element === 'water') {
    // 柔滑波浪凹槽
    ctx.strokeStyle = '#d4d4d4';
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 2) {
      const y = h / 2 + Math.sin((x / w) * Math.PI * 12) * 10;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  } else if (element === 'earth') {
    // 锻打石刻粗颗粒
    for (let i = 0; i < 240; i++) {
      const x = hash2d(i, 1, 9) * w;
      const y = hash2d(i, 2, 9) * h;
      const sz = 2 + hash2d(i, 3, 9) * 5;
      ctx.fillStyle = hash2d(i, 4, 9) > 0.5 ? '#b8b8b8' : '#4a4a4a';
      ctx.fillRect(x, y, sz, sz);
    }
  } else if (element === 'fire') {
    // 精细金币斜齿滚花
    const teeth = 48;
    const step = w / teeth;
    for (let i = 0; i < teeth; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#dcdcdc' : '#484848';
      ctx.fillRect(i * step, 8, step * 0.55, h - 16);
    }
  } else {
    // 风：双道精密车床银槽
    ctx.fillStyle = '#383838';
    ctx.fillRect(0, 18, w, 6);
    ctx.fillRect(0, h - 24, w, 6);
    ctx.fillStyle = '#d8d8d8';
    ctx.fillRect(0, h / 2 - 4, w, 8);
  }

  return canvas;
}

export function getOrCreateTokenTextures(
  element: ElementType,
  anisotropy: number,
): TokenTextureSet {
  const cached = textureCache.get(element);
  if (cached) return cached;

  const frontC = createCanvas();
  const frontB = createCanvas();
  paintFaceBase(frontC.ctx, frontB.ctx, element, false);

  const backC = createCanvas();
  const backB = createCanvas();
  paintFaceBase(backC.ctx, backB.ctx, element, true);

  const edgeCanvas = createEdgeBumpCanvas(element);

  const set: TokenTextureSet = {
    frontMap: finalizeTexture(frontC.canvas, true, anisotropy),
    frontBump: finalizeTexture(frontB.canvas, false, anisotropy),
    backMap: finalizeTexture(backC.canvas, true, anisotropy),
    backBump: finalizeTexture(backB.canvas, false, anisotropy),
    edgeBump: finalizeTexture(edgeCanvas, false, anisotropy, true),
  };

  textureCache.set(element, set);
  return set;
}
