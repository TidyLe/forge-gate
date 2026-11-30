/**
 * Forge Gate · 分区器
 *
 * 你的卡里，一条 AI 消息并不全是「正文」：
 *   第X章 标题          ← 标题区
 *   正文…               ← 唯一该被检测的部分
 *   <div>📊 数据统计</div>  ← HTML 统计块
 *   <!-- {{setvar::…}} -->  ← 变量持久化注释
 *   【状态栏】…            ← SLG 状态区
 *
 * 如果不先剥离，字数会虚高、句长 CV 会被 HTML 标签污染、段落数完全失真。
 * 所以本文件是整个扩展的地基。
 */

import { META_LABELS } from './lexicons.js';

const TITLE_RE = /^\s*(?:#{1,4}\s*)?第\s*[0-9０-９一二三四五六七八九十百千零两]+\s*[章回节]/;
const HEADING_RE = /^\s*#{1,4}\s+\S/;

/** 行首【X】且 X 在元数据标签表里 → 元数据行 */
function isMetaLabelLine(line) {
    const m = line.match(/^\s*【([^】]{1,16})】/);
    if (!m) return false;
    const label = m[1].trim();
    if (META_LABELS.has(label)) return true;
    // 【千寻好感+3】这种结算行也归元数据
    return /(?:好感|情欲|警惕|行动力|精力|经验|金币|现金)\s*[+\-]?\s*\d/.test(label);
}

function isHtmlLine(line) {
    const t = line.trim();
    return /^<!--/.test(t) || /^<\/?[a-zA-Z][^>]*>/.test(t) || /^<\/?(?:div|table|details|section|p|span|br)\b/i.test(t);
}

function isStatusHeadLine(line) {
    return /^\s*第\s*\d+\s*周\s*[·・]\s*星期/.test(line);
}

/** 极简角色位置行：千寻:厨房,做饭 —— 只在「已进入元数据区」时才算 */
function isPositionLine(line) {
    return /^\s*[\u4e00-\u9fa5]{1,4}\s*[:：]\s*[^，。！？\n]{0,30}$/.test(line);
}

/**
 * 切分一条消息
 * @param {string} raw
 * @returns {{title:string, body:string, meta:string[], metaText:string, hasMeta:boolean, labels:string[]}}
 */
export function splitMessage(raw) {
    const text = String(raw ?? '').replace(/\r\n/g, '\n');
    const lines = text.split('\n');

    const titleLines = [];
    const bodyLines = [];
    const metaLines = [];
    const labels = [];

    let i = 0;
    // ── 1. 标题区：消息开头连续的章节标题行 ──────────────────────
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

    // ── 2. 逐行扫描，识别正文 / 元数据 ──────────────────────────
    let inMeta = false;
    let inComment = false;
    let inHtmlBlock = false;
    let bodyRunAfterMeta = 0;

    for (; i < lines.length; i++) {
        const line = lines[i];
        const t = line.trim();

        // 多行 HTML 注释
        if (inComment) {
            metaLines.push(line);
            if (t.includes('-->')) inComment = false;
            continue;
        }
        if (t.startsWith('<!--')) {
            inComment = !t.includes('-->');
            metaLines.push(line);
            continue;
        }

        // 多行 HTML 块（统计卡常用 <div> 包多行）
        if (inHtmlBlock) {
            metaLines.push(line);
            if (/<\/(?:div|table|details|section)>/i.test(t)) inHtmlBlock = false;
            continue;
        }
        if (/^<(?:div|table|details|section)\b/i.test(t) && !/<\/(?:div|table|details|section)>/i.test(t)) {
            inHtmlBlock = true;
            metaLines.push(line);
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
            metaLines.push(line);
            const lm = line.match(/^\s*【([^】]{1,16})】/);
            if (lm) labels.push(lm[1].trim());
            continue;
        }

        // 已进入元数据区后，需要「连续两行像正文」才退回正文区，
        // 防止状态栏里混一行空行或短句就提前退出。
        if (inMeta) {
            const looksBody = t.length >= 30 || /[。！？]/.test(t);
            if (looksBody) {
                bodyRunAfterMeta++;
                if (bodyRunAfterMeta >= 2) {
                    inMeta = false;
                }
            } else {
                bodyRunAfterMeta = 0;
            }
            if (inMeta) {
                metaLines.push(line);
                continue;
            }
        }

        bodyLines.push(line);
    }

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
