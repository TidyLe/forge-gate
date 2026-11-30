/**
 * Forge Gate · 设置面板
 */

import { PROFILES } from '../core/profiles.js';

const THRESHOLD_FIELDS = [
    { key: 'minWords', label: '正文最少字数', min: 0, max: 6000, step: 100 },
    { key: 'cvMin', label: '句长 CV 下限', min: 0.2, max: 0.8, step: 0.01 },
    { key: 'adverbPerK', label: '弱化副词/千字上限', min: 0, max: 20, step: 1 },
    { key: 'commaWarn', label: '逗号占比 warn %', min: 6, max: 30, step: 1 },
    { key: 'dialogueMin', label: '对白占比下限 %', min: 0, max: 60, step: 1 },
    { key: 'windowSize', label: '重复词窗口（字）', min: 200, max: 1500, step: 50 },
    { key: 'windowMinCount', label: '窗口内重复次数', min: 2, max: 8, step: 1 },
    { key: 'clicheMax', label: '单条套话容忍次数', min: 1, max: 10, step: 1 },
];

function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
}

export function settingsHtml(st, info = {}) {
    const profileOptions = [
        '<option value="auto">自动嗅探（推荐）</option>',
        ...Object.values(PROFILES).map(p =>
            `<option value="${p.id}"${st.profile === p.id ? ' selected' : ''}>${p.label}</option>`),
    ].join('');

    const modeOptions = [
        ['auto', '自动（名单 + 内容嗅探）'],
        ['all', '所有角色都启用'],
        ['whitelist', '仅名单内角色'],
    ].map(([v, l]) => `<option value="${v}"${st.mode === v ? ' selected' : ''}>${l}</option>`).join('');

    const ths = THRESHOLD_FIELDS.map(f => `
        <label class="fg-th">
            <span>${f.label}</span>
            <input type="range" data-th="${f.key}" min="${f.min}" max="${f.max}" step="${f.step}"
                   value="${st.thresholds[f.key] ?? f.min}">
            <input type="number" data-thn="${f.key}" min="${f.min}" max="${f.max}" step="${f.step}"
                   value="${st.thresholds[f.key] ?? f.min}">
        </label>`).join('');

    const sniff = info.sniff || { profile: 'generic', confidence: 'none', reasons: [] };
    const warn = !info.hasChar
        ? '当前没有选中角色卡，嗅探拿不到文本。先在左侧打开一张卡，再回来这里。'
        : (sniff.confidence === 'none'
            ? '没识别出这张卡的形态，可在上面「体裁档位」里手动指定。'
            : '');

    return `
    <div class="forge-gate-settings" id="fg-settings">
        <div class="fg-title">Forge Gate · 反AI味门禁 <span class="fg-ver">v1.0</span></div>
        <div class="fg-sub">检测 AI 味并回注修订建议。不改写正文、不动世界书。</div>

        <div class="fg-row">
            <label class="fg-check"><input type="checkbox" id="fg-enabled" ${st.enabled ? 'checked' : ''}> 启用插件</label>
            <label class="fg-check"><input type="checkbox" id="fg-force" ${info.force ? 'checked' : ''}> 本聊天强制启用</label>
        </div>

        <div class="fg-row">
            <label class="fg-field">激活方式
                <select id="fg-mode">${modeOptions}</select>
            </label>
            <label class="fg-field">体裁档位
                <select id="fg-profile">${profileOptions}</select>
            </label>
        </div>

        <div class="fg-hint">
            当前嗅探：<b>${esc((PROFILES[sniff.profile] || PROFILES.generic).label)}</b>
            （置信度 ${esc(sniff.confidence)}，得分 ${sniff.score ?? 0}）${info.hasChar ? '' : ' · 未选中角色'}
            <br>回注状态：${info.active ? '<b class="fg-ok-text">已激活</b>（检测 + 回注都会跑）' : '<b class="fg-warn">未激活</b>（只出报告卡，不回注）'}
            ${sniff.reasons && sniff.reasons.length ? `<br><span class="fg-dim">依据：${esc(sniff.reasons.join('；'))}</span>` : ''}
            ${warn ? `<br><span class="fg-warn">${esc(warn)}</span>` : ''}
        </div>

        <details class="fg-details">
            <summary>上次回注给模型的内容（${info.injected ? `${info.injected.length} 字` : '空'}）</summary>
            <pre class="fg-preview">${info.injected ? esc(info.injected) : '（还没有回注过。生成一条 AI 回复后这里会有内容。）'}</pre>
        </details>

        <div class="fg-row">
            <label class="fg-field fg-grow">角色名单（一行一个，按角色名包含匹配）
                <textarea id="fg-whitelist" rows="3" placeholder="修仙说书人&#10;白鹭学园">${esc((st.whitelist || []).join('\n'))}</textarea>
            </label>
        </div>

        <div class="fg-row">
            <label class="fg-field fg-grow">重复词白名单（人名 / 专名，一行一个，不计入重复告警）
                <textarea id="fg-wordlist" rows="3" placeholder="千夏&#10;东一&#10;青云宗">${esc((st.wordWhitelist || []).join('\n'))}</textarea>
            </label>
        </div>

        <div class="fg-row">
            <label class="fg-check"><input type="checkbox" id="fg-inject" ${st.injectFeedback ? 'checked' : ''}> 把修订建议回注给模型</label>
            <label class="fg-check"><input type="checkbox" id="fg-report" ${st.showReport ? 'checked' : ''}> 在消息下显示报告卡</label>
        </div>
        <div class="fg-row">
            <label class="fg-check"><input type="checkbox" id="fg-reportall" ${st.reportAll ? 'checked' : ''}> 未识别的卡也显示报告卡（回注仍然只给写作卡）</label>
        </div>
        <div class="fg-row">
            <label class="fg-check"><input type="checkbox" id="fg-meta" ${st.requireMeta ? 'checked' : ''}> 要求元数据块（统计卡/状态栏）</label>
            <label class="fg-check"><input type="checkbox" id="fg-title" ${st.requireTitle ? 'checked' : ''}> 要求章节标题</label>
        </div>

        <div class="fg-row">
            <label class="fg-field">回注条数
                <input type="number" id="fg-maxitems" min="1" max="6" value="${st.maxItems}">
            </label>
            <label class="fg-field">回注字数预算
                <input type="number" id="fg-budget" min="120" max="900" step="20" value="${st.budget}">
            </label>
        </div>

        <details class="fg-details">
            <summary>阈值微调</summary>
            <div class="fg-ths">${ths}</div>
        </details>

        <div class="fg-row fg-actions">
            <button id="fg-run" class="menu_button">检测最近一条</button>
            <button id="fg-export" class="menu_button">导出配置</button>
            <button id="fg-import" class="menu_button">导入配置</button>
            <button id="fg-reset" class="menu_button">复位阈值</button>
        </div>

        ${info.last ? `
        <details class="fg-details fg-last">
            <summary>最近一次：<b>${info.last.score}</b> 分（${esc(info.last.profile)}）· ${info.last.cjk} 字 · ${info.last.violations.length} 项违规 —— 点开看明细</summary>
            <ul class="fg-list">
                ${info.last.violations.length
                    ? info.last.violations.map(v => `
                        <li class="fg-v fg-${String(v.level).toLowerCase()}">
                            <span class="fg-badge">${esc(v.level)}</span>
                            <span class="fg-v-title">${esc(v.title)}</span>
                            <span class="fg-v-msg">${esc(v.msg)}</span>
                            <span class="fg-v-advice">→ ${esc(v.advice)}</span>
                        </li>`).join('')
                    : '<li class="fg-v fg-ok"><span class="fg-badge">✓</span><span class="fg-v-title">没有命中任何检测项</span></li>'}
            </ul>
        </details>` : ''}
    </div>`;
}

