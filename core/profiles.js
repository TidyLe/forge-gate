/**
 * Forge Gate · 体裁档位 + 自适应嗅探
 *
 * 为什么需要档位：
 *   长篇小说体每章 2000 字、有章节标题；
 *   RP 卡有统计块 + 60/30 配比要求；
 *   SLG 卡每轮只有 2–4 段 + 状态栏。
 * 同一套阈值套三种形态必然误报，所以按档位覆盖阈值。
 */

export const BASE_THRESHOLDS = {
    minWords: 1200,
    commaWarn: 12,
    commaErr: 18,
    fragmentMax: 3,
    cvMin: 0.45,
    summaryPerK: 2,
    repeatRun: 4,
    adverbPerK: 3,
    timeAdverbPerK: 6,
    dashMax: 3,
    simileMax: 2,
    fingerprintMax: 4,
    windowSize: 500,
    windowMinCount: 3,
    dialogueMin: 25,
    singleParaMin: 8,
    clicheMax: 3,
};

export const PROFILES = {
    generic: {
        id: 'generic',
        label: '通用',
        desc: '不预设形态，只做基础反 AI 味检测。',
        thresholds: {},
        groups: { A: true, B: true, C: true, D: false },
    },
    novel: {
        id: 'novel',
        label: '长篇叙事',
        desc: '章节标题 + 长正文，适合连续写作。',
        thresholds: { minWords: 1800, dialogueMin: 20, cvMin: 0.45 },
        groups: { A: true, B: true, C: true, D: true },
    },
    rp: {
        id: 'rp',
        label: '面板式',
        desc: '正文之外还带数值面板 / 统计块的长对话。',
        thresholds: { minWords: 1500, dialogueMin: 28, clicheMax: 2, cvMin: 0.45 },
        groups: { A: true, B: true, C: true, D: true },
    },
    slg: {
        id: 'slg',
        label: '回合制',
        desc: '按回合推进、每轮带状态行的短文本。',
        thresholds: { minWords: 250, dialogueMin: 18, cvMin: 0.38, singleParaMin: 12 },
        groups: { A: true, B: true, C: true, D: true },
    },
};

export function resolveThresholds(profileId, userThresholds = {}) {
    const p = PROFILES[profileId] || PROFILES.generic;
    return { ...BASE_THRESHOLDS, ...p.thresholds, ...userThresholds };
}

/* ── 自适应嗅探 ────────────────────────────────────────────────────── */

const SIGNS = [
    // 回合制
    { p: 'slg', w: 4, why: '状态栏/行动点', re: /【行动力】|【精力】|【状态栏】|【时间流逝了】|【今日行动】/ },
    { p: 'slg', w: 3, why: '角色数值面板', re: /好感\s*\d+\s*[/／]\s*\d+|情欲\s*\d+\s*[/／]|警惕\s*\d+\s*[/／]/ },
    { p: 'slg', w: 3, why: '周·星期时段标记', re: /第\s*\d+\s*周\s*[·・]\s*星期/ },
    { p: 'slg', w: 2, why: '行动指令', re: /\/行动|【选项】|消耗行动力|行动力\s*[-－]\s*\d+/ },

    // 面板式
    { p: 'rp', w: 5, why: '统计面板', re: /数据统计|数据统计卡|📊/ },
    { p: 'rp', w: 4, why: '变量持久化', re: /setvar::stat_|setvar::/ },
    { p: 'rp', w: 4, why: '状态面板标签', re: /【(?:阶段|堕落值|在场|性经验|敏感度|淫乱|开发度|等级|属性|关系|服装|体位|时间[·・]?位置)[^】]{0,12}】/ },
    { p: 'rp', w: 3, why: '计数类字段', re: /高潮\s*\d+|内射\s*\d+|射精落点/ },
    { p: 'rp', w: 2, why: '规则/导演指令', re: /禁区|OOC|导演指示|不可替.*决定/ },
    { p: 'rp', w: 2, why: '多角色/路线', re: /女主|攻略度|攻略线|后宫/ },

    // 长篇叙事
    { p: 'novel', w: 3, why: '章节标题', re: /第\s*[0-9一二三四五六七八九十百]+\s*章/ },
    { p: 'novel', w: 3, why: '字数硬要求', re: /字数\s*(?:不少于|不低于|≥|至少)\s*\d+|每章\s*(?:不少于|≥)\s*\d+/ },
    { p: 'novel', w: 2, why: '伏笔/大纲', re: /伏笔|大纲|分卷|主线锚点/ },
    { p: 'novel', w: 2, why: '世界观/体系设定', re: /世界观|境界|灵根|势力|设定集/ },
];

/**
 * 嗅探体裁
 * @param {{charText?:string, recentText?:string}} input
 * @returns {{profile:string, score:number, confidence:'high'|'low'|'none', reasons:string[]}}
 */
export function sniffProfile(input = {}) {
    const text = `${input.charText || ''}\n${input.recentText || ''}`;
    const scores = { generic: 0, novel: 0, rp: 0, slg: 0 };
    const reasons = [];

    if (!text.trim()) return { profile: 'generic', score: 0, confidence: 'none', reasons: ['无文本'] };

    for (const s of SIGNS) {
        if (s.re.test(text)) {
            scores[s.p] += s.w;
            reasons.push(`${s.p}+${s.w}（${s.why}）`);
        }
    }

    let best = 'generic';
    let bestScore = 0;
    for (const [p, v] of Object.entries(scores)) {
        if (p === 'generic') continue;
        if (v > bestScore) { best = p; bestScore = v; }
    }

    const confidence = bestScore >= 7 ? 'high' : bestScore >= 3 ? 'low' : 'none';
    if (confidence === 'none') best = 'generic';

    return { profile: best, score: bestScore, confidence, reasons };
}

export function profileLabel(id) {
    return (PROFILES[id] || PROFILES.generic).label;
}
