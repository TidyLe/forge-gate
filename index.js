/**
 * Forge Gate · 反AI味门禁
 * SillyTavern 扩展入口
 *
 * 职责：
 *  1. 检测每条 AI 消息的「AI 味」（统计 / 重复 / 中文套话 / 体裁配比）
 *  2. 在消息下渲染报告卡（人味分 + 逐项明细 + 替换方向）
 *  3. 把命中项编译成「下一轮修订建议」，注入到生成点附近
 *
 * 不改写正文、不动世界书、不替换系统提示词。
 */

import * as extMod from '../../../extensions.js';
import * as scriptMod from '../../../../script.js';
import { analyze } from './core/analyze.js';
import { splitMessage } from './core/split.js';
import { buildFeedback } from './core/inject.js';
import { sniffProfile, PROFILES, BASE_THRESHOLDS } from './core/profiles.js';
import { settingsHtml, bindSettings } from './ui/settings.js';
import { reportHtml } from './ui/report.js';

/* ── 防御性取用 ST API（不同版本导出位置可能不同）────────────────── */
const extension_settings = extMod.extension_settings;
const getContext = extMod.getContext;
const eventSource = scriptMod.eventSource ?? extMod.eventSource;
const event_types = scriptMod.event_types ?? extMod.event_types;
const saveSettingsDebounced = scriptMod.saveSettingsDebounced ?? (() => {});
const setExtensionPrompt = scriptMod.setExtensionPrompt;
const extension_prompt_types = scriptMod.extension_prompt_types ?? { IN_PROMPT: 0, IN_CHAT: 1, NONE: -1 };
const extension_prompt_roles = scriptMod.extension_prompt_roles ?? { SYSTEM: 0, USER: 1, ASSISTANT: 2 };

const MODULE = 'forgeGate';
const PROMPT_KEY = 'forgeGate_feedback';
const PROMPT_KEY_BRIEF = 'forgeGate_brief';

const DEFAULTS = {
    enabled: true,
    mode: 'auto',              // auto | all | whitelist
    profile: 'auto',           // auto | generic | novel | rp | slg
    whitelist: [],
    wordWhitelist: [],
    injectFeedback: true,
    showReport: true,
    reportAll: true,
    requireMeta: true,
    requireTitle: true,
    maxItems: 3,
    budget: 320,
    briefEnabled: false,
    briefTarget: 2200,
    thresholds: { ...BASE_THRESHOLDS },
};

let initialized = false;
let lastResult = null;
let lastInjected = '';

/* ══ 设置 ═════════════════════════════════════════════════════════ */

function clone(o) {
    return JSON.parse(JSON.stringify(o));
}

function mergeDefaults(target, defaults) {
    for (const [k, v] of Object.entries(defaults)) {
        if (v && typeof v === 'object' && !Array.isArray(v)) {
            if (!target[k] || typeof target[k] !== 'object') target[k] = clone(v);
            else mergeDefaults(target[k], v);
        } else if (target[k] === undefined) {
            target[k] = clone(v);
        }
    }
    return target;
}

function getSettings() {
    if (!extension_settings[MODULE]) extension_settings[MODULE] = clone(DEFAULTS);
    mergeDefaults(extension_settings[MODULE], DEFAULTS);
    return extension_settings[MODULE];
}

function saveSettings() {
    try { saveSettingsDebounced(); } catch { /* ignore */ }
}

/* ══ 上下文读取 ═══════════════════════════════════════════════════ */

function ctxSafe() {
    try { return getContext() || {}; } catch { return {}; }
}

function currentChar() {
    const ctx = ctxSafe();
    const list = ctx.characters || [];
    const id = ctx.characterId;
    if (id === undefined || id === null || id === '') return null;
    return list[id] ?? list[Number(id)] ?? null;
}

function charText() {
    const ch = currentChar() || whitelistedChar();
    if (!ch) return '';
    return [
        ch.name, ch.description, ch.personality, ch.scenario,
        ch.system_prompt, ch.post_history_instructions, ch.mes_example,
    ].filter(Boolean).join('\n');
}

/** 没选中角色时，用名单里能匹配到的卡做嗅探兜底（仅用于面板显示与档位推断） */
function whitelistedChar() {
    const st = getSettings();
    const ctx = ctxSafe();
    const list = ctx.characters || [];
    const names = (st.whitelist || []).filter(Boolean);
    if (!names.length || !Array.isArray(list)) return null;
    return list.find(c => c && c.name && names.some(n => c.name.includes(n))) || null;
}

