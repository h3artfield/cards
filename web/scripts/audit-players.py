"""Offline aggregate checks, no model loading, writes only opt-in local aggregate exports. Run from web with python -B scripts/audit-players.py."""
from collections import Counter
from pathlib import Path
import json
import hashlib
import argparse
import re

web = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('root', type=Path, nargs='?', default=web.parent.parent / 'players')
parser.add_argument('--clock', action='store_true', help='Scan full traces for applied house-rule damage.')
parser.add_argument('--export', action='store_true', help='Save local aggregate history and clock match IDs.')
args = parser.parse_args()
if args.export and not args.clock:
    parser.error('Pass --clock to classify games before export')
root = args.root


def rows(rel):
    with (root / rel).open(encoding='utf-8-sig') as source:
        for line in source:
            if line.strip():
                yield json.loads(line)


def digest(x):
    return hashlib.sha256(json.dumps(x, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()).hexdigest()


def norm(name):
    return name.split('|')[0].split(' // ')[0].casefold().replace('’', "'").strip()


def parsed(lines):
    cards = Counter()
    for line in lines:
        if line.strip() and not line.startswith(('[', 'Name=')):
            if not re.match(r'^\d+x? ', line.strip()):
                raise RuntimeError(line[:35])
            qty, name = line.strip().split(' ', 1)
            cards[norm(name)] += int(qty.rstrip('x'))
    return cards


games = list(rows('league/results.jsonl'))
rejects = list(rows('league/invalid.jsonl'))
invalid = {row.get('run') for row in rejects}
interrupts = {row.get('run') for row in rows('league/interrupted.jsonl')}
valid = {row['matchId'] for row in games}
print('Ledger', len(games), 'unique games', len(valid), 'unique seeds', len({r['seed'] for r in games}),
      'invalid entries', len(rejects), 'interrupted entries', len(interrupts), 'overlap', len(valid & (invalid | interrupts)))
print('Brackets', Counter(g['bracket'] for g in games), 'conditions', Counter(g['winCondition'] for g in games),
      'draws', sum(g['draw'] for g in games), 'seats', Counter(len(g['seats']) for g in games))
played = Counter(s['deck'] for g in games for s in g['seats'])
print('Decks played', len(played), '1-3 appearances', sum(v <= 3 for v in played.values()), 'most', max(played.values()),
      'commanders', len({s['commander'] for g in games for s in g['seats']}))
print('Invalid error families', Counter(r['error'].split(':')[0][:35] for r in rejects).most_common(6))


def decisions(path):
    ids = Counter()
    kinds = Counter()
    for row in rows(path):
        meta = row.get('meta', {})
        key = meta.get('id', '')
        if key and re.fullmatch(r'[\da-f-]{36}:\d+', str(key)):
            ids[key] += 1
            kinds[meta.get('kind')] += 1
    if path == 'teach/sft.jsonl':
        print('Ledger decision counts', Counter(row['meta']['kind'] for row in rows(path)
              if row['meta']['id'].split(':')[0] in valid).most_common(8))
    matches = Counter(k.split(':')[0] for k in ids)
    print(path, 'rows', sum(ids.values()), 'unique IDs', len(ids), 'matches', len(matches),
          'outside ledger', sum(v for k, v in matches.items() if k not in valid),
          'invalid IDs', sum(v for k, v in matches.items() if k in invalid), 'mulligans', kinds['mulligan'])
    return set(ids), set(matches)


labels, labelled = decisions('teach/sft.jsonl')
train, trained = decisions('teach/qwen38/train_sft.jsonl')
exam, tested = decisions('teach/train_mix/eval_decisions.jsonl')
print('Train/exam overlaps', len(train & exam), 'IDs', len(trained & tested), 'matches',
      sum(k.split(':')[0] in trained for k in exam), 'exam decisions from training matches')

saved = json.loads((web / '.cache/local-playtests/lists.json').read_text('utf-8-sig'))
saved_lists = []
for deck in saved:
    cards = Counter()
    for card in deck['cards']:
        cards[norm(card['name'])] += int(card.get('quantity') or 1)
    saved_lists.append((cards, sorted(norm(c['name']) for c in deck['cards'] if c.get('isCommander'))))
print('Saved lists', len(saved_lists), 'sizes', Counter(sum(c.values()) for c, _ in saved_lists))


def overlap(name, decks):
    same = Counter()
    for cards, leaders in saved_lists:
        options = [d for d, c in decks if c == leaders]
        if not options:
            continue
        shared = max(sum((cards & d).values()) for d in options)
        same['leader'] += 1
        same['>=90 shared'] += int(shared >= 90)
        same['exact'] += int(cards in options)
        same['max shared'] = max(same['max shared'], shared)
    print(name, len(decks), dict(same))


pool = {}
leaders = {}
hashes = {}
for p in (root / 'decks/pool').glob('b*/*.json'):
    info = json.loads(p.read_text('utf-8-sig'))
    leaders[p.stem] = info['commander']
    pool[p.stem] = parsed(info['decklist']), sorted(map(norm, info['commanders']))
    # lab/server.py includes mutable plan and pilot notes. Try historical note prefixes.
    notes = root / 'decks/notes' / p.name
    plan = root / 'decks/plans' / p.name
    builds = [info]
    if plan.exists():
        builds.append({**info, 'gamePlan': json.loads(plan.read_text('utf-8-sig'))})
    hashes[p.stem] = {digest(b) for b in builds}
    if notes.exists():
        texts = [n['text'] for n in json.loads(notes.read_text('utf-8-sig'))['notes']]
        for n in range(len(texts) + 1):
            hashes[p.stem].update(digest({**b, 'pilotNotes': texts[:n]}) for b in builds)
overlap('Current pool', list(pool.values()))
overlap('Played pool IDs', [pool[k] for k in played if k in pool])
library = []
for d in json.loads((root / 'decks/library/sorted.json').read_text('utf-8-sig')):
    src = root / 'decks/library/commander-deck-library-transfer' / d['decklist']
    library.append((parsed(src.read_text('utf-8-sig').splitlines()), sorted(map(norm, d['commanders']))))
overlap('Library', library)

stats = Counter()
losses = Counter()
builds = Counter()
verified = set()
exact = {k for k, v in pool.items() if v in saved_lists}
sd_matches = set()
reports = {}
for g in games:
    mid = g['matchId']
    trace = root / 'runs' / mid / 'trace.jsonl'
    if not trace.is_file():
        stats['missing trace'] += 1
        continue
    with trace.open('rb') as f:
        start = json.loads(f.readline())['data']
        f.seek(max(0, trace.stat().st_size - 16384))
        end = json.loads(f.read().splitlines()[-1])
    builds[start.get('forge_hash')] += 1
    out = end['data']
    if (end['kind'] != 'outcome' or out.get('status') != 'completed' or end['matchId'] != mid
            or start['match_id'] != mid or start['seed'] != g['seed'] or out.get('turn') != g['turns']
            or out.get('placements') != {str(s['seat']): s['place'] for s in g['seats']}):
        stats['outcome mismatch'] += 1
        continue
    stats['matched outcomes'] += 1
    if args.clock:
        if b'"kind":"sudden_death"' in trace.read_bytes():
            sd_matches.add(mid)
            stats['sudden death'] += 1
    stats['reviews'] += int((trace.parent / 'review.json').is_file())
    stats['trace bytes'] += trace.stat().st_size
    losses.update(s.get('lossReason') for s in out['players'] if not s.get('won'))
    for s in g['seats']:
        if start['deck_hashes'][s['seat']] in hashes.get(s['deck'], set()):
            verified.add(s['deck'])
            if s['deck'] in exact:
                for saved_deck, identity in zip(saved, saved_lists):
                    if identity != pool[s['deck']]:
                        continue
                    ordinal = str(saved_deck['id'])
                    if not re.fullmatch(r'[0-9]{1,3}', ordinal):
                        raise ValueError('Expected anonymized ordinal')
                    report = reports.setdefault(ordinal, {
                        'id': ordinal, 'games': 0, 'suddenDeath': 0, 'trained': 0,
                        'regularWins': 0, 'regularGames': 0, 'opponents': set()
                    })
                    report['games'] += 1
                    report['suddenDeath'] += int(mid in sd_matches)
                    report['trained'] += int(mid in trained)
                    if mid not in sd_matches:
                        report['regularGames'] += 1
                        report['regularWins'] += int(s['place'] == 1 and not g['draw'])
                    report['opponents'].update(leaders[other['deck']] for other in g['seats']
                                               if other['seat'] != s['seat'])
                stats['matched seats'] += 1
                stats['matched training seats'] += int(mid in trained)
                stats['matched sudden death seats'] += int(mid in sd_matches)
            stats['verified seats'] += 1
        else:
            stats['unverified seats'] += 1
print('Outcomes', stats, 'losses', losses, 'builds', len(builds))
overlap('Hash verified', [pool[k] for k in verified])

if args.export:
    if stats['matched outcomes'] != len(valid) or len(games) != len(valid) or valid & (invalid | interrupts):
        raise ValueError('Unverified league. Review before exporting.')
    out_dir = web / '.cache/experiments-2026'
    out_dir.mkdir(exist_ok=True, parents=True)
    history = [{**r, 'opponents': sorted(r['opponents'])} for _, r in sorted(reports.items())]
    for name, data in [('players-history', history), ('house', sorted(sd_matches))]:
        (out_dir / (name + '.json')).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
    print('History totals', {k: sum(r[k] for r in history)
                             for k in ('games', 'regularGames', 'regularWins', 'trained', 'suddenDeath')})
    regular = valid - sd_matches
    print('Regular decision counts', Counter(row['meta']['kind'] for row in rows('teach/sft.jsonl')
          if row['meta']['id'].split(':')[0] in regular).most_common(8))
