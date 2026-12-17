import type { DestinyDieFace, DieFace, ElementType, Season } from '@seasons/game-data';
import * as THREE from 'three';

const TEX_SIZE = 512;

interface SeasonPalette {
  base: string;
  center: string;
  edge: string;
  insetDark: string;
  insetLight: string;
  accent: string;
  pipRing: string;
}

const SEASON_PALETTES: Record<Season, SeasonPalette> = {
  winter: {
    base: '#123d7a',
    center: '#1f5cb0',
    edge: '#0c2a59',
    insetDark: 'rgba(4, 15, 38, 0.55)',
    insetLight: 'rgba(147, 210, 255, 0.32)',
    accent: '#7dd3fc',
    pipRing: 'rgba(186, 230, 253, 0.78)',
  },
  spring: {
    base: '#125c3c',
    center: '#1c8556',
    edge: '#0b3d27',
    insetDark: 'rgba(3, 28, 16, 0.55)',
    insetLight: 'rgba(134, 239, 172, 0.32)',
    accent: '#6ee7b7',
    pipRing: 'rgba(167, 243, 208, 0.78)',
  },
  summer: {
    base: '#b36b09',
    center: '#d98a16',
    edge: '#7c4604',
    insetDark: 'rgba(56, 28, 2, 0.52)',
    insetLight: 'rgba(254, 240, 138, 0.42)',
    accent: '#fde047',
    pipRing: 'rgba(254, 243, 199, 0.85)',
  },
  autumn: {
    base: '#961c2e',
    center: '#c4273e',
    edge: '#660f1c',
    insetDark: 'rgba(42, 4, 12, 0.55)',
    insetLight: 'rgba(253, 164, 175, 0.34)',
    accent: '#fda4af',
    pipRing: 'rgba(254, 205, 211, 0.82)',
  },
};

interface ElementVisual {
  plateFill: string;
  ringStroke: string;
  glyphFill: string;
  glow: string;
  path: string;
}

const ELEMENT_VISUALS: Record<ElementType, ElementVisual> = {
  water: {
    plateFill: '#08233d',
    ringStroke: '#38bdf8',
    glyphFill: '#7dd3fc',
    glow: 'rgba(56, 189, 248, 0.45)',
    path: 'M12 2.5C12 2.5 5.5 10.2 5.5 14.8C5.5 18.5 8.4 21.5 12 21.5C15.6 21.5 18.5 18.5 18.5 14.8C18.5 10.2 12 2.5 12 2.5Z',
  },
  earth: {
    plateFill: '#2c1709',
    ringStroke: '#b87642',
    glyphFill: '#dba87c',
    glow: 'rgba(184, 118, 66, 0.5)',
    path: 'M6.2 7.8L10.6 5.4L14.6 8L11.2 10.2ZM5.2 9.1L10.6 11.5L9.5 18.2L3.8 18.2L3.2 13.6ZM12 11.7L15.4 9.5L16.2 13.5L14.2 18.2L10.9 18.2ZM17.2 14.5L19.7 13.3L21 15.9L20.1 18.2L15.8 18.2Z',
  },
  fire: {
    plateFill: '#3b0d0c',
    ringStroke: '#fb7185',
    glyphFill: '#fdba74',
    glow: 'rgba(251, 113, 133, 0.5)',
    path: 'M12.7 2.4C12.7 2.4 16.5 6.1 16.5 10.2C16.5 11.4 16 12.5 15.2 13.3C15.6 12.1 15.3 10.7 14.5 9.8C14.5 9.8 14.2 12.3 12.4 13.7C11.4 14.5 11.2 16 12 17C10.5 16.4 9.7 14.8 10.2 13.2C8.3 14.5 7.5 16.8 8.3 18.8C9.2 20.8 11.3 21.8 13.5 21.5C16.8 21.1 19 18 19 14.4C19 9.5 15.5 5 12.7 2.4Z',
  },
  air: {
    plateFill: '#122c30',
    ringStroke: '#c8f7f2',
    glyphFill: '#effefd',
    glow: 'rgba(186, 245, 238, 0.55)',
    path: 'M4 9H15.5C17.2 9 18.5 7.7 18.5 6C18.5 4.3 17.2 3 15.5 3C14 3 12.8 4 12.5 5.4H14.6C14.8 5 15.1 4.8 15.5 4.8C16.2 4.8 16.7 5.3 16.7 6C16.7 6.7 16.2 7.2 15.5 7.2H4V9ZM4 13H18C19.7 13 21 14.3 21 16C21 17.7 19.7 19 18 19C16.5 19 15.3 18 15 16.6H17.1C17.3 17 17.6 17.2 18 17.2C18.7 17.2 19.2 16.7 19.2 16C19.2 15.3 18.7 14.8 18 14.8H4V13ZM4 17H11.5C12.9 17 14 18.1 14 19.5C14 20.9 12.9 22 11.5 22C10.3 22 9.3 21.2 9.1 20.1H11C11.1 20.3 11.3 20.4 11.5 20.4C12 20.4 12.4 20 12.4 19.5C12.4 19 12 18.6 11.5 18.6H4V17Z',
  },
};

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawElementMedallion(
  cCtx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  element: ElementType,
  cx: number,
  cy: number,
  radius: number,
) {
  const vis = ELEMENT_VISUALS[element];

  // Bump: 徽章底盘略微凹刻，外环微微凸起
  bCtx.save();
  bCtx.beginPath();
  bCtx.arc(cx, cy, radius + 3, 0, Math.PI * 2);
  bCtx.fillStyle = '#909090';
  bCtx.fill();
  bCtx.beginPath();
  bCtx.arc(cx, cy, radius, 0, Math.PI * 2);
  bCtx.strokeStyle = '#ececec';
  bCtx.lineWidth = 4;
  bCtx.stroke();
  bCtx.restore();

  // Roughness: 徽章底漆偏哑光，边缘金属光泽
  rCtx.save();
  rCtx.beginPath();
  rCtx.arc(cx, cy, radius, 0, Math.PI * 2);
  rCtx.fillStyle = '#686868';
  rCtx.fill();
  rCtx.strokeStyle = '#383838';
  rCtx.lineWidth = 5;
  rCtx.stroke();
  rCtx.restore();

  // Color: 阴影 + 暗色底盘 + 彩色描边 + 矢量元素符文
  cCtx.save();
  cCtx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  cCtx.shadowBlur = 10;
  cCtx.shadowOffsetY = 4;

  const grad = cCtx.createRadialGradient(
    cx - radius * 0.28,
    cy - radius * 0.28,
    radius * 0.1,
    cx,
    cy,
    radius,
  );
  grad.addColorStop(0, '#1e293b');
  grad.addColorStop(0.55, vis.plateFill);
  grad.addColorStop(1, '#020617');

  cCtx.beginPath();
  cCtx.arc(cx, cy, radius, 0, Math.PI * 2);
  cCtx.fillStyle = grad;
  cCtx.fill();

  cCtx.shadowColor = vis.glow;
  cCtx.shadowBlur = 12;
  cCtx.shadowOffsetY = 0;
  cCtx.lineWidth = Math.max(4, radius * 0.11);
  cCtx.strokeStyle = vis.ringStroke;
  cCtx.stroke();
  cCtx.restore();

  // 绘制元素图标矢量路径
  const iconScale = (radius * 1.32) / 24;
  cCtx.save();
  cCtx.translate(cx - 12 * iconScale, cy - 12 * iconScale);
  cCtx.scale(iconScale, iconScale);
  const path = new Path2D(vis.path);
  cCtx.fillStyle = vis.glyphFill;
  cCtx.shadowColor = vis.glow;
  cCtx.shadowBlur = 6;
  cCtx.fill(path);
  cCtx.restore();

  // 在凹凸图上轻微凸起符文
  bCtx.save();
  bCtx.translate(cx - 12 * iconScale, cy - 12 * iconScale);
  bCtx.scale(iconScale, iconScale);
  bCtx.fillStyle = '#dadada';
  bCtx.fill(new Path2D(vis.path));
  bCtx.restore();
}