function recentText(n = 3) {
    const ctx = ctxSafe();
    const chat = ctx.chat || [];
    return chat.slice(-n).map(m => m && m.mes ? m.mes : '').join('\n');
}

function charName() {
    const ch = currentChar();
    return ch?.name || ctxSafe().name2 || '';
}

function sniff() {
    return sniffProfile({ charText: charText(), recentText: recentText() });
}

function resolveProfile(forced) {
    const st = getSettings();
    if (forced && PROFILES[forced]) return forced;
    if (st.profile !== 'auto' && PROFILES[st.profile]) return st.profile;
    return sniff().profile;
}

function buildWordWhitelist() {
    const st = getSettings();
    const names = [];
    const n = charName();
    if (n) names.push(n);
    const ctx = ctxSafe();
    if (Array.isArray(ctx.characters)) {
        for (const c of ctx.characters.slice(0, 0)) { /* 群聊时可按需扩展 */ }
    }
    return [...new Set([...(st.wordWhitelist || []), ...names].filter(Boolean))];
}

/* ══ 激活判据 ═════════════════════════════════════════════════════ */

function isForced() {
    const ctx = ctxSafe();
    return Boolean(ctx.chatMetadata && ctx.chatMetadata.forgeGateForce);
}

function isActive() {
    const st = getSettings();
    if (!st.enabled) return false;
    if (isForced()) return true;

    const name = charName();
    const inList = (st.whitelist || []).some(w => w && name.includes(w));

    if (st.mode === 'all') return true;
    if (st.mode === 'whitelist') return inList;
    // auto
    if (inList) return true;
    return sniff().confidence !== 'none';
}

/* ══ 报告存储 ═════════════════════════════════════════════════════ */

function reports() {
    const ctx = ctxSafe();
    if (!ctx.chatMetadata) return {};
    if (!ctx.chatMetadata.forgeGate) ctx.chatMetadata.forgeGate = { reports: {} };
    if (!ctx.chatMetadata.forgeGate.reports) ctx.chatMetadata.forgeGate.reports = {};
    return ctx.chatMetadata.forgeGate.reports;
}

function storeReport(mesId, result) {
    const all = reports();
    all[String(mesId)] = {
        score: result.score,
        profile: result.profile,
        profileLabel: result.profileLabel,
        time: Date.now(),
        cjk: result.stats.cjk,
        violations: result.violations.slice(0, 10).map(v => ({
            id: v.id, level: v.level, title: v.title, msg: v.msg, advice: v.advice,
        })),
        stats: {
            cjk: result.stats.cjk,
            cv: result.stats.cv,
            comma: result.stats.comma,
            dialogue: result.stats.dialogue.ratio,
            para: result.stats.para.count,
            single: result.stats.para.singleCount,
            hasMeta: result.stats.hasMeta,
            metaLabels: result.stats.metaLabels,
        },
    };
    try { scriptMod.saveMetadata?.(); } catch { /* ignore */ }
}

/* ══ 渲染 ═════════════════════════════════════════════════════════ */

function renderReport(mesId, result) {
    const mesEl = document.querySelector(`#chat .mes[mesid="${mesId}"]`);
    if (!mesEl) return;
    mesEl.querySelectorAll('.fg-report').forEach(el => el.remove());

    const host = mesEl.querySelector('.mes_text') || mesEl.querySelector('.mes_block');
    if (!host) return;

    const box = document.createElement('div');
    box.className = 'fg-report';
    box.innerHTML = reportHtml(result);

    const head = box.querySelector('.fg-report-head');
    if (head) head.addEventListener('click', () => box.classList.toggle('fg-open'));

    host.insertAdjacentElement('afterend', box);
}

function renderFromStore(mesId) {
    const rec = reports()[String(mesId)];
    if (!rec) return;
    const fake = {
        score: rec.score,
        profile: rec.profile,
        profileLabel: rec.profileLabel,
        violations: rec.violations || [],
        stats: {
            cjk: rec.stats.cjk,
            cv: rec.stats.cv,
            comma: rec.stats.comma,
            dialogue: { ratio: rec.stats.dialogue },
            para: { count: rec.stats.para, singleCount: rec.stats.single },
            hasMeta: rec.stats.hasMeta,
            metaLabels: rec.stats.metaLabels || [],
        },
    };
    renderReport(mesId, fake);
}

/* ══ 核心流程 ═════════════════════════════════════════════════════ */

/**
 * 判断这一段是否该要求「章节标题」/「元数据块」。
 * 不再按档位硬编码，而是看这个聊天里历史消息的实际形态：
 * 前面几章大多带标题，才要求标题；大多带元数据块，才要求元数据块。
 * 历史不足 2 条时按用户开关来。
 */