/**
 * 绑定设置面板事件
 * @param {HTMLElement} root
 * @param {{get:Function, save:Function, onChange:Function, actions:object}} api
 */
export function bindSettings(root, api) {
    const $ = sel => root.querySelector(sel);

    const commit = () => {
        const st = api.get();
        st.enabled = $('#fg-enabled').checked;
        st.mode = $('#fg-mode').value;
        st.profile = $('#fg-profile').value;
        st.injectFeedback = $('#fg-inject').checked;
        st.showReport = $('#fg-report').checked;
        st.reportAll = $('#fg-reportall').checked;
        st.requireMeta = $('#fg-meta').checked;
        st.requireTitle = $('#fg-title').checked;
        st.maxItems = Number($('#fg-maxitems').value) || 3;
        st.budget = Number($('#fg-budget').value) || 320;
        st.whitelist = $('#fg-whitelist').value.split('\n').map(s => s.trim()).filter(Boolean);
        st.wordWhitelist = $('#fg-wordlist').value.split('\n').map(s => s.trim()).filter(Boolean);
        api.save();
    };

    ['#fg-enabled', '#fg-mode', '#fg-profile', '#fg-inject', '#fg-report', '#fg-reportall',
        '#fg-meta', '#fg-title', '#fg-maxitems', '#fg-budget'].forEach(sel => {
        const el = $(sel);
        if (el) el.addEventListener('change', commit);
    });

    ['#fg-whitelist', '#fg-wordlist'].forEach(sel => {
        const el = $(sel);
        if (el) el.addEventListener('blur', commit);
    });

    const forceEl = $('#fg-force');
    if (forceEl) {
        forceEl.addEventListener('change', () => {
            api.actions.setForce(forceEl.checked);
            api.onChange();
        });
    }

    root.querySelectorAll('input[type="range"][data-th]').forEach(r => {
        r.addEventListener('input', () => {
            const key = r.dataset.th;
            const num = root.querySelector(`input[data-thn="${key}"]`);
            if (num) num.value = r.value;
        });
        r.addEventListener('change', () => {
            const st = api.get();
            st.thresholds[r.dataset.th] = Number(r.value);
            api.save();
        });
    });

    root.querySelectorAll('input[data-thn]').forEach(n => {
        n.addEventListener('change', () => {
            const st = api.get();
            const key = n.dataset.thn;
            st.thresholds[key] = Number(n.value);
            const rng = root.querySelector(`input[data-th="${key}"]`);
            if (rng) rng.value = n.value;
            api.save();
        });
    });

    const runBtn = $('#fg-run');
    if (runBtn) runBtn.addEventListener('click', () => api.actions.runLast());

    const exportBtn = $('#fg-export');
    if (exportBtn) {
        exportBtn.addEventListener('click', () => {
            const data = JSON.stringify(api.get(), null, 2);
            const blob = new Blob([data], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'forge-gate-settings.json';
            a.click();
            URL.revokeObjectURL(a.href);
        });
    }

    const importBtn = $('#fg-import');
    if (importBtn) {
        importBtn.addEventListener('click', () => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = '.json';
            input.addEventListener('change', async () => {
                const file = input.files && input.files[0];
                if (!file) return;
                try {
                    const parsed = JSON.parse(await file.text());
                    api.actions.importSettings(parsed);
                    api.onChange();
                } catch (e) {
                    console.error('[ForgeGate] 导入失败', e);
                }
            });
            input.click();
        });
    }

    const resetBtn = $('#fg-reset');
    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            api.actions.resetThresholds();
            api.onChange();
        });
    }
}
