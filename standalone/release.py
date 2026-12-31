"""Read-only release checks. No cloning, fetching, merging, tagging or publishing."""
import json
import os
from pathlib import Path
import subprocess
import sys


def files(root):
    return {p.relative_to(root).as_posix():p for p in root.rglob('*')
            if not p.is_symlink() and p.is_file()}


def review(root, project, repo, base, tip):
    if project not in ('firewalla','firerouter'):
        sys.exit('Choose firewalla or firerouter')
    repo = str(Path(repo).resolve(strict=True))
    def git(*args):
        env = dict(PATH=os.environ['PATH'], GIT_NO_LAZY_FETCH='1', GIT_ALLOW_PROTOCOL='',
                   GIT_TERMINAL_PROMPT='0', GIT_OPTIONAL_LOCKS='0')
        return subprocess.check_output(['git','--no-replace-objects','-C',repo,*args],env=env,timeout=60)
    commits = [git('rev-parse','--verify','--end-of-options',ref+'^{commit}').decode().strip()
               for ref in (base,tip)]
    git('merge-base','--is-ancestor',*commits)
    changed = git('diff','--name-only','-z','--no-ext-diff','--no-textconv','--no-renames',*commits,'--')
    paths = set(map(os.fsdecode,changed.split(b'\0')[:-1]))
    staged = files(root / 'firerouter' if project=='firerouter' else root)
    if project=='firewalla':
        staged = {k:v for k,v in staged.items() if not k.startswith('firerouter/')}
    overlap = sorted(paths.intersection(staged))
    print(project, *commits, 'changed',len(paths),'packaged',len(overlap))
    for name in overlap:
        print(json.dumps(name))
    print('Review new dependencies and renamed paths separately. No files merged.')


def compare(root, installed):
    mismatches = []
    for name,path in files(root).items():
        if not (name.endswith(('.js','.py','.sh','.service','.timer','.socket','.zeek')) or
                name=='scripts/NODE_MODULES_REVISION.gold'):
            continue
        target = installed/name
        if (target.is_symlink() or not target.is_file() or not target.resolve().is_relative_to(installed)
                or target.stat().st_size!=path.stat().st_size or target.read_bytes()!=path.read_bytes()):
            mismatches.append(name)
    if mismatches:
        sys.exit('Installed source differs from candidate: '+', '.join(sorted(mismatches)))
    print('Installed scripts, unit sources and dependency pin match the candidate.')


if __name__=='__main__':
    root = Path(__file__).resolve().parents[1]
    if len(sys.argv)==2 and sys.argv[1]=='compare':
        compare(root,Path('/opt/firewalla'))
    elif len(sys.argv)==6 and sys.argv[1]=='review':
        try:
            review(root,*sys.argv[2:])
        except (OSError,subprocess.SubprocessError):
            sys.exit('Use a complete local repository and commits with BASE ancestral to TIP.')
    else:
        sys.exit('Expected compare or review PROJECT REPO BASE TIP')