function drawCrystalBadge(
  cCtx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  value: number,
  cx: number,
  cy: number,
  scale: number,
) {
  const pillW = 148 * scale;
  const pillH = 74 * scale;
  const x = cx - pillW / 2;
  const y = cy - pillH / 2;
  const r = pillH / 2;

  // Bump & roughness
  bCtx.save();
  drawRoundedRectPath(bCtx, x, y, pillW, pillH, r);
  bCtx.fillStyle = '#9a9a9a';
  bCtx.fill();
  bCtx.lineWidth = 4;
  bCtx.strokeStyle = '#ececec';
  bCtx.stroke();
  bCtx.restore();

  rCtx.save();
  drawRoundedRectPath(rCtx, x, y, pillW, pillH, r);
  rCtx.fillStyle = '#585858';
  rCtx.fill();
  rCtx.restore();

  // Color: 水晶紫宝石底托
  cCtx.save();
  cCtx.shadowColor = 'rgba(0, 0, 0, 0.5)';
  cCtx.shadowBlur = 10;
  cCtx.shadowOffsetY = 4;
  const bg = cCtx.createLinearGradient(x, y, x, y + pillH);
  bg.addColorStop(0, '#581c87');
  bg.addColorStop(1, '#2e1065');
  drawRoundedRectPath(cCtx, x, y, pillW, pillH, r);
  cCtx.fillStyle = bg;
  cCtx.fill();

  cCtx.shadowColor = 'rgba(232, 121, 249, 0.45)';
  cCtx.shadowBlur = 10;
  cCtx.shadowOffsetY = 0;
  cCtx.lineWidth = 4 * scale;
  cCtx.strokeStyle = '#e879f9';
  cCtx.stroke();
  cCtx.restore();

  // 左侧棱面水晶钻石
  const gemX = cx - pillW * 0.22;
  const gemR = pillH * 0.34;
  cCtx.save();
  cCtx.beginPath();
  cCtx.moveTo(gemX, cy - gemR);
  cCtx.lineTo(gemX + gemR * 0.78, cy - gemR * 0.1);
  cCtx.lineTo(gemX, cy + gemR);
  cCtx.lineTo(gemX - gemR * 0.78, cy - gemR * 0.1);
  cCtx.closePath();
  const gemGrad = cCtx.createLinearGradient(gemX - gemR, cy - gemR, gemX + gemR, cy + gemR);
  gemGrad.addColorStop(0, '#fdf4ff');
  gemGrad.addColorStop(0.45, '#e879f9');
  gemGrad.addColorStop(1, '#a21caf');
  cCtx.fillStyle = gemGrad;
  cCtx.fill();
  cCtx.strokeStyle = '#ffffff';
  cCtx.lineWidth = 2 * scale;
  cCtx.stroke();
  cCtx.restore();

  // 右侧粗体水晶数值
  cCtx.save();
  cCtx.font = `900 ${Math.round(44 * scale)}px "Inter", system-ui, -apple-system, sans-serif`;
  cCtx.textAlign = 'center';
  cCtx.textBaseline = 'middle';
  cCtx.fillStyle = '#ffffff';
  cCtx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  cCtx.shadowBlur = 5;
  cCtx.fillText(String(value), cx + pillW * 0.18, cy + 2 * scale);
  cCtx.restore();
}

