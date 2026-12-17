import type { ElementType } from '@seasons/game-data';
import * as THREE from 'three';
import { ELEMENT_TOKEN_THEMES, getOrCreateTokenTextures } from './tokenTextures';

/**
 * 将基于 24×24 SVG 坐标系的点映射到局部 [-scale/2, +scale/2] 空间（Y 轴朝上）
 */
function svgPt(x: number, y: number, scale = 0.056): [number, number] {
  return [(x - 12) * scale, (12 - y) * scale];
}

/**
 * 水之浮雕：圆润饱满水滴（带立体倒角，居中平衡）
 */
function createWaterEmblemShapes(): THREE.Shape[] {
  const s = new THREE.Shape();
  const [tx, ty] = svgPt(12, 2.2);
  s.moveTo(tx, ty);
  s.bezierCurveTo(...svgPt(15.2, 6.4), ...svgPt(18.6, 10.6), ...svgPt(18.6, 14.9));
  s.bezierCurveTo(...svgPt(18.6, 18.8), ...svgPt(15.7, 21.6), ...svgPt(12, 21.6));
  s.bezierCurveTo(...svgPt(8.3, 21.6), ...svgPt(5.4, 18.8), ...svgPt(5.4, 14.9));
  s.bezierCurveTo(...svgPt(5.4, 10.6), ...svgPt(8.8, 6.4), tx, ty);
  return [s];
}

/**
 * 土之浮雕：复刻《四季物语》标志性多面晶岩四块组合
 */
function createEarthEmblemShapes(): THREE.Shape[] {
  const polygons: ReadonlyArray<ReadonlyArray<[number, number]>> = [
    [
      [6.2, 7.6],
      [10.7, 4.9],
      [15.0, 7.8],
      [11.3, 10.3],
    ],
    [
      [5.0, 9.0],
      [10.7, 11.4],
      [9.6, 18.6],
      [3.6, 18.6],
      [3.0, 13.6],
    ],
    [
      [12.0, 11.6],
      [15.6, 9.2],
      [16.5, 13.6],
      [14.4, 18.6],
      [10.8, 18.6],
    ],
    [
      [17.3, 14.4],
      [19.9, 13.1],
      [21.2, 16.0],
      [20.2, 18.6],
      [15.7, 18.6],
    ],
  ];

  return polygons.map((poly) => {
    const shape = new THREE.Shape();
    poly.forEach(([x, y], idx) => {
      const [px, py] = svgPt(x, y, 0.058);
      if (idx === 0) shape.moveTo(px, py);
      else shape.lineTo(px, py);
    });
    shape.closePath();
    return shape;
  });
}

/**
 * 火之浮雕：跃动双焰舌立体火徽（外烈焰 + 内部跳动火舌）
 */
function createFireEmblemShapes(): THREE.Shape[] {
  const outer = new THREE.Shape();
  const [sx, sy] = svgPt(12.6, 2.2, 0.056);
  outer.moveTo(sx, sy);
  outer.bezierCurveTo(...svgPt(16.6, 5.8, 0.056), ...svgPt(19.2, 10.0, 0.056), ...svgPt(19.0, 14.6, 0.056));
  outer.bezierCurveTo(...svgPt(18.8, 18.6, 0.056), ...svgPt(16.1, 21.5, 0.056), ...svgPt(12.2, 21.6, 0.056));
  outer.bezierCurveTo(...svgPt(8.1, 21.6, 0.056), ...svgPt(5.4, 18.4, 0.056), ...svgPt(5.8, 14.4, 0.056));
  outer.bezierCurveTo(...svgPt(6.1, 11.5, 0.056), ...svgPt(7.7, 9.5, 0.056), ...svgPt(9.2, 8.2, 0.056));
  outer.bezierCurveTo(...svgPt(8.9, 10.3, 0.056), ...svgPt(9.7, 12.0, 0.056), ...svgPt(11.0, 12.6, 0.056));
  outer.bezierCurveTo(...svgPt(10.4, 9.6, 0.056), ...svgPt(11.3, 5.4, 0.056), sx, sy);

  // 内部镂空火心，增强火焰层次感与侧光高光
  const hole = new THREE.Path();
  const [hx, hy] = svgPt(12.6, 12.2, 0.056);
  hole.moveTo(hx, hy);
  hole.bezierCurveTo(...svgPt(14.5, 14.0, 0.056), ...svgPt(15.2, 16.0, 0.056), ...svgPt(14.3, 17.8, 0.056));
  hole.bezierCurveTo(...svgPt(13.5, 19.2, 0.056), ...svgPt(11.4, 19.3, 0.056), ...svgPt(10.5, 17.8, 0.056));
  hole.bezierCurveTo(...svgPt(9.7, 16.3, 0.056), ...svgPt(10.7, 14.0, 0.056), hx, hy);
  outer.holes.push(hole);

  return [outer];
}

