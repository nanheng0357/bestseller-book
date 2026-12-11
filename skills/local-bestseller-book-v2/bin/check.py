#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""书稿终稿文本检查:禁用词 / 术语口径 / 章节编号 / 标点 / 待核实残留 / 字数统计 /
人物重名嫌疑 / 英文残留 / AI味表达 / 长句 / 来源登记 / 单章字数区间 / 开篇钩子。

用法:
    python3 bin/check.py --dir drafts/ [--terms terms.txt] [--banned banned.txt]
        [--roster roster.txt] [--aiflavor assets/ai_flavor.txt]
        [--max-sentence 40] [--sources sources.txt]
        [--min-chapter 2000] [--max-chapter 8000] [--no-hook-check]
        [--tone-json tone-before.json]

    v2.0 新增结构级去 AI 味检测（见 references/ai-tone-triage.md）：
    翻案腔 / 结论提示冒号 / 顿号过密 / 前置定语长 / 破折号密度 /
    小标题密度 / 句长变异系数 CV / 衔接连环 / 同义重命名候选。
    其中 CV 与小标题密度只报告实测值、不报 WARNING（lieflat：不为节奏改句长，
    不强迫推到目标值）；其余结构命中报 WARNING，人工逐条处理。

    约定:各词表参数缺省时,自动载入当前目录下的 terms.txt / banned.txt /
    roster.txt / sources.txt / required.txt / ai_flavor.txt / jargon.txt(存在即用)。
    因此项目根目录下通常只需: python3 bin/check.py --dir drafts/

