# How long an order waits when Google has one lock for everything: 1 to 3 competitions, 3 or 6 players in each, and one person who plays SIM beside them.
# Discrete events; all times in seconds and ASSUMED (nobody has measured what one step costs inside Google; the total of a request is 1.9 s on average).
# "as it is now" is Darbaan 10 and older; "documents apart, safe outside" is Darbaan 11.      Run: python3 lab/lock.py
import heapq, random, sys
def run(cups, players, hold_tick, hold_req, safe, safe_out, pre, post, look, docs_every, doc_hold, order_every, tick_ms=2.4, own=False, own_cost=0.12, docs_own=False, guard=0.08, sim_users=1, T=6*3600, seed=1):
    R=random.Random(seed); q=[]; n=0
    def at(t,f,*a):
        nonlocal n; n+=1; heapq.heappush(q,(t,n,f,a))
    j=lambda x: x*R.lognormvariate(-0.045,0.3)
    locks={}                                    # name -> [busy, waiting list]
    def L(name): return locks.setdefault(name,[False,[]])
    metaT=[0.0]*cups; safeT=[0.0]*cups; waits=[]; ages=[]; total=[]; busy=0.0
    def ask(t,name,patience,hold,then):         # then(t, got)
        k=L(name)
        if not k[0]: start(t,name,hold,then)
        else:
            e=[t+patience,hold,then,True]; k[1].append(e)
            if patience<14: at(t+patience,give,name,e)
    def give(t,name,e):
        if e[3]: e[3]=False; e[2](t,False)
    def start(t,name,hold,then):
        nonlocal busy; k=L(name); k[0]=True; h=hold(t); busy+=h if name=='x' or name[0]=='c' else 0; at(t+h,end,name,then)
    def end(t,name,then):
        k=L(name); k[0]=False; then(t,True); live=[e for e in k[1] if e[3]]; k[1][:]=live
        if live: e=live.pop(R.randrange(len(live))); k[1].remove(e); e[3]=False; start(t,name,e[1],e[2])
    name=lambda c: ('c%d'%c if own else 'x')
    extra=own_cost if own else 0
    def save_extra(c,t):
        if t-safeT[c]>60: safeT[c]=t; return 0 if safe_out else j(safe)
        return 0
    def poll(t,c,p):
        a=t+j(pre)
        def go(t):
            if t-metaT[c]>=tick_ms:
                def hold(t): return j(hold_tick)+save_extra(c,t)
                def then(t2,got):
                    if got: metaT[c]=t2
                    ages.append(t2-metaT[c]) ; at(t2+j(post)+0.3+2.5,poll,c,p)
                ask(t+extra,name(c),0.05,hold,then)
            else: ages.append(t-metaT[c]); at(t+j(look)+j(post)+0.3+2.5,poll,c,p)
        at(a,lambda t:go(t))
    def order(t,c,p):
        a=t+j(pre)
        def go(t):
            t0=t
            def hold(t): return j(hold_req)+save_extra(c,t)
            def then(t2,got): metaT[c]=t2; waits.append(t2-t0); total.append(t2-t+pre+post+0.3)
            ask(t+extra,name(c),15,hold,then)
        at(a,lambda t:go(t)); at(t+R.expovariate(1/order_every),order,c,p)
    def docget(t,who):
        if not (own or docs_own): ask(t,'x',15,lambda t:j(doc_hold),lambda t,g:None)
        elif own: ask(t,who,15,lambda t:j(doc_hold),lambda t,g:None)
        else: ask(t,'x',15,lambda t:j(guard),lambda t,g:ask(t,who,15,lambda t:j(doc_hold),lambda t,g:None))
    def simuser(t,i): docget(t+j(pre),'s%d'%i); at(t+3.5,simuser,i)
    def doc(t,c,p):
        docget(t+j(pre),'d%d.%d'%(c,p)); at(t+R.expovariate(1/docs_every),doc,c,p)
    for c in range(cups):
        for p in range(players): at(R.random()*3,poll,c,p); at(R.random()*order_every,order,c,p); at(R.random()*docs_every,doc,c,p)
    for i in range(sim_users): at(R.random()*3,simuser,i)
    while q:
        t,_,f,a=heapq.heappop(q)
        if t>T: break
        f(t,*a)
    waits.sort(); ages.sort(); pc=lambda v,p: v[int(p*(len(v)-1))]
    return dict(lock=round(100*busy/T), order_med=round(pc(waits,.5),2), order_p90=round(pc(waits,.9),2), order_p99=round(pc(waits,.99),2), age_med=round(pc(ages,.5),2), age_p90=round(pc(ages,.9),2))

base=dict(hold_tick=0.55,hold_req=0.75,safe=2.0,safe_out=False,pre=0.6,post=0.35,look=0.3,docs_every=20,doc_hold=0.9,order_every=45)
V=(('as it is now',{}),('safe copy outside',dict(safe_out=True)),('documents apart',dict(docs_own=True)),('documents apart, safe outside',dict(docs_own=True,safe_out=True)),('the same, look 3.6 s',dict(docs_own=True,safe_out=True,tick_ms=3.6)),('own locks, safe outside',dict(own=True,safe_out=True)))
for half in (1,0.5):
  print('=== times on Google x',half)
  for players in (3,6):
    print('players per competition',players)
    for label,kw in V:
        for cups in (1,2,3):
            k={**base,**kw}
            for x in ('hold_tick','hold_req','safe','doc_hold'): k[x]*=half
            print('  %-32s %d:'%(label,cups), run(cups,players,**k))
