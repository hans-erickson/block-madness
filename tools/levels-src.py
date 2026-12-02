# Source of truth for the 50 campaign levels; writes src/levels/NN.json.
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
lv('Line Lasers', 3, 5, [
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
  '. 5 . 4 . 5 .',
  '4 s2 4 . 4 s2 4',
  '. 4 . 4 . 4 .'], 'Vines grow into empty space when a neighbor breaks.')
lv('Crossfire', 5, 5, [
  'c7 c7 7 b3/7 7 c7 c7',
  '. L- . 6 . . .',
  '6 + 6 . 6 + 6',
  '. . 5 L| 5 . .'], 'Set off bombs, lasers, and chains together for big combos.', bombBlast=5)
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
  spiders=[dict(atShot=1, col=3, webHp=6), dict(atShot=2, col=6, webHp=6), dict(atShot=4, col=0, webHp=8)])
lv('Madness', 8, 5, [
  '3 3 3 3 3 3 3',
  '3 3 3 3 3 3 3',
  '. + . 3 . + .',
  '2 2 2 2 2 2 2',
  '2 2 . . . 2 2'], 'Quick combos fill the madness meter. Here, Meteor madness sends your balls smashing straight through blocks.')
lv('Elements', 7, 5, [
  '10 10 10 10 10 10 10',
  '. f3 . i3 . w3 .',
  'h5 . 8 + 8 8 s4',
  '. 7 . . . 7 .'], 'Symbol blocks change the balls that hit them: fire sets blocks burning, ice makes them brittle, and weight smashes through.')
lv('Web and Fire', 8, 5, [
  '10 10 b3/10 10 b3/10 10 10',
  '9 . 9 . 9 . 9',
  '. + . 7 . + .',
  '8 L- . 8 . L- 8'], 'Bombs and lasers tear through webs too.',
  spiders=[dict(atShot=2, col=1, webHp=8), dict(atShot=5, col=5, webHp=8)])
lv('Through the Looking', 8, 5, [
  '11 11 11 11 11 11 11',
  'Pa p8 . c9 . p8 Pa',
  '. + c9 c9 c9 + .',
  '9 O . . . O 9'], '',
  spiders=[dict(atShot=3, col=3, webHp=10)])
lv('Gauntlet', 9, 5, [
  '12 h6 12 12 12 h6 12',
  '. 11 . b4/8 . 11 .',
  's4 . + . + . s4',
  '10 # 10 9 10 # 10',
  '. 9 . . . 9 .'], '',
  walls=[dict(row=4, col=0, len=1, range=[0, 6])],
  spiders=[dict(atShot=4, col=2, webHp=10)])
lv('Block Madness', 10, 5, [
  '14 c12 c12 b4/12 c12 c12 14',
  'Pa h8 . O . h8 Pb',
  '12 . p10 L| p10 . 12',
  '. + s4 9 s4 + .',
  'Pb 11 . . . 11 Pa'], 'Everything at once. Good luck.',
  spiders=[dict(atShot=2, col=0, webHp=10), dict(atShot=5, col=6, webHp=10)])

# --- Levels 21–50: advanced mechanics (DEC-016). Focus levels: mutual 21, push 23, vertical walls 25,
# rotating madness 27, multi-madness 29; then combinations with rising difficulty. ---
V = lambda col, row, ln, lo, hi, **k: dict(axis='v', col=col, row=row, len=ln, range=[lo, hi], **k)
H = lambda row, col, ln, lo, hi, **k: dict(row=row, col=col, len=ln, range=[lo, hi], **k)
S = lambda at, col, web=8, **k: dict(atShot=at, col=col, webHp=web, **k)

lv('Second Wind', 6, 5, [
  '4 4 4 4 4 4 4',
  '3 3 . 3 . 3 3',
  '. + 3 3 3 + .',
  '2 2 . . . 2 2'], 'Mutual madness! Once the gold meter fills, you get a second volley: aim and release while your balls are in flight.')
lv('Webslinger', 7, 5, [
  '6 6 6 6 6 6 6',
  '5 . 5 . 5 . 5',
  '. + . 5 . + .',
  '4 4 . . . 4 4'], 'Small green spiders scurry fast but hold only two balls. Save a second volley for tearing open webs.',
  spiders=[S(1, 1, 7, type='small'), S(3, 5, 7)])
lv('Uplift', 6, 4, [
  '5 5 5 5 5 5 5',
  '4 . 4 . 4 . 4',
  '4 . 4 . 4 . 4',
  '. u3 . u3 . u3 .',
  '3 + . . . + 3'], 'Arrow blocks charge your ball. The next block it hits gets pushed up, along with everything stacked on top of it.')
lv('Rising Vines', 7, 4, [
  '6 6 6 6 6 6 6',
  '5 s3 5 . 5 s3 5',
  '. 5 . u4 . 5 .',
  '5 . 5 + 5 . 5',
  '. u3 . 4 . u3 .'], 'Push the pile up to buy time, but watch the vines.')
