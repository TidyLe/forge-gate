/**
 * Forge Gate · 规则引擎
 *
 * 每条规则：{ id, group, level, title, check(ctx) -> null | { msg, advice, value } }
 *   level: 'E' 结构崩 / 'W' AI 味重 / 'I' 可优化
 * 设计上「一条消息里同一条规则只报一次」，避免刷屏。
 */

import {
    ACTION_CLICHES, MIND_CLICHES, CLOSURE_CLICHES, PARALLEL_PATTERNS, EMOTION_PATTERNS,
    EXPLAIN_PATTERNS, ADJ_STACK_RE, ABSTRACT_PHRASES, BANNED_WORDS, BANNED_PATTERNS,
    SIMILE_RE, SOFT_ADVERBS, TIME_ADVERBS, SUMMARY_WORDS, FINGERPRINT_WORDS,
} from './lexicons.js';
import {
    countWords, countMatches, sumValues, perK, ngramRepeat, windowRepeats,
    repeatSubjectRun, splitSentences,
} from './metrics.js';

function fmt(n, d = 1) {
    return Number.isFinite(n) ? n.toFixed(d) : String(n);
}

/* ══ A 组 · 统计指标（搬自 validate_chapter.py）══════════════════════ */

const GROUP_A = [
    {
        id: 'A1', group: 'A', level: 'E', title: '字数不足',
        check(ctx) {
            const { cjk, th } = ctx;
            if (ctx.isShortForm) return null;
            if (cjk >= th.minWords) return null;
            return {
                msg: `正文 ${cjk} 字，低于 ${th.minWords}`,
                advice: `补写到 ${th.minWords} 字以上——加场景细节和对话，不是压缩剧情`,
            };
        },
    },
    {
        id: 'A2', group: 'A', level: 'W', title: '逗号占比异常',
        check(ctx) {
            const { comma, th } = ctx;
            if (comma > th.commaErr) {
                return { msg: `逗号占比 ${fmt(comma)}%（>${th.commaErr}%）`, advice: '把逐词逗号断句合并成完整句，正常是 8–10%' };
            }
            if (comma > th.commaWarn) {
                return { msg: `逗号占比 ${fmt(comma)}% 偏高`, advice: '抽查连续三个逗号的句子，合并其中一半' };
            }
            return null;
        },
    },
    {
        id: 'A3', group: 'A', level: 'W', title: '逗号碎句',
        check(ctx) {
            const { fragment, th } = ctx;
            if (fragment <= th.fragmentMax) return null;
            return {
                msg: `${fragment} 处逗号碎句（上限 ${th.fragmentMax}）`,
                advice: '单字成段的逗号句合并掉，短拍一章最多三次',
            };
        },
    },
    {
        id: 'A4', group: 'A', level: 'W', title: '句长过于均匀',
        check(ctx) {
            const { cv, th } = ctx;
            if (cv === null || cv >= th.cvMin) return null;
            return {
                msg: `句长变异系数 ${fmt(cv, 2)}（下限 ${th.cvMin}）`,
                advice: '在三个段落各插一处 10 字以内短句，另把一处拉长到 35 字以上',
            };
        },
    },
    {
        id: 'A5', group: 'A', level: 'W', title: '段落长度过于均匀',
        check(ctx) {
            const { para } = ctx;
            if (!para.uniform) return null;
            return {
                msg: `段落过于规整（最长 ${Math.round(para.max)} 字 < 均值×1.5）`,
                advice: '打散分段：至少两段改成单句成段，另有一段顶满六句',
            };
        },
    },
    {
        id: 'A6', group: 'A', level: 'W', title: '总结词过密',
        check(ctx) {
            const hits = countWords(ctx.body, SUMMARY_WORDS);
            const total = sumValues(hits);
            const density = perK(total, ctx.cjk);
            if (density <= ctx.th.summaryPerK) return null;
            const top = Object.entries(hits).sort((a, b) => b[1] - a[1]).slice(0, 3)
                .map(([w, c]) => `「${w}」×${c}`).join(' ');
            return {
                msg: `总结词 ${total} 处（${fmt(density)}/千字，上限 ${ctx.th.summaryPerK}）：${top}`,
                advice: '删掉收束句，用动作或画面直接收，别替读者下结论',
            };
        },
    },
    {
        id: 'A7', group: 'A', level: 'W', title: '同主语连用',
        check(ctx) {
            const hit = repeatSubjectRun(ctx.sentences, ctx.th.repeatRun);
            if (!hit) return null;
            return {
                msg: `连续 ${ctx.th.repeatRun} 句以上以「${hit}」开头`,
                advice: '把其中两句改成以动作、物件或环境开头',
            };
        },
    },
    {
        id: 'A8', group: 'A', level: 'W', title: '弱化副词过密',
        check(ctx) {
            const hits = countWords(ctx.body, SOFT_ADVERBS);
            const total = sumValues(hits);
            const density = perK(total, ctx.cjk);
            if (density <= ctx.th.adverbPerK) return null;
            const top = Object.entries(hits).sort((a, b) => b[1] - a[1]).slice(0, 4)
                .map(([w, c]) => `「${w}」×${c}`).join(' ');
            return {
                msg: `弱化副词 ${total} 处（${fmt(density)}/千字，上限 ${ctx.th.adverbPerK}）：${top}`,
                advice: '删到每千字 3 个以内，其余交给动作本身；程度不重要就别写程度',
            };
        },
    },
    {
        id: 'A9', group: 'A', level: 'W', title: '破折号过密',
        check(ctx) {
            const n = (ctx.body.match(/—+/g) || []).length;
            if (n <= ctx.th.dashMax) return null;
            return {
                msg: `破折号 ${n} 处（上限 ${ctx.th.dashMax}）`,
                advice: '镜头切换用空行或动作衔接，别靠破折号切',
            };
        },
    },
    {
        id: 'A10', group: 'A', level: 'W', title: '明喻超限',
        check(ctx) {
            SIMILE_RE.lastIndex = 0;
            const m = ctx.body.match(SIMILE_RE) || [];
            if (m.length <= ctx.th.simileMax) return null;
            return {
                msg: `明喻 ${m.length} 处（上限 ${ctx.th.simileMax}）`,
                advice: '能用动作或身体反应替代的比喻直接换掉',
            };
        },
    },
    {
        id: 'A11', group: 'A', level: 'W', title: '强调词过密',
        check(ctx) {
            const hits = countWords(ctx.body, FINGERPRINT_WORDS);
            const over = Object.entries(hits).filter(([, c]) => c >= ctx.th.fingerprintMax);
            if (!over.length) return null;
            return {
                msg: `高频强调词：${over.map(([w, c]) => `「${w}」×${c}`).join(' ')}`,
                advice: '删掉或换成具体程度描述',
            };
        },
    },
    {
        id: 'A12', group: 'A', level: 'I', title: '时间副词过密',
        check(ctx) {
            const hits = countWords(ctx.body, TIME_ADVERBS);
            const total = sumValues(hits);
            const density = perK(total, ctx.cjk);
            if (density <= ctx.th.timeAdverbPerK) return null;
            return {
                msg: `时间副词 ${total} 处（${fmt(density)}/千字）`,
                advice: '「忽然/猛地/突然」留两三处，其余删掉，节奏靠句子长短拉',
            };
        },
    },
];

