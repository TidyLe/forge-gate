/**
 * Forge Gate · 反馈注入
 *
 * 关键设计（来自 references/12 的核心经验）：
 * 1. 只注入本轮真正命中的项，最多 3 条 —— 不常驻、不灌满预算。
 * 2. 一律用正向句式（「怎么改」），不用负向（「不许写什么」）。
 * 3. 末尾必须叮嘱「只改这几项」，否则模型会重写整章、把统计块写乱。
 */

const ORDER = { E: 0, W: 1, I: 2 };

/**
 * @param {object} result analyze() 的返回值
 * @param {{maxItems?:number, budget?:number}} opts
 * @returns {string} 空字符串表示无需注入
 */
export function buildFeedback(result, opts = {}) {
    const maxItems = opts.maxItems ?? 3;
    const budget = opts.budget ?? 320;

    if (!result || !result.violations.length) return '';

    const sorted = [...result.violations].sort((a, b) => (ORDER[a.level] ?? 9) - (ORDER[b.level] ?? 9));

    // 优先 E/W；I 级只在没有 E/W 时才用
    const hasSerious = sorted.some(v => v.level !== 'I');
    const picked = (hasSerious ? sorted.filter(v => v.level !== 'I') : sorted).slice(0, maxItems);
    if (!picked.length) return '';

    const lines = [];
    let used = 0;
    const header = `[Forge·本章修订 · 人味分 ${result.score}｜${result.profileLabel}]`;
    used += header.length;

    const bullets = ['①', '②', '③', '④', '⑤'];
    for (let i = 0; i < picked.length; i++) {
        const v = picked[i];
        const line = `${bullets[i]} ${v.title}：${v.msg} → ${v.advice}`;
        if (used + line.length > budget) break;
        lines.push(line);
        used += line.length;
    }

    if (!lines.length) return '';

    const tail = '只改以上几项，其余保持原样；不要重写整章，统计块/状态栏按原格式输出。';
    return [header, ...lines, tail].join('\n');
}

/**
 * 可选的「本章执行卡」——默认关闭。
 * 开启后会在生成前注入一段极短的本章要求（不重复卡里的规则）。
 */
export function buildBrief(profileLabel, chapterNo, target) {
    return [
        `[Forge·本章执行卡｜${profileLabel}｜第 ${chapterNo} 章]`,
        `目标 ${target} 字；开头直接进入画面，不写"上一章说到"。`,
        '句子长短要拉开：至少一处 10 字内短句、一处 35 字以上长句。',
        '角色说话带各自的口头禅；对白里允许省略、打断、答非所问。',
        '章末留一个具体画面，不写总结句。',
    ].join('\n');
}
