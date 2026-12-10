import type { DieFace, ElementType } from '@seasons/game-data';

const ELEMENT_ZH: Record<ElementType, string> = {
  water: '水',
  earth: '土',
  fire: '火',
  air: '风',
};

export function formatDieFaceCompact(face: DieFace): string {
  const parts: string[] = [];
  if (face.energies.length > 0) {
    parts.push(face.energies.map((e) => ELEMENT_ZH[e]).join('+'));
  }
  if (face.crystals > 0) {
    parts.push(`+${face.crystals}水晶`);
  }
  if (face.summonGauge > 0) {
    parts.push('★+1召唤');
  }
  if (face.drawCard) {
    parts.push('抽1牌');
  }
  if (face.canTransmute) {
    parts.push('◯晶化');
  }
  return parts.join(' · ');
}

export function formatDieFaceDetails(face: DieFace): string[] {
  const lines: string[] = [];
  if (face.energies.length > 0) {
    lines.push(`获得能量：${face.energies.map((e) => `${ELEMENT_ZH[e]}元素`).join(' + ')}`);
  }
  if (face.crystals > 0) {
    lines.push(`立即获得：+${face.crystals} 水晶`);
  }
  if (face.summonGauge > 0) {
    lines.push(`召唤等级：+${face.summonGauge}（上限 15）`);
  }
  if (face.drawCard) {
    lines.push('摸牌行动：从牌库顶抽 1 张力量牌（可留可弃）');
  }
  if (face.canTransmute) {
    lines.push('晶化光环：本回合获得将储备能量晶化为水晶的权限');
  }
  lines.push(`时间点数：${'•'.repeat(face.pips)}（作为时间骰时轮末推进 ${face.pips} 格）`);
  return lines;
}