/* ══ B 组 · 词汇重复（你的卡最痛）══════════════════════════════════ */

const GROUP_B = [
    {
        id: 'B1', group: 'B', level: 'W', title: '实词滑窗重复',
        check(ctx) {
            const hits = windowRepeats(ctx.body, {
                win: ctx.th.windowSize,
                minCount: ctx.th.windowMinCount,
                whitelist: ctx.whitelist,
            });
            if (!hits.length) return null;
            const top = hits.slice(0, 4).map(h => `「${h.word}」×${h.count}`).join(' ');
            return {
                msg: `${hits.length} 组词在 ${ctx.th.windowSize} 字内反复：${top}`,
                advice: `换掉前两组：${hits.slice(0, 2).map(h => `「${h.word}」`).join('、')}，同义换词或改写整个动作`,
            };
        },
    },
    {
        id: 'B2', group: 'B', level: 'W', title: '长句片段重复',
        check(ctx) {
            const hits = ngramRepeat(ctx.body, { size: 4, minCount: 3, maxSpan: 400 });
            if (!hits.length) return null;
            const top = hits.slice(0, 3).map(h => `「${h.gram}」×${h.count}`).join(' ');
            return {
                msg: `重复片段：${top}`,
                advice: '把重复的四字片段拆开重写，别原样搬运',
            };
        },
    },
    {
        id: 'B3', group: 'B', level: 'I', title: '句式模板重复',
        check(ctx) {
            const sents = ctx.sentences;
            if (sents.length < 6) return null;
            const heads = sents.map(s => s.slice(0, 2));
            let run = 1; let worst = 1;
            for (let i = 1; i < heads.length; i++) {
                if (heads[i] === heads[i - 1]) { run++; worst = Math.max(worst, run); } else run = 1;
            }
            if (worst < 3) return null;
            return {
                msg: `连续 ${worst} 句以同样的两个字开头`,
                advice: '换掉其中两句的开头，用主语之外的东西起句',
            };
        },
    },
];