lv('Elevator', 7, 5, [
  '7 7 7 . 7 7 7',
  '6 6 . . . 6 6',
  '. + 6 . 6 + .',
  '5 5 5 . 5 5 5'], 'Some walls ride up and down. Time your shots through the gaps.',
  walls=[V(3, 1, 2, 1, 7)])
lv('Crossroads', 8, 5, [
  '8 8 8 . 8 8 8',
  '7 . 7 . 7 . 7',
  '. + . . . + .',
  '7 7 . . . 7 7',
  '. 6 6 . 6 6 .'], 'One wall slides sideways. The other rides up and down.',
  walls=[H(3, 0, 2, 0, 5), V(3, 5, 2, 4, 7)])
lv('Roulette', 8, 4, [
  '6 6 6 6 6 6 6',
  '5 5 . 5 . 5 5',
  '. + 5 5 5 + .',
  '4 4 4 . 4 4 4',
  '3 . 3 . 3 . 3'], 'Rotating madness: the meter changes type every time it refills. Its color shows what is coming.')
lv('Wheel of Fortune', 8, 5, [
  '8 8 8 . 8 8 8',
  'Pa . 7 O 7 . Pb',
  '. + . 7 . + .',
  'Pb 6 . . . 6 Pa'], '')
lv('Double Trouble', 8, 4, [
  '7 7 7 7 7 7 7',
  '6 . 6 6 6 . 6',
  '. + . . . + .',
  '5 5 5 . 5 5 5',
  '4 . . 4 . . 4'], 'Multi-madness: two meters, two kinds of madness. When both are full, your next shot gets both.')
lv('Twin Engines', 9, 5, [
  '9 9 9 9 9 9 9',
  '8 . 8 . 8 . 8',
  '. . . . . . .',
  '. + 7 7 7 + .',
  '6 6 . . . 6 6'], '',
  walls=[H(7, 0, 2, 0, 5)])
lv('Push and Shove', 9, 4, [
  '8 8 b4/8 8 8 b4/8 8',
  '7 . 7 . 7 . 7',
  '7 u4 7 + 7 u4 7',
  '. 6 . 6 . 6 .',
  '5 . u3 . u3 . 5'], '', bombBlast=5)
lv('Spider Lift', 9, 5, [
  '9 9 9 9 9 9 9',
  '8 8 . 8 . 8 8',
  '. u4 8 + 8 u4 .',
  '7 7 . 7 . 7 7'], '',
  spiders=[S(1, 3, 8), S(4, 0, 8)])
lv('Lockstep', 10, 5, [
  'c8 . c8 c8 c8 . c8',
  '8 . 8 + 8 . 8',
  'c7 . c7 . c7 . c7',
  '7 . 7 7 7 . 7',
  '6 . . 6 . . 6'], '',
  walls=[V(1, 2, 2, 1, 7), V(5, 6, 2, 1, 7)])
lv('Firewall', 10, 5, [
  '10 10 10 . 10 10 10',
  'f4 . 9 . 9 . i4',
  '. + . . . + .',
  '9 w4 9 . 9 h5 9',
  '8 . 8 . 8 . 8'], '',
  walls=[V(3, 1, 2, 1, 7)])
lv('Hall of Mirrors', 10, 5, [
  '10 10 Pa 10 Pb 10 10',
  '9 O . 9 . O 9',
  '. + 9 . 9 + .',
  'Pb 8 . O . 8 Pa',
  '8 . 8 . 8 . 8'], '')
lv('Overclock', 10, 5, [
  '11 11 11 11 11 11 11',
  '10 L- 10 . 10 10 10',
  '. u5 . L| . u5 .',
  '9 9 9 + 9 9 9',
  '8 . u4 . u4 . 8'], '')
lv('Hard Shell', 10, 5, [
  '12 h6 12 h6 12 h6 12',
  '# 11 # 11 # 11 #',
  '. u5 . + . u5 .',
  'h5 10 h5 . h5 10 h5',
  '9 . 9 . 9 . 9'], '')
lv('Spin Doctor', 11, 5, [
  '12 12 12 . 12 12 12',
  'p10 11 p10 . p10 11 p10',
  '. + . . . + .',
  '11 p9 11 . 11 p9 11',
  '10 . 10 . 10 . 10'], '',
  walls=[V(3, 1, 2, 1, 7)])
lv('Brood', 11, 5, [
  '12 12 12 12 12 12 12',
  '11 s5 11 . 11 s5 11',
  '. 11 . + . 11 .',
  '10 s4 10 . 10 s4 10',
  '. 9 . 9 . 9 .'], 'Big purple spiders take five hits, and their webs hold up to eight balls.',
  spiders=[S(1, 1, 10), S(3, 5, 10, type='large'), S(5, 3, 10)])
