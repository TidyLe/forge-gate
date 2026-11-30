/**
 * Forge Gate · 自测
 * 运行：node tests/run.mjs
 */

import { splitMessage } from '../core/split.js';
import { analyze } from '../core/analyze.js';
import { sniffProfile } from '../core/profiles.js';
import { buildFeedback } from '../core/inject.js';
import { countCJK } from '../core/metrics.js';
import { FIXTURES } from './fixtures.js';

let pass = 0;
let fail = 0;

function ok(name, cond, extra = '') {
    if (cond) { pass++; console.log(`  ✓ ${name}`); }
    else { fail++; console.log(`  ✗ ${name} ${extra}`); }
}

function section(t) { console.log(`\n── ${t} ──`); }

/* ── 1. 分区器 ─────────────────────────────────────────────────── */
section('分区器');
{
    const s = splitMessage(FIXTURES.RP_SAMPLE);
    ok('RP：正文不含统计块', !s.body.includes('📊') && !s.body.includes('数据统计'));
    ok('RP：正文不含 setvar 注释', !s.body.includes('setvar'));
    ok('RP：正文保留了雨夜正文', s.body.includes('雨还没停'));
    ok('RP：识别出元数据', s.hasMeta === true);
    ok('RP：识别出章节标题', s.title.length > 0, `title="${s.title}"`);
    console.log(`     正文 ${countCJK(s.body)} 字 / 元数据 ${countCJK(s.metaText)} 字`);

    const s2 = splitMessage(FIXTURES.SLG_SAMPLE);
    ok('SLG：正文不含状态栏', !s2.body.includes('【状态栏】'));
    ok('SLG：正文不含行动力结算行', !s2.body.includes('行动力-10'));
    ok('SLG：保留了场景正文', s2.body.includes('便利店'));
    ok('SLG：识别出元数据', s2.hasMeta === true);
    console.log(`     正文 ${countCJK(s2.body)} 字 / 元数据 ${countCJK(s2.metaText)} 字`);

    const s3 = splitMessage(FIXTURES.NOVEL_SAMPLE);
    ok('NOVEL：标题被剥离', s3.title.includes('第7章'));
    ok('NOVEL：正文不含标题行', !s3.body.startsWith('第7章'));
    ok('NOVEL：正文完整', s3.body.includes('三十里外'));

    // 自定义标签的状态面板
    const s4 = splitMessage(FIXTURES.STATE_PANEL_SAMPLE);
    ok('状态面板：正文不含【阶段】', !s4.body.includes('【阶段】'));
    ok('状态面板：正文不含【堕落值】', !s4.body.includes('【堕落值】'));
    ok('状态面板：正文不含【在场】', !s4.body.includes('【在场】'));
    ok('状态面板：正文保留对白', s4.body.includes('那就演'));
    ok('状态面板：识别为元数据', s4.hasMeta === true);
    console.log(`     正文 ${countCJK(s4.body)} 字 / 元数据 ${countCJK(s4.metaText)} 字`);

    // 代码块包住的状态块
    const s5 = splitMessage(FIXTURES.FENCED_STATE_SAMPLE);
    ok('代码块状态：正文不含【姓名】', !s5.body.includes('【姓名】'));
    ok('代码块状态：正文保留叙述', s5.body.includes('灯还烤着'));
    ok('代码块状态：识别为元数据', s5.hasMeta === true);
}

/* ── 2. 自适应嗅探 ─────────────────────────────────────────────── */
section('自适应嗅探');
{
    const rp = sniffProfile({ recentText: FIXTURES.RP_SAMPLE });
    ok('RP 样本 → rp 档', rp.profile === 'rp', `得到 ${rp.profile} (${rp.score})`);

    const slg = sniffProfile({ recentText: FIXTURES.SLG_SAMPLE });
    ok('SLG 样本 → slg 档', slg.profile === 'slg', `得到 ${slg.profile} (${slg.score})`);

    const novel = sniffProfile({ charText: '你是一位修仙小说的说书人，每次输出一章，每章不少于 2000 字。世界观：境界、灵根。伏笔。' });
    ok('小说卡文本 → novel 档', novel.profile === 'novel', `得到 ${novel.profile} (${novel.score})`);

    const panel = sniffProfile({ recentText: FIXTURES.STATE_PANEL_SAMPLE });
    ok('自定义状态面板 → rp 档', panel.profile === 'rp', `得到 ${panel.profile} (${panel.score})`);
}

