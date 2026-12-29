"""Read local Hermes log counters only. Do not read chat text or account secrets."""
from datetime import datetime
from collections import defaultdict,Counter
import re, json
CALL=re.compile(r'API call #\d+: model=deepseek-flash provider=deepseek in=(\d+) out=(\d+) .*?cache=(\d+)/(\d+).*?\bid=(\S+)')
COLD=re.compile(r'API call #\d+: model=deepseek-flash provider=deepseek in=(\d+) out=(\d+) total=(\d+) latency=[\d.]+s\s+id=(\S+)')
SID=re.compile(r'\[(local-[0-9a-f]{32,80})\]')
AUX=re.compile(r'local_flash_aux kind=(summary|aux) sid=(\S+) miss=(\d+) hit=(\d+) out=(\d+) rid=(\S+)')
def cost(moment,miss,hit,out):
    # Beijing clock on this Windows device. Weekday approximation, no holiday calendar.
    peak=moment.weekday()<5 and (9<=moment.hour<12 or 14<=moment.hour<18)
    return (miss*2+hit*.04+out*8)*(1 if peak else .5)/1_000_000

def collect(sources,today):
    people=[]; groups=Counter(); sessions=defaultdict(Counter); hot=[]; events=[]
    skipped=0; cold=0; files=0; totals=Counter()
    for key,name,folder in sources:
        seen=set(); pending={};previous={};own=Counter(); roles={}; stacked=defaultdict(list)
        def add(sid,k,stamp,i,h,o):
            amount=cost(datetime.fromisoformat(stamp),i-h,h,o)
            leaf=sid[-8:] if sid and sid!='-' else '未关联'
            row=dict(calls=1,fee=amount,inp=i,hit=h,miss=i-h,out=o)
            for target in (own,totals,sessions[(name,leaf)]):target.update(row)
            groups[k]+=amount
            pt=dict(agent=name,sid=leaf,at=stamp[11:],fee=round(amount,6),rate=round(h*100/i,2) if i else None,kind=k)
            if k in ('work','review','unknown') and sid!='-':
                if sid in pending:pending.pop(sid)['next']=pt
                previous[sid]=pt
            hot.append(pt)
        logs=sorted(folder.glob('agent.log*'),key=lambda f:int(f.suffix[1:]) if f.suffix[1:].isdigit() else 0,reverse=True)
        for f in logs:
            if f.name!='agent.log' and not f.name.removeprefix('agent.log.').isdigit():continue
            try:
                if f.stat().st_size>128*1024*1024:skipped+=1;continue
                stream=f.open(encoding='utf-8',errors='replace')
            except OSError:skipped+=1;continue
            files+=1
            with stream:
                for line in stream:
                    if not line.startswith(today+' '):continue
                    stamp=line[:19]
                    try:
                        if 'context compression attempt telemetry: ' in line:
                            d=json.loads(line.split('telemetry: ',1)[1])
                            if d.get('main_model')!='deepseek-flash' or d.get('main_provider')!='deepseek' or d.get('commit_status')!='committed':continue
                            sid=d.get('session_id','')
                            if not re.fullmatch('local-[a-f0-9]{32,80}',sid):continue
                            tag=d.get('attempt_id') or stamp+sid
                            if tag in seen:continue
                            seen.add(tag)
                            event=dict(agent=name,sid=sid[-8:],at=stamp[11:],before=d.get('tokens_before'),after=d.get('tokens_after'),limit=d.get('effective_threshold'),kind=roles.get(sid,'unknown'),prev=previous.get(sid))
                            events.append(event);pending[sid]=event
                            continue
                        aux=AUX.search(line)
                        if aux:
                            kind,sid,miss,hit,out,tag=aux.groups()
                            if tag!='-' and tag in seen:continue
                            seen.add(tag);add(sid,kind,stamp,int(miss)+int(hit),int(hit),int(out));continue
                        sm=SID.search(line[:130])
                        sid=sm[1] if sm else '-'
                        if 'agent.turn_context: conversation turn:' in line:
                            if sid!='-':
                                # The local gateway serializes user turns. A new turn supersedes stale or interrupted work.
                                kind='review' if 'origin=background_review' in line else 'work'
                                stacked[sid]=[kind]
                                roles[sid]=stacked[sid][-1] if len(stacked[sid])==1 else 'unknown'
                            continue
                        if 'agent.conversation_loop: Turn ended:' in line:
                            if sid in stacked and stacked[sid]:
                                kind='review' if 'origin=background_review' in line else 'work'
                                if kind in stacked[sid]:stacked[sid].remove(kind)
                                roles[sid]=stacked[sid][0] if len(stacked[sid])==1 else 'unknown'
                            continue
                        if 'agent.conversation_loop: API call #' not in line or 'model=deepseek-flash provider=deepseek ' not in line:continue
                        m=CALL.search(line)
                        if m:
                            i,o,h,den=map(int,m.groups()[:4])
                            tag=m[5]
                        else:
                            # Hermes 1.1.2 agent/turn_usage.py omits cache= when no hits are reported.
                            z=COLD.search(line) if 'cache=' not in line else None
                            if not z:skipped+=1;continue
                            i,o,total=map(int,z.groups()[:3])
                            if i+o!=total or not i:skipped+=1;continue
                            h,den,tag=0,i,z[4]
                        if tag not in ('-','None','?','n/a','unknown','null') and tag in seen:continue
                        if i<h or den!=i:skipped+=1;continue
                        if not m:cold+=1
                        seen.add(tag);add(sid,roles.get(sid,'unknown'),stamp,i,h,o)
                    except (ValueError,TypeError,IndexError,AttributeError):skipped+=1
        people.append(dict(name=name,**own))
    return dict(day=today,totals=dict(totals),agents=people,by_kind=dict(groups),skipped=skipped,cold=cold,files=files,
                sessions=[dict(agent=k[0],sid=k[1],**counts) for k,counts in sorted(sessions.items(),key=lambda t:-t[1]['fee'])],
                highest=sorted(hot,key=lambda p:-p['fee'])[:5],compression=sorted(events,key=lambda p:p['at'],reverse=True))
