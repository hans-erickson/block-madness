# Source of truth for the 20 campaign levels; writes src/levels/NN.json.
# Designs are written on a 7-column sketch grid and upscaled to 15 columns (tools/upscale.py, DEC-009).
# Run: python3 tools/levels-src.py   (stars are filled in afterwards from solver results)
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from upscale import upscale_level
D = os.environ.get('LEVELS_OUT') or os.path.join(os.path.dirname(__file__), '..', 'src', 'levels')
L = []
def lv(name, volley, lowest, rows, hint='', **kw):
    L.append(dict(name=name, volley=volley, lowestRow=lowest, rows=rows, hint=hint, **kw))

lv('First Bounce', 3, 5, [
  '3 . 3 . 3 . 3',
  '. 2 . . . 2 .',
  '2 2 2 . 2 2 2'], 'Press and hold to aim at a point, release to fire.')
lv('Gather Up', 2, 5, [
  '4 4 . 4 . 4 4',
  '. + . 3 . + .',
  '3 . 3 + 3 . 3',
  '. 2 . . . 2 .'], 'Green rings add a ball to every shot after this one.')
lv('Iron Rows', 4, 5, [
  '5 5 5 5 5 5 5',
  '# . # . # . #',
  '. 4 + 4 + 4 .',
  '3 . . 3 . . 3'], 'Steel never breaks — and you never need to break it.')
lv('Kaboom', 4, 5, [
  '6 6 6 6 6 6 6',
  '6 b3/6 6 . 6 6 6',
  '. + . 5 . + .',
  '5 5 5 5 5 b3/5 5',
  '4 . 4 b3/4 4 . 4'], 'Bombs damage every block within two cells, and the closest ones most.', bombBlast=5)
lv('Line Lasers', 4, 5, [
  '7 7 7 7 7 7 7',
  '6 L- 6 . 6 6 6',
  '6 6 L| 6 . 6 6',
  '. + 5 L- 5 + .'], 'Each ball through a laser hits its whole row or column.')
lv('Chain Gang', 5, 5, [
  'c6 c6 c6 . 6 6 6',
  '. . c6 . . + .',
  '6 . c6 c6 c6 . 6',
  '. 5 . + . 5 .'], 'Breaking a linked block damages every other block in its chain.')
lv('Tough Crowd', 5, 5, [
  'h4 5 h4 5 h4 5 h4',
  '. + . h3 . + .',
  '4 h3 4 . 4 h3 4',
  '. . 3 . 3 . .'], 'Armored blocks harden whenever a neighbor breaks.')
lv('Overgrowth', 6, 5, [
  '5 5 5 5 5 5 5',
  '5 s3 5 . 5 s3 5',
  '. 5 . + . 5 .',
  '4 s2 4 . 4 s2 4',
  '. 4 . 4 . 4 .'], 'Vines grow into empty space when a neighbor breaks.')
lv('Echo Shot', 5, 5, [
  '7 7 7 7 7 7 7',
  '. . . t2 . . .',
  '6 + 6 . 6 + 6',
  '. . 5 . 5 . .'], 'Break a green chevron to fire again mid-shot — or keep it for a free turn.')
lv('Spin Cycle', 6, 5, [
  '7 7 7 7 7 7 7',
  '. p5 . 6 . p5 .',
  '6 . + . + . 6',
  '. 5 . p4 . 5 .'], 'Some blocks hide spinners that scatter your balls.')
lv('Bumper Crop', 6, 5, [
  '8 8 8 8 8 8 8',
  '. O . 7 . O .',
  '7 . + O + . 7',
  '. 6 . . . 6 .'], 'Bumpers bounce balls in new directions.')
lv('Wormholes', 6, 5, [
  '8 8 8 . 8 8 8',
  'Pa . 8 . 8 . Pb',
  '. + . # . + .',
  'Pb . 6 . 6 . Pa'], 'A ball entering a portal leaves its twin.')
lv('Shifting Walls', 7, 5, [
  '9 9 9 9 9 9 9',
  '8 . + . + . 8',
  '. . . . . . .',
  '7 . 7 . 7 . 7'], 'Walls slide back and forth while your balls are in flight.',
  walls=[dict(row=6, col=1, len=2, range=[1, 4])])
lv('Eight Legs', 6, 4, [
  '9 9 9 9 9 9 9',
  '8 . 8 . 8 . 8',
  '. + . 8 . + .',
  '7 . 7 . 7 . 7'], 'Spiders take three hits. Left alone, they web the first gap they find, and webs trap balls.',
  spiders=[dict(atShot=1, col=3, webHp=6, capture=2), dict(atShot=2, col=6, webHp=6, capture=2), dict(atShot=4, col=0, webHp=8, capture=2)])
