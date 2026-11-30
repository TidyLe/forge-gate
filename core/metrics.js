/**
 * Forge Gate · 纯函数指标
 * 全部只依赖字符串，不碰 ST 全局，方便单测。
 */

import { STOP_CHARS } from './lexicons.js';

const CJK_RE = /[\u4e00-\u9fff]/g;

export function countCJK(text) {
    const m = String(text ?? '').match(CJK_RE);
    return m ? m.length : 0;
}

export function stripSpace(text) {
    return String(text ?? '').replace(/\s/g, '');
}

/* ── 逗号占比（原 skill 口径：去空白后按字符数计）──────────────────── */
export function commaRatio(body) {
    const s = stripSpace(body);
    if (!s.length) return 0;
    const n = (body.match(/，/g) || []).length;
    return (n / s.length) * 100;
}

/* ── 切句 ─────────────────────────────────────────────────────────── */
export function splitSentences(body) {
    return String(body ?? '')
        .split(/[。！？!?…]+|\n{2,}/)
        .map(s => s.trim())
        .filter(s => countCJK(s) >= 2);
}

/* ── 句长变异系数 CV（突发性 / Burstiness）───────────────────────── */
export function sentenceCV(sentences) {
    if (sentences.length < 5) return null;
    const lens = sentences.map(s => countCJK(s));
    const mean = lens.reduce((a, b) => a + b, 0) / lens.length;
    if (mean <= 0) return null;
    const variance = lens.reduce((a, x) => a + (x - mean) ** 2, 0) / lens.length;
    return Math.sqrt(variance) / mean;
}

/* ── 段落统计 ─────────────────────────────────────────────────────── */
export function paragraphStats(body) {
    const paras = String(body ?? '')
        .split(/\n+/)
        .map(s => s.trim())
        .filter(Boolean)
        .filter(s => countCJK(s) >= 2);

    const lens = paras.map(p => countCJK(p));
    const count = lens.length;
    const total = lens.reduce((a, b) => a + b, 0);
    const avg = count ? total / count : 0;
    const max = count ? Math.max(...lens) : 0;
    const singleSentenceParas = paras.filter(p => {
        const sents = p.split(/[。！？!?…]+/).filter(x => x.trim().length);
        return sents.length <= 1;
    }).length;

    return {
        count,
        avg,
        max,
        uniform: count >= 4 && max < avg * 1.5,
        singleRatio: count ? (singleSentenceParas / count) * 100 : 0,
        singleCount: singleSentenceParas,
    };
}

/* ── 逗号碎句 ─────────────────────────────────────────────────────── */
export function commaFragments(body, cfg = {}) {
    const singleChar = cfg.singleChar ?? true;
    const minCommas = cfg.minCommas ?? 4;
    const maxSeg = cfg.maxSeg ?? 5;

    const sents = String(body ?? '').split(/[。！？\n]/);
    let n = 0;
    for (const raw of sents) {
        const s = raw.trim();
        if (!s) continue;
        const segs = s.split('，').map(x => x.trim()).filter(Boolean);
        if (segs.length < 2) continue;
        if (singleChar && segs.some(x => countCJK(x) === 1)) { n++; continue; }
        if (segs.length - 1 >= minCommas && segs.every(x => countCJK(x) <= maxSeg)) n++;
    }
    return n;
}

