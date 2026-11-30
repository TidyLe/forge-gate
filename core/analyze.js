/**
 * Forge Gate · 分析入口
 * split → metrics → detectors → score 一条龙，纯函数，无 ST 依赖。
 */

import { splitMessage } from './split.js';
import {
    countCJK, commaRatio, splitSentences, sentenceCV, paragraphStats,
    commaFragments, dialogueStats,
} from './metrics.js';
import { runDetectors } from './detectors.js';
import { computeScore } from './score.js';
import { resolveThresholds, PROFILES } from './profiles.js';

/**
 * @param {string} raw 一条 AI 消息的原文
 * @param {object} opts
 * @param {string} opts.profile  档位 id
 * @param {object} opts.thresholds 用户覆盖阈值
 * @param {boolean} opts.requireMeta 是否要求元数据块
 * @param {boolean} opts.requireTitle 是否要求章节标题
 * @param {string[]} opts.whitelist 词白名单（角色名等）
 * @param {boolean} opts.shortForm 短文本模式（SLG 单轮）
 */
export function analyze(raw, opts = {}) {
    const profileId = opts.profile && PROFILES[opts.profile] ? opts.profile : 'generic';
    const profile = PROFILES[profileId];
    const th = resolveThresholds(profileId, opts.thresholds);

    const split = splitMessage(raw);
    const body = split.body;
    const cjk = countCJK(body);
    const sentences = splitSentences(body);

    const stats = {
        cjk,
        rawCjk: countCJK(raw),
        metaCjk: countCJK(split.metaText),
        comma: commaRatio(body),
        cv: sentenceCV(sentences),
        sentences: sentences.length,
        para: paragraphStats(body),
        fragment: commaFragments(body),
        dialogue: dialogueStats(body),
        hasMeta: split.hasMeta,
        hasTitle: Boolean(split.title),
        metaLabels: split.labels,
    };

    const ctx = {
        raw, body, split, stats, th, profile: profileId,
        cjk,
        sentences,
        comma: stats.comma,
        cv: stats.cv,
        para: stats.para,
        fragment: stats.fragment,
        dialogue: stats.dialogue,
        whitelist: opts.whitelist || [],
        requireMeta: Boolean(opts.requireMeta),
        requireTitle: Boolean(opts.requireTitle),
        isShortForm: Boolean(opts.shortForm) || profileId === 'slg',
    };

    const violations = runDetectors(ctx, profile.groups);
    const score = computeScore(violations);

    return {
        profile: profileId,
        profileLabel: profile.label,
        score,
        stats,
        violations,
        bodyPreview: body.slice(0, 60),
    };
}