lv('Madness', 8, 5, [
  '3 3 3 3 3 3 3',
  '3 3 3 3 3 3 3',
  '. + . 3 . + .',
  '2 2 2 2 2 2 2',
  '2 2 . . . 2 2'], 'Quick combos fill the madness meter. Here, madness makes your balls pierce through blocks.')
lv('Elements', 7, 5, [
  '10 10 10 10 10 10 10',
  '. f3 . i3 . w3 .',
  'h5 . 8 + 8 8 s4',
  '. 7 . . . 7 .'], 'Symbol blocks change the balls that hit them: fire sets blocks burning, ice makes them brittle, and weight smashes through.')
lv('Web and Fire', 8, 5, [
  '10 10 b3/10 10 b3/10 10 10',
  '9 . 9 . 9 . 9',
  '. + . t3 . + .',
  '8 L- . 8 . L- 8'], 'Bombs and lasers tear through webs too.',
  spiders=[dict(atShot=2, col=1, webHp=8, capture=2), dict(atShot=5, col=5, webHp=8, capture=2)])
lv('Through the Looking', 8, 5, [
  '11 11 11 11 11 11 11',
  'Pa p8 . c9 . p8 Pa',
  '. + c9 c9 c9 + .',
  '9 O . . . O 9'], '',
  spiders=[dict(atShot=3, col=3, webHp=10, capture=3)])
lv('Gauntlet', 9, 5, [
  '12 h6 12 12 12 h6 12',
  '. 11 . b4/8 . 11 .',
  's4 . + . + . s4',
  '10 # 10 t3 10 # 10',
  '. 9 . . . 9 .'], '',
  walls=[dict(row=4, col=0, len=1, range=[0, 6])],
  spiders=[dict(atShot=4, col=2, webHp=10, capture=2)])
lv('Block Madness', 10, 5, [
  '14 c12 c12 b4/12 c12 c12 14',
  'Pa h8 . O . h8 Pb',
  '12 . p10 L| p10 . 12',
  '. + s4 t4 s4 + .',
  'Pb 11 . . . 11 Pa'], 'Everything at once, and the madness changes every time. Good luck.',
  spiders=[dict(atShot=2, col=0, webHp=10, capture=2), dict(atShot=5, col=6, webHp=10, capture=2)])

import re, sys
TUNE = os.path.join(os.path.dirname(__file__), 'levels-tune.json')
mult = json.load(open(TUNE)) if os.path.exists(TUNE) else {}
def scale(tok, m):
    b = re.fullmatch(r'b(\d+)(?:/(\d+))?', tok)
    if b:  # a bomb keeps its own HP; only its filler blocks scale (DEC-013)
        return f"b{b.group(1)}/{max(1, round(int(b.group(2) or b.group(1)) * m))}"
    mm = re.fullmatch(r'([a-z]?)(\d+)', tok)
    if not mm or tok.startswith('P'): return tok
    return f"{mm.group(1)}{max(1, round(int(mm.group(2)) * m))}"
# Madness type per level (DES-011); 1–9 use the default, split.
MADNESS = {10: 'mirror', 11: 'mirror', 12: 'mirror', 13: 'mega', 14: 'mega', 15: 'pierce', 16: 'inferno',
           17: 'inferno', 18: 'pierce', 19: 'mega', 20: 'cycle'}
only = sys.argv[1:]
for i, l in enumerate(L, 1):
    if only and f'{i:02d}' not in only: continue
    m = float(os.environ['LEVELS_MULT']) if os.environ.get('LEVELS_MULT') else mult.get(f'{i:02d}', 1.0)
    l = dict(l, rows=[' '.join(scale(t, m) for t in r.split()) for r in l['rows']])
    path = os.path.join(D, f'{i:02d}.json')
    old = json.load(open(path)) if os.path.exists(path) else {}
    out = dict(id=i, name=l['name'], seed=1000 + i, volley=l['volley'],
               stars=old.get('stars', dict(three=99, two=99)), lowestRow=l['lowestRow'])
    if l.get('bombBlast'): out['bombBlast'] = l['bombBlast']
    if i in MADNESS: out['madness'] = MADNESS[i]
    if l['hint']: out['hint'] = l['hint']
    out['rows'] = l['rows']
    for k in ('walls', 'spiders'):
        if k in l: out[k] = l[k]
    out = upscale_level(out)
    json.dump(out, open(path, 'w'), indent=2)
    open(path, 'a').write('\n')
print(len(L), 'levels written')
