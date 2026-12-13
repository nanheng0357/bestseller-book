#!/usr/bin/env python3
"""薄包装入口：复用插件根目录 shared/bin/blocks.py。"""
import importlib.util
import os

_SHARED = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "shared", "bin", "blocks.py"))
_SPEC = importlib.util.spec_from_file_location("_shared_blocks", _SHARED)
_MOD = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(_MOD)
globals().update({k: getattr(_MOD, k) for k in dir(_MOD) if not k.startswith("__")})