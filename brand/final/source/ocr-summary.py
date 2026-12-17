# Reading test, part 3: counts. python brand/final/source/ocr-summary.py result.csv
import collections, csv, sys
rows = list(csv.DictReader(open(sys.argv[1], encoding='utf-8-sig')))
total, reads = collections.defaultdict(lambda: [0, 0, 0]), collections.defaultdict(collections.Counter)
for q in rows:
    for k in (q['word'], q['word'] + ' ' + q['lang'][:2]):
        s = q['text'].replace(' ', '').upper()
        t = total[k]; t[0] += 1; t[1] += s == 'DASTOVIA'; t[2] += s.startswith('D')
        reads[k][q['text']] += 1
for k, (n, exact, d) in sorted(total.items()):
    print(f'{k:16} {n:3} reads  exact {exact:3}  starts with D {d:3}  {dict(reads[k].most_common(5)) if " " in k else ""}')
