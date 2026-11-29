# Tune per-level HP multipliers so the solver needs about `target` shots, then set star limits.
# Run on the host: python3 tools/tune-levels.py [NN ...]
import json, os, re, subprocess, sys
ROOT = os.path.join(os.path.dirname(__file__), '..')
TUNE = os.path.join(ROOT, 'tools', 'levels-tune.json')
mult = json.load(open(TUNE)) if os.path.exists(TUNE) else {}

def gen(nn): subprocess.run(['python3', 'tools/levels-src.py', nn], cwd=ROOT, check=True, capture_output=True)
def solve(nn):
    r = subprocess.run(['./build.sh', 'npm', 'run', 'solve', '--', nn], cwd=ROOT, capture_output=True, text=True)
    m = re.search(r'cleared in (\d+) shots', r.stdout)
    return int(m.group(1)) if m else None

levels = sys.argv[1:] or [f'{i:02d}' for i in range(1, 21)]
for nn in levels:
    i = int(nn)
    path = os.path.join(ROOT, 'src', 'levels', f'{nn}.json')
    target = 4 + (i - 1) * 6 // 19          # 4 .. 10
    lo, hi, best = 0.3, 6.0, None
    for _ in range(9):
        m = round((lo + hi) / 2, 3)
        mult[nn] = m; json.dump(mult, open(TUNE, 'w'), indent=2, sort_keys=True); gen(nn)
        shots = solve(nn)
        if shots is not None and shots <= target:
            best, lo = (m, shots), m
        else:
            hi = m
    if not best:
        print(nn, 'UNSOLVABLE at any multiplier'); continue
    mult[nn] = best[0]; json.dump(mult, open(TUNE, 'w'), indent=2, sort_keys=True); gen(nn)
    shots = solve(nn)
    d = json.load(open(path))
    d['stars'] = dict(three=shots, two=shots + 2 + i // 7)
    json.dump(d, open(path, 'w'), indent=2); open(path, 'a').write('\n')
    print(f'{nn}: x{best[0]} → solver {shots} shots (target {target}); stars {d["stars"]}', flush=True)