function detectExpectations(mesId) {
    const st = getSettings();
    const ctx = ctxSafe();
    const chat = ctx.chat || [];
    const hist = chat
        .slice(0, mesId)
        .filter(m => m && !m.is_user && !m.is_system)
        .slice(-6);

    if (hist.length < 2) {
        return { title: Boolean(st.requireTitle), meta: Boolean(st.requireMeta) };
    }

    let withTitle = 0;
    let withMeta = 0;
    for (const m of hist) {
        const s = splitMessage(m.mes || '');
        if (s.title) withTitle++;
        if (s.hasMeta) withMeta++;
    }

    const ratio = hist.length;
    return {
        title: Boolean(st.requireTitle) && withTitle / ratio >= 0.5,
        meta: Boolean(st.requireMeta) && withMeta / ratio >= 0.5,
    };
}

function runAnalysis(mesId) {
    const ctx = ctxSafe();
    const msg = (ctx.chat || [])[mesId];
    if (!msg || msg.is_user || msg.is_system) return null;
    const raw = msg.mes || '';
    if (raw.trim().length < 30) return null;

    const st = getSettings();
    const profileId = resolveProfile(st.profile);
    const expect = detectExpectations(mesId);

    const result = analyze(raw, {
        profile: profileId,
        thresholds: st.thresholds,
        requireMeta: expect.meta,
        requireTitle: expect.title,
        whitelist: buildWordWhitelist(),
        shortForm: profileId === 'slg',
    });

    result.mesId = mesId;
    lastResult = result;
    return result;
}

function injectFeedback(result) {
    const st = getSettings();
    if (!st.injectFeedback) {
        lastInjected = '';
        setExtensionPrompt?.(PROMPT_KEY, '', extension_prompt_types.NONE, 0);
        return;
    }
    const text = buildFeedback(result, { maxItems: st.maxItems, budget: st.budget });
    lastInjected = text;
    setExtensionPrompt?.(
        PROMPT_KEY,
        text,
        text ? extension_prompt_types.IN_CHAT : extension_prompt_types.NONE,
        0,
        false,
        extension_prompt_roles.SYSTEM,
    );
}

async function onMessageReceived(mesId) {
    try {
        const st = getSettings();
        if (!st.enabled) return;

        const active = isActive();
        if (!active && !st.reportAll) return;

        const result = runAnalysis(mesId);
        if (!result) return;
        storeReport(mesId, result);

        // 回注只对「识别为写作卡」的聊天生效，避免污染普通角色扮演
        if (active) {
            injectFeedback(result);
        } else if (setExtensionPrompt) {
            setExtensionPrompt(PROMPT_KEY, '', extension_prompt_types.NONE, 0);
        }

        if (st.showReport) {
            setTimeout(() => renderReport(mesId, result), 60);
        }
    } catch (e) {
        console.error('[ForgeGate] onMessageReceived', e);
    }
}

function onCharacterMessageRendered(mesId) {
    try {
        if (!getSettings().showReport) return;
        const rec = reports()[String(mesId)];
        if (!rec) return;
        renderFromStore(mesId);
    } catch (e) {
        console.error('[ForgeGate] render', e);
    }
}

function onGenerationStarted() {
    try {
        const st = getSettings();
        if (!st.enabled || !st.briefEnabled) return;
        if (!isActive()) return;
        const ctx = ctxSafe();
        const chapter = (ctx.chat || []).filter(m => m && !m.is_user).length + 1;
        const text = [
            `[Forge·本章执行卡｜${PROFILES[resolveProfile(st.profile)].label}｜第 ${chapter} 章]`,
            `目标 ${st.briefTarget} 字；开头直接进画面，不写"上一章说到"。`,
            '句子长短拉开：至少一处 10 字内短句、一处 35 字以上长句。',
            '章末用具体画面收，不写总结句。',
        ].join('\n');
        setExtensionPrompt?.(PROMPT_KEY_BRIEF, text, extension_prompt_types.IN_CHAT, 3, false, extension_prompt_roles.SYSTEM);
    } catch (e) {
        console.error('[ForgeGate] generationStarted', e);
    }
}

function onChatChanged() {
    setExtensionPrompt?.(PROMPT_KEY, '', extension_prompt_types.NONE, 0);
    setExtensionPrompt?.(PROMPT_KEY_BRIEF, '', extension_prompt_types.NONE, 0);
    lastResult = null;
    refreshPanel();
}

