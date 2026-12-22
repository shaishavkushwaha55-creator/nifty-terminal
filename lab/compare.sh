#!/bin/bash
# compare.sh <lab> [engine before]: the same measurement before and after, side by side
cd ${V:-/home/claude/v3e}; rm -f /tmp/$1.txt; [ -n "$SKIP" ] || ENGINE=${2:-/tmp/engine_before.ts} npx vitest run -c lab/vitest.config.ts $1 2>&1 | grep -E "rror|FAIL" | head -5; [ -n "$SKIP" ] && cp /tmp/$1.base /tmp/$1.txt; [ -n "$SKIP" ] || cp /tmp/$1.txt /tmp/$1.base; npx vitest run -c lab/vitest.config.ts $1 2>&1 | grep -E "rror|FAIL" | head -5
python3 - /tmp/$1.txt <<'PY'
import json,sys
t=open(sys.argv[1]).read().strip(); dec=json.JSONDecoder(); L=[]
while t: o,n=dec.raw_decode(t); L.append(o); t=t[n:].lstrip()
def show(k,a,b,pad=''):
    if isinstance(a,dict) and isinstance(b,dict) and len(json.dumps(a))>70:
        print(pad+k)
        for x in list(dict.fromkeys(list(a)+list(b))): show(str(x),a.get(x),b.get(x),pad+'   ')
    else: print((pad+k).ljust(26), json.dumps(a,ensure_ascii=False).ljust(58), json.dumps(b,ensure_ascii=False))
for k in L[0]: show(k,L[0][k],L[-1].get(k))
PY
