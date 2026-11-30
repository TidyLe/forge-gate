/**
 * Forge Gate · 报告卡渲染（挂在每条 AI 消息下方）
 */

import { scoreTag } from '../core/score.js';

function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
}

export function metricsLine(result) {
    const s = result.stats;
    const parts = [
        `${s.cjk} 字`,
        `CV ${s.cv === null ? '—' : s.cv.toFixed(2)}`,
        `逗号 ${s.comma.toFixed(1)}%`,
        `段 ${s.para.count}（单句 ${s.para.singleCount}）`,
        `对白 ${s.dialogue.ratio.toFixed(0)}%`,
    ];
    if (s.hasMeta) parts.push(`元数据 ${s.metaLabels.length} 项`);
    return parts.join(' · ');
}

export function reportHtml(result) {
    const tag = scoreTag(result.score);
    const v = result.violations || [];

    const rows = v.length
        ? v.map(x => `
            <li class="fg-v fg-${x.level.toLowerCase()}">
                <span class="fg-badge">${x.level}</span>
                <span class="fg-v-title">${esc(x.title)}</span>
                <span class="fg-v-msg">${esc(x.msg)}</span>
                <span class="fg-v-advice">→ ${esc(x.advice)}</span>
            </li>`).join('')
        : '<li class="fg-v fg-ok"><span class="fg-badge">✓</span><span class="fg-v-title">本章没有命中任何检测项</span></li>';

    return `
    <div class="fg-report-head">
        <span class="fg-score ${tag.cls}">${result.score}</span>
        <span class="fg-tag">${esc(tag.text)}</span>
        <span class="fg-profile">${esc(result.profileLabel || result.profile)}</span>
        <span class="fg-metrics">${esc(metricsLine(result))}</span>
        <span class="fg-caret">▾</span>
    </div>
    <div class="fg-report-body">
        <ul class="fg-list">${rows}</ul>
        <div class="fg-foot">Forge Gate · 只检测，不改写。分数低不等于要重写整章，按建议局部修即可。</div>
    </div>`;
}
