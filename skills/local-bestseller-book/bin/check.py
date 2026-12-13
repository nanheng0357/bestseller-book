#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""V1 终稿文本检查薄包装入口（实际核心位于 shared/bin/check_common.py）。"""
import os
import sys

_SHARED = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', 'shared', 'bin'))
if _SHARED not in sys.path:
    sys.path.insert(0, _SHARED)

from check_common import *  # noqa: F401, F403, E402
from check_common import run_check_cli  # noqa: E402


def main():
    return run_check_cli(enable_tone_structure=False)


if __name__ == '__main__':
    sys.exit(main())
