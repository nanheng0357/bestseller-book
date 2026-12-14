"""bestseller-book 共享构建核心与 V1/V2 薄包装入口回归测试。"""
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image

PLUGIN_ROOT = Path(__file__).resolve().parents[1]
SHARED_BIN = PLUGIN_ROOT / 'shared' / 'bin'
V1_BIN = PLUGIN_ROOT / 'skills' / 'local-bestseller-book' / 'bin'
V2_BIN = PLUGIN_ROOT / 'skills' / 'local-bestseller-book-v2' / 'bin'


def load_module_from(path: Path, name: str):
    spec = importlib.util.spec_from_file_location(name, str(path))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class SharedBinTests(unittest.TestCase):
    def test_v1_v2_blocks_wrappers_reexport_symbols(self):
        b_shared = load_module_from(SHARED_BIN / 'blocks.py', 'shared_blocks')
        b_v1 = load_module_from(V1_BIN / 'blocks.py', 'v1_blocks')
        b_v2 = load_module_from(V2_BIN / 'blocks.py', 'v2_blocks')
        for mod in (b_shared, b_v1, b_v2):
            for sym in ('parse_blocks', 'split_title_body', 'chapter_sort_key', 'strip_cites', 'PART_NUM_RE'):
                self.assertTrue(hasattr(mod, sym), f'{mod} missing {sym}')
        ordered = sorted(['02-第10章.md', '00-前言.md', '01-第2章.md', '99-后记.md'], key=b_v2.chapter_sort_key)
        self.assertEqual(ordered, ['00-前言.md', '01-第2章.md', '02-第10章.md', '99-后记.md'])

    def test_v1_v2_check_wrappers_and_common(self):
        c_shared = load_module_from(SHARED_BIN / 'check_common.py', 'check_common')
        c_v1 = load_module_from(V1_BIN / 'check.py', 'v1_check')
        c_v2 = load_module_from(V2_BIN / 'check.py', 'v2_check')
        for mod in (c_shared, c_v1, c_v2):
            for sym in ('load_terms', 'load_banned', 'load_sources', 'check_sources', 'run_check_cli'):
                self.assertTrue(hasattr(mod, sym), f'{mod} missing {sym}')
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            drafts = root / 'drafts'
            drafts.mkdir()
            (drafts / '01-第一章.md').write_text('# 第一章 测试\n\n为什么说这不是运气而是方法？【S001】\n', encoding='utf-8')
            (root / 'sources.txt').write_text('S001 | 测试事实 | 文献A | 已核实\n', encoding='utf-8')
            tone_json = root / 'tone.json'
            r1 = subprocess.run([sys.executable, str(V1_BIN / 'check.py'), '--dir', str(drafts)], cwd=root, capture_output=True, text=True, encoding='utf-8')
            self.assertEqual(r1.returncode, 0, r1.stdout + r1.stderr)
            self.assertNotIn('结构级去 AI 味指标', r1.stdout)
            r2 = subprocess.run([sys.executable, str(V2_BIN / 'check.py'), '--dir', str(drafts), '--tone-json', str(tone_json)], cwd=root, capture_output=True, text=True, encoding='utf-8')
            self.assertEqual(r2.returncode, 0, r2.stdout + r2.stderr)
            self.assertIn('结构级去 AI 味指标', r2.stdout)
            self.assertTrue(tone_json.exists())
            parsed = json.loads(tone_json.read_text(encoding='utf-8'))
            self.assertEqual(parsed['totals']['fanan'], 1)

    def test_v1_and_v2_cli_wrappers_all_formats(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            drafts = root / 'drafts'
            figs = drafts / 'figs'
            figs.mkdir(parents=True)
            (drafts / '00-前言.md').write_text('# 前言\n\n导语内容。\n', encoding='utf-8')
            (drafts / '01-第一章.md').write_text('# 第一章 起步\n\n正文内容【S001】。\n', encoding='utf-8')
            (drafts / '02-第二章.md').write_text('# 第二章 进阶\n\n进阶方法内容。\n', encoding='utf-8')
            qr = figs / 'qr.png'
            Image.new('RGB', (160, 160), (20, 20, 20)).save(qr)
            (root / 'book-meta.json').write_text(
                json.dumps({'parts': [{'title': '第一编 基础', 'chapters': ['01-第一章.md'], 'lead': ['这是第一编导语第一段【S002】。', '这是第二段导语。']}]}),
                encoding='utf-8',
            )

            for label, bin_dir in (('v1', V1_BIN), ('v2', V2_BIN)):
                out_dir = root / label
                out_dir.mkdir()
                cmds = [
                    [sys.executable, str(bin_dir / 'make_docx.py'), '--dir', str(drafts), '--title', '测试书', '--author', '测试作者', '--theme', 'business', '--flyleaf-image', str(qr), '--flyleaf-caption', '扫码关注', '--strip-cites', '--output', str(out_dir / 'book.docx')],
                    [sys.executable, str(bin_dir / 'make_epub.py'), '--dir', str(drafts), '--title', '测试书', '--subtitle', '副标题测试', '--author', '测试作者', '--theme', 'business', '--flyleaf-image', str(qr), '--flyleaf-caption', '扫码关注', '--strip-cites', '--output', str(out_dir / 'book.epub')],
                    [sys.executable, str(bin_dir / 'make_epub.py'), '--dir', str(drafts), '--title', '测试书', '--author', '测试作者', '--sample-chapters', '2', '--strip-cites', '--output', str(out_dir / 'sample.epub')],
                    [sys.executable, str(bin_dir / 'make_html.py'), '--dir', str(drafts), '--title', '测试书', '--author', '测试作者', '--preset', 'business', '--brand-image', str(qr), '--brand-guide', '自定义引导|换行文案', '--strip-cites', '--output', str(out_dir / 'book.html')],
                    [sys.executable, str(bin_dir / 'make_html.py'), '--dir', str(drafts), '--title', '测试书', '--author', '测试作者', '--sample-chapters', '2', '--strip-cites', '--output', str(out_dir / 'sample.html')],
                    [sys.executable, str(bin_dir / 'make_pdf_md.py'), '--dir', str(drafts), '--title', '测试书', '--author', '测试作者', '--theme', 'business', '--flyleaf-image', str(qr), '--flyleaf-caption', '扫码关注', '--strip-cites', '--output', str(out_dir / 'book.md')],
                ]
                for cmd in cmds:
                    res = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8')
                    self.assertEqual(res.returncode, 0, f'{label} failed {cmd[1]}:\n{res.stdout}\n{res.stderr}')

                import zipfile
                with zipfile.ZipFile(out_dir / 'book.epub', 'r') as zf:
                    css_txt = zf.read('EPUB/style.css').decode('utf-8')
                    title_xhtml = zf.read('EPUB/title.xhtml').decode('utf-8')
                    self.assertIn('#2F5D8A', css_txt)
                    self.assertIn('副标题测试', title_xhtml)
                    self.assertIn('EPUB/part001.xhtml', zf.namelist())
                    part_xhtml = zf.read('EPUB/part001.xhtml').decode('utf-8')
                    self.assertIn('这是第一编导语第一段', part_xhtml)
                    self.assertNotIn('【S002】', part_xhtml)
                with zipfile.ZipFile(out_dir / 'sample.epub', 'r') as szf:
                    ch_files = [n for n in szf.namelist() if n.startswith('EPUB/ch') and n.endswith('.xhtml')]
                    self.assertEqual(len(ch_files), 2)

                html_txt = (out_dir / 'book.html').read_text(encoding='utf-8')
                self.assertIn('自定义引导<br>换行文案', html_txt)
                self.assertIn('data-preset="business"', html_txt)
                self.assertNotIn('初壹书房', html_txt)
                self.assertIn('part-lead-card', html_txt)
                self.assertIn('这是第一编导语第一段', html_txt)
                self.assertNotIn('【S002】', html_txt)
                md_txt = (out_dir / 'book.md').read_text(encoding='utf-8')
                self.assertIn('theme: business', md_txt)
                self.assertIn('@part 第一编 基础', md_txt)
                self.assertIn('这是第一编导语第一段。', md_txt)
                self.assertNotIn('【S001】', md_txt)
                self.assertNotIn('【S002】', md_txt)

                from docx import Document
                docx_text = '\n'.join(p.text for p in Document(out_dir / 'book.docx').paragraphs)
                self.assertIn('这是第一编导语第一段。', docx_text)
                self.assertNotIn('【S002】', docx_text)

                # Verify DOCX structure & zero cite leaks
                v_res = subprocess.run(
                    [sys.executable, str(SHARED_BIN / 'verify_docx.py'), str(out_dir / 'book.docx'), '--drafts', str(drafts), '--expect-stripped', '--json'],
                    capture_output=True, text=True, encoding='utf-8',
                )
                self.assertEqual(v_res.returncode, 0, f'{label} verify_docx failed:\n{v_res.stdout}\n{v_res.stderr}')
                v_data = json.loads(v_res.stdout)
                self.assertTrue(v_data['ok'])
                self.assertEqual(v_data['citeLeaks'], [])
                self.assertEqual(v_data['heading1Count'], 3)

                # Verify EPUB3 & HTML deliverables via verify_ebooks.py
                for eb_name in ('book.epub', 'book.html'):
                    eb_res = subprocess.run(
                        [sys.executable, str(bin_dir / 'verify_ebooks.py'), str(out_dir / eb_name), '--drafts', str(drafts), '--expect-stripped', '--json'],
                        capture_output=True, text=True, encoding='utf-8',
                    )
                    self.assertEqual(eb_res.returncode, 0, f'{label} verify_ebooks failed ({eb_name}):\n{eb_res.stdout}\n{eb_res.stderr}')
                    eb_data = json.loads(eb_res.stdout)
                    self.assertTrue(eb_data['ok'])
                    self.assertEqual(eb_data['citeLeaks'], [])
                    self.assertEqual(eb_data['chapterCount'], 3)

            # Verify verify_docx and verify_ebooks detect leaked citations when built without --strip-cites
            raw_docx = root / 'unstripped.docx'
            subprocess.run(
                [sys.executable, str(V2_BIN / 'make_docx.py'), '--dir', str(drafts), '--title', '未清引用', '--author', '测试', '--output', str(raw_docx)],
                check=True, capture_output=True, text=True, encoding='utf-8',
            )
            leak_res = subprocess.run(
                [sys.executable, str(SHARED_BIN / 'verify_docx.py'), str(raw_docx), '--expect-stripped', '--json'],
                capture_output=True, text=True, encoding='utf-8',
            )
            self.assertNotEqual(leak_res.returncode, 0)
            self.assertGreater(len(json.loads(leak_res.stdout)['citeLeaks']), 0)

            raw_html = root / 'unstripped.html'
            subprocess.run(
                [sys.executable, str(V2_BIN / 'make_html.py'), '--dir', str(drafts), '--title', '未清HTML', '--author', '测试', '--output', str(raw_html)],
                check=True, capture_output=True, text=True, encoding='utf-8',
            )
            html_leak = subprocess.run(
                [sys.executable, str(SHARED_BIN / 'verify_ebooks.py'), str(raw_html), '--expect-stripped', '--json'],
                capture_output=True, text=True, encoding='utf-8',
            )
            self.assertNotEqual(html_leak.returncode, 0)
            self.assertGreater(len(json.loads(html_leak.stdout)['citeLeaks']), 0)

    def test_cross_plugin_pdf_build_and_check(self):
        pdf_plugin_dir = PLUGIN_ROOT.parent / 'book-pdf-style' / 'skills' / 'local-book-pdf-style'
        build_py = pdf_plugin_dir / 'build.py'
        check_py = pdf_plugin_dir / 'bin' / 'check.py'
        if not build_py.exists() or not check_py.exists():
            self.skipTest('Sibling book-pdf-style plugin not present')

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            drafts = root / 'drafts'
            drafts.mkdir()
            (drafts / '01-第一章-方法论.md').write_text(
                '# 第一章 方法论\n\n这是经过验证的正文内容，包含一条引用标签【S001】。\n\n## 第一节 核心思路\n\n继续展开第二段正文。\n',
                encoding='utf-8',
            )
            (drafts / '02-第二章-实战推进.md').write_text(
                '# 第二章 实战推进\n\n本章承接上一章形成实战闭环。\n',
                encoding='utf-8',
            )
            parts_json = root / 'book-meta.json'
            parts_json.write_text(json.dumps({
                'parts': [
                    {
                        'title': '第一编 底层方法',
                        'chapters': ['01-第一章-方法论.md', '02-第二章-实战推进.md'],
                        'lead': ['这是测试分编强钩子导语第一段。', '这是测试分编强钩子导语第二段。'],
                    },
                ],
            }, ensure_ascii=False), encoding='utf-8')

            book_md = root / 'book_source.md'
            subprocess.run(
                [
                    sys.executable, str(V2_BIN / 'make_pdf_md.py'),
                    '--dir', str(drafts),
                    '--title', '跨插件联调测试',
                    '--subtitle', '排版闭环验证',
                    '--author', '测试作者',
                    '--theme', 'copper',
                    '--parts-json', str(parts_json),
                    '--strip-cites',
                    '--output', str(book_md),
                ],
                check=True, capture_output=True, text=True, encoding='utf-8',
            )
            md_text = book_md.read_text(encoding='utf-8')
            self.assertIn('@part 第一编 底层方法', md_text)
            self.assertIn('这是测试分编强钩子导语第一段', md_text)
            self.assertNotIn('【S001】', md_text)

            out_pdf = root / 'book_out.pdf'
            build_res = subprocess.run(
                [sys.executable, str(build_py), str(book_md), '-o', str(out_pdf), '--page-size', 'a4', '--strip-cites'],
                capture_output=True, text=True, encoding='utf-8',
            )
            self.assertEqual(build_res.returncode, 0, f'book-pdf-style build.py failed:\n{build_res.stdout}\n{build_res.stderr}')
            self.assertTrue(out_pdf.exists() and out_pdf.stat().st_size > 10240)

            chk_res = subprocess.run(
                [sys.executable, str(check_py), str(out_pdf), '--min-links', '1'],
                capture_output=True, text=True, encoding='utf-8',
            )
            self.assertEqual(chk_res.returncode, 0, f'book-pdf-style check.py failed:\n{chk_res.stdout}\n{chk_res.stderr}')


if __name__ == '__main__':
    unittest.main()
