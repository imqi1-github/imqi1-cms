#!/usr/bin/env python3
"""
Generate base64 inline CSS for Remix Icon (mini-program cannot load local font paths).

Usage:
    pip install -r requirements.txt
    python scripts/subset-font.py --full   # 全量图标 → src/styles/remixicon-full.css
    python scripts/subset-font.py          # 子集图标 → src/static/icon/remixicon-subset.css

Subset mode: add icon names to ICONS list and re-run.
"""
import argparse
import base64
import io
import re
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

# 子集模式保留的图标（remixicon 名，不含 ri- 前缀）
ICONS = [
    'account-circle-fill', 'arrow-left-s-line', 'arrow-right-s-line', 'bookmark-3-fill',
    'bookmark-3-line', 'chat-3-line', 'check-line', 'delete-bin-line',
    'emotion-happy-line', 'file-copy-line', 'file-text-line', 'gallery-line',
    'heart-fill', 'heart-line', 'image-line', 'links-fill',
    'links-line', 'mail-fill', 'map-pin-line', 'notification-fill',
    'search-line', 'share-forward-line', 'time-line', 'window-fill',
]

SRC_DIR = Path(__file__).parent / 'icon'
SRC_TTF = SRC_DIR / 'remixicon.ttf'
SRC_WOFF2 = SRC_DIR / 'remixicon.woff2'
SRC_CSS = SRC_DIR / 'remixicon.css'
OUT_CSS = Path(__file__).parent.parent / 'src' / 'static' / 'icon' / 'remixicon-subset.css'
FULL_OUT_CSS = Path(__file__).parent.parent / 'src' / 'styles' / 'remixicon-full.css'

RULE_PATTERN = re.compile(r'\.ri-([a-z0-9-]+):before\s*\{\s*content:\s*"\\([0-9a-fA-F]+)"')


def parse_args():
    parser = argparse.ArgumentParser(description='生成 base64 内联的 remixicon CSS（全量或子集）')
    parser.add_argument('-o', '--output', type=Path, help='输出 CSS 路径')
    parser.add_argument('-i', '--icons', nargs='*', help='子集模式图标列表，不指定则使用内置 ICONS')
    parser.add_argument('--full', action='store_true', help='输出全量图标 CSS')
    parser.add_argument('--check', action='store_true', help='只检查图标是否在 CSS 中，不生成文件')
    return parser.parse_args()


def get_unicode(name: str, css_content: str) -> int:
    """从 CSS 内容中提取图标的 Unicode 码点"""
    pat = rf'\.ri-{re.escape(name)}:before\s*\{{\s*content:\s*"\\([0-9a-fA-F]+)"'
    m = re.search(pat, css_content)
    if not m:
        raise ValueError(f'未找到图标: {name}')
    return int(m.group(1), 16)


def build_css(pairs, b64: str, header: str) -> str:
    lines = [
        header,
        '@font-face {',
        '  font-family: "remixicon";',
        f'  src: url("data:font/woff2;charset=utf-8;base64,{b64}") format("woff2");',
        '  font-display: swap;',
        '}',
        '',
        '.ri {',
        '  font-family: "remixicon" !important;',
        '  font-style: normal;',
        '  -webkit-font-smoothing: antialiased;',
        '  -moz-osx-font-smoothing: grayscale;',
        '}',
        '',
    ]
    for name, cp in pairs:
        lines.append(f'.ri-{name}::before {{ content: "\\{cp:x}"; }}')
    return '\n'.join(lines) + '\n'


def main():
    args = parse_args()
    icons = args.icons or ICONS

    if not SRC_CSS.exists():
        print(f'错误: 未找到 CSS 文件 {SRC_CSS}', file=sys.stderr)
        sys.exit(1)

    css_content = SRC_CSS.read_text(encoding='utf-8')

    if args.full:
        if args.check:
            print(f'[OK] {len(RULE_PATTERN.findall(css_content))} icons in source CSS')
            return
        if not SRC_WOFF2.exists():
            print(f'错误: 未找到 WOFF2 文件 {SRC_WOFF2}', file=sys.stderr)
            sys.exit(1)
        name_to_cp = [(name, int(cp, 16)) for name, cp in RULE_PATTERN.findall(css_content)]
        data = SRC_WOFF2.read_bytes()
        b64 = base64.b64encode(data).decode('ascii')
        output = args.output or FULL_OUT_CSS
        header = (
            '/* 由 scripts/subset-font.py --full 自动生成，请勿手改。\n'
            ' * 全量图标；裁剪时更新脚本 ICONS 后跑子集模式并换回 remixicon-subset.css。 */'
        )
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(build_css(name_to_cp, b64, header), encoding='utf-8', newline='\n')
        print(f'全量字形数: {len(name_to_cp)}  woff2 体积: {len(data):,} bytes  base64: {len(b64):,} chars')
        print(f'已写出 {output}')
        return

    # 提取所有图标的码点
    name_to_cp = {}
    missing = []
    for name in icons:
        try:
            name_to_cp[name] = get_unicode(name, css_content)
        except ValueError:
            missing.append(name)

    if missing:
        print(f'错误: 未找到以下图标: {", ".join(missing)}', file=sys.stderr)
        sys.exit(1)

    if args.check:
        print(f'[OK] All {len(icons)} icons found')
        return

    # 子集化到内存 woff2
    if not SRC_TTF.exists():
        print(f'错误: 未找到 TTF 文件 {SRC_TTF}', file=sys.stderr)
        sys.exit(1)

    font = TTFont(SRC_TTF)
    options = subset.Options()
    options.flavor = 'woff2'
    options.desubroutinize = True
    options.layout_features = ['*']
    options.notdef_outline = True
    options.recalc_bounds = True
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(unicodes=sorted(set(name_to_cp.values())))
    subsetter.subset(font)

    buf = io.BytesIO()
    font.flavor = 'woff2'
    font.save(buf)
    data = buf.getvalue()
    b64 = base64.b64encode(data).decode('ascii')

    print(f'子集字形数: {len(name_to_cp)}  子集 woff2 体积: {len(data):,} bytes  base64: {len(b64):,} chars')

    output = args.output or OUT_CSS
    header = (
        '/* 由 scripts/subset-font.py 自动生成，请勿手改。\n'
        ' * 新增图标：改 scripts/subset-font.py 的 ICONS 列表后重跑。 */'
    )
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(build_css(name_to_cp.items(), b64, header), encoding='utf-8', newline='\n')
    print(f'已写出 {output}')


if __name__ == '__main__':
    main()