/* ══ 设置面板 ═════════════════════════════════════════════════════ */

function panelInfo() {
    const s = sniff();
    const st = getSettings();
    const ctx = ctxSafe();
    const allReports = reports();
    const ids = Object.keys(allReports).map(Number).sort((a, b) => a - b);
    const lastId = ids.length ? ids[ids.length - 1] : null;
    return {
        sniff: s,
        hasChar: Boolean(currentChar()),
        force: Boolean(ctx.chatMetadata && ctx.chatMetadata.forgeGateForce),
        injected: lastInjected,
        active: isActive(),
        last: lastId !== null
            ? {
                score: allReports[lastId].score,
                profile: allReports[lastId].profileLabel || allReports[lastId].profile,
                cjk: allReports[lastId].stats.cjk,
                violations: allReports[lastId].violations || [],
            }
            : null,
        _st: st,
    };
}

function mountPanel() {
    const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!host) return;
    const existing = document.getElementById('fg-settings');
    if (existing) existing.remove();

    const info = panelInfo();
    const wrap = document.createElement('div');
    wrap.innerHTML = settingsHtml(getSettings(), info);
    const root = wrap.firstElementChild;
    host.appendChild(root);

    bindSettings(root, {
        get: getSettings,
        save: () => { saveSettings(); refreshPanelSoft(root); },
        onChange: () => refreshPanel(),
        actions: {
            setForce(v) {
                const ctx = ctxSafe();
                if (ctx.chatMetadata) ctx.chatMetadata.forgeGateForce = Boolean(v);
                try { scriptMod.saveMetadata?.(); } catch { /* ignore */ }
            },
            runLast() {
                const ctx = ctxSafe();
                const chat = ctx.chat || [];
                for (let i = chat.length - 1; i >= 0; i--) {
                    if (!chat[i] || chat[i].is_user) continue;
                    const r = runAnalysis(i);
                    if (r) {
                        storeReport(i, r);
                        renderReport(i, r);
                        injectFeedback(r);
                        if (typeof toastr !== 'undefined') {
                            toastr.info(`最近一条：${r.score} 分 · ${r.violations.length} 项违规`);
                        }
                        refreshPanel();
                    }
                    return;
                }
                if (typeof toastr !== 'undefined') toastr.warning('没有可检测的 AI 消息');
            },
            importSettings(parsed) {
                const target = getSettings();
                Object.assign(target, mergeDefaults(parsed || {}, clone(DEFAULTS)));
                saveSettings();
            },
            resetThresholds() {
                const st = getSettings();
                st.thresholds = { ...BASE_THRESHOLDS };
                saveSettings();
            },
        },
    });
}

function refreshPanelSoft(root) {
    // 保存时不清空输入焦点，只更新嗅探提示
    const hint = root.querySelector('.fg-hint');
    if (!hint) return;
    const s = sniff();
    const label = (PROFILES[s.profile] || PROFILES.generic).label;
    hint.innerHTML = `当前嗅探：<b>${label}</b>（置信度 ${s.confidence}，得分 ${s.score}）`;
}

function refreshPanel() {
    if (!document.getElementById('fg-settings')) return;
    mountPanel();
}

/* ══ 初始化 ═══════════════════════════════════════════════════════ */

export async function init() {
    if (initialized) return;
    initialized = true;

    if (!extension_settings || !eventSource || !event_types) {
        console.error('[ForgeGate] SillyTavern API 不可用，扩展未初始化');
        return;
    }
    if (typeof setExtensionPrompt !== 'function') {
        console.warn('[ForgeGate] 未找到 setExtensionPrompt，回注功能关闭（报告卡仍可用）');
    }

    getSettings();
    mountPanel();

    eventSource.on(event_types.MESSAGE_RECEIVED, onMessageReceived);
    eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, onCharacterMessageRendered);
    eventSource.on(event_types.GENERATION_STARTED, onGenerationStarted);
    eventSource.on(event_types.CHAT_CHANGED, onChatChanged);

    // 切换角色卡后重新嗅探，避免面板一直显示「未选中角色」
    if (event_types.CHARACTER_SELECTED) {
        eventSource.on(event_types.CHARACTER_SELECTED, () => {
            setTimeout(refreshPanel, 200);
        });
    }

    console.log('[ForgeGate] 已加载');
}

if (typeof jQuery !== 'undefined') {
    jQuery(() => { init().catch(e => console.error('[ForgeGate] init', e)); });
} else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => init().catch(e => console.error('[ForgeGate] init', e)));
} else {
    init().catch(e => console.error('[ForgeGate] init', e));
}
