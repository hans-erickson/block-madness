# Difficulty pipeline (DEC-010, REQ-040). Run on the host: python3 tools/tune-levels.py [NN ...]
#  1. write base (×1 HP) levels to .tune-base/
#  2. tools/tune.ts picks each level's HP multiplier from the player model (parallel containers)
#  3. regenerate src/levels with the multipliers (tools/levels-tune.json)
#  4. solve each level (beam search): three stars = solver shots
#  5. measure the player model on each final level: two stars = its mean shots when it clears (at least three + 1)
import json, os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
ROOT = os.path.join(os.path.dirname(__file__), '..')
TUNE = os.path.join(ROOT, 'tools', 'levels-tune.json')
levels = sys.argv[1:] or [f'{i:02d}' for i in range(1, 51)]
run = lambda *cmd, **kw: subprocess.run(list(cmd), cwd=ROOT, capture_output=True, text=True, **kw)

os.makedirs(os.path.join(ROOT, '.tune-base'), exist_ok=True)
run('python3', 'tools/levels-src.py', env=dict(os.environ, LEVELS_OUT='.tune-base', LEVELS_MULT='1'), check=True)

with ThreadPoolExecutor(16) as ex:
    outs = list(ex.map(lambda nn: run('./build.sh', 'npx', 'tsx', 'tools/tune.ts', '.tune-base', nn).stdout, levels))
mult = json.load(open(TUNE)) if os.path.exists(TUNE) else {}
for out in outs:
    m = re.search(r'^(\d\d) ([\d.]+) (.*)$', out, re.M)
    if not m: sys.exit(f'tune failed:\n{out}')
    mult[m.group(1)] = float(m.group(2))
    print('tune', m.group(0), flush=True)
json.dump(mult, open(TUNE, 'w'), indent=2, sort_keys=True)
run('python3', 'tools/levels-src.py', check=True)

def solve(nn):
    out = run('./build.sh', 'npm', 'run', 'solve', '--', nn).stdout
    m = re.search(r'cleared in (\d+) shots', out)
    return nn, int(m.group(1)) if m else None
with ThreadPoolExecutor(16) as ex:
    for nn, shots in ex.map(solve, levels):
        if shots is None: print(nn, 'UNSOLVED by the beam search'); continue
        path = os.path.join(ROOT, 'src', 'levels', f'{nn}.json')
        d = json.load(open(path))
        d['stars'] = dict(three=shots, two=d['stars'].get('two', shots + 1))
        json.dump(d, open(path, 'w'), indent=2); open(path, 'a').write('\n')
        print(f'{nn}: x{mult[nn]} solver {shots} shots; stars {d["stars"]}', flush=True)

def model(nn):
    return nn, run('./build.sh', 'npx', 'tsx', 'tools/human.ts', nn, '--trials', '100').stdout.strip().splitlines()[-1]
with ThreadPoolExecutor(16) as ex:
    for nn, line in ex.map(model, levels):
        m = re.search(r'avg ([\d.]+) shots', line)
        path = os.path.join(ROOT, 'src', 'levels', f'{nn}.json')
        d = json.load(open(path))
        if m: d['stars']['two'] = max(d['stars']['three'] + 1, int(float(m.group(1))))
        json.dump(d, open(path, 'w'), indent=2); open(path, 'a').write('\n')
        print(line, '→ stars', d['stars'], flush=True)
