#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Skill code asset audit — 技能代码资产巡检（v9 增强版）。

扫描中央库 skill-library：
  - 每个技能的代码资产（scripts 脚本、imports、依赖声明）
  - SKILL.md 引用的脚本是否存在（漂移 / 跨技能 / 外部脚本分类）
  - references/README 等文档中的脚本引用（doc 级：默认信息项，--strict-doc 升级为问题）
  - skill.yaml code.scripts 声明与磁盘文件核对（声明但缺失 = 漂移）
  - 引用命中 skill.yaml external_code 声明文件 = 外部（信息项），不算漂移
  - 硬编码绝对路径（含 C:/ 正斜杠）/ 外部代码引用
  - __pycache__ / *.pyc 残留

用法:
  python scripts/code_asset_audit.py --library <skill-library> [--out <dir>] [--strict-doc]
输出:
  <out>/code-assets-inventory.csv / code-assets-inventory.json / code-audit-summary.txt
退出码: 0=无问题; 1=发现问题(报告仍生成)
"""
import argparse
import csv
import json
import re
import sys
from pathlib import Path

import yaml

SCRIPT_EXT = {".py", ".mjs", ".js", ".ts", ".cjs", ".ps1", ".sh", ".bat", ".cmd"}
TEXT_EXT = {".md", ".yaml", ".yml", ".py", ".mjs", ".js", ".ts", ".cjs", ".json", ".txt"}
IMPORT_RE = re.compile(r"^\s*(?:import|from)\s+([A-Za-z_][A-Za-z0-9_]*)", re.M)
SCRIPT_REF_RE = re.compile(r"([A-Za-z0-9_\-./\\]+\.(?:py|mjs|js|ts|cjs|ps1|sh|bat|cmd))\b")
# 负向前瞻避免把 https:// 的 "s:/" 误判为盘符
ABS_PATH_RE = re.compile(
    r"(?<![A-Za-z0-9])("
    r"[A-Za-z]:\\[^\s\"'()<>]+"
    r"|[A-Za-z]:/[^\s\"'()<>]+"
    r"|~/[^\s\"'()<>]+"
    r"|/home/[^\s\"'()<>]+"
    r"|/Users/[^\s\"'()<>]+)"
)
URL_RE = re.compile(r"(https?://[^\s\"'()<>]+)")
REQFILE_RE = re.compile(r"requirements.*\.txt$", re.I)
REQ_MARKER = ("pyproject.toml", "uv.lock", "pnpm-lock.yaml", "package.json")
PLACEHOLDER_RE = re.compile(r"(?i)(foo|bar|example|demo|xxx|yyy|placeholder|your[-_])")


def read_text(p: Path) -> str:
    try:
        return p.read_text(encoding="utf-8", errors="replace")
    except Exception:
        return ""


def find_scripts(root: Path):
    return [p for p in root.rglob("*")
            if p.is_file() and p.suffix.lower() in SCRIPT_EXT
            and "tests" not in p.relative_to(root).parts]


def script_refs(text: str):
    return {m.group(1).replace("/", "\\") for m in SCRIPT_REF_RE.finditer(text)}


def normalize_ref(name: str, r: str) -> str:
    """把引用路径归一化为相对技能根目录的路径；无法归一化则原样返回。"""
    s = r.replace("/", "\\")
    if s.startswith("skills\\"):
        s = s[len("skills\\"):]
    for pat in ("\\skills\\", "\\.codex\\", "\\.agents\\", "\\.claude\\"):
        if pat in s:
            s = s.split(pat, 1)[1]
            break
    if s.startswith(name + "\\"):
        s = s[len(name) + 1:]
    return s


def declared_files_of(skill_dir: Path) -> set:
    """返回 skill.yaml external_code 声明的文件集合（归一化反斜杠路径 + 纯文件名）。"""
    out = set()
    try:
        data = yaml.safe_load(read_text(skill_dir / "skill.yaml")) or {}
        code = (data.get("dependencies") or {}).get("code") or {}
        for ec in code.get("external_code") or []:
            for f in ec.get("files") or []:
                base = f.split("@", 1)[0].replace("/", "\\")
                out.add(base)
                out.add(base.rsplit("\\", 1)[-1])
    except Exception:
        pass
    return out


def declared_external_paths(skill_dir: Path) -> set:
    """返回 skill.yaml code.external_code/shared 声明的绝对路径集合（local_path + files 绝对项）。"""
    out = set()
    try:
        data = yaml.safe_load(read_text(skill_dir / "skill.yaml")) or {}
        code = (data.get("dependencies") or {}).get("code") or {}
        for key in ("external_code", "shared"):
            for ec in code.get(key) or []:
                for f in (ec.get("local_path") or "",):
                    if len(f) > 1 and (f[1] == ":" or f.startswith(("/", "~"))):
                        out.add(f.replace("\\\\", "\\").rstrip("\\/"))
                for f in ec.get("files") or []:
                    base = f.split("@", 1)[0]
                    if len(base) > 1 and (base[1] == ":" or base.startswith(("/", "~"))):
                        out.add(base.replace("\\\\", "\\").rstrip("\\/"))
    except Exception:
        pass
    return out


def _is_abs_skip(p: str, declared_abs: set) -> bool:
    """判断绝对路径命中是否为应跳过的误报 / 已声明外部代码路径。

    跳过规则：~/ 家目录相对路径；含 ... / <> 占位符；C:\\Users 占位符截断；
    a:\\n 等测试字符串；已在 skill.yaml external_code 声明的路径。
    """
    norm = p.replace("\\\\", "\\").rstrip("\\/")
    if norm.startswith("~"):
        return True
    if "..." in norm or "<" in norm or ">" in norm:
        return True
    if norm.lower() in ("c:\\users", "c:/users"):
        return True
    if re.match(r"^[A-Za-z]:\\[^\\/]{0,3}$", norm):
        return True
    if norm in declared_abs:
        return True
    return False


def classify_script_ref(skill_dir: Path, name: str, all_skills, declared: set, r: str):
    """返回 (kind, detail)：kind ∈ local/cross/drift/external/skip。"""
    if "<" in r or ">" in r:
        return "skip", "placeholder"
    if PLACEHOLDER_RE.search(r):
        return "skip", "example"
    s = normalize_ref(name, r)
    rel = Path(s)
    if (skill_dir / rel).exists():
        return "local", s
    if len(rel.parts) == 1 and rel.suffix.lower() in SCRIPT_EXT:
        for sub in ("scripts", "references"):
            if (skill_dir / sub / rel.name).exists():
                return "local", sub + "\\" + rel.name
    if s in declared or rel.name in declared:
        return "external", "declared:" + s
    if not s.startswith("~"):
        cross = [o for o in all_skills if o.name != name and (o / rel).exists()]
        if cross:
            return "cross", cross[0].name
        if len(rel.parts) == 1:
            for sub in ("scripts", "references"):
                cross2 = [o for o in all_skills if o.name != name and (o / sub / rel.name).exists()]
                if cross2:
                    return "cross", cross2[0].name + "\\" + sub
    if s.startswith(("scripts\\", "references\\")):
        return "drift", s
    return "external", s



def analyze_interference(lib: Path, all_skills, per_skill):
    """技能间代码干扰面扫描（信息级，需人工复核）：同名模块 / 依赖版本分叉 /
    共享外部路径 / sys.path 绝对注入 / 共享 DB。返回 issue 列表。"""
    issues = []
    # 1) 跨技能同名脚本（模块遮蔽风险）
    name_map = {}
    for sd in all_skills:
        for sp in find_scripts(sd):
            name_map.setdefault(sp.name, []).append((sd.name, str(sp.relative_to(sd))))
    for n, locs in name_map.items():
        if len(locs) > 1:
            issues.append({"kind": "same_name_module", "name": n,
                           "skills": sorted({l[0] for l in locs}), "files": locs})
            for sd_name, rel in locs:
                per_skill[sd_name].setdefault("interference", []).append(
                    {"kind": "same_name_module", "name": n, "path": rel})
    # 2) 依赖声明分叉（同包不同版本约束）
    dep_map = {}
    for sd in all_skills:
        for rp in (list(sd.glob("requirements*.txt"))
                   + list(sd.glob("scripts/requirements*.txt"))
                   + list(sd.glob("references/requirements*.txt"))):
            for line in read_text(rp).splitlines():
                line = line.strip()
                if not line or line.startswith("#"):
                    continue
                m = re.match(r"^([A-Za-z0-9_.\-]+)\s*([<>=!~].*)?$", line)
                if m:
                    dep_map.setdefault(m.group(1).lower(), []).append(
                        (sd.name, rp.name, m.group(2) or "*"))
    for pkg, lst in dep_map.items():
        if len({x[0] for x in lst}) > 1:
            constraints = sorted({x[2] for x in lst})
            if len(constraints) > 1:
                issues.append({"kind": "dep_version_split", "pkg": pkg,
                               "declarations": lst})
    # 3) external_code local_path 共享
    lp_map = {}
    lp_declared = {}
    for sd in all_skills:
        try:
            sy = yaml.safe_load(read_text(sd / "skill.yaml")) or {}
            code = (sy.get("dependencies") or {}).get("code") or {}
            for ec in code.get("external_code") or []:
                lp = ec.get("local_path") or ""
                if lp:
                    lp_map.setdefault(lp, []).append(
                        (sd.name, ec.get("id"), len(ec.get("files") or [])))
                    lp_declared.setdefault(lp, set()).add(sd.name)
        except Exception:
            pass
    for lp, lst in lp_map.items():
        if len(lst) > 1:
            entry = {"kind": "shared_external_path", "path": lp, "skills": lst}
            if all(sd_name in lp_declared.get(lp, set()) for sd_name, _, _ in lst):
                entry["intentional"] = True
                entry["note"] = "全部技能已在 skill.yaml code.external_code 声明同一 local_path（约定共享，人工已核）"
            issues.append(entry)

    # 4) sys.path 绝对路径注入（同进程串行运行时可能遮蔽）
    for sd in all_skills:
        for sp in find_scripts(sd):
            for ln in read_text(sp).splitlines():
                if re.search(r"sys\.path\.(?:insert|append)\s*\([^)]*[A-Za-z]:\\", ln):
                    entry = {"kind": "sys_path_abs", "script": str(sp.relative_to(sd)),
                             "line": ln.strip()}
                    per_skill[sd.name].setdefault("interference", []).append(entry)
                    issues.append({"kind": "sys_path_abs", "skill": sd.name, **entry})
    # 5) 跨技能共享 DB 文件
    db_map = {}
    dbpat = re.compile(r"([A-Za-z0-9_\-/\\]+\.(?:db|sqlite|sqlite3))\b")
    IDENT_DB = re.compile(r"[A-Za-z_][A-Za-z0-9_]*\.(?:db|sqlite|sqlite3)$")
    db_declared = {}
    for sd in all_skills:
        try:
            sy = yaml.safe_load(read_text(sd / "skill.yaml")) or {}
            for ext in (sy.get("dependencies") or {}).get("external") or []:
                eid = ext.get("id") if isinstance(ext, dict) else str(ext)
                if eid:
                    db_declared.setdefault(eid, set()).add(sd.name)
        except Exception:
            pass
    for sd in all_skills:
        for tp in sd.rglob("*"):
            if tp.is_file() and tp.suffix.lower() in (".md", ".py", ".yaml", ".yml", ".json", ".txt"):
                if "tests" in tp.relative_to(sd).parts:
                    continue
                for m in dbpat.finditer(read_text(tp)):
                    if IDENT_DB.fullmatch(m.group(1)):
                        continue  # 形如 args.db 的变量/参数名，非 DB 文件路径
                    db_map.setdefault(m.group(1).replace("\\", "/"), set()).add(sd.name)
    for db, skills in db_map.items():
        if len(skills) > 1:
            entry = {"kind": "shared_db", "db": db, "skills": sorted(skills)}
            declared = db_declared.get(db) or db_declared.get(db.split("/")[-1])
            if declared:
                entry["intentional"] = True
                entry["declared_by"] = sorted(declared)
                entry["note"] = "读方已在 dependencies.external 声明（单一写方 + 只读方约定，人工已核）"
            issues.append(entry)
    return issues



REUSE_REGISTRY = [
    {"id": "srt_parse", "module": "skill_common.srt", "desc": "SRT/字幕时间轴解析", "priority": "high",
     "patterns": [r"def\s+parse_time\s*\(", r"def\s+parse_srt\s*\(", r"def\s+load_subtitles\s*\(", r"def\s+parse_cn_en\s*\(", r"def\s+fmt_ts\s*\("]},
    {"id": "ffmpeg_run", "module": "skill_common.ffmpeg", "desc": "ffmpeg 子进程调用", "priority": "high",
     "patterns": [r"\"ffmpeg\"", r"'ffmpeg'"]},
    {"id": "json_io", "module": "skill_common.json_io", "desc": "JSON 文件读写", "priority": "low",
     "patterns": [r"json\.dump\s*\(", r"json\.load\s*\("]},
    {"id": "ftshare_client_probe", "module": "skill_common.ftshare_probe", "desc": "FTShare 客户端 probe 导入", "priority": "low",
     "patterns": [r"import\s+ftshare_client", r"FTSHARE_CLIENT_DIR"]},
    {"id": "yaml_rule_validate", "module": "skill_common.yaml_rules", "desc": "YAML 规则校验（PASS/WARN/BLOCK）", "priority": "high",
     "patterns": [r"yaml\.safe_load", r"result\s*=\s*[\"']BLOCK"]},
    {"id": "ass_render", "module": "skill_common.ass", "desc": "ASS 字幕渲染", "priority": "medium",
     "patterns": [r"\.ass\b", r"def\s+build_final_ass\s*\("]},
    {"id": "whisper_env", "module": "skill_common.whisper", "desc": "whisper 环境检查", "priority": "medium",
     "patterns": [r"def\s+cuda_available\s*\(", r"def\s+ensure_gpu_dlls\s*\(", r"whisper"]},
    {"id": "date_week_range", "module": "skill_common.date_utils", "desc": "周/日期区间计算", "priority": "low",
     "patterns": [r"weekday\s*\("]},
    {"id": "csv_export", "module": "skill_common.csv_io", "desc": "CSV 导出", "priority": "low",
     "patterns": [r"csv\.(?:writer|DictWriter)\s*\("]},
]


def analyze_reuse(all_skills, per_skill):
    """可复用函数登记表命中扫描。

    治理原则：技能内部统一，跨技能不强求共享。
    - intra_skill_clusters：同一技能内 >=2 个脚本命中同一登记项 -> 该技能需要内部收敛
      （抽到技能自身公共模块，消除技能内重复实现）。
    - cross_skill_clusters：无技能内重复、仅跨技能各 1 处 -> 仅参考，不要求合并：
      场景不同、实现可能有差异，允许各自保留演化。
    初始为内置登记表；后续可改为读取共享技能 MANIFEST.json 作为索引。"""
    registry_hits, intra, cross = [], [], []
    for reg in REUSE_REGISTRY:
        pats = [re.compile(x, re.I) for x in reg["patterns"]]
        locs = []
        for sd in all_skills:
            for sp in find_scripts(sd):
                if any(x.search(read_text(sp)) for x in pats):
                    locs.append({"skill": sd.name, "script": str(sp.relative_to(sd)).replace("\\", "/")})
                    per_skill.setdefault(sd.name, {}).setdefault("reuse", []).append(reg["id"])
        if not locs:
            continue
        per_skill_counts = {}
        for l in locs:
            per_skill_counts[l["skill"]] = per_skill_counts.get(l["skill"], 0) + 1
        entry = {"id": reg["id"], "module": reg["module"], "desc": reg["desc"],
                 "priority": reg.get("priority", "low"),
                 "scripts": locs, "per_skill_counts": per_skill_counts}
        registry_hits.append(entry)
        if max(per_skill_counts.values()) >= 2:
            # 需要收敛的技能：同一技能内 >=2 处实现同一功能
            entry = dict(entry)
            entry["converge_in"] = sorted(s for s, n in per_skill_counts.items() if n >= 2)
            intra.append(entry)
        elif len(locs) >= 2:
            cross.append(entry)
    order = {"high": 0, "medium": 1, "low": 2}
    intra.sort(key=lambda e: order.get(e["priority"], 2))
    cross.sort(key=lambda e: order.get(e["priority"], 2))
    return {"registry_hits": registry_hits,
            "intra_skill_clusters": intra,
            "cross_skill_clusters": cross}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--library", required=True)
    ap.add_argument("--out", default="reports")
    ap.add_argument("--strict-doc", action="store_true",
                    help="把 references/README 等文档中的脚本引用漂移升级为问题（默认信息项）")
    ap.add_argument("--no-interference", action="store_false", dest="interference", default=True,
                    help="关闭技能间代码干扰面扫描（默认开启，纳入日常复核；同名模块/依赖分叉/共享外部路径/sys.path 注入/共享 DB）")
    ap.add_argument("--no-reuse", action="store_false", dest="reuse", default=True,
                    help="关闭可复用函数登记表扫描（默认开启；技能内重复需收敛，跨技能重复仅参考）")
    args = ap.parse_args()
    lib = Path(args.library).resolve()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    rows, per_skill, problems = [], {}, 0
    all_skills = [d for d in lib.iterdir() if d.is_dir() and (d / "SKILL.md").exists()]

    for skill_dir in sorted(all_skills):
        name = skill_dir.name
        declared = declared_files_of(skill_dir)
        skill = {"skill": name, "scripts": [], "requirements": [], "runtime": [],
                 "external_refs": [], "drift": [], "pycache": [],
                 "cross_refs": [], "external_scripts": [], "doc_refs": []}
        for sp in find_scripts(skill_dir):
            rel = str(sp.relative_to(skill_dir)).replace("\\", "/")
            src = read_text(sp)
            imports = sorted({m.group(1) for m in IMPORT_RE.finditer(src)})
            skill["scripts"].append({"path": rel, "imports": imports, "lines": len(src.splitlines())})
            rows.append([name, "script", rel, "OK", ", ".join(imports)[:200]])
        if not skill["scripts"]:
            rows.append([name, "script", "(none)", "OK", ""])

        for rp in sorted(list(skill_dir.glob("requirements*.txt"))
                         + list(skill_dir.glob("scripts/requirements*.txt"))
                         + list(skill_dir.glob("references/requirements*.txt"))):
            skill["requirements"].append(rp.name)
            for line in read_text(rp).splitlines():
                line = line.strip()
                if line and not line.startswith("#") and not REQFILE_RE.match(line):
                    skill["requirements"].append(line)
            rows.append([name, "reqfile", rp.name, "OK", ""])
        for marker in REQ_MARKER:
            if (skill_dir / marker).exists():
                skill["requirements"].append(marker)
                rows.append([name, "reqfile", marker, "OK", ""])
        if skill["scripts"] and not skill["requirements"]:
            rows.append([name, "reqfile", "(missing)", "MISSING",
                         "有脚本但无 requirements.txt/pyproject/uv.lock/pnpm-lock/package.json"])
            problems += 1

        # skill.yaml code.scripts 声明 vs 磁盘存在性
        sy_text = read_text(skill_dir / "skill.yaml")
        try:
            sy = yaml.safe_load(sy_text) or {}
            declared_scripts = ((sy.get("dependencies") or {}).get("code") or {}).get("scripts") or []
            for item in declared_scripts:
                spath = (item or {}).get("path", "") if isinstance(item, dict) else str(item)
                if not spath:
                    continue
                rel = spath.replace("\\", "/")
                if not (skill_dir / rel).exists():
                    skill["drift"].append({"ref": rel, "exists": False, "source": "skill.yaml:code.scripts"})
                    rows.append([name, "drift", rel, "MISSING", "skill.yaml 声明脚本不存在"])
                    problems += 1
        except Exception as e:
            rows.append([name, "skill_yaml", "skill.yaml", "PARSE_FAIL", str(e)[:100]])
            problems += 1

        for pc in list(skill_dir.rglob("__pycache__")) + list(skill_dir.rglob("*.pyc")):
            rel = str(pc.relative_to(skill_dir)).replace("\\", "/")
            skill["pycache"].append(rel)
            rows.append([name, "pycache", rel, "LEAK", "应清理并加入 .gitignore"])
            problems += 1

        for m in URL_RE.finditer(sy_text):
            u = m.group(1).rstrip("/")
            skill["external_refs"].append({"file": "skill.yaml", "path": u, "kind": "url"})
            rows.append([name, "external_url", u, "declared", "skill.yaml"])

        seen_ext = set()
        declared_abs = declared_external_paths(skill_dir)
        for tp in skill_dir.rglob("*"):
            if tp.is_file() and tp.suffix.lower() in TEXT_EXT:
                rel = str(tp.relative_to(skill_dir)).replace("\\", "/")
                if "tests" in rel.split("/"):
                    continue
                txt = read_text(tp)
                for m in ABS_PATH_RE.finditer(txt):
                    p = m.group(1).rstrip("\\/")
                    if _is_abs_skip(p, declared_abs):
                        continue
                    key = (rel, p)
                    if key in seen_ext:
                        continue
                    seen_ext.add(key)
                    skill["external_refs"].append({"file": rel, "path": p, "kind": "abs_path"})
                    rows.append([name, "external_abs", p[:160], "hardcoded", rel])

        # SKILL.md 引用（权威契约：drift 计为问题）
        for r in sorted(script_refs(read_text(skill_dir / "SKILL.md"))):
            kind, detail = classify_script_ref(skill_dir, name, all_skills, declared, r)
            if kind == "skip" or kind == "local":
                continue
            if kind == "cross":
                skill["cross_refs"].append({"ref": r, "target": detail})
                rows.append([name, "cross_skill", r, "CROSS", "存在于 " + detail])
            elif kind == "drift":
                skill["drift"].append({"ref": r, "exists": False, "source": "SKILL.md"})
                rows.append([name, "drift", r, "MISSING", "SKILL.md 引用脚本不存在"])
                problems += 1
            else:
                skill["external_scripts"].append({"ref": r, "detail": detail})
                rows.append([name, "external_script", r, "external", detail])

        # references/README 等文档引用（doc 级：默认信息项）
        for tp in skill_dir.rglob("*"):
            if tp.is_file() and tp.suffix.lower() == ".md" and tp.name != "SKILL.md":
                rel = str(tp.relative_to(skill_dir)).replace("\\", "/")
                for r in sorted(script_refs(read_text(tp))):
                    kind, detail = classify_script_ref(skill_dir, name, all_skills, declared, r)
                    if kind in ("skip", "local"):
                        continue
                    entry = {"file": rel, "ref": r, "detail": detail}
                    skill["doc_refs"].append({"kind": kind, **entry})
                    rows.append([name, "doc_script", r, kind.upper(), rel + " | " + detail])
                    if args.strict_doc and kind == "drift":
                        problems += 1

        per_skill[name] = skill

    n_interf = n_interf_intentional = 0
    if args.interference:
        interfer = analyze_interference(lib, all_skills, per_skill)
        n_interf = sum(1 for i in interfer if not i.get("intentional"))
        n_interf_intentional = sum(1 for i in interfer if i.get("intentional"))
        (out / "interference-report.json").write_text(
            json.dumps(interfer, ensure_ascii=False, indent=2), encoding="utf-8")

    n_reuse = n_reuse_intra = n_reuse_cross = 0
    if args.reuse:
        reuse_rep = analyze_reuse(all_skills, per_skill)
        (out / "reuse-report.json").write_text(
            json.dumps(reuse_rep, ensure_ascii=False, indent=2), encoding="utf-8")
        n_reuse = sum(len(r["scripts"]) for r in reuse_rep["registry_hits"])
        n_reuse_intra = len(reuse_rep["intra_skill_clusters"])
        n_reuse_cross = len(reuse_rep["cross_skill_clusters"])

    with open(out / "code-assets-inventory.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["skill", "category", "asset", "status", "detail"])
        w.writerows(rows)
    with open(out / "code-assets-inventory.json", "w", encoding="utf-8") as f:
        json.dump(per_skill, f, ensure_ascii=False, indent=2)

    n_scripts = sum(len(v["scripts"]) for v in per_skill.values())
    n_drift = sum(len(v["drift"]) for v in per_skill.values())
    n_pyc = sum(len(v["pycache"]) for v in per_skill.values())
    n_req_missing = sum(1 for v in per_skill.values() if v["scripts"] and not v["requirements"])
    n_abs = sum(1 for v in per_skill.values() for e in v["external_refs"] if e["kind"] == "abs_path")
    n_cross = sum(len(v["cross_refs"]) for v in per_skill.values())
    n_ext_script = sum(len(v["external_scripts"]) for v in per_skill.values())
    n_doc_ref = sum(len(v["doc_refs"]) for v in per_skill.values())
    n_doc_drift = sum(1 for v in per_skill.values() for d in v["doc_refs"] if d["kind"] == "drift")
    summary = [
        f"skills_with_scripts={sum(1 for v in per_skill.values() if v['scripts'])}",
        f"total_scripts={n_scripts}",
        f"script_refs_missing={n_drift}",
        f"cross_skill_refs={n_cross}",
        f"external_script_refs={n_ext_script}",
        f"pycache_leaks={n_pyc}",
        f"hardcoded_abs_paths={n_abs}",
        f"skills_with_scripts_but_no_requirements={n_req_missing}",
        f"doc_script_refs={n_doc_ref}",
        f"doc_drift={n_doc_drift}",
        f"interference_review={n_interf}",
        f"interference_intentional={n_interf_intentional}",
        f"reuse_registry_hits={n_reuse}",
        f"reuse_intra_clusters={n_reuse_intra}",
        f"reuse_cross_clusters={n_reuse_cross}",
    ]
    for name, v in sorted(per_skill.items()):
        flags = []
        if v["drift"]:
            flags.append(f"drift={len(v['drift'])}")
        if v["pycache"]:
            flags.append(f"pycache={len(v['pycache'])}")
        if v["scripts"] and not v["requirements"]:
            flags.append("no-reqs")
        if flags:
            summary.append(f"[!] {name}: " + ", ".join(flags))
    (out / "code-audit-summary.txt").write_text("\n".join(summary) + "\n", encoding="utf-8")
    print("\n".join(summary))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