function drawBigSixCrystal(
  cCtx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  value: number,
  cx: number,
  cy: number,
) {
  // 超大雕花紫水晶菱形徽记（专属 +6 水晶面）
  const rx = 98;
  const ry = 104;

  bCtx.save();
  bCtx.beginPath();
  bCtx.moveTo(cx, cy - ry);
  bCtx.lineTo(cx + rx, cy - 10);
  bCtx.lineTo(cx, cy + ry);
  bCtx.lineTo(cx - rx, cy - 10);
  bCtx.closePath();
  bCtx.fillStyle = '#9c9c9c';
  bCtx.fill();
  bCtx.lineWidth = 6;
  bCtx.strokeStyle = '#f2f2f2';
  bCtx.stroke();
  bCtx.restore();

  rCtx.save();
  rCtx.beginPath();
  rCtx.moveTo(cx, cy - ry);
  rCtx.lineTo(cx + rx, cy - 10);
  rCtx.lineTo(cx, cy + ry);
  rCtx.lineTo(cx - rx, cy - 10);
  rCtx.closePath();
  rCtx.fillStyle = '#404040';
  rCtx.fill();
  rCtx.restore();

  cCtx.save();
  cCtx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  cCtx.shadowBlur = 16;
  cCtx.shadowOffsetY = 6;
  cCtx.beginPath();
  cCtx.moveTo(cx, cy - ry);
  cCtx.lineTo(cx + rx, cy - 10);
  cCtx.lineTo(cx, cy + ry);
  cCtx.lineTo(cx - rx, cy - 10);
  cCtx.closePath();
  const grad = cCtx.createLinearGradient(cx - rx, cy - ry, cx + rx, cy + ry);
  grad.addColorStop(0, '#f0abfc');
  grad.addColorStop(0.35, '#a855f7');
  grad.addColorStop(0.75, '#6b21a8');
  grad.addColorStop(1, '#3b0764');
  cCtx.fillStyle = grad;
  cCtx.fill();
  cCtx.lineWidth = 6;
  cCtx.strokeStyle = '#fae8ff';
  cCtx.stroke();

  // 内部折面高光
  cCtx.shadowColor = 'transparent';
  cCtx.beginPath();
  cCtx.moveTo(cx, cy - ry + 12);
  cCtx.lineTo(cx + rx * 0.52, cy - 10);
  cCtx.lineTo(cx, cy - 10);
  cCtx.closePath();
  cCtx.fillStyle = 'rgba(255, 255, 255, 0.24)';
  cCtx.fill();

  // 中央超大数字
  cCtx.font = '900 84px "Inter", system-ui, -apple-system, sans-serif';
  cCtx.textAlign = 'center';
  cCtx.textBaseline = 'middle';
  cCtx.lineWidth = 8;
  cCtx.strokeStyle = 'rgba(24, 5, 42, 0.85)';
  cCtx.strokeText(String(value), cx, cy + 2);
  cCtx.fillStyle = '#ffffff';
  cCtx.fillText(String(value), cx, cy + 2);
  cCtx.restore();
}

