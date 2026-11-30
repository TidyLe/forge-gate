/**
 * Forge Gate · 分区器
 *
 * 一条 AI 消息并不全是「正文」：
 *   第X章 标题                ← 标题区
 *   正文…                     ← 唯一该被检测的部分
 *   <div>📊 统计</div>        ← HTML 统计块
 *   <!-- {{setvar::…}} -->    ← 变量持久化注释
 *   【阶段】…【在场】…        ← 状态区（任意标签）
 *   ```【状态】…```          ← 被代码块包住的状态区
 *
 * 不先剥离，字数会虚高、句长 CV 会被标记语法污染、段落数完全失真。
 * 所以本文件是整个扩展的地基。
 */

import { META_LABELS } from './lexicons.js';

const TITLE_RE = /^\s*(?:#{1,4}\s*)?第\s*[0-9０-９一二三四五六七八九十百千零两]+\s*[章回节]/;
const BRACKET_RE = /^\s*【[^】]{1,24}】/;

/** 行首【X】且 X 在元数据标签表里 → 元数据行 */
function isMetaLabelLine(line) {
    const m = line.match(/^\s*【([^】]{1,16})】/);
    if (!m) return false;
    const label = m[1].trim();
    if (META_LABELS.has(label)) return true;
    // 【千寻好感+3】这类结算行
    return /(?:好感|情欲|警惕|行动力|精力|经验|金币|现金|堕落值|敏感度)\s*[+\-]?\s*\d/.test(label);
}

function isHtmlLine(line) {
    const t = line.trim();
    return /^<!--/.test(t) || /^<\/?[a-zA-Z][^>]*>/.test(t);
}

function isStatusHeadLine(line) {
    return /^\s*第\s*\d+\s*周\s*[·・]\s*星期/.test(line);
}

/** 极简位置行：千寻:厨房,做饭 —— 只在「已进入元数据区」时才算 */
function isPositionLine(line) {
    return /^\s*[\u4e00-\u9fa5]{1,4}\s*[:：]\s*[^，。！？\n]{0,30}$/.test(line);
}

/**
 * 预处理：标记「连续 ≥3 行以【…】开头」的块，以及其后方紧邻的状态区。
 * 这样不管状态块用的是什么标签（【阶段】【堕落值】【在场】…），都能被识别。
 */
function markBracketBlocks(lines) {
    const flags = new Array(lines.length).fill(false);
    const isBracket = lines.map(l => BRACKET_RE.test(l));

    let i = 0;
    while (i < lines.length) {
        if (!isBracket[i]) { i++; continue; }
        let j = i;
        while (j < lines.length && isBracket[j]) j++;

        if (j - i >= 3) {
            for (let k = i; k < j; k++) flags[k] = true;
            // 状态块通常在消息末尾：继续吞后续行，遇到「连续两行长正文」才停
            let bodyRun = 0;
            for (let k = j; k < lines.length; k++) {
                const t = lines[k].trim();
                if (!t) { flags[k] = true; continue; }
                if (!BRACKET_RE.test(t) && t.length >= 40) {
                    if (++bodyRun >= 2) break;
                } else {
                    bodyRun = 0;
                }
                flags[k] = true;
            }
        }
        i = j;
    }
    return flags;
}

/**
 * 切分一条消息
 * @param {string} raw
 * @returns {{title:string, body:string, meta:string[], metaText:string, hasMeta:boolean, labels:string[]}}
 */
export function splitMessage(raw) {
    const text = String(raw ?? '').replace(/\r\n/g, '\n');
    const lines = text.split('\n');
    const bracketMeta = markBracketBlocks(lines);

    const titleLines = [];
    const bodyLines = [];
    const metaLines = [];
    const labels = [];

    const pushMeta = (line) => {
        metaLines.push(line);
        const lm = line.match(/^\s*【([^】]{1,16})】/);
        if (lm) labels.push(lm[1].trim());
    };

    // ── 1. 标题区：消息开头连续的章节标题行 ──────────────────────
    let i = 0;
    while (i < lines.length && !lines[i].trim()) i++;
    while (i < lines.length) {
        const line = lines[i];
        if (TITLE_RE.test(line) && line.trim().length <= 60) {
            titleLines.push(line.trim());
            i++;
            while (i < lines.length && !lines[i].trim()) i++;
            continue;
        }
        break;
    }

    // ── 2. 逐行扫描 ────────────────────────────────────────────
    let inMeta = false;
    let inComment = false;
    let inHtmlBlock = false;
    let inFence = false;
    let fenceBuf = [];
    let bodyRunAfterMeta = 0;

    for (; i < lines.length; i++) {
        const line = lines[i];
        const t = line.trim();

        // 代码块：先缓冲，闭合时整体判定（被 ``` 包住的状态块很常见）
        if (t.startsWith('```')) {
            if (!inFence) {
                inFence = true;
                fenceBuf = [line];
                continue;
            }
            fenceBuf.push(line);
            const inner = fenceBuf.slice(1, -1).filter(l => l.trim());
            const bracketLines = inner.filter(l => BRACKET_RE.test(l)).length;
            const isMetaFence = inner.length >= 3 && bracketLines >= 3;
            if (isMetaFence) {
                fenceBuf.forEach(pushMeta);
                inMeta = true;
            } else {
                bodyLines.push(...fenceBuf);
            }
            inFence = false;
            fenceBuf = [];
            continue;
        }
        if (inFence) { fenceBuf.push(line); continue; }

        // 多行 HTML 注释
        if (inComment) {
            pushMeta(line);
            if (t.includes('-->')) inComment = false;
            continue;
        }
        if (t.startsWith('<!--')) {
            inComment = !t.includes('-->');
            pushMeta(line);
            continue;
        }

        // 多行 HTML 块
        if (inHtmlBlock) {
            pushMeta(line);
            if (/<\/(?:div|table|details|section)>/i.test(t)) inHtmlBlock = false;
            continue;
        }
        if (/^<(?:div|table|details|section)\b/i.test(t) && !/<\/(?:div|table|details|section)>/i.test(t)) {
            inHtmlBlock = true;
            pushMeta(line);
            continue;
        }

        // 预处理的【…】状态块
        if (bracketMeta[i]) {
            inMeta = true;
            bodyRunAfterMeta = 0;
            pushMeta(line);
            continue;
        }

        const metaish =
            isMetaLabelLine(line) ||
            isHtmlLine(line) ||
            isStatusHeadLine(line) ||
            (inMeta && isPositionLine(line));

        if (metaish) {
            inMeta = true;
            bodyRunAfterMeta = 0;
            pushMeta(line);
            continue;
        }

        // 已进入元数据区后，要「连续两行像正文」才退回正文区，
        // 防止状态区里混一行空行或短句就提前退出。
        if (inMeta) {
            const looksBody = t.length >= 30 || /[。！？]/.test(t);
            if (looksBody) {
                bodyRunAfterMeta++;
                if (bodyRunAfterMeta >= 2) inMeta = false;
            } else {
                bodyRunAfterMeta = 0;
            }
            if (inMeta) {
                pushMeta(line);
                continue;
            }
        }

        bodyLines.push(line);
    }

    // 未闭合的代码块按正文处理
    if (fenceBuf.length) bodyLines.push(...fenceBuf);

    const body = bodyLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();

    return {
        title: titleLines.join('\n'),
        body,
        meta: metaLines,
        metaText: metaLines.join('\n'),
        hasMeta: metaLines.length > 0,
        labels: [...new Set(labels)],
    };
}

/** 供 fixtures / 调试用：只取正文 */
export function bodyOnly(raw) {
    return splitMessage(raw).body;
}
