import { createHash } from 'node:crypto';

export const LOCAL_PREVIEW_BUILDER_NAME = 'maker_local_preview_builder.py';

export const LOCAL_PREVIEW_BUILDER_SOURCE = String.raw`#!/usr/bin/env python3
"""Maker MCP local preview zero-copy builder wrapper.

Runs the bundled project_builder pipeline directly against the original project's
assets/ and scripts/ directories without copying them into .maker-preview/source/
and without copying unchanged project assets into dist/assets/:
  1. Keeps the original project directory strictly read-only: any .meta or helper
     write targeting --source-root is redirected to <workspace>/.build/meta-overlay/.
  2. Records <uuid>-<hash>.<ext> -> relative path inside --source-root in
     dist/asset-map.json instead of duplicating multi-GB assets into dist/assets/.
  3. Still copies tiny generated files (e.g. runtime settings.json, i18n outputs)
     into dist/assets/ normally.
"""

from __future__ import annotations

import builtins
import io
import json
import os
import pathlib
import shutil
import stat as stat_mod
import sys
import threading
from pathlib import Path


def _extract_source_root(argv: list[str]) -> tuple[str | None, list[str]]:
    source_root: str | None = None
    remaining: list[str] = []
    i = 0
    while i < len(argv):
        arg = argv[i]
        if arg == '--source-root' and i + 1 < len(argv):
            source_root = argv[i + 1]
            i += 2
            continue
        if arg.startswith('--source-root='):
            source_root = arg.split('=', 1)[1]
            i += 1
            continue
        remaining.append(arg)
        i += 1
    return source_root, remaining


def _extract_project_arg(argv: list[str]) -> str | None:
    for i, arg in enumerate(argv):
        if arg == '--project' and i + 1 < len(argv):
            return argv[i + 1]
        if arg.startswith('--project='):
            return arg.split('=', 1)[1]
    return None


def _is_write_mode(mode: object) -> bool:
    if not isinstance(mode, str):
        return False
    return any(flag in mode for flag in ('w', 'a', 'x', '+'))


def _norm_abs(value: object) -> str | None:
    if isinstance(value, (int, bytes)):
        return None
    try:
        raw = os.fspath(value)
    except TypeError:
        return None
    if not isinstance(raw, str) or not raw:
        return None
    return os.path.normcase(os.path.abspath(raw))


def _inside_root(abs_norm: str, root_norm: str) -> str | None:
    if abs_norm == root_norm:
        return ''
    prefix = root_norm + os.sep
    if abs_norm.startswith(prefix):
        return abs_norm[len(prefix):]
    return None


def main() -> None:
    source_root_arg, forward_argv = _extract_source_root(sys.argv[1:])
    workspace_source_arg = _extract_project_arg(forward_argv)
    if not source_root_arg or not workspace_source_arg:
        sys.stderr.write('maker_local_preview_builder requires --source-root and --project\n')
        sys.exit(2)

    source_root_abs = os.path.realpath(source_root_arg)
    source_root_norm = os.path.normcase(source_root_abs)
    source_root_raw_norm = os.path.normcase(os.path.abspath(source_root_arg))
    workspace_source_abs = os.path.realpath(workspace_source_arg)
    workspace_root_norm = os.path.normcase(os.path.dirname(workspace_source_abs))
    workspace_root_raw_norm = os.path.normcase(os.path.dirname(os.path.abspath(workspace_source_arg)))
    overlay_root = os.path.join(workspace_source_abs, '.build', 'meta-overlay')
    dist_dir = os.path.join(workspace_source_abs, 'dist')
    dist_assets_norm = os.path.normcase(os.path.abspath(os.path.join(dist_dir, 'assets')))
    os.makedirs(overlay_root, exist_ok=True)

    # Save originals before patching
    orig_builtin_open = builtins.open
    orig_io_open = io.open
    orig_path_open = pathlib.Path.open
    orig_path_stat = pathlib.Path.stat
    orig_os_stat = os.stat
    orig_os_replace = os.replace
    orig_os_remove = os.remove
    orig_shutil_copy2 = shutil.copy2
    orig_shutil_copyfile = shutil.copyfile

    def _raw_exists(path_obj: object) -> bool:
        try:
            orig_os_stat(path_obj)
            return True
        except OSError:
            return False

    def _raw_isfile(path_obj: object) -> bool:
        try:
            return stat_mod.S_ISREG(orig_os_stat(path_obj).st_mode)
        except OSError:
            return False

    def _rel_in_source(path_obj: object) -> str | None:
        norm = _norm_abs(path_obj)
        if norm is None:
            return None
        # Never redirect paths that already belong to the preview workspace (.maker-preview/)
        if _inside_root(norm, workspace_root_norm) is not None:
            return None
        if workspace_root_raw_norm != workspace_root_norm and _inside_root(norm, workspace_root_raw_norm) is not None:
            return None
        rel = _inside_root(norm, source_root_norm)
        if rel is None and source_root_raw_norm != source_root_norm:
            rel = _inside_root(norm, source_root_raw_norm)
        return rel

    def _overlay_path(rel: str) -> str:
        return os.path.join(overlay_root, rel)

    def _redirect_write(path_obj: object) -> object:
        rel = _rel_in_source(path_obj)
        if rel is None or rel == '':
            return path_obj
        target = _overlay_path(rel)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        return target

    def _resolve_read(path_obj: object) -> object:
        rel = _rel_in_source(path_obj)
        if rel is None or rel == '':
            return path_obj
        # Prefer existing file in original project; fall back to overlay for generated .meta
        if _raw_exists(path_obj):
            return path_obj
        candidate = _overlay_path(rel)
        if _raw_exists(candidate):
            return candidate
        return path_obj

    def patched_open(file, mode='r', *args, **kwargs):
        target = _redirect_write(file) if _is_write_mode(mode) else _resolve_read(file)
        return orig_builtin_open(target, mode, *args, **kwargs)

    def patched_io_open(file, mode='r', *args, **kwargs):
        target = _redirect_write(file) if _is_write_mode(mode) else _resolve_read(file)
        return orig_io_open(target, mode, *args, **kwargs)

    def patched_path_open(self: Path, mode='r', *args, **kwargs):
        target = _redirect_write(self) if _is_write_mode(mode) else _resolve_read(self)
        return orig_builtin_open(target, mode, *args, **kwargs)

    def patched_os_exists(path_obj):
        return _raw_exists(_resolve_read(path_obj))

    def patched_os_isfile(path_obj):
        return _raw_isfile(_resolve_read(path_obj))

    def patched_os_getmtime(path_obj):
        return orig_os_stat(_resolve_read(path_obj)).st_mtime

    def patched_os_stat(path_obj, *args, **kwargs):
        return orig_os_stat(_resolve_read(path_obj), *args, **kwargs)

    def patched_path_exists(self: Path, *args, **kwargs):
        return _raw_exists(_resolve_read(self))

    def patched_path_is_file(self: Path, *args, **kwargs):
        return _raw_isfile(_resolve_read(self))

    def patched_path_stat(self: Path, *args, **kwargs):
        resolved = _resolve_read(self)
        if resolved is self:
            return orig_path_stat(self, *args, **kwargs)
        return orig_os_stat(resolved, *args, **kwargs)

    def patched_os_replace(src, dst, *args, **kwargs):
        return orig_os_replace(_resolve_read(src), _redirect_write(dst), *args, **kwargs)

    def patched_os_remove(path_obj, *args, **kwargs):
        rel = _rel_in_source(path_obj)
        if rel is not None and rel != '':
            candidate = _overlay_path(rel)
            if _raw_exists(candidate):
                return orig_os_remove(candidate, *args, **kwargs)
            return None
        return orig_os_remove(path_obj, *args, **kwargs)

    asset_map: dict[str, str] = {}
    asset_map_lock = threading.Lock()

    def _try_record_asset_map(src: object, dst: object) -> bool:
        dst_norm = _norm_abs(dst)
        if dst_norm is None:
            return False
        rel_in_dist_assets = _inside_root(dst_norm, dist_assets_norm)
        if not rel_in_dist_assets or os.sep in rel_in_dist_assets:
            return False
        src_str = os.fspath(src) if not isinstance(src, (int, bytes)) else None
        if not isinstance(src_str, str):
            return False
        src_real = os.path.realpath(src_str)
        src_rel = _rel_in_source(src_real)
        if src_rel is None or src_rel == '':
            return False
        # Preserve original case for relative path
        rel_original_case = os.path.relpath(src_real, source_root_abs).replace('\\', '/')
        if rel_original_case.startswith('../') or rel_original_case == '..':
            return False
        with asset_map_lock:
            asset_map[os.path.basename(os.fspath(dst))] = rel_original_case
        return True

    def patched_shutil_copy2(src, dst, *args, **kwargs):
        if _try_record_asset_map(src, dst):
            return dst
        return orig_shutil_copy2(_resolve_read(src), _redirect_write(dst), *args, **kwargs)

    def patched_shutil_copyfile(src, dst, *args, **kwargs):
        if _try_record_asset_map(src, dst):
            return dst
        return orig_shutil_copyfile(_resolve_read(src), _redirect_write(dst), *args, **kwargs)

    builtins.open = patched_open
    io.open = patched_io_open
    pathlib.Path.open = patched_path_open
    pathlib.Path.exists = patched_path_exists
    pathlib.Path.is_file = patched_path_is_file
    pathlib.Path.stat = patched_path_stat
    os.path.exists = patched_os_exists
    os.path.isfile = patched_os_isfile
    os.path.getmtime = patched_os_getmtime
    os.stat = patched_os_stat
    os.replace = patched_os_replace
    os.remove = patched_os_remove
    shutil.copy2 = patched_shutil_copy2
    shutil.copyfile = patched_shutil_copyfile

    # Import bundled project_builder modules from the same directory
    script_dir = os.path.dirname(os.path.abspath(__file__))
    if script_dir not in sys.path:
        sys.path.insert(0, script_dir)

    from build_steps.step_load_config import LoadConfigStep
    from build_steps.step_scan_local_resources import ScanLocalResourcesStep
    from build_types import AssetDir
    import project_builder

    # 1. Redirect asset_dirs directly to --source-root while keeping original prefix for fs_path.
    live_dev_dir = os.path.join(workspace_source_abs, '.build', 'live-dev')

    def patched_parse_asset_dirs(self, ctx, asset_dirs_raw):
        result = []
        source_config_dir = Path(source_root_abs) / '.project'
        for item in asset_dirs_raw:
            if isinstance(item, str):
                resolved = os.path.normpath(str(source_config_dir / item))
                result.append(AssetDir(path=resolved, prefix=item))
            else:
                ctx.log(f'  警告: 无效的 asset_dirs 项: {item}', 'warn')
        if os.path.isdir(live_dev_dir):
            result.append(AssetDir(path=live_dev_dir, prefix='../scripts'))
        return result

    LoadConfigStep._parse_asset_dirs = patched_parse_asset_dirs

    # 2. Reuse existing overlay .meta if present so local preview UUIDs stay stable across runs.
    orig_generate_meta = ScanLocalResourcesStep._generate_meta

    def patched_generate_meta(self, ctx, file_path: Path, meta_path: Path):
        rel = _rel_in_source(meta_path)
        if rel and _raw_exists(_overlay_path(rel)):
            scanned = ctx.meta_cache.get_meta(str(file_path))
            if scanned:
                return scanned
        return orig_generate_meta(self, ctx, file_path, meta_path)

    ScanLocalResourcesStep._generate_meta = patched_generate_meta

    sys.argv = [os.path.join(script_dir, 'project_builder.py'), *forward_argv]
    exit_code = 0
    try:
        project_builder.main()
    except SystemExit as exc:
        exit_code = exc.code if isinstance(exc.code, int) else (0 if exc.code is None else 1)

    if exit_code == 0:
        os.makedirs(dist_dir, exist_ok=True)
        map_path = os.path.join(dist_dir, 'asset-map.json')
        tmp_path = map_path + '.tmp'
        with orig_builtin_open(tmp_path, 'w', encoding='utf-8', newline='\n') as stream:
            json.dump({'schema': 1, 'files': asset_map}, stream, ensure_ascii=False)
        orig_os_replace(tmp_path, map_path)

    sys.exit(exit_code)


if __name__ == '__main__':
    main()
`;

export const LOCAL_PREVIEW_BUILDER_DIGEST = createHash('sha256')
  .update(LOCAL_PREVIEW_BUILDER_SOURCE)
  .digest('hex');