function drawSummonStar(
  cCtx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
) {
  const innerR = outerR * 0.44;
  const traceStar = (ctx: CanvasRenderingContext2D) => {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = cx + Math.cos(angle) * r;
      const py = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  // Bump: 金属质感浮雕星
  bCtx.save();
  traceStar(bCtx);
  bCtx.fillStyle = '#e5e5e5';
  bCtx.fill();
  bCtx.lineWidth = 4;
  bCtx.strokeStyle = '#6a6a6a';
  bCtx.stroke();
  bCtx.restore();

  rCtx.save();
  traceStar(rCtx);
  rCtx.fillStyle = '#363636';
  rCtx.fill();
  rCtx.restore();

  // Color
  cCtx.save();
  cCtx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  cCtx.shadowBlur = 10;
  cCtx.shadowOffsetY = 4;
  traceStar(cCtx);
  const grad = cCtx.createLinearGradient(cx - outerR, cy - outerR, cx + outerR, cy + outerR);
  grad.addColorStop(0, '#fef9c3');
  grad.addColorStop(0.45, '#facc15');
  grad.addColorStop(1, '#ca8a04');
  cCtx.fillStyle = grad;
  cCtx.fill();

  cCtx.shadowColor = 'transparent';
  cCtx.lineWidth = 4;
  cCtx.strokeStyle = '#422006';
  cCtx.stroke();
  cCtx.restore();
}

function drawCardIcon(
  cCtx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
) {
  // 精致魔导牌背图标（双卡叠层）
  const drawSingleCard = (
    ctx: CanvasRenderingContext2D,
    angle: number,
    ox: number,
    oy: number,
    isFront: boolean,
  ) => {
    const w = 112;
    const h = 154;
    ctx.save();
    ctx.translate(cx + ox, cy + oy);
    ctx.rotate(angle);
    drawRoundedRectPath(ctx, -w / 2, -h / 2, w, h, 16);
    if (isFront) {
      const grad = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
      grad.addColorStop(0, '#4c1d95');
      grad.addColorStop(0.5, '#2e1065');
      grad.addColorStop(1, '#1e1b4b');
      ctx.fillStyle = grad;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 6;
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#fde68a';
      ctx.stroke();

      // 内花纹框
      drawRoundedRectPath(ctx, -w / 2 + 14, -h / 2 + 14, w - 28, h - 28, 9);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(253, 230, 138, 0.65)';
      ctx.stroke();

      // 中央菱形魔法徽章
      ctx.beginPath();
      ctx.moveTo(0, -34);
      ctx.lineTo(24, 0);
      ctx.lineTo(0, 34);
      ctx.lineTo(-24, 0);
      ctx.closePath();
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 3;
      ctx.stroke();
    } else {
      ctx.fillStyle = '#1e1b4b';
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#a78bfa';
      ctx.stroke();
    }
    ctx.restore();
  };

  drawSingleCard(cCtx, -0.18, -18, 6, false);
  drawSingleCard(cCtx, 0.08, 10, -4, true);

  // Bump & Roughness
  bCtx.save();
  bCtx.translate(cx + 10, cy - 4);
  bCtx.rotate(0.08);
  drawRoundedRectPath(bCtx, -56, -77, 112, 154, 16);
  bCtx.fillStyle = '#8e8e8e';
  bCtx.fill();
  bCtx.lineWidth = 6;
  bCtx.strokeStyle = '#ececec';
  bCtx.stroke();
  bCtx.restore();

  rCtx.save();
  rCtx.translate(cx + 10, cy - 4);
  rCtx.rotate(0.08);
  drawRoundedRectPath(rCtx, -56, -77, 112, 154, 16);
  rCtx.fillStyle = '#606060';
  rCtx.fill();
  rCtx.restore();
}

function drawTransmuteHalo(
  cCtx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
) {
  // 实体四季物语骰面最具辨识度的晶化光环（金色雕刻圆环）
  cCtx.save();
  cCtx.shadowColor = 'rgba(253, 224, 71, 0.75)';
  cCtx.shadowBlur = 16;
  cCtx.beginPath();
  cCtx.arc(cx, cy, radius, 0, Math.PI * 2);
  cCtx.lineWidth = 10;
  cCtx.strokeStyle = '#fef08a';
  cCtx.stroke();

  cCtx.shadowBlur = 0;
  cCtx.beginPath();
  cCtx.arc(cx, cy, radius - 7, 0, Math.PI * 2);
  cCtx.lineWidth = 2.5;
  cCtx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
  cCtx.stroke();

  // 顶部与左右三枚细小星芒点缀
  for (const angle of [-Math.PI / 2, 0, Math.PI]) {
    const px = cx + Math.cos(angle) * radius;
    const py = cy + Math.sin(angle) * radius;
    cCtx.beginPath();
    cCtx.arc(px, py, 6.5, 0, Math.PI * 2);
    cCtx.fillStyle = '#ffffff';
    cCtx.fill();
  }
  cCtx.restore();

  bCtx.save();
  bCtx.beginPath();
  bCtx.arc(cx, cy, radius, 0, Math.PI * 2);
  bCtx.lineWidth = 11;
  bCtx.strokeStyle = '#f0f0f0';
  bCtx.stroke();
  bCtx.restore();

  rCtx.save();
  rCtx.beginPath();
  rCtx.arc(cx, cy, radius, 0, Math.PI * 2);
  rCtx.lineWidth = 11;
  rCtx.strokeStyle = '#262626';
  rCtx.stroke();
  rCtx.restore();
}

function drawTimePips(
  cCtx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  pips: 1 | 2 | 3,
  palette: SeasonPalette,
) {
  const y = 398;
  const r = 13.5;
  const spacing = 42;
  const startX = TEX_SIZE / 2 - ((pips - 1) * spacing) / 2;

  // 底部微凹槽条
  const barW = pips * spacing + 42;
  const barH = 40;
  const bx = TEX_SIZE / 2 - barW / 2;
  const by = y - barH / 2;

  cCtx.save();
  drawRoundedRectPath(cCtx, bx, by, barW, barH, barH / 2);
  cCtx.fillStyle = 'rgba(2, 6, 23, 0.34)';
  cCtx.fill();
  cCtx.lineWidth = 2;
  cCtx.strokeStyle = palette.insetLight;
  cCtx.stroke();
  cCtx.restore();

  for (let i = 0; i < pips; i++) {
    const px = startX + i * spacing;

    // Bump: 真实钻孔凹坑
    const bGrad = bCtx.createRadialGradient(px, y, 2, px, y, r + 3);
    bGrad.addColorStop(0, '#181818');
    bGrad.addColorStop(0.75, '#424242');
    bGrad.addColorStop(1, '#c8c8c8');
    bCtx.beginPath();
    bCtx.arc(px, y, r + 3, 0, Math.PI * 2);
    bCtx.fillStyle = bGrad;
    bCtx.fill();

    // Roughness: 孔内微哑光
    rCtx.beginPath();
    rCtx.arc(px, y, r, 0, Math.PI * 2);
    rCtx.fillStyle = '#747474';
    rCtx.fill();

    // Color: 黑曜石凹点 + 象牙银外圈
    cCtx.save();
    cCtx.beginPath();
    cCtx.arc(px, y, r, 0, Math.PI * 2);
    const pipGrad = cCtx.createRadialGradient(px - 3, y - 3, 2, px, y, r);
    pipGrad.addColorStop(0, '#334155');
    pipGrad.addColorStop(0.55, '#090d16');
    pipGrad.addColorStop(1, '#020617');
    cCtx.fillStyle = pipGrad;
    cCtx.fill();
    cCtx.lineWidth = 3;
    cCtx.strokeStyle = palette.pipRing;
    cCtx.stroke();
    cCtx.restore();
  }
}

export interface FaceMaterialBundle {
  material: THREE.MeshPhysicalMaterial;
  colorMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

const faceMaterialCache = new Map<string, FaceMaterialBundle>();

function getFaceSignature(season: Season, face: DieFace): string {
  return [
    season,
    face.pips,
    face.energies.join(','),
    face.crystals,
    face.summonGauge,
    face.drawCard ? 1 : 0,
    face.canTransmute ? 1 : 0,
  ].join('|');
}

export function getOrCreateFaceMaterial(
  season: Season,
  face: DieFace,
  maxAnisotropy = 8,
): THREE.MeshPhysicalMaterial {
  const key = getFaceSignature(season, face);
  const cached = faceMaterialCache.get(key);
  if (cached) {
    return cached.material;
  }

  const palette = SEASON_PALETTES[season];

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = TEX_SIZE;
  colorCanvas.height = TEX_SIZE;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = TEX_SIZE;
  bumpCanvas.height = TEX_SIZE;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = TEX_SIZE;
  roughCanvas.height = TEX_SIZE;
  const rCtx = roughCanvas.getContext('2d')!;

  // 1. 填充整体树脂底色（包含外侧圆角倒角区域，无拼接缝）
  cCtx.fillStyle = palette.base;
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // 柔和树脂径向光感（中心微透亮，边缘深邃）
  const resinGrad = cCtx.createRadialGradient(
    TEX_SIZE * 0.44,
    TEX_SIZE * 0.38,
    30,
    TEX_SIZE * 0.5,
    TEX_SIZE * 0.5,
    TEX_SIZE * 0.56,
  );
  resinGrad.addColorStop(0, palette.center);
  resinGrad.addColorStop(0.68, palette.base);
  resinGrad.addColorStop(1, palette.edge);
  cCtx.fillStyle = resinGrad;
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Bump 基底（中性亮灰 = 平整抛光树脂表面）
  bCtx.fillStyle = '#c8c8c8';
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Roughness 基底（低粗糙度 = 亮面抛光树脂）
  rCtx.fillStyle = '#2e2e2e';
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // 2. 骰面安全区微凹装饰框（模拟注塑成型骰子的平面收边）
  const pad = 74;
  const frameSize = TEX_SIZE - pad * 2;
  cCtx.save();
  drawRoundedRectPath(cCtx, pad, pad, frameSize, frameSize, 40);
  cCtx.fillStyle = 'rgba(255, 255, 255, 0.035)';
  cCtx.fill();
  cCtx.lineWidth = 4;
  cCtx.strokeStyle = palette.insetDark;
  cCtx.stroke();
  drawRoundedRectPath(cCtx, pad + 3, pad + 3, frameSize - 6, frameSize - 6, 37);
  cCtx.lineWidth = 2;
  cCtx.strokeStyle = palette.insetLight;
  cCtx.stroke();
  cCtx.restore();

  bCtx.save();
  drawRoundedRectPath(bCtx, pad, pad, frameSize, frameSize, 40);
  bCtx.lineWidth = 6;
  bCtx.strokeStyle = '#9c9c9c';
  bCtx.stroke();
  bCtx.restore();

  // 3. 晶化外圈光环（置于主体符号下方）
  const symbolCenterY = 224;
  if (face.canTransmute) {
    drawTransmuteHalo(cCtx, bCtx, rCtx, TEX_SIZE / 2, symbolCenterY, 134);
  }

  // 4. 根据骰面符号组合进行居中均衡排版
  const hasEnergies = face.energies.length > 0;
  const hasCrystals = face.crystals > 0;
  const hasStar = face.summonGauge > 0;

  if (face.drawCard) {
    drawCardIcon(cCtx, bCtx, rCtx, TEX_SIZE / 2, symbolCenterY);
  } else if (!hasEnergies && !hasStar && hasCrystals) {
    // 纯高额水晶面（如 +6 水晶）
    drawBigSixCrystal(cCtx, bCtx, rCtx, face.crystals, TEX_SIZE / 2, symbolCenterY);
  } else if (face.energies.length === 2 && !hasCrystals && !hasStar) {
    // 双能量面
    drawElementMedallion(cCtx, bCtx, rCtx, face.energies[0]!, 192, symbolCenterY, 58);
    drawElementMedallion(cCtx, bCtx, rCtx, face.energies[1]!, 320, symbolCenterY, 58);
  } else if (face.energies.length === 2 && hasCrystals) {
    // 双能量 + 水晶
    drawElementMedallion(cCtx, bCtx, rCtx, face.energies[0]!, 194, 176, 52);
    drawElementMedallion(cCtx, bCtx, rCtx, face.energies[1]!, 318, 176, 52);
    drawCrystalBadge(cCtx, bCtx, rCtx, face.crystals, TEX_SIZE / 2, 286, 1.0);
  } else if (face.energies.length === 2 && hasStar) {
    // 双能量 + 召唤星
    drawElementMedallion(cCtx, bCtx, rCtx, face.energies[0]!, 192, 176, 52);
    drawElementMedallion(cCtx, bCtx, rCtx, face.energies[1]!, 320, 176, 52);
    drawSummonStar(cCtx, bCtx, rCtx, TEX_SIZE / 2, 286, 46);
  } else if (face.energies.length === 1 && hasStar) {
    // 单能量 + 召唤星
    drawElementMedallion(cCtx, bCtx, rCtx, face.energies[0]!, 194, symbolCenterY, 56);
    drawSummonStar(cCtx, bCtx, rCtx, 318, symbolCenterY, 52);
  } else if (face.energies.length === 1 && hasCrystals) {
    // 单能量 + 水晶
    drawElementMedallion(cCtx, bCtx, rCtx, face.energies[0]!, TEX_SIZE / 2, 174, 54);
    drawCrystalBadge(cCtx, bCtx, rCtx, face.crystals, TEX_SIZE / 2, 286, 1.0);
  } else if (face.energies.length === 1) {
    drawElementMedallion(cCtx, bCtx, rCtx, face.energies[0]!, TEX_SIZE / 2, symbolCenterY, 68);
  } else if (hasStar) {
    drawSummonStar(cCtx, bCtx, rCtx, TEX_SIZE / 2, symbolCenterY, 64);
  }

  // 5. 底部时间点数（1 / 2 / 3 钻孔点）
  drawTimePips(cCtx, bCtx, rCtx, face.pips, palette);

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.anisotropy = maxAnisotropy;
  colorMap.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = maxAnisotropy;
  bumpMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = maxAnisotropy;
  roughnessMap.needsUpdate = true;

  const material = new THREE.MeshPhysicalMaterial({
    map: colorMap,
    bumpMap,
    bumpScale: 0.024,
    roughnessMap,
    roughness: 0.68,
    metalness: 0.06,
    clearcoat: 0.65,
    clearcoatRoughness: 0.16,
    reflectivity: 0.85,
    envMapIntensity: 0.52,
  });

  faceMaterialCache.set(key, { material, colorMap, bumpMap, roughnessMap });
  return material;
}

// ==================== 扩展 2：命运之骰（Die of Destiny）3D 程序化 PBR 贴图 ====================

function traceFourPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = -Math.PI / 2 + (i * Math.PI) / 4;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawAnyEnergyPrism(
  cCtx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
) {
  // Bump: 四象限浮雕徽章
  bCtx.save();
  bCtx.beginPath();
  bCtx.arc(cx, cy, radius + 4, 0, Math.PI * 2);
  bCtx.fillStyle = '#8d8d8d';
  bCtx.fill();
  bCtx.beginPath();
  bCtx.arc(cx, cy, radius, 0, Math.PI * 2);
  bCtx.strokeStyle = '#f4f4f4';
  bCtx.lineWidth = 6;
  bCtx.stroke();
  bCtx.restore();

  rCtx.save();
  rCtx.beginPath();
  rCtx.arc(cx, cy, radius, 0, Math.PI * 2);
  rCtx.fillStyle = '#484848';
  rCtx.fill();
  rCtx.strokeStyle = '#242424';
  rCtx.lineWidth = 6;
  rCtx.stroke();
  rCtx.restore();

  // Color: 四色元素象限（水蓝/土褐/火红/风青）+ 鎏金十字与星心
  const quadrants: Array<{ start: number; end: number; fill: string }> = [
    { start: -Math.PI, end: -Math.PI / 2, fill: '#0284c7' }, // 水
    { start: -Math.PI / 2, end: 0, fill: '#b45309' }, // 土
    { start: 0, end: Math.PI / 2, fill: '#dc2626' }, // 火
    { start: Math.PI / 2, end: Math.PI, fill: '#0d9488' }, // 风
  ];

  cCtx.save();
  cCtx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  cCtx.shadowBlur = 14;
  cCtx.shadowOffsetY = 5;
  cCtx.beginPath();
  cCtx.arc(cx, cy, radius, 0, Math.PI * 2);
  cCtx.fillStyle = '#0f172a';
  cCtx.fill();
  cCtx.shadowColor = 'transparent';

  for (const q of quadrants) {
    cCtx.beginPath();
    cCtx.moveTo(cx, cy);
    cCtx.arc(cx, cy, radius - 4, q.start, q.end);
    cCtx.closePath();
    cCtx.fillStyle = q.fill;
    cCtx.fill();
  }

  // 顶部玻璃高光
  const sheen = cCtx.createRadialGradient(
    cx - radius * 0.3,
    cy - radius * 0.3,
    4,
    cx,
    cy,
    radius,
  );
  sheen.addColorStop(0, 'rgba(255,255,255,0.42)');
  sheen.addColorStop(0.55, 'rgba(255,255,255,0.06)');
  sheen.addColorStop(1, 'rgba(15,23,42,0.32)');
  cCtx.beginPath();
  cCtx.arc(cx, cy, radius - 4, 0, Math.PI * 2);
  cCtx.fillStyle = sheen;
  cCtx.fill();

  // 鎏金十字分割与外环
  cCtx.strokeStyle = '#fde68a';
  cCtx.lineWidth = 4;
  cCtx.beginPath();
  cCtx.moveTo(cx - radius + 5, cy);
  cCtx.lineTo(cx + radius - 5, cy);
  cCtx.moveTo(cx, cy - radius + 5);
  cCtx.lineTo(cx, cy + radius - 5);
  cCtx.stroke();

  cCtx.beginPath();
  cCtx.arc(cx, cy, radius, 0, Math.PI * 2);
  cCtx.lineWidth = 5.5;
  cCtx.strokeStyle = '#fbbf24';
  cCtx.stroke();

  // 中央四角金星
  traceFourPointStar(cCtx, cx, cy, radius * 0.34, radius * 0.13);
  cCtx.fillStyle = '#fffbeb';
  cCtx.fill();
  cCtx.lineWidth = 2;
  cCtx.strokeStyle = '#92400e';
  cCtx.stroke();
  cCtx.restore();
}

function drawDestinyStarCrest(
  cCtx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
) {
  // 纯 +3 命运点面：中央双层星盘罗盘徽记
  bCtx.save();
  bCtx.beginPath();
  bCtx.arc(cx, cy, radius, 0, Math.PI * 2);
  bCtx.strokeStyle = '#efefef';
  bCtx.lineWidth = 8;
  bCtx.stroke();
  traceFourPointStar(bCtx, cx, cy, radius * 0.96, radius * 0.28);
  bCtx.fillStyle = '#f2f2f2';
  bCtx.fill();
  bCtx.restore();

  rCtx.save();
  traceFourPointStar(rCtx, cx, cy, radius * 0.96, radius * 0.28);
  rCtx.fillStyle = '#262626';
  rCtx.fill();
  rCtx.restore();

  cCtx.save();
  // 外圈星辉光环
  cCtx.shadowColor = 'rgba(251, 191, 36, 0.8)';
  cCtx.shadowBlur = 22;
  cCtx.beginPath();
  cCtx.arc(cx, cy, radius * 0.82, 0, Math.PI * 2);
  cCtx.strokeStyle = '#fde68a';
  cCtx.lineWidth = 6;
  cCtx.stroke();

  // 斜向辅助光芒
  cCtx.save();
  cCtx.translate(cx, cy);
  cCtx.rotate(Math.PI / 4);
  traceFourPointStar(cCtx, 0, 0, radius * 0.68, radius * 0.18);
  cCtx.fillStyle = '#f59e0b';
  cCtx.fill();
  cCtx.restore();

  // 主体鎏金星芒
  traceFourPointStar(cCtx, cx, cy, radius, radius * 0.28);
  const grad = cCtx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  grad.addColorStop(0, '#fffbeb');
  grad.addColorStop(0.45, '#fbbf24');
  grad.addColorStop(1, '#b45309');
  cCtx.fillStyle = grad;
  cCtx.fill();
  cCtx.shadowBlur = 0;
  cCtx.lineWidth = 4;
  cCtx.strokeStyle = '#451a03';
  cCtx.stroke();

  // 中心数字 3
  cCtx.font = '900 54px "Inter", system-ui, -apple-system, sans-serif';
  cCtx.textAlign = 'center';
  cCtx.textBaseline = 'middle';
  cCtx.lineWidth = 7;
  cCtx.strokeStyle = 'rgba(45, 16, 4, 0.9)';
  cCtx.strokeText('3', cx, cy + 2);
  cCtx.fillStyle = '#fffbeb';
  cCtx.fillText('3', cx, cy + 2);
  cCtx.restore();
}

function drawDestinyPointsBar(
  cCtx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  destinyPoints: number,
) {
  const count = Math.max(1, Math.min(3, destinyPoints));
  const y = 398;
  const spacing = 52;
  const startX = TEX_SIZE / 2 - ((count - 1) * spacing) / 2;
  const barW = count * spacing + 54;
  const barH = 48;
  const bx = TEX_SIZE / 2 - barW / 2;
  const by = y - barH / 2;

  cCtx.save();
  drawRoundedRectPath(cCtx, bx, by, barW, barH, barH / 2);
  cCtx.fillStyle = 'rgba(15, 6, 36, 0.55)';
  cCtx.fill();
  cCtx.lineWidth = 2.5;
  cCtx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
  cCtx.stroke();
  cCtx.restore();

  for (let i = 0; i < count; i++) {
    const px = startX + i * spacing;

    bCtx.save();
    traceFourPointStar(bCtx, px, y, 19, 6.5);
    bCtx.fillStyle = '#f2f2f2';
    bCtx.fill();
    bCtx.restore();

    rCtx.save();
    traceFourPointStar(rCtx, px, y, 19, 6.5);
    rCtx.fillStyle = '#242424';
    rCtx.fill();
    rCtx.restore();

    cCtx.save();
    cCtx.shadowColor = 'rgba(251, 191, 36, 0.85)';
    cCtx.shadowBlur = 10;
    traceFourPointStar(cCtx, px, y, 18, 6.2);
    const starGrad = cCtx.createRadialGradient(px - 3, y - 3, 2, px, y, 18);
    starGrad.addColorStop(0, '#fffbeb');
    starGrad.addColorStop(0.55, '#fbbf24');
    starGrad.addColorStop(1, '#d97706');
    cCtx.fillStyle = starGrad;
    cCtx.fill();
    cCtx.shadowBlur = 0;
    cCtx.lineWidth = 2;
    cCtx.strokeStyle = '#78350f';
    cCtx.stroke();
    cCtx.restore();
  }
}

export function getOrCreateDestinyFaceMaterial(
  face: DestinyDieFace,
  maxAnisotropy = 8,
): THREE.MeshPhysicalMaterial {
  const key = `DESTINY|${face.faceIndex}|${face.destinyPoints}|${face.anyEnergies ?? 0}|${face.summonGauge ?? 0}|${face.crystals ?? 0}`;
  const cached = faceMaterialCache.get(key);
  if (cached) {
    return cached.material;
  }

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = TEX_SIZE;
  colorCanvas.height = TEX_SIZE;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = TEX_SIZE;
  bumpCanvas.height = TEX_SIZE;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = TEX_SIZE;
  roughCanvas.height = TEX_SIZE;
  const rCtx = roughCanvas.getContext('2d')!;

  // 1. 皇家星夜紫曜石树脂基底（与四季骰截然不同的高贵星曜质感）
  cCtx.fillStyle = '#27124d';
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  const resinGrad = cCtx.createRadialGradient(
    TEX_SIZE * 0.44,
    TEX_SIZE * 0.36,
    24,
    TEX_SIZE * 0.5,
    TEX_SIZE * 0.5,
    TEX_SIZE * 0.58,
  );
  resinGrad.addColorStop(0, '#5b2ba6');
  resinGrad.addColorStop(0.55, '#311663');
  resinGrad.addColorStop(1, '#14082b');
  cCtx.fillStyle = resinGrad;
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // 细微金粉星尘点缀（确定性分布）
  cCtx.save();
  for (let i = 0; i < 24; i++) {
    const sx = ((i * 73 + face.faceIndex * 41) % 410) + 50;
    const sy = ((i * 119 + face.faceIndex * 67) % 410) + 50;
    const sr = 1.4 + (i % 3) * 0.9;
    cCtx.beginPath();
    cCtx.arc(sx, sy, sr, 0, Math.PI * 2);
    cCtx.fillStyle = i % 2 === 0 ? 'rgba(253, 230, 138, 0.35)' : 'rgba(216, 180, 254, 0.28)';
    cCtx.fill();
  }
  cCtx.restore();

  bCtx.fillStyle = '#c8c8c8';
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = '#262626';
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // 2. 双层古金雕刻边框 + 四角小星点
  const pad = 70;
  const frameSize = TEX_SIZE - pad * 2;
  cCtx.save();
  drawRoundedRectPath(cCtx, pad, pad, frameSize, frameSize, 42);
  cCtx.fillStyle = 'rgba(251, 191, 36, 0.055)';
  cCtx.fill();
  cCtx.lineWidth = 5;
  cCtx.strokeStyle = 'rgba(245, 197, 66, 0.85)';
  cCtx.stroke();

  drawRoundedRectPath(cCtx, pad + 8, pad + 8, frameSize - 16, frameSize - 16, 35);
  cCtx.lineWidth = 2;
  cCtx.strokeStyle = 'rgba(254, 243, 199, 0.42)';
  cCtx.stroke();
  cCtx.restore();

  bCtx.save();
  drawRoundedRectPath(bCtx, pad, pad, frameSize, frameSize, 42);
  bCtx.lineWidth = 8;
  bCtx.strokeStyle = '#efefef';
  bCtx.stroke();
  bCtx.restore();

  rCtx.save();
  drawRoundedRectPath(rCtx, pad, pad, frameSize, frameSize, 42);
  rCtx.lineWidth = 8;
  rCtx.strokeStyle = '#202020';
  rCtx.stroke();
  rCtx.restore();

  // 3. 中央核心命运骰面符号
  const symbolCenterY = 220;
  if (face.anyEnergies === 2) {
    drawAnyEnergyPrism(cCtx, bCtx, rCtx, 186, symbolCenterY, 60);
    drawAnyEnergyPrism(cCtx, bCtx, rCtx, 326, symbolCenterY, 60);
  } else if (face.anyEnergies === 1) {
    drawAnyEnergyPrism(cCtx, bCtx, rCtx, TEX_SIZE / 2, symbolCenterY, 74);
  } else if (face.summonGauge && face.summonGauge > 0) {
    drawSummonStar(cCtx, bCtx, rCtx, TEX_SIZE / 2, symbolCenterY, 74);
  } else if (face.crystals && face.crystals > 0) {
    drawBigSixCrystal(cCtx, bCtx, rCtx, face.crystals, TEX_SIZE / 2, symbolCenterY);
  } else {
    drawDestinyStarCrest(cCtx, bCtx, rCtx, TEX_SIZE / 2, symbolCenterY, 88);
  }

  // 4. 底部金色命运星点槽（1 / 2 / 3 点）
  drawDestinyPointsBar(cCtx, bCtx, rCtx, face.destinyPoints);

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.anisotropy = maxAnisotropy;
  colorMap.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = maxAnisotropy;
  bumpMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = maxAnisotropy;
  roughnessMap.needsUpdate = true;

  const material = new THREE.MeshPhysicalMaterial({
    map: colorMap,
    bumpMap,
    bumpScale: 0.028,
    roughnessMap,
    roughness: 0.56,
    metalness: 0.16,
    clearcoat: 0.78,
    clearcoatRoughness: 0.12,
    reflectivity: 0.92,
    envMapIntensity: 0.72,
  });

  faceMaterialCache.set(key, { material, colorMap, bumpMap, roughnessMap });
  return material;
}