输入约定:
    --dir   每章一个 .txt/.md 文件,文件名排序即章节顺序
    terms.txt  每行 "标准词=别名1,别名2"(无别名可只写标准词,# 开头为注释)
    banned.txt 每行一个禁用词（`re:`开头为正则；# 开头为注释）
    required.txt 必备内容表,每行 `触发 | 必备1,必备2`(触发`re:`开头为正则)
    roster.txt 人物/案例登记表,每行 "名字 | 首次出现章节 | 脱敏状态 | 备注"(# 开头为注释)
    ai_flavor.txt  每行一个AI味表达;`re:`开头为正则(# 开头为注释)
    sources.txt  每行 "S001 | 事实陈述 | 来源 | 已核实/待核实/无法核实"(# 开头为注释)

退出码:有 ERROR 级问题时为 1,否则为 0。
"""

import argparse
import json
import os
import re
import statistics
import sys

CN_DIGITS = {'一': 1, '二': 2, '三': 3, '四': 4, '五': 5,
             '六': 6, '七': 7, '八': 8, '九': 9, '两': 2}


def cn_to_int(s):
    s = s.strip()
    if s.isdigit():
        return int(s)
    if '十' in s:
        left, _, right = s.partition('十')
        if left and left not in CN_DIGITS:
            return None
        if right and right not in CN_DIGITS:
            return None
        tens = CN_DIGITS.get(left, 1) if left else 1
        ones = CN_DIGITS.get(right, 0) if right else 0
        return tens * 10 + ones
    return CN_DIGITS.get(s)


def read_lines(path):
    with open(path, encoding='utf-8') as f:
        return f.read().split('\n')


def _wordlist_lines(path):
    """词表文件行迭代(统一入口):去空行/#注释,识别 `re:` 前缀。
    生成 (kind, text),kind 为 'str'(子串) 或 're'(正则文本,未编译)。"""
    if not path or not os.path.exists(path):
        return
    for line in read_lines(path):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        if line.startswith('re:'):
            yield 're', line[3:]
        else:
            yield 'str', line


def _compile(text):
    try:
        return re.compile(text)
    except re.error:
        return None  # 非法正则直接跳过,不中断检查


def load_terms(path):
    terms = {}
    if not path or not os.path.exists(path):
        return terms
    for line in read_lines(path):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        if '=' in line:
            std, _, aliases = line.partition('=')
            std = std.strip()
            terms[std] = [a.strip() for a in aliases.split(',') if a.strip()]
        else:
            terms[line] = []
    return terms


def load_banned(path):
    """禁用词表:与 ai_flavor.txt 同格式,返回 [(kind, pattern)] 列表,
    kind 为 'str'(子串匹配) 或 're'(正则,`re:`开头)。"""
    return load_aiflavor(path)


def load_aiflavor(path):
    """AI味表达表:返回 [(kind, pattern)] 列表,kind 为 'str' 或 're'。"""
    items = []
    for kind, text in _wordlist_lines(path):
        if kind == 're':
            pat = _compile(text)
            if pat is not None:
                items.append(('re', pat))
        else:
            items.append(('str', text))
    return items


def load_required(path):
    """必备内容检查表:每行 `触发 | 必备1,必备2`。
    触发支持 `re:` 前缀(正则),不加则为子串匹配;多个必备之间是"或"关系。
    返回 [(kind, pattern, [req1, req2])]。"""
    rules = []
    for kind, text in _wordlist_lines(path):
        if '|' not in text:
            continue
        trig, _, reqs = text.partition('|')
        reqs = [r.strip() for r in reqs.split(',') if r.strip()]
        trig = trig.strip()
        if not trig or not reqs:
            continue
        if kind == 're':
            pat = _compile(trig)
            if pat is not None:
                rules.append(('re', pat, reqs))
        else:
            rules.append(('str', trig, reqs))
    return rules


def load_jargon(path):
    """领域黑话表:返回 [(显示名, 编译后正则或None)]。"""
    out = []
    for kind, text in _wordlist_lines(path):
        if kind == 're':
            pat = _compile(text)
            if pat is not None:
                out.append((text, pat))
        else:
            out.append((text, None))
    return out


def norm_source_id(raw):
    """来源编号归一化:'S001'/'s1'/'001' -> 'S001'。"""
    m = re.search(r'(\d+)', raw or '')
    if not m:
        return None
    return 'S%03d' % int(m.group(1))


def load_sources(path):
    """来源登记表:返回 {编号: (事实陈述, 来源, 状态)}。"""
    src = {}
    if not path or not os.path.exists(path):
        return src
    for line in read_lines(path):
        s = line.strip()
        if not s or s.startswith('#'):
            continue
        parts = [p.strip() for p in s.split('|')]
        sid = norm_source_id(parts[0]) if parts else None
        if not sid:
            continue
        fact = parts[1] if len(parts) > 1 else ''
        origin = parts[2] if len(parts) > 2 else ''
        status = parts[3] if len(parts) > 3 else '待核实'
        src[sid] = (fact, origin, status)
    return src


def nat_key(s):
    """自然排序键:'第10章'排在'第2章'之后,避免断号误报。"""
    return [int(t) if t.isdigit() else t for t in re.split(r'(\d+)', s)]


QUOTE_PAIR = re.compile(r'[“"]([^“”"]{1,40})[”"]\s*[“"]([^“”"]{1,40})[”"]')
CHAP_RE = re.compile(r'第([一二三四五六七八九十两\d]+)章')
EN_RE = re.compile(r"[A-Za-z][A-Za-z'’\-]*(?:[ \t]+[A-Za-z][A-Za-z'’\-]*)*")
SRC_CITE_RE = re.compile(r'【S(\d+)】')
SNEW_RE = re.compile(r'【S-new-\d+】')  # 子代理占位符残留必须清零
SENT_SPLIT_RE = re.compile(r'[。！？；\n]+')
# 无编号章节白名单:文件名或文件开头含这些词时,不报"未找到编号" WARNING
NONUM_WHITELIST = ['前言', '引言', '序言', '尾声', '后记', '附录', '结语', '跋']
# 开篇钩子信号(启发式):开篇300字内至少命中一个,否则报 WARNING 请人工确认
HOOK_SIGNALS = ['？', '?', '竟然', '居然', '其实', '真相', '误区', '颠覆',
                '为什么', '如何', '多少']


# ---- v2.0 结构级去 AI 味检测（references/ai-tone-triage.md） ----
# 阈值来源：lieflat 两轮实测（629 篇对照＋270 对配对复测）。
# C 级整篇指标（句长 CV、小标题密度）只报告不报警；X 级特征永不检测。
FANAN_RES = [re.compile(p) for p in (
    r'不是.+而是', r'并非.+而是', r'与其说.+不如说',
    r'看似.+实则', r'你以为.+其实', r'表面.+实际',
    r'这不仅是.+更是')]
CONCL_COLON_RES = [re.compile(p) for p in (
    r'核心是：', r'关键在于：', r'一句话总结：', r'原因如下：',
    r'残酷的现实是：', r'最重要的一点是：')]
LINK_OPEN_RE = re.compile(
    r'^(这也解释了|从这个角度看|换句话说|与此同时|因此|然而|此外|总之|事实上|也就是说)')
SUBHEAD_RE = re.compile(r'^(#{2,4}\s+|\d+[.、]\s*|[一二三四五六七八九十]+[、.]\s*|（[一二三四五六七八九十]+）)')
SYNONYM_SET = ('优化', '提升', '提高', '增强', '改善')


def _sentences(text):
    out = []
    for part in SENT_SPLIT_RE.split(text):
        t = re.sub(r'\s', '', part)
        if t:
            out.append(t)
    return out


def check_tone_structure(fname, lines, text, warnings):
    """结构级检测：返回本文件指标 dict；命中报 WARNING（C 级只报告）。"""
    chars = max(1, len(re.sub(r'\s', '', text)))
    per_k = chars / 1000.0
    m = {'file': fname, 'chars': chars}
    # 1. 翻案腔（第一层最强信号）
    n = sum(len(rx.findall(text)) for rx in FANAN_RES)
    m['fanan'] = n
    if n:
        warnings.append(f'{fname}: 翻案腔"不是A而是B"类共{n}处(最强AI味信号),建议直接正面下判断')
    # 2. 结论提示冒号
    n = sum(len(rx.findall(text)) for rx in CONCL_COLON_RES)
    m['concl_colon'] = n
    if n:
        warnings.append(f'{fname}: 结论提示冒号共{n}处("核心是："类),建议删提示语直接写内容')
    # 3. 顿号过密句（单句顿号>=2，即三项以上并列）
    sents = _sentences(text)
    dense = [x for x in sents if x.count('、') >= 2]
    m['dense_pause_sents'] = len(dense)
    for x in dense[:3]:
        warnings.append(f'{fname}: 顿号过密句(单句{x.count("、")}个顿号): {snippet(x)}')
    # 4. 前置定语长（单句"的" >= 4）
    def _long_attr(x):
        # 单句"的" >= 4，或同一分句内最后一个"的"之前的修饰跨度超过 20 字。
        # 跨度按分句算（按 ，：；、切分）：整句算会把"先说一个数字：……者的1.5倍"
        # 这类正常长句误判为长定语；按"的"之间切分又会把长定语切碎漏检。
        if x.count('的') >= 4:
            return True
        for clause in re.split(r'[，：；、]', x):
            if '的' in clause and clause.rfind('的') > 20:
                return True
        return False
    long_attr = [x for x in sents if _long_attr(x)]
    m['long_attr_sents'] = len(long_attr)
    for x in long_attr[:3]:
        warnings.append(f'{fname}: 前置定语偏长句(单句{x.count("的")}个"的"或修饰段超20字): {snippet(x)}')
    # 5. 破折号密度（F 级指纹；>2/千字优先处理）
    dash = text.count('——') + (text.count('—') - 2 * text.count('——'))
    m['dash_per_k'] = round(dash / per_k, 2)
    if dash / per_k > 2:
        warnings.append(f'{fname}: 破折号密度{m["dash_per_k"]}次/千字(>2优先处理),请逐处检查装饰性停顿')
    # 6. 小标题密度（C 级：只报告）
    subs = sum(1 for ln in lines if SUBHEAD_RE.match(ln.strip()))
    m['subhead_per_k'] = round(subs / per_k, 2)
    m['subheads'] = subs
    # 7. 句长变异系数 CV（C 级：只报告，人类配对复测参考值约 0.54；不追求目标值）
    lens = [len(x) for x in sents]
    if len(lens) >= 5 and statistics.mean(lens) > 0:
        cv = statistics.pstdev(lens) / statistics.mean(lens)
        m['sent_len_cv'] = round(cv, 2)
        m['sent_len_mean'] = round(statistics.mean(lens), 1)
    else:
        m['sent_len_cv'] = None
        m['sent_len_mean'] = None
    # 8. 衔接连环（连续段首衔接词 >= 6）
    paras = [ln.strip() for ln in text.split('\n') if ln.strip()]
    run = best = 0
    for ln in paras:
        if LINK_OPEN_RE.match(ln):
            run += 1
            best = max(best, run)
        else:
            run = 0
    m['max_link_chain'] = best
    if best >= 6:
        warnings.append(f'{fname}: 段间衔接连环达{best}段(>=6),建议选1-2处改成自然跳跃')
    # 9. 同义重命名候选（语义层，脚本只给候选，人工按封闭判据确认）
    cand = 0
    for ln in paras:
        hit = [w for w in SYNONYM_SET if w in ln]
        if len(hit) >= 3:
            cand += 1
    m['synonym_rename_candidates'] = cand
    if cand:
        warnings.append(f'{fname}: 同义重命名候选{cand}段(同段"优化/提升/提高/增强/改善"轮换>=3个),请人工确认是否同一概念换说法')
    return m



def snippet(line, maxlen=60):
    line = line.strip()
    return line if len(line) <= maxlen else line[:maxlen] + '…'


def check_english(fname, lines, vocab, warnings):
    """英文残留检查:正文中的英文词/短语(术语表内词汇除外)报 WARNING。"""
    for i, line in enumerate(lines, 1):
        for m in EN_RE.finditer(line):
            tok = m.group(0).strip()
            if not tok:
                continue
            if len(tok.split()) == 1 and len(tok) < 3:
                continue  # 单个短字母(如"维生素A")跳过,降噪
            if tok.lower() in vocab:
                continue  # 术语表内词汇视为有意保留
            warnings.append(f'{fname}:{i} 疑似未转中文的英文"{tok}": {snippet(line)}')


def check_roster(path, warnings):
    """人物/案例登记表:重名检查 + 脱敏状态检查。
    格式:每行 `名字 | 首次出现章节 | 脱敏状态 | 备注`。
    默认禁止虚拟人物/场景，合法状态取值为 已脱敏/公开案例;为空、"未脱敏"或"虚构/虚拟"均报 WARNING。"""
    names = {}
    for i, line in enumerate(read_lines(path), 1):
        s = line.strip()
        if not s or s.startswith('#'):
            continue
        parts = [c.strip() for c in s.split('|')]
        name = parts[0]
        if not name:
            continue
        names.setdefault(name, []).append(i)
        if len(parts) < 4:
            warnings.append(
                f"roster.txt:{i} '{name}' 请按4列格式补充脱敏状态"
                f"(名字 | 首次出现章节 | 脱敏状态 | 备注)")
        else:
            status = parts[2]
            if not status or status == '未脱敏':
                warnings.append(
                    f"roster.txt:{i} '{name}' 脱敏状态未明确"
                    f"(应为 已脱敏/公开案例),请补充")
            elif status in ('虚构', '虚拟', '虚构案例', '虚拟人物'):
                warnings.append(
                    f"roster.txt:{i} '{name}' 标注为'{status}':"
                    f"默认禁止虚拟人物与虚拟场景,若非用户明确授权请删除或替换为真实/公开案例")
    if not names:
        warnings.append('roster.txt: 登记表为空')
        return
    for name in sorted(n for n, ls in names.items() if len(ls) > 1):
        ls = names[name]
        warnings.append(
            f"roster.txt: 人物/案例名'{name}'登记{len(ls)}次"
            f"(行{','.join(map(str, ls))}),请确认是否为同一人/案例")


def check_aiflavor(fname, lines, patterns, warnings, cap=5):
    """AI味表达检查:命中报 WARNING,每表达每文件最多报 cap 处(其余计数)。"""
    for kind, pat in patterns:
        hits = []
        label = pat if kind == 'str' else 're:' + pat.pattern
        for i, line in enumerate(lines, 1):
            if kind == 'str':
                n = line.count(pat)
                if n:
                    hits.extend([(i, line)] * n)
            else:
                for _m in pat.finditer(line):
                    hits.append((i, line))
        for i, line in hits[:cap]:
            warnings.append(f'{fname}:{i} AI味表达"{label}": {snippet(line)}')
        if len(hits) > cap:
            warnings.append(
                f'{fname}: AI味表达"{label}"另有{len(hits) - cap}处未列出')


def check_long_sentences(fname, lines, max_sentence, warnings):
    """长句检查:单句去空白后超过 max_sentence 字报 WARNING。
    【S001】/【S-new-N】编辑标记不计入字数(交付时会清除)。"""
    for i, line in enumerate(lines, 1):
        for sent in SENT_SPLIT_RE.split(line):
            s = re.sub(r'\s', '', SNEW_RE.sub('', SRC_CITE_RE.sub('', sent)))
            if s and len(s) > max_sentence:
                warnings.append(
                    f'{fname}:{i} 长句{len(s)}字(>{max_sentence}字),建议拆分: '
                    f'{snippet(sent)}')


def check_sources(fname, text, sources, errors, warnings):
    """来源引用检查:引用未登记报 ERROR;待核实/登记未引用报 WARNING。"""
    cited = set()
    for m in SRC_CITE_RE.finditer(text):
        cited.add('S%03d' % int(m.group(1)))
    for sid in sorted(cited - set(sources)):
        errors.append(f'{fname}: 引用编号"【{sid}】"未在 sources.txt 登记')
    for sid in sorted(cited & set(sources)):
        _fact, _origin, status = sources[sid]
        if status in ('待核实', '无法核实'):
            warnings.append(f'{fname}: 引用"【{sid}】"状态为"{status}",请核实')
    return cited


def is_nonum_chapter(fname, lines):
    """是否属于无编号章节(前言/尾声等白名单)。"""
    head = '\n'.join(l for l in lines[:3] if l.strip())
    probe = fname + '\n' + head
    return any(w in probe for w in NONUM_WHITELIST)


def main():
    ap = argparse.ArgumentParser(description='书稿终稿文本检查')
    ap.add_argument('--dir', required=True, help='每章一个 .txt/.md 文件的目录')
    ap.add_argument('--terms', default=None, help='术语口径表 terms.txt')
    ap.add_argument('--banned', default=None, help='禁用词表 banned.txt')
    ap.add_argument('--required', default=None, help='必备内容表 required.txt')
    ap.add_argument('--roster', default=None, help='人物/案例登记表 roster.txt')
    ap.add_argument('--aiflavor', default=None, help='AI味表达表 ai_flavor.txt')
    ap.add_argument('--jargon', default=None, help='领域黑话表 jargon.txt')
    ap.add_argument('--max-sentence', type=int, default=40,
                    help='单句字数上限,超限报 WARNING;0 为关闭(默认 40)')
    ap.add_argument('--sources', default=None, help='来源登记表 sources.txt')
    ap.add_argument('--min-chapter', type=int, default=None,
                    help='单章最少字数,不足报 WARNING')
    ap.add_argument('--max-chapter', type=int, default=None,
                    help='单章最多字数,超限报 WARNING')
    ap.add_argument('--no-hook-check', action='store_true',
                    help='关闭开篇钩子启发式检查')
    ap.add_argument('--tone-json', default=None,
                    help='结构级去 AI 味指标输出 JSON 路径(供 Stage 5 复测对比)')
    args = ap.parse_args()

    # 词表文件本身不参与章节扫描（避免 --dir 与项目根目录相同时自查）
    _SKIP = {'terms.txt', 'banned.txt', 'roster.txt', 'sources.txt',
             'required.txt', 'ai_flavor.txt', 'jargon.txt'}
    files = sorted(
        (f for f in os.listdir(args.dir)
         if f.lower().endswith(('.txt', '.md'))
         and os.path.isfile(os.path.join(args.dir, f))
         and f not in _SKIP),
        key=nat_key)
    if not files:
        print('ERROR: 目录下没有找到 .txt/.md 稿件文件')
        return 1

    # 约定优于配置:未传参数时,自动载入当前目录下的同名标准文件
    for _attr, _fname in (('terms', 'terms.txt'), ('banned', 'banned.txt'),
                          ('roster', 'roster.txt'), ('sources', 'sources.txt'),
                          ('required', 'required.txt'),
                          ('aiflavor', 'ai_flavor.txt'), ('jargon', 'jargon.txt')):
        if getattr(args, _attr) is None and os.path.exists(_fname):
            setattr(args, _attr, _fname)
            print(f'自动载入: {_fname}')

    terms = load_terms(args.terms)
    banned = load_banned(args.banned)
    required = load_required(args.required)
    aiflavor = load_aiflavor(args.aiflavor)
    jargon = load_jargon(args.jargon)
    # 未传 --sources 或文件不存在时不做来源检查,避免无登记表时把正常引用误报为 ERROR
    sources = load_sources(args.sources) \
        if (args.sources and os.path.exists(args.sources)) else None
    # 术语词汇表(小写),英文残留检查时排除有意保留的术语
    vocab = set()
    for std, aliases in terms.items():
        vocab.add(std.lower())
        for a in aliases:
            vocab.add(a.lower())

    errors, warnings = [], []
    if args.aiflavor and not os.path.exists(args.aiflavor):
        warnings.append(f'--aiflavor 指定的文件不存在: {args.aiflavor}')
    if args.sources and not os.path.exists(args.sources):
        warnings.append(f'--sources 指定的文件不存在: {args.sources}')
    stat_lines = []
    total_chars = 0
    chap_nums = []
    all_cited = set()
    aiflavor_hits = 0
    tone_metrics = []

    for f in files:
        path = os.path.join(args.dir, f)
        lines = read_lines(path)
        text = '\n'.join(lines)
        chars = len(re.sub(r'\s', '', text))
        total_chars += chars
        stat_lines.append(f'  {f}: {chars} 字')

        # 无编号章节(前言/尾声等)不参与单章字数区间检查
        if not is_nonum_chapter(f, lines):
            if args.min_chapter is not None and chars < args.min_chapter:
                warnings.append(
                    f'{f}: 本章{chars}字,低于立项区间下限{args.min_chapter}字')
            if args.max_chapter is not None and chars > args.max_chapter:
                warnings.append(
                    f'{f}: 本章{chars}字,超过立项区间上限{args.max_chapter}字')

        m = CHAP_RE.search(text)
        if m:
            n = cn_to_int(m.group(1))
            if n is None:
                warnings.append(f'{f}: 章节编号"第{m.group(1)}章"无法解析')
            else:
                chap_nums.append((f, n, m.group(0)))
        elif not is_nonum_chapter(f, lines):
            warnings.append(f'{f}: 未找到"第X章"编号')

        if not args.no_hook_check:
            head = re.sub(r'\s', '', text)[:300]
            if head and not any(s in head for s in HOOK_SIGNALS):
                warnings.append(f'{f}: 开篇300字内未检测到钩子信号(启发式),请人工确认')

        for i, line in enumerate(lines, 1):
            for kind, b in banned:
                hit = (b and b in line) if kind == 'str' else bool(b.search(line))
                if hit:
                    label = b if kind == 'str' else 're:' + b.pattern
                    errors.append(f'{f}:{i} 禁用词"{label}": {snippet(line)}')
            if '[待核实]' in line:
                errors.append(f'{f}:{i} 残留[待核实]: {snippet(line)}')
            for _sm in SNEW_RE.finditer(line):
                errors.append(f'{f}:{i} 残留【S-new-N】占位符(须替换为正式编号): {snippet(line)}')
            for std, aliases in terms.items():
                for a in aliases:
                    if a and a in line:
                        warnings.append(
                            f'{f}:{i} 术语别名"{a}"建议统一为"{std}": {snippet(line)}')
            for _qm in QUOTE_PAIR.finditer(line):
                warnings.append(f'{f}:{i} 相邻引号段之间建议加顿号: {snippet(line)}')
        # 必备内容检查是整章级(用 text),放在逐行循环之外
        for tkind, tpat, reqs in required:
            trig = (tpat in text) if tkind == 'str' else bool(tpat.search(text))
            if trig and not any(r in text for r in reqs):
                tlabel = tpat if tkind == 'str' else 're:' + tpat.pattern
                errors.append(
                    f'{f}: 缺少必备内容(含"{tlabel}"却未见'
                    f'"{"/".join(reqs)}"中任一项,请补充)')
        check_english(f, lines, vocab, warnings)
        if aiflavor:
            before = len(warnings)
            check_aiflavor(f, lines, aiflavor, warnings)
            aiflavor_hits += len(warnings) - before
        if jargon:
            for disp, pat in jargon:
                hits = [(i, line) for i, line in enumerate(lines, 1)
                        if (pat.search(line) if pat else (disp and disp in line))]
                if hits:
                    i, line = hits[0]
                    extra = f"(共{len(hits)}处)" if len(hits) > 1 else ""
                    warnings.append(f'{f}:{i} 领域黑话"{disp}"{extra}: {snippet(line)}')
        if args.max_sentence and args.max_sentence > 0:
            check_long_sentences(f, lines, args.max_sentence, warnings)
        tone_metrics.append(check_tone_structure(f, lines, text, warnings))
        if sources is not None:
            all_cited |= check_sources(f, text, sources, errors, warnings)

    for idx, (f, n, raw) in enumerate(chap_nums, 1):
        if n != idx:
            errors.append(f'{f}: 编号为"{raw}",按文件顺序应为第{idx}章(断号或重号)')

    if args.roster:
        if os.path.exists(args.roster):
            check_roster(args.roster, warnings)
        else:
            warnings.append(f'--roster 指定的文件不存在: {args.roster}')

    if sources is not None:
        for sid in sorted(set(sources) - all_cited):
            warnings.append(f'sources.txt: "【{sid}】"已登记但正文未引用(可删除)')

    print('== 书稿检查报告 ==')
    print(f'稿件: {len(files)} 个文件, 共 {total_chars} 字')
    if tone_metrics:
        tot_fanan = sum(m['fanan'] for m in tone_metrics)
        tot_colon = sum(m['concl_colon'] for m in tone_metrics)
        tot_dense = sum(m['dense_pause_sents'] for m in tone_metrics)
        tot_attr = sum(m['long_attr_sents'] for m in tone_metrics)
        tot_chain = max((m['max_link_chain'] for m in tone_metrics), default=0)
        tot_syn = sum(m['synonym_rename_candidates'] for m in tone_metrics)
        cvs = [m['sent_len_cv'] for m in tone_metrics if m['sent_len_cv'] is not None]
        subs = [m['subhead_per_k'] for m in tone_metrics]
        print('== 结构级去 AI 味指标（C 级只报告，不报警） ==')
        print(f'翻案腔: {tot_fanan} 处 | 结论提示冒号: {tot_colon} 处 | '
              f'顿号过密句: {tot_dense} 句 | 前置定语长句: {tot_attr} 句')
        print(f'最长衔接连环: {tot_chain} 段(>=6 需处理) | '
              f'同义重命名候选: {tot_syn} 段(人工确认)')
        if cvs:
            print(f'句长变异系数 CV: 各章 {", ".join(str(c) for c in cvs)}'
                  f'(人类配对复测参考约 0.54；只报告，不追求目标值)')
        if subs:
            print(f'小标题密度: 各章 {", ".join(str(x) for x in subs)} 个/千字'
                  f'(AI 文约 1.3-1.7 个/千字；只报告)')
        if args.tone_json:
            with open(args.tone_json, 'w', encoding='utf-8') as jf:
                json.dump({'files': tone_metrics,
                           'totals': {'fanan': tot_fanan, 'concl_colon': tot_colon,
                                      'dense_pause_sents': tot_dense,
                                      'long_attr_sents': tot_attr,
                                      'max_link_chain': tot_chain,
                                      'synonym_rename_candidates': tot_syn}},
                          jf, ensure_ascii=False, indent=2)
            print(f'结构指标已写入: {args.tone_json}')
    for s in stat_lines:
        print(s)
    if aiflavor:
        print(f'AI味表达命中: {aiflavor_hits} 处(WARNING)')
    print(f'[ERROR] {len(errors)} 处:')
    for e in errors:
        print('  ' + e)
    print(f'[WARNING] {len(warnings)} 处:')
    for w in warnings:
        print('  ' + w)
    if errors:
        print(f'检查结果: 不通过 (ERROR {len(errors)}, WARNING {len(warnings)})')
        return 1
    print(f'检查结果: 通过 (WARNING {len(warnings)})')
    return 0


if __name__ == '__main__':
    sys.exit(main())
