#!/usr/bin/env python3
"""薄包装入口：复用插件根目录 shared/bin/ 对应脚本。"""
import os
import runpy
import sys

_SHARED_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "shared", "bin"))
if _SHARED_DIR not in sys.path:
    sys.path.insert(0, _SHARED_DIR)
_TARGET = os.path.join(_SHARED_DIR, os.path.basename(__file__))
if __name__ == "__main__":
    runpy.run_path(_TARGET, run_name="__main__")