/* ══ C 组 · 中文 RP 套话（定制）═══════════════════════════════════ */

const GROUP_C = [
    {
        id: 'C1', group: 'C', level: 'W', title: '动作套话',
        check(ctx) {
            const words = Object.keys(ACTION_CLICHES);
            const hits = countWords(ctx.body, words);
            const entries = Object.entries(hits);
            if (!entries.length) return null;
            const total = sumValues(hits);
            const worst = entries.sort((a, b) => b[1] - a[1])[0];
            const over = worst[1] >= ctx.th.clicheMax;
            return {
                msg: `动作套话 ${total} 处：${entries.slice(0, 4).map(([w, c]) => `「${w}」×${c}`).join(' ')}`,
                advice: over
                    ? `「${worst[0]}」出现 ${worst[1]} 次：${ACTION_CLICHES[worst[0]]}`
                    : `换成具体动作：${ACTION_CLICHES[worst[0]]}`,
            };
        },
    },
    {
        id: 'C2', group: 'C', level: 'W', title: '心理套话',
        check(ctx) {
            const hits = countWords(ctx.body, MIND_CLICHES);
            const entries = Object.entries(hits);
            if (!entries.length) return null;
            return {
                msg: `心理套话：${entries.slice(0, 4).map(([w, c]) => `「${w}」×${c}`).join(' ')}`,
                advice: '「心中暗道 / 不禁 / 下意识」直接删，把想法写成人会做的动作',
            };
        },
    },
    {
        id: 'C3', group: 'C', level: 'W', title: '收束腔',
        check(ctx) {
            const hits = countWords(ctx.body, CLOSURE_CLICHES);
            const entries = Object.entries(hits);
            if (!entries.length) return null;
            return {
                msg: `收束腔：${entries.slice(0, 3).map(([w, c]) => `「${w}」×${c}`).join(' ')}`,
                advice: '别写「空气安静下来」，写具体是什么声音没了：水龙头没关、拖鞋声停了',
            };
        },
    },
    {
        id: 'C4', group: 'C', level: 'W', title: '排比/议论腔',
        check(ctx) {
            const hits = countMatches(ctx.body, PARALLEL_PATTERNS);
            const entries = Object.entries(hits);
            if (!entries.length) return null;
            return {
                msg: `议论腔：${entries.map(([k, c]) => `${k}×${c}`).join(' ')}`,
                advice: '「不是…而是」「说到底」这类判断句整句删掉，留画面',
            };
        },
    },
    {
        id: 'C5', group: 'C', level: 'W', title: '情绪直说',
        check(ctx) {
            const hits = countMatches(ctx.body, EMOTION_PATTERNS);
            const total = sumValues(hits);
            if (!total) return null;
            return {
                msg: `情绪直接命名 ${total} 处`,
                advice: '「他感到愤怒」→ 写身体：杯子放回桌上的声响、指节发白',
            };
        },
    },
    {
        id: 'C6', group: 'C', level: 'I', title: '动作后解释',
        check(ctx) {
            const hits = countMatches(ctx.body, EXPLAIN_PATTERNS);
            const total = sumValues(hits);
            if (total < 4) return null;
            return {
                msg: `${total} 处动作后紧跟「因为/像是/为的是」`,
                advice: '删掉解释半句，让动作自己说话',
            };
        },
    },
    {
        id: 'C7', group: 'C', level: 'I', title: '形容词堆叠',
        check(ctx) {
            ADJ_STACK_RE.lastIndex = 0;
            const m = ctx.body.match(ADJ_STACK_RE) || [];
            if (m.length < 2) return null;
            return {
                msg: `${m.length} 处三个以上「…的」连缀`,
                advice: `砍到一个形容词，例：「${m[0].slice(0, 12)}」`,
            };
        },
    },
    {
        id: 'C8', group: 'C', level: 'W', title: '抽象气氛描写',
        check(ctx) {
            const hits = countWords(ctx.body, ABSTRACT_PHRASES);
            const entries = Object.entries(hits);
            if (!entries.length) return null;
            return {
                msg: `抽象套话：${entries.slice(0, 5).map(([w, c]) => `「${w}」×${c}`).join(' ')}`,
                advice: '换成可感知的东西：温度、气味来源、谁的手在抖',
            };
        },
    },
    {
        id: 'C9', group: 'C', level: 'W', title: '八股禁用词',
        check(ctx) {
            const hits = countWords(ctx.body, BANNED_WORDS);
            const entries = Object.entries(hits);
            if (!entries.length) return null;
            return {
                msg: `禁用词：${entries.slice(0, 5).map(([w, c]) => `「${w}」×${c}`).join(' ')}`,
                advice: '换成动作或直接删',
            };
        },
    },
    {
        id: 'C10', group: 'C', level: 'I', title: '八股句式',
        check(ctx) {
            const hits = countMatches(ctx.body, BANNED_PATTERNS.map((re, i) => ({ re, name: `句式${i + 1}` })));
            const total = sumValues(hits);
            if (!total) return null;
            return { msg: `${total} 处 V4 八股句式`, advice: '整句重写，别只换词' };
        },
    },
];