lv('Midpoint', 12, 5, [
  '13 c11 c11 b4/11 c11 c11 13',
  '12 . 12 . 12 L- 12',
  '. + . . . + .',
  '11 11 . . . 11 11',
  '. 10 b4/10 . b4/10 10 .'], 'Halfway through the advanced levels. Everything you have seen so far, at once.',
  bombBlast=5, walls=[H(4, 0, 2, 0, 5), V(3, 6, 1, 6, 8)])
lv('Conveyor', 12, 6, [
  '14 14 14 14 14 14 14',
  '13 u6 13 . 13 u6 13',
  '. 12 . u6 . 12 .',
  '12 12 12 + 12 12 12'], '',
  walls=[H(5, 0, 2, 0, 5), H(4, 5, 1, 0, 6, speed=72)])
lv('Glacier', 12, 5, [
  '14 14 14 14 14 14 14',
  'c12 c12 c12 . c12 c12 c12',
  '. i5 . + . w5 .',
  '13 13 i5 13 w5 13 13',
  '. 12 . . . 12 .'], '')
lv('Undertow', 12, 5, [
  '14 14 14 14 14 14 14',
  'Pa 13 . u6 . 13 Pb',
  '. + 13 . 13 + .',
  'Pb 12 u5 . u5 12 Pa',
  '11 . . 11 . . 11'], '',
  spiders=[S(2, 3, 10), S(5, 0, 10, type='small')])
lv('Pinball', 13, 5, [
  '15 15 15 . 15 15 15',
  'p12 O 14 . 14 O p12',
  '. + . . . + .',
  '13 O p12 . p12 O 13',
  '. 12 . . . 12 .'], '',
  walls=[V(3, 2, 2, 1, 7)])
lv('Magma Tower', 13, 5, [
  '16 h8 16 16 16 h8 16',
  '15 s6 15 f6 15 s6 15',
  '. 14 . + . 14 .',
  'h7 14 f6 . f6 14 h7',
  '13 . 13 . 13 . 13'], '')
lv('Gridlock', 13, 5, [
  '16 16 # . # 16 16',
  '15 . 15 . 15 . 15',
  '# u7 # . # u7 #',
  '14 . 14 . 14 . 14',
  '. 13 . . . 13 .'], '',
  walls=[V(3, 4, 2, 1, 8)])
lv('Swarm', 14, 5, [
  '16 16 b5/16 16 b5/16 16 16',
  '15 . 15 + 15 . 15',
  '. 14 . 14 . 14 .',
  '14 . b4/14 . b4/14 . 14',
  '. 13 . . . 13 .'], '', bombBlast=6,
  spiders=[S(1, 1, 10), S(2, 5, 10), S(4, 3, 12), S(6, 0, 12)])
lv('Clockwork', 14, 5, [
  'c15 c15 c15 . c15 c15 c15',
  'Pa 14 . . . 14 Pb',
  '. + 14 . 14 + .',
  'Pb c13 c13 . c13 c13 Pa',
  '13 . . . . . 13'], '',
  walls=[V(3, 5, 2, 5, 8), H(4, 0, 2, 0, 5)])
lv('Last Stand', 14, 5, [
  '17 h9 b5/17 c15 b5/17 h9 17',
  '16 s7 16 L- 16 s7 16',
  'Pa + u7 . u7 + Pb',
  '15 O p14 . p14 O 15',
  'Pb 14 . i7 . 14 Pa'], '', bombBlast=6,
  spiders=[S(2, 3, 12), S(5, 1, 12)])
lv('Total Madness', 15, 4, [
  '18 c16 c16 b5/18 c16 c16 18',
  'Pa h9 . O . h9 Pb',
  '17 . p15 L| p15 . 17',
  '. + s6 u8 s6 + .',
  'Pb 16 . . . 16 Pa',
  '15 . 15 . 15 . 15'], 'Every mechanic, and the madness never sits still. Good luck.', bombBlast=6,
  walls=[H(3, 0, 2, 0, 5)],
  spiders=[S(2, 0, 12), S(4, 6, 12), S(6, 3, 14, type='large')])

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
MADNESS = {10: 'mirror', 11: 'mirror', 12: 'mirror', 13: 'mega', 14: 'mega', 15: 'meteor', 16: 'magma',
           17: 'magma', 18: 'meteor', 19: 'mega', 20: 'mitosis',
           21: 'mutual', 22: 'mutual', 23: 'mitosis', 24: 'mirror', 25: 'mega', 26: 'meteor', 27: 'rotating',
           28: 'rotating', 29: ['mitosis', 'mirror'], 30: ['mega', 'magma'], 31: 'mutual', 32: 'rotating',
           33: ['mirror', 'mega'], 34: 'mutual', 35: ['mirror', 'mitosis'], 36: 'rotating', 37: 'mega',
           38: 'mutual', 39: ['magma', 'mitosis'], 40: 'rotating', 41: 'meteor', 42: ['mega', 'meteor'],
           43: 'mutual', 44: 'rotating', 45: ['magma', 'mirror'], 46: 'mutual', 47: 'rotating',
           48: ['mitosis', 'mega'], 49: ['mitosis', 'meteor'], 50: 'rotating'}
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
