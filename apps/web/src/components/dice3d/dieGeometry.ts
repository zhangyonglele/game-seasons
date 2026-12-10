import * as THREE from 'three';

/**
 * 立方体 6 个材质组（BoxGeometry 固定顺序：+X, -X, +Y, -Y, +Z, -Z）
 * 与 die.faces[0..5] 的映射关系：
 *   group 4 (+Z 前) -> face 0
 *   group 0 (+X 右) -> face 1
 *   group 5 (-Z 后) -> face 2
 *   group 1 (-X 左) -> face 3
 *   group 2 (+Y 上) -> face 4
 *   group 3 (-Y 下) -> face 5
 */
export const BOX_GROUP_TO_FACE_INDEX: readonly number[] = [1, 3, 4, 5, 0, 2];

/** 每个数据面 faceIndex (0..5) 对应的局部法线方向 */
export const FACE_LOCAL_NORMALS: readonly THREE.Vector3[] = [
  new THREE.Vector3(0, 0, 1), // face 0 -> +Z
  new THREE.Vector3(1, 0, 0), // face 1 -> +X
  new THREE.Vector3(0, 0, -1), // face 2 -> -Z
  new THREE.Vector3(-1, 0, 0), // face 3 -> -X
  new THREE.Vector3(0, 1, 0), // face 4 -> +Y
  new THREE.Vector3(0, -1, 0), // face 5 -> -Y
];

/**
 * 将 faceIndex (0..5) 正面朝向镜头 (+Z) 且保持图标竖直正向的基准四元数
 */
export const FACE_FRONT_QUATERNIONS: readonly THREE.Quaternion[] = [
  new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0)), // face 0 (+Z)
  new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -Math.PI / 2, 0)), // face 1 (+X -> +Z)
  new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI, 0)), // face 2 (-Z -> +Z)
  new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0)), // face 3 (-X -> +Z)
  new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)), // face 4 (+Y -> +Z)
  new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)), // face 5 (-Y -> +Z)
];

/** 静止展示时的微倾角（让桌面态一眼可见 3D 圆角倒角与相邻侧面） */
export const HERO_TILT_QUATERNION = new THREE.Quaternion().setFromEuler(
  new THREE.Euler(0.22, -0.26, 0.03, 'XYZ'),
);

/** 计算指定 faceIndex 在静止英雄视角（或正视视角）下的目标四元数 */
export function getTargetQuaternionForFace(
  faceIndex: number,
  withHeroTilt = true,
): THREE.Quaternion {
  const base = FACE_FRONT_QUATERNIONS[faceIndex] ?? FACE_FRONT_QUATERNIONS[0]!;
  if (!withHeroTilt) {
    return base.clone();
  }
  return HERO_TILT_QUATERNION.clone().multiply(base);
}

const _tmpNormal = new THREE.Vector3();

/** 根据当前骰子四元数，计算此刻最朝向镜头 (+Z) 的面索引 (0..5) */
export function getFrontFacingFaceIndex(quaternion: THREE.Quaternion): number {
  let bestIdx = 0;
  let bestZ = -Infinity;
  for (let i = 0; i < FACE_LOCAL_NORMALS.length; i++) {
    _tmpNormal.copy(FACE_LOCAL_NORMALS[i]!).applyQuaternion(quaternion);
    if (_tmpNormal.z > bestZ) {
      bestZ = _tmpNormal.z;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * 构建保留 6 个独立材质组（materialIndex 0..5）的圆角倒角六面体几何体。
 * 使用非均匀细分：将细分段集中到圆角倒角边缘，保证中央平面贴图 0 畸变且倒角高光极度顺滑。
 */
export function createRoundedDieGeometry(
  size = 1.0,
  radius = 0.145,
  bevelSegments = 5,
): THREE.BufferGeometry {
  const centerSegments = 2;
  const segs = bevelSegments * 2 + centerSegments;
  const half = size * 0.5;
  const inner = Math.max(0.01, half - radius);

  // 预先构造非均匀坐标映射表：从 BoxGeometry 的线性刻度 [-0.5, 0.5] 映射到集中于边缘的刻度 [-half, half]
  const axisCoords: number[] = [];
  for (let i = 0; i <= segs; i++) {
    if (i <= bevelSegments) {
      const t = i / bevelSegments;
      axisCoords.push(-half + t * radius);
    } else if (i >= segs - bevelSegments) {
      const t = (i - (segs - bevelSegments)) / bevelSegments;
      axisCoords.push(inner + t * radius);
    } else {
      const t = (i - bevelSegments) / centerSegments;
      axisCoords.push(-inner + t * (inner * 2));
    }
  }

  const remap = (v: number): number => {
    const idx = Math.round((v + 0.5) * segs);
    const clamped = Math.max(0, Math.min(segs, idx));
    return axisCoords[clamped]!;
  };

  const geometry = new THREE.BoxGeometry(1, 1, 1, segs, segs, segs);
  const posAttr = geometry.attributes.position as THREE.BufferAttribute;
  const normAttr = geometry.attributes.normal as THREE.BufferAttribute;
  const uvAttr = geometry.attributes.uv as THREE.BufferAttribute;

  const v = new THREE.Vector3();
  const c = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (let i = 0; i < posAttr.count; i++) {
    const ox = posAttr.getX(i);
    const oy = posAttr.getY(i);
    const oz = posAttr.getZ(i);

    const rx = remap(ox);
    const ry = remap(oy);
    const rz = remap(oz);

    // 同步按实际几何坐标重算 UV，确保平面区 UV 严格线性无拉伸
    const nx0 = normAttr.getX(i);
    const ny0 = normAttr.getY(i);
    const nz0 = normAttr.getZ(i);
    if (Math.abs(nx0) > 0.5) {
      const u = nx0 > 0 ? (-rz + half) / size : (rz + half) / size;
      const vv = (ry + half) / size;
      uvAttr.setXY(i, u, vv);
    } else if (Math.abs(ny0) > 0.5) {
      const u = (rx + half) / size;
      const vv = ny0 > 0 ? (-rz + half) / size : (rz + half) / size;
      uvAttr.setXY(i, u, vv);
    } else {
      const u = nz0 > 0 ? (rx + half) / size : (-rx + half) / size;
      const vv = (ry + half) / size;
      uvAttr.setXY(i, u, vv);
    }

    // 圆角投影：将外层点投影到内盒外接球面上
    v.set(rx, ry, rz);
    c.set(
      THREE.MathUtils.clamp(rx, -inner, inner),
      THREE.MathUtils.clamp(ry, -inner, inner),
      THREE.MathUtils.clamp(rz, -inner, inner),
    );
    n.subVectors(v, c);
    const len = n.length();
    if (len > 1e-6) {
      n.divideScalar(len);
    } else {
      n.set(nx0, ny0, nz0);
    }

    posAttr.setXYZ(i, c.x + n.x * radius, c.y + n.y * radius, c.z + n.z * radius);
    normAttr.setXYZ(i, n.x, n.y, n.z);
  }

  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;
  uvAttr.needsUpdate = true;
  geometry.computeBoundingSphere();

  return geometry;
}
