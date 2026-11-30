/**
 * Forge Gate · 打分
 * 人味分：100 分起，按违规等级扣分，再按「元数据齐全度」做小幅加权。
 */

const PENALTY = { E: 18, W: 7, I: 2 };

export function computeScore(violations) {
    let s = 100;
    for (const v of violations) s -= PENALTY[v.level] ?? 3;
    return Math.max(0, Math.min(100, Math.round(s)));
}

export function scoreTag(score) {
    if (score >= 85) return { text: '干净', cls: 'fg-good' };
    if (score >= 70) return { text: '轻微 AI 味', cls: 'fg-mild' };
    if (score >= 50) return { text: '明显 AI 味', cls: 'fg-bad' };
    return { text: '重灾区', cls: 'fg-awful' };
}
