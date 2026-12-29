from pathlib import Path
from tempfile import TemporaryDirectory
import runpy,json
m=runpy.run_path(str(Path(__file__).resolve().parents[2]/'dashboard/flash_usage.py'))
sid='local-'+'1'*64
def l(msg):return '2026-12-29 17:10:11,122 INFO ['+sid+'] agent.'+msg+'\n'
def call(token):return l('conversation_loop: API call #1: model=deepseek-flash provider=deepseek in=1000 out=20 total=1020 cache=900/1000 (90%) id='+token)
with TemporaryDirectory() as d:
    p=Path(d)
    rows=[l('turn_context: conversation turn: x'),call('a'),l('conversation_loop: Turn ended: x'),l('turn_context: conversation turn: x origin=background_review'),l('conversation_compression: context compression attempt telemetry: '+json.dumps(dict(session_id=sid,main_provider='deepseek',main_model='deepseek-flash',effective_threshold=150000,commit_status='committed'))),call('b'),call('b'),call('c').replace('provider=deepseek','provider=custom'),l('local_efficiency: local_flash_aux kind=summary sid='+sid+' miss=100 hit=900 out=20 rid=cc'),call('w').replace('cache=900/1000','cache=900/1100')]
    (p/'agent.log').write_text(''.join(rows))
    r=m['collect']([('key','bot',p)],'2026-12-29')
    assert r['totals']['calls']==3 and r['skipped']==1 and abs(r['totals']['fee']-.001188)<1e-9
    assert r['compression'][0]['kind']=='review' and r['compression'][0]['next']['rate']==90
    assert set(r['by_kind'])=={'work','review','summary'} and r['sessions'][0]['calls']==3
    assert not m['collect']([('key','bot',p)],'2026-12-30')['totals']
    raw=call('cold').replace('cache=900/1000 (90%)','latency=0.9s')
    (p/'agent.log').write_text(raw+raw+raw.replace('total=1020','total=0')+raw.replace('id=cold',''))
    r=m['collect']([('key','bot',p)],'2026-12-29')
    assert r['cold']==1 and r['skipped']==2 and abs(r['totals']['fee']-.00216)<1e-9
print('PASS Flash cold/partial')
print('PASS Flash duplicate, peak price, provider, date, review, compression, skip')