/* ── 3. 检测器 ─────────────────────────────────────────────────── */
section('检测器 · RP 样本');
{
    const r = analyze(FIXTURES.RP_SAMPLE, { profile: 'rp', requireMeta: true, requireTitle: true });
    console.log(`     分数 ${r.score}，违规 ${r.violations.length} 项`);
    const ids = r.violations.map(v => v.id);
    console.log(`     命中：${ids.join(', ')}`);
    ok('未把统计块算进字数', r.stats.cjk < countCJK(FIXTURES.RP_SAMPLE));
    ok('识别出收束腔（空气安静下来）', ids.includes('C3'), ids.join(','));
    ok('识别出情绪直说（感到一阵心虚）', ids.includes('C5'), ids.join(','));
    ok('识别出心理套话（下意识）', ids.includes('C2'), ids.join(','));
    ok('统计块存在 → 不报 D2', !ids.includes('D2'));
    ok('标题存在 → 不报 D3', !ids.includes('D3'));
}

section('检测器 · AI 味样本');
{
    const r = analyze(FIXTURES.AI_FLAVOR_SAMPLE, { profile: 'novel', requireTitle: true });
    console.log(`     分数 ${r.score}，违规 ${r.violations.length} 项`);
    const ids = r.violations.map(v => v.id);
    console.log(`     命中：${ids.join(', ')}`);
    ok('抓出动作套话 C1', ids.includes('C1'));
    ok('抓出收束腔 C3', ids.includes('C3'));
    ok('抓出议论腔 C4（不是…而是）', ids.includes('C4'));
    ok('抓出情绪直说 C5', ids.includes('C5'));
    ok('抓出抽象气氛 C8', ids.includes('C8'));
    ok('抓出弱化副词 A8', ids.includes('A8'));
    ok('分数明显偏低', r.score < 60, `score=${r.score}`);
}

section('检测器 · 长文样本');
{
    const r = analyze(FIXTURES.NOVEL_SAMPLE, { profile: 'novel', requireTitle: true });
    console.log(`     分数 ${r.score}，违规 ${r.violations.length} 项：${r.violations.map(v => v.id).join(', ')}`);
    ok('长文样本分数高于 AI 味样本', r.score > 30, `score=${r.score}`);
}

/* ── 4. 注入文本 ───────────────────────────────────────────────── */
section('注入文本');
{
    const r = analyze(FIXTURES.AI_FLAVOR_SAMPLE, { profile: 'novel' });
    const text = buildFeedback(r, { maxItems: 3, budget: 320 });
    ok('生成了回注文本', text.length > 0);
    ok('不超过预算', text.length <= 360, `${text.length} 字`);
    ok('最多 3 条', (text.match(/[①②③④⑤]/g) || []).length <= 3);
    ok('包含「只改以上几项」收尾', text.includes('只改以上几项'));
    ok('用正向句式（含 →）', text.includes('→'));
    console.log('\n' + text.split('\n').map(l => '     ' + l).join('\n'));
}

/* ── 5. 空输入健壮性 ───────────────────────────────────────────── */
section('健壮性');
{
    ok('空串不崩', (() => { try { analyze('', {}); return true; } catch { return false; } })());
    ok('纯 HTML 不崩', (() => { try { analyze('<div>abc</div>', {}); return true; } catch { return false; } })());
    ok('超长文本不崩', (() => {
        try { analyze('他走了。'.repeat(2000), { profile: 'novel' }); return true; } catch { return false; }
    })());
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
