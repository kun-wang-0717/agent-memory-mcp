# -*- coding: utf-8 -*-
"""把 dialog_code_registry 生成的登记草稿提升为正式登记表（code-registry/）。

用法:
  python -B -X utf8 scripts/promote_dialog_registry.py --draft <scan.json> --project <项目名> --slug <文件名> --out <目录>

产出:
  <out>/<slug>.registry.json   正式登记表（机读，含 status/registered）
  <out>/<slug>.cleanup.md      备份清理清单（人读，含 dry-run 脚本；不实际删除）
"""
import argparse, io, json, os, re
from datetime import date

def slugify(name):
    s = re.sub(r'[^0-9A-Za-z\u4e00-\u9fff]+', '-', name).strip('-')
    return s.lower() if s else 'project'

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--draft', required=True)
    ap.add_argument('--project', required=True)
    ap.add_argument('--slug', default=None, help='输出文件名（默认由 project 自动生成）')
    ap.add_argument('--out', required=True)
    ap.add_argument('--registered', default=date.today().isoformat())
    ap.add_argument('--approved-by', default='user', help='批准人（人工核验许可，Agent 不得自我批准）')
    ap.add_argument('--approved-note', default='对话确认批准（登记上传）')
    ap.add_argument('--approved-at', default=date.today().isoformat())
    args = ap.parse_args()

    with io.open(args.draft, 'r', encoding='utf-8') as f:
        scan = json.load(f)

    entries = []
    cat_stats = {}
    for e in scan['registry_draft']:
        cat = e.get('category', 'module')
        status = 'archived' if cat == 'oneoff' else 'active'
        entry = {
            'path': e['path'],
            'category': cat,
            'reusable_functions': len(e.get('functions', [])),
            'functions': e.get('functions', []),
            'how': e.get('how', ''),
            'status': status,
            'registered': args.registered,
            'approved': {'by': args.approved_by, 'at': args.approved_at, 'note': args.approved_note},
        }
        entries.append(entry)
        cat_stats[cat] = cat_stats.get(cat, 0) + 1

    entries.sort(key=lambda x: (x['category'], x['path']))
    active = sum(1 for e in entries if e['status'] == 'active')
    archived = sum(1 for e in entries if e['status'] == 'archived')

    registry = {
        'schema_version': '1.1',
        'project': args.project,
        'project_path': scan.get('workspace', ''),
        'source': args.draft,
        'generated': args.registered,
        'approval': {'by': args.approved_by, 'at': args.approved_at, 'note': args.approved_note,
                     'log': 'code-registry/APPROVAL_LOG.md'},
        'stats': {
            'total': len(entries),
            'active': active,
            'archived': archived,
            'by_category': cat_stats,
        },
        'entries': entries,
    }

    slug = args.slug or slugify(args.project)
    os.makedirs(args.out, exist_ok=True)
    reg_path = os.path.join(args.out, slug + '.registry.json')
    with io.open(reg_path, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(registry, f, ensure_ascii=False, indent=2)
        f.write('\n')

    # ---- cleanup.md ----
    clean = scan.get('cleanup_suggestions', [])
    ws = scan.get('workspace', '')
    lines = []
    lines.append('# 对话代码清理清单 — %s' % args.project)
    lines.append('')
    lines.append('> 生成日期：%s　｜　依据：`dialog_code_registry.py` 扫描' % args.registered)
    lines.append('> 删除前必须先确认目标项目 git 基线已提交（0 提交时删除不可恢复）；本清单不实际删除文件。' % args.registered)
    lines.append('> **本清单只列出建议，不实际删除文件。** 确认后执行下方 dry-run / 删除脚本。')
    lines.append('')
    lines.append('## 建议清理（%d 个 backup）' % len(clean))
    lines.append('')
    lines.append('| # | 相对路径 | 理由 |')
    lines.append('|---| --- | --- |')
    for i, p in enumerate(clean, 1):
        base = os.path.basename(p)
        lines.append('| %d | `%s` | 迭代备份（`%s`），git 基线提交后可恢复 |' % (i, p, base))
    lines.append('')
    lines.append('## 执行方式（先 dry-run 预览，再实际删除）')
    lines.append('')
    lines.append('```powershell')
    lines.append('# 1) 预览将删除的文件（dry-run，不删）')
    lines.append('$files = @(')
    for p in clean:
        lines.append('  "%s",' % p.replace('\\', '/'))
    lines.append(')')
    lines.append('$ws = "%s"' % ws)
    lines.append('foreach ($f in $files) { $full = Join-Path $ws ($f -replace "/", "\\"); if (Test-Path -LiteralPath $full) { Write-Host "WOULD DELETE: $full" } else { Write-Host "MISSING: $full" } }')
    lines.append('')
    lines.append('# 2) 确认无误后执行（破坏性操作；先确认 git status 干净）')
    lines.append('# $files | ForEach-Object { $f2 = $_ -replace "/", "\\"; Remove-Item -LiteralPath (Join-Path $ws $f2) -Force }')
    lines.append('```')
    lines.append('')
    lines.append('> 提示：删除前请确认 `git status` 干净；删除后如需恢复，对应非 `.bak` 版本在 git 历史中（`git log -- <原文件>`）。')
    clean_path = os.path.join(args.out, slug + '.cleanup.md')
    with io.open(clean_path, 'w', encoding='utf-8', newline='\n') as f:
        f.write('\n'.join(lines) + '\n')

    print('registry :', reg_path, '(%d entries, active=%d archived=%d)' % (len(entries), active, archived))
    print('cleanup  :', clean_path, '(%d files)' % len(clean))

if __name__ == '__main__':
    main()