/* ── 对白占比（引号内汉字 / 正文汉字）──────────────────────────────── */
export function dialogueStats(body) {
    const text = String(body ?? '');
    const re = /[「『“"]([^」』”"]*)[」』”"]/g;
    let inQuote = 0;
    let m;
    while ((m = re.exec(text)) !== null) inQuote += countCJK(m[1]);
    const total = countCJK(text) || 1;
    const lines = text.split(/\n+/).filter(l => l.trim());
    const quoteLines = lines.filter(l => /[「『“"]/.test(l)).length;
    return {
        quoteChars: inQuote,
        ratio: (inQuote / total) * 100,
        lineRatio: lines.length ? (quoteLines / lines.length) * 100 : 0,
    };
}

/* ── 同构句连用：连续 N 句同一单字人称开头 ─────────────────────────── */
const QUOTE_PREFIX = new Set(['「', '『', '"', "'", '“', '”', '‘', '’', '…', '—']);
const DIALOG_TAG = /^(他|她|它)(说|问|道|喊|叫|应|答|笑|叹|骂|嚷)/;

function firstChar(s) {
    for (const ch of s) if (!QUOTE_PREFIX.has(ch)) return ch;
    return '';
}

export function repeatSubjectRun(sentences, runLen = 4) {
    const runs = { 他: 0, 她: 0, 我: 0 };
    for (const s of sentences) {
        const f = firstChar(s);
        if (runs[f] !== undefined && !DIALOG_TAG.test(s)) {
            runs[f]++;
            if (runs[f] >= runLen) return f;
        } else {
            runs['他'] = 0; runs['她'] = 0; runs['我'] = 0;
        }
    }
    return null;
}

/* ── n-gram 重复（4 字）──────────────────────────────────────────── */
export function ngramRepeat(body, opts = {}) {
    const size = opts.size ?? 4;
    const minCount = opts.minCount ?? 3;
    const maxSpan = opts.maxSpan ?? 400;
    const t = String(body ?? '').replace(/[^\u4e00-\u9fff]/g, '');
    if (t.length < size * 2) return [];

    const map = new Map();
    for (let i = 0; i + size <= t.length; i++) {
        const g = t.slice(i, i + size);
        const arr = map.get(g);
        if (arr) arr.push(i); else map.set(g, [i]);
    }

    const out = [];
    for (const [gram, pos] of map) {
        if (pos.length < minCount) continue;
        const span = pos[pos.length - 1] - pos[0];
        if (span <= maxSpan) out.push({ gram, count: pos.length, span });
    }
    return out.sort((a, b) => b.count - a.count || a.span - b.span).slice(0, 8);
}

/* ── 滑窗实词重复（2–3 字，抓「微微 / 喘息 / 紧致」这类）───────────── */
export function windowRepeats(body, opts = {}) {
    const win = opts.win ?? 500;
    const minCount = opts.minCount ?? 3;
    const maxLen = opts.maxLen ?? 3;
    const whitelist = opts.whitelist || [];

    const t = String(body ?? '').replace(/[^\u4e00-\u9fff]/g, '');
    if (t.length < 60) return [];

    const map = new Map();
    for (let len = 2; len <= maxLen; len++) {
        for (let i = 0; i + len <= t.length; i++) {
            const g = t.slice(i, i + len);
            let skip = false;
            for (const ch of g) if (STOP_CHARS.has(ch)) { skip = true; break; }
            if (skip) continue;
            const arr = map.get(g);
            if (arr) arr.push(i); else map.set(g, [i]);
        }
    }

    const hits = [];
    for (const [word, pos] of map) {
        if (pos.length < minCount) continue;
        if (whitelist.some(w => w && (word.includes(w) || w.includes(word)))) continue;
        // 找到最紧的一个窗口
        let best = Infinity;
        for (let k = 0; k + minCount - 1 < pos.length; k++) {
            const span = pos[k + minCount - 1] - pos[k];
            if (span < best) best = span;
            if (best <= win) break;
        }
        if (best <= win) hits.push({ word, count: pos.length, span: best });
    }

    // 去重：短 gram 被长 gram 覆盖时，保留信息量更大的
    hits.sort((a, b) => b.word.length - a.word.length || b.count - a.count);
    const kept = [];
    for (const h of hits) {
        if (kept.some(k => k.word.includes(h.word) && k.count === h.count)) continue;
        kept.push(h);
    }
    return kept.sort((a, b) => b.count - a.count).slice(0, 6);
}

/* ── 词表计数 ─────────────────────────────────────────────────────── */
export function countWords(text, words) {
    const hits = {};
    for (const w of words) {
        if (!w) continue;
        let c = 0;
        let from = 0;
        while (true) {
            const idx = text.indexOf(w, from);
            if (idx === -1) break;
            c++;
            from = idx + w.length;
        }
        if (c) hits[w] = c;
    }
    return hits;
}

export function countMatches(text, items) {
    const hits = {};
    for (const item of items) {
        const raw = item instanceof RegExp ? item : item.re;
        if (!(raw instanceof RegExp)) continue;
        // 保留原 flags，只补 g
        const flags = raw.flags.includes('g') ? raw.flags : `${raw.flags}g`;
        const re = new RegExp(raw.source, flags);
        const name = item instanceof RegExp
            ? raw.source.replace(/\\/g, '').slice(0, 22)
            : (item.name || raw.source.slice(0, 22));
        const m = text.match(re);
        if (m && m.length) hits[name] = (hits[name] || 0) + m.length;
    }
    return hits;
}

export function sumValues(obj) {
    return Object.values(obj).reduce((a, b) => a + b, 0);
}

export function perK(count, cjk, k = 1000) {
    if (!cjk) return 0;
    return (count / cjk) * k;
}