/* ══ D 组 · 体裁配比 / 模板合规（定制）════════════════════════════ */

const GROUP_D = [
    {
        id: 'D1', group: 'D', level: 'W', title: '对白占比偏低',
        check(ctx) {
            const min = ctx.th.dialogueMin;
            if (!min) return null;
            const r = ctx.dialogue.ratio;
            if (r >= min) return null;
            return {
                msg: `对白占 ${fmt(r)}%（目标 ≥${min}%）`,
                advice: '把两段叙述改成对话，让角色把话说出来，别用旁白转述',
            };
        },
    },
    {
        id: 'D2', group: 'D', level: 'E', title: '元数据块缺失',
        check(ctx) {
            if (!ctx.requireMeta) return null;
            if (ctx.split.hasMeta) return null;
            const need = ctx.profile === 'slg' ? '【状态栏】等状态区' : '数据统计块';
            return { msg: `没找到${need}`, advice: `按卡的模板补上${need}，字段一个都不能少` };
        },
    },
    {
        id: 'D3', group: 'D', level: 'W', title: '章节标题缺失',
        check(ctx) {
            if (!ctx.requireTitle) return null;
            if (ctx.split.title) return null;
            return { msg: '开头没有「第X章 标题」', advice: '正文前先出一行章节标题' };
        },
    },
    {
        id: 'D4', group: 'D', level: 'I', title: '缺少单句段',
        check(ctx) {
            const { para, th } = ctx;
            if (para.count < 4) return null;
            if (para.singleRatio >= th.singleParaMin) return null;
            return {
                msg: `单句段占 ${fmt(para.singleRatio)}%（目标 ≥${th.singleParaMin}%）`,
                advice: '挑两处关键动作用单句成段，制造停顿',
            };
        },
    },
];

export const DETECTORS = [...GROUP_A, ...GROUP_B, ...GROUP_C, ...GROUP_D];

/**
 * 执行检测
 * @param {object} ctx 上下文（见 analyze）
 * @param {{A?:boolean,B?:boolean,C?:boolean,D?:boolean}} groups
 * @returns {Array<{id:string,group:string,level:string,title:string,msg:string,advice:string}>}
 */
export function runDetectors(ctx, groups = {}) {
    const out = [];
    for (const d of DETECTORS) {
        if (groups[d.group] === false) continue;
        try {
            const r = d.check(ctx);
            if (r) out.push({ id: d.id, group: d.group, level: d.level, title: d.title, msg: r.msg, advice: r.advice });
        } catch (e) {
            // 单条规则异常不影响整体
        }
    }
    const order = { E: 0, W: 1, I: 2 };
    return out.sort((a, b) => order[a.level] - order[b.level] || a.id.localeCompare(b.id));
}

export { splitSentences };
