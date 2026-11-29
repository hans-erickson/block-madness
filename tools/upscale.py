# Upscale a 7-column level design to the 15-column grid (DEC-009).
# Each old row becomes two rows; old column c covers new columns floor(c*15/7) .. floor((c+1)*15/7)-1.
# Single objects (pickups, lasers, bumpers, portals, spinner hosts, push blocks, bombs) stay single:
# they occupy the patch's top-left cell; spinner hosts / push blocks fill the rest of the patch with
# standard blocks of the same HP, other singles leave it empty.
import re

OLD, NEW = 7, 15
SINGLE_EMPTY = re.compile(r'^(\+|L-|L\||O|P[a-z])$')
SINGLE_HOST = re.compile(r'^([pu])(\d+)$')
# A bomb stays single (DEC-013): `bN/M` = bomb with HP N, the rest of its patch standard blocks with HP M.
BOMB = re.compile(r'^b(\d+)(?:/(\d+))?$')

def span(c):
    return range(c * NEW // OLD, (c + 1) * NEW // OLD)

def upscale_rows(rows):
    out = []
    for row in rows:
        toks = row.split()
        assert len(toks) == OLD, row
        top, bot = ['.'] * NEW, ['.'] * NEW
        for c, t in enumerate(toks):
            cols = list(span(c))
            if t == '.':
                continue
            if SINGLE_EMPTY.match(t):
                top[cols[0]] = t
                continue
            b = BOMB.match(t)
            if b:
                for k in cols:
                    top[k] = bot[k] = b.group(2) or b.group(1)
                top[cols[0]] = f'b{b.group(1)}'
                continue
            m = SINGLE_HOST.match(t)
            fill = m.group(2) if m else t
            for k in cols:
                top[k] = fill
                bot[k] = fill
            if m:
                top[cols[0]] = t
        out += [' '.join(top), ' '.join(bot)]
    return out

def upscale_level(d):
    d = dict(d)
    d['rows'] = upscale_rows(d['rows'])
    d['lowestRow'] = d['lowestRow'] * 2
    if 'walls' in d:
        up = lambda w, c: min(NEW - w['len'] * 2, c * NEW // OLD)
        sp = lambda w: {'speed': w['speed']} if 'speed' in w else {}
        mid = lambda c: list(span(c))[len(span(c)) // 2]
        # Horizontal walls sit in the top row of their sketch row's pair; vertical walls (axis "v") take the
        # middle column of their sketch column and twice the rows (bottom row r → 2r).
        d['walls'] = [dict(axis='v', row=w['row'] * 2, col=mid(w['col']), len=w['len'] * 2,
                           range=[w['range'][0] * 2, w['range'][1] * 2], **sp(w)) if w.get('axis') == 'v' else
                      dict(row=w['row'] * 2 + 1, col=up(w, w['col']), len=w['len'] * 2,
                           range=[up(w, w['range'][0]), up(w, w['range'][1])], **sp(w))
                      for w in d['walls']]
    if 'spiders' in d:
        d['spiders'] = [dict(s, col=s['col'] * NEW // OLD + 1) for s in d['spiders']]
    return d

if __name__ == '__main__':
    import json, sys
    for p in sys.argv[1:]:
        d = json.load(open(p))
        json.dump(upscale_level(d), open(p, 'w'), indent=2)
        open(p, 'a').write('\n')
        print('upscaled', p)