/**
 * 构建一条带末端卷曲涡旋的流线风带 Shape
 */
function buildWindRibbonShape(
  xStart: number,
  yLine: number,
  xEnd: number,
  curlRadius: number,
  curlUp: boolean,
  thickness: number,
  scale = 0.054,
): THREE.Shape {
  const half = thickness * 0.5;
  const pts: Array<[number, number]> = [];

  // 上边直线段
  pts.push([xStart, yLine - half]);
  pts.push([xEnd, yLine - half]);

  // 外弧绕卷（约 255 度）
  const dir = curlUp ? -1 : 1;
  const cy = yLine + dir * curlRadius;
  const steps = 16;
  const startAngle = curlUp ? Math.PI / 2 : -Math.PI / 2;
  const sweep = curlUp ? -Math.PI * 1.45 : Math.PI * 1.45;

  const rOuter = curlRadius + half;
  const rInner = Math.max(0.45, curlRadius - half);

  for (let i = 1; i <= steps; i++) {
    const a = startAngle + (sweep * i) / steps;
    pts.push([xEnd + Math.cos(a) * rOuter, cy + Math.sin(a) * rOuter]);
  }
  for (let i = steps; i >= 0; i--) {
    const a = startAngle + (sweep * i) / steps;
    pts.push([xEnd + Math.cos(a) * rInner, cy + Math.sin(a) * rInner]);
  }
  pts.push([xStart, yLine + half]);

  const shape = new THREE.Shape();
  pts.forEach(([x, y], idx) => {
    const [px, py] = svgPt(x, y, scale);
    if (idx === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  });
  shape.closePath();
  return shape;
}

/**
 * 风之浮雕：三条优雅卷曲疾风流线
 */
function createAirEmblemShapes(): THREE.Shape[] {
  return [
    buildWindRibbonShape(3.8, 8.2, 15.2, 2.35, true, 1.55),
    buildWindRibbonShape(3.5, 13.0, 17.6, 2.5, false, 1.65),
    buildWindRibbonShape(4.4, 17.5, 11.2, 2.0, false, 1.45),
  ];
}

function createEmblemGeometry(element: ElementType): THREE.ExtrudeGeometry {
  const shapes =
    element === 'water'
      ? createWaterEmblemShapes()
      : element === 'earth'
        ? createEarthEmblemShapes()
        : element === 'fire'
          ? createFireEmblemShapes()
          : createAirEmblemShapes();

  const geom = new THREE.ExtrudeGeometry(shapes, {
    depth: 0.055,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.018,
    bevelSegments: 3,
    curveSegments: 18,
  });

  // 居中 XY 并将背面紧贴 z = 0
  geom.computeBoundingBox();
  if (geom.boundingBox) {
    const cx = (geom.boundingBox.min.x + geom.boundingBox.max.x) * 0.5;
    const cy = (geom.boundingBox.min.y + geom.boundingBox.max.y) * 0.5;
    geom.translate(-cx, -cy, -geom.boundingBox.min.z);
  }
  geom.computeVertexNormals();
  return geom;
}

/**
 * 圆形/倒角徽章金属外环（使用 LatheGeometry 绕 Y 轴车削再旋正到 XY 平面）
 * 精细控制段数（48 段）以保持圆滑高光与极低三角形开销（< 1200 三角形）
 */
function createRoundRimGeometry(
  outerRadius: number,
  innerRadius: number,
  halfThickness: number,
  grooveDepth: number,
): THREE.BufferGeometry {
  const h = halfThickness;
  const rOut = outerRadius;
  const rIn = innerRadius;
  const rMid = rOut - grooveDepth;
  const bevel = 0.045;

  const profile = [
    new THREE.Vector2(rIn, -h * 0.72),
    new THREE.Vector2(rIn + 0.02, -h),
    new THREE.Vector2(rOut - bevel, -h),
    new THREE.Vector2(rOut, -h + bevel),
    new THREE.Vector2(rOut, -h * 0.34),
    new THREE.Vector2(rMid, -h * 0.2),
    new THREE.Vector2(rMid, h * 0.2),
    new THREE.Vector2(rOut, h * 0.34),
    new THREE.Vector2(rOut, h - bevel),
    new THREE.Vector2(rOut - bevel, h),
    new THREE.Vector2(rIn + 0.02, h),
    new THREE.Vector2(rIn, h * 0.72),
  ];

  const geom = new THREE.LatheGeometry(profile, 52);
  // 将圆柱轴从 Y 轴旋正到 Z 轴（正面朝 +Z）
  geom.rotateX(Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

/**
 * 土元素专属：八棱倒角石章金属外框（一眼区分于圆形徽章，厚重压手）
 */
function createOctagonRimGeometry(
  outerRadius: number,
  innerRadius: number,
  halfThickness: number,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    const x = Math.cos(a) * outerRadius;
    const y = Math.sin(a) * outerRadius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const hole = new THREE.Path();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    const x = Math.cos(a) * innerRadius;
    const y = Math.sin(a) * innerRadius;
    if (i === 0) hole.moveTo(x, y);
    else hole.lineTo(x, y);
  }
  hole.closePath();
  shape.holes.push(hole);

  const depth = halfThickness * 1.64;
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: halfThickness * 0.18,
    bevelSize: 0.032,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -depth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * 火元素专属：16 芒锻金日轮外齿（围绕外环均匀分布的精巧立体日芒）
 */
function createSunburstNotchesGeometry(
  radius: number,
  halfThickness: number,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const teeth = 16;
  const steps = teeth * 4;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = t * Math.PI * 2;
    const wave = Math.pow(Math.max(0, Math.cos(a * teeth)), 2);
    const r = radius + wave * 0.055;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const hole = new THREE.Path();
  const holeSteps = 48;
  const holeRadius = radius - 0.12;
  for (let i = 0; i <= holeSteps; i++) {
    const a = -(i / holeSteps) * Math.PI * 2;
    const x = Math.cos(a) * holeRadius;
    const y = Math.sin(a) * holeRadius;
    if (i === 0) hole.moveTo(x, y);
    else hole.lineTo(x, y);
  }
  hole.closePath();
  shape.holes.push(hole);

  const depth = halfThickness * 1.45;
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: halfThickness * 0.25,
    bevelSize: 0.025,
    bevelSegments: 2,
    curveSegments: 1,
  });
  geom.translate(0, 0, -depth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * 构建贴图规范化后的圆形/八边形双面盘芯（确保贴图 0 畸变完美对齐）
 */
function createCoreFaceGeometry(
  radius: number,
  segments: number,
  rotationOffset = 0,
): THREE.BufferGeometry {
  const geom = new THREE.CircleGeometry(radius, segments);
  if (rotationOffset !== 0) {
    geom.rotateZ(rotationOffset);
    // 重算严格对齐圆盘的平面 UV，避免八边形旋转后贴图歪斜
    const pos = geom.attributes.position as THREE.BufferAttribute;
    const uv = geom.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      uv.setXY(i, x / (radius * 2) + 0.5, y / (radius * 2) + 0.5);
    }
    uv.needsUpdate = true;
  }
  return geom;
}

export interface TokenRig {
  group: THREE.Group;
  emblemMaterial: THREE.MeshPhysicalMaterial;
  baseEmissiveIntensity: number;
}

/**
 * 组装单枚 3D 元素标记物（含正反双面盘芯、立体浮雕主徽、特型金属外框与精雕装饰环）
 */
export function buildElementTokenRig(
  element: ElementType,
  anisotropy: number,
): TokenRig {
  const theme = ELEMENT_TOKEN_THEMES[element];
  const textures = getOrCreateTokenTextures(element, anisotropy);
  const group = new THREE.Group();

  const isOctagon = element === 'earth';
  const halfThickness = isOctagon ? 0.145 : element === 'fire' ? 0.128 : 0.132;
  const faceZ = halfThickness * 0.72;
  const coreRadius = isOctagon ? 0.87 : 0.855;

  // 1. 金属特型外框
  const rimMaterial = new THREE.MeshPhysicalMaterial({
    color: theme.rimHex,
    metalness: theme.rimMetalness,
    roughness: theme.rimRoughness,
    clearcoat: 0.45,
    clearcoatRoughness: 0.18,
    bumpMap: textures.edgeBump,
    bumpScale: element === 'earth' ? 0.015 : 0.012,
  });

  const rimGeom =
    element === 'earth'
      ? createOctagonRimGeometry(0.99, 0.82, halfThickness)
      : element === 'fire'
        ? createSunburstNotchesGeometry(0.94, halfThickness)
        : element === 'water'
          ? createRoundRimGeometry(0.97, 0.82, halfThickness, 0.032)
          : createRoundRimGeometry(0.96, 0.82, halfThickness, 0.048);

  const rimMesh = new THREE.Mesh(rimGeom, rimMaterial);
  group.add(rimMesh);

  // 为水/风/火增加内嵌纤细装饰金/银环，让斜视时反光更有层次
  if (!isOctagon) {
    const innerRingGeom = new THREE.TorusGeometry(0.825, 0.022, 10, 48);
    const innerRingMat = new THREE.MeshStandardMaterial({
      color: theme.rimHex,
      metalness: 0.92,
      roughness: 0.16,
    });
    const frontRing = new THREE.Mesh(innerRingGeom, innerRingMat);
    frontRing.position.z = faceZ + 0.008;
    group.add(frontRing);

    const backRing = new THREE.Mesh(innerRingGeom, innerRingMat);
    backRing.position.z = -faceZ - 0.008;
    group.add(backRing);
  }

  // 2. 正反双面釉面/矿石盘芯
  const faceGeom = createCoreFaceGeometry(
    coreRadius,
    isOctagon ? 8 : 48,
    isOctagon ? Math.PI / 8 : 0,
  );

  const frontFaceMat = new THREE.MeshPhysicalMaterial({
    map: textures.frontMap,
    bumpMap: textures.frontBump,
    bumpScale: element === 'earth' ? 0.024 : 0.014,
    roughness: theme.coreRoughness,
    metalness: theme.coreMetalness,
    clearcoat: theme.coreClearcoat,
    clearcoatRoughness: theme.coreClearcoatRoughness,
    iridescence: theme.coreIridescence,
    iridescenceIOR: 1.32,
  });

  const frontFace = new THREE.Mesh(faceGeom, frontFaceMat);
  frontFace.position.z = faceZ;
  group.add(frontFace);

  const backFaceMat = new THREE.MeshPhysicalMaterial({
    map: textures.backMap,
    bumpMap: textures.backBump,
    bumpScale: 0.018,
    roughness: theme.coreRoughness + 0.04,
    metalness: theme.coreMetalness + 0.04,
    clearcoat: theme.coreClearcoat * 0.85,
    clearcoatRoughness: theme.coreClearcoatRoughness + 0.04,
    iridescence: theme.coreIridescence * 0.75,
    iridescenceIOR: 1.32,
  });

  const backFace = new THREE.Mesh(faceGeom, backFaceMat);
  backFace.position.z = -faceZ;
  backFace.rotation.y = Math.PI;
  group.add(backFace);

  // 封闭盘芯边缘（防止极斜角度看到细缝）
  const corePlugGeom = new THREE.CylinderGeometry(
    coreRadius * 0.99,
    coreRadius * 0.99,
    faceZ * 2,
    isOctagon ? 8 : 32,
    1,
    true,
  );
  corePlugGeom.rotateX(Math.PI / 2);
  if (isOctagon) corePlugGeom.rotateZ(Math.PI / 8);
  const corePlug = new THREE.Mesh(
    corePlugGeom,
    new THREE.MeshStandardMaterial({
      color: theme.coreHex,
      roughness: 0.5,
      metalness: 0.2,
    }),
  );
  group.add(corePlug);

  // 3. 正面主体 3D 立体浮雕徽章
  const baseEmissiveIntensity = element === 'fire' ? 0.28 : element === 'water' ? 0.18 : element === 'air' ? 0.16 : 0.08;
  const emblemMaterial = new THREE.MeshPhysicalMaterial({
    color: theme.emblemHex,
    emissive: theme.emblemEmissiveHex,
    emissiveIntensity: baseEmissiveIntensity,
    roughness: theme.emblemRoughness,
    metalness: theme.emblemMetalness,
    clearcoat: theme.emblemClearcoat,
    clearcoatRoughness: 0.08,
    iridescence: element === 'air' ? 0.55 : element === 'water' ? 0.22 : 0,
    iridescenceIOR: 1.35,
  });

  const emblemGeom = createEmblemGeometry(element);
  const frontEmblem = new THREE.Mesh(emblemGeom, emblemMaterial);
  frontEmblem.position.z = faceZ + 0.004;
  group.add(frontEmblem);

  // 4. 水元素专属微细节：水滴中央一枚晶莹凸面小露珠高光
  if (element === 'water') {
    const dewGeom = new THREE.SphereGeometry(0.085, 16, 12);
    dewGeom.scale(0.85, 1.15, 0.45);
    const dewMat = new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.24,
      roughness: 0.05,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
    });
    const dew = new THREE.Mesh(dewGeom, dewMat);
    dew.position.set(-0.08, -0.1, faceZ + 0.082);
    group.add(dew);
  }

  // 5. 背面外圈 4 颗微小宝石铆钉（盘转背面时同样闪耀）
  const studGeom = new THREE.OctahedronGeometry(0.036, 0);
  const studMat = new THREE.MeshPhysicalMaterial({
    color: theme.emblemHex,
    emissive: theme.emblemEmissiveHex,
    emissiveIntensity: 0.22,
    roughness: 0.15,
    metalness: 0.6,
    clearcoat: 0.9,
  });
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + (isOctagon ? Math.PI / 8 : 0);
    const stud = new THREE.Mesh(studGeom, studMat);
    stud.position.set(Math.cos(a) * 0.72, Math.sin(a) * 0.72, -faceZ - 0.012);
    stud.scale.set(1, 1, 0.55);
    group.add(stud);
  }

  return {
    group,
    emblemMaterial,
    baseEmissiveIntensity,
  };
}
