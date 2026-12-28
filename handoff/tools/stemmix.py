"""Long mix from Suno Studio stems. ORANGE PHONE EDIT
python3 stemmix.py config.json out.wav
Each source has drums, bass, mel and optional wind or brk stems, on an exact grid from beat 0."""
import numpy as np,soundfile as sf,librosa,sys,json,subprocess
from scipy.signal import butter,sosfiltfilt
from scipy.ndimage import uniform_filter1d,maximum_filter1d
cfg=json.load(open(sys.argv[1]));outf=sys.argv[2];rng=np.random.default_rng(cfg['seed']);sr=44100;U=32;bpm=cfg['bpm'];beat=60/bpm*sr;N=int(round(U*beat));PRE=int(.012*sr);TAIL=int(.12*sr)
F=lambda x,f,t,o=4:sosfiltfilt(butter(o,f,t,fs=sr,output='sos'),x,axis=0).astype('f4');lin=lambda d:10**(d/20);db=lambda v:20*np.log10(np.sqrt(np.mean(np.square(v)))+1e-7)
LAY=('drums','bass','mel','wind','brk');sec=[]
for si,s in enumerate(cfg['sources']):
    A={}
    for k in LAY:
        if k not in s:continue
        src=s[k];r=s['bpm']/bpm;cmd=['rubberband','-q','-c','6' if k in('drums','brk') else '3','-t',str(r)]
        if s.get('semi') and k not in('drums','brk'):cmd+=['-p',str(s['semi'])]
        subprocess.check_call(cmd+[src,'/tmp/q.wav'],stderr=subprocess.DEVNULL);x,_=sf.read('/tmp/q.wav',dtype='float32');A[k]=np.concatenate([np.zeros((sr,2),'f4'),x,np.zeros((sr*2,2),'f4')])
    sh=sr+int(s.get('shift',0)*sr);n=int(min(len(a) for a in A.values())-3*sr-(sh-sr)+.1*N)//N
    for p in range(n):
        a=sh+p*N-PRE;sec.append(dict(src=si,p=p,id=len(sec),**{k:A[k][a:a+PRE+N+TAIL].copy() for k in A}))
# kicks: measure, then put back missing ones with the same section's own kicks
TG=dict(drums=-21,bass=-21.5,mel=-26,wind=-25,brk=-24);TG.update(cfg.get('tg',{}))
sl=lambda i,l=1:slice(int(PRE+i*beat)-200,int(PRE+(i+l)*beat)-200)
for q in sec:
    lo=F(q['drums'],150,'low');e=np.abs(lo).max(1);k=np.array([e[int(PRE+i*beat):int(PRE+i*beat+.16*sr)].max()-np.median(e[max(0,int(PRE+(i-.35)*beat)):int(PRE+(i-.05)*beat)+1]) for i in range(U)]);ref=np.percentile(k,75);q['raw']=float((k>.5*ref).mean()) if ref>.04 else 0;q['fix']=0
    if cfg.get('free'):
        # broken beats: no kick on every beat, so a section only has to keep playing
        w=np.array([db(q['drums'][int(PRE+i*beat):int(PRE+(i+1)*beat)]) for i in range(U)]);w=np.repeat(np.maximum(w[::2],w[1::2]),2) if cfg.get('half') else w;q['raw']=float((w>max(np.median(w)-9,TG['drums']-12)).mean());q['part']=q['raw']<.98;q['raw']=1. if q['raw']>.7 else q['raw']*.5
        o=w>np.median(w)-9;d=q['drums'].copy()
        for i in np.flatnonzero(~o):
            # a hole over a beat long is filled with the same beat of a neighbouring bar
            if not((i and not o[i-1]) or (i<U-1 and not o[i+1])):continue
            c=[j for j in(i-8,i+8,i-4,i+4,i-16,i+16) if 1<=j<U and o[j]]
            if not c or i==0:continue
            a,b_=sl(i),sl(c[0]);m=min(a.stop-a.start,b_.stop-b_.start);W=np.ones(m,'f4');W[:200]=np.linspace(0,1,200);W[-600:]=np.linspace(1,0,600);d[a.start:a.start+m]=d[a.start:a.start+m]*(1-W[:,None])+q['drums'][b_.start:b_.start+m]*W[:,None];q['fix']+=1
        if q['raw']>.7:q['drums']=d
    if q['raw']>=.6 and not cfg.get('free'):
        d=lo.copy()
        for i in np.flatnonzero(k<=.5*ref):
            c=[j for j in range(U) if k[j]>.7*ref and j not in(0,)];
            if not c:continue
            j=min(c,key=lambda j:((j-i)%4!=0)*8+abs(j-i));a,b_=sl(i),sl(j);m=min(a.stop-a.start,b_.stop-b_.start,len(d)-max(a.start,0));w=np.ones(m);w[:200]=np.linspace(0,1,200);w[-600:]=np.linspace(1,0,600)
            if a.start<0:continue
            d[a.start:a.start+m]=d[a.start:a.start+m]*(1-w[:,None])+lo[b_.start:b_.start+m]*w[:,None];q['fix']+=1
        q['drums']=q['drums']-lo+d
    q['on']={k:(lambda w:w>np.median(w)-9)(np.array([db(q[k][int(PRE+i*beat):int(PRE+(i+1)*beat)]) for i in range(U)])) for k in('drums','brk') if k in q}
    q['kc']=1. if q['raw']>=.6 else q['raw'];q['lev']={k:db(q[k]) for k in LAY if k in q}
    for k in LAY:
        if k in q and q['lev'][k]>TG[k]-14:q[k]=q[k]*lin(np.clip(TG[k]-q['lev'][k],-7,7))
def chroma(a,oct=5):
    y=librosa.resample(a.mean(1),orig_sr=sr,target_sr=11025);C=librosa.feature.chroma_cqt(y=y,sr=11025,hop_length=512,fmin=65.4,n_octaves=oct);g=np.linspace(0,C.shape[1]-1,9).astype(int);v=np.stack([C[:,g[i]:g[i+1]].mean(1) for i in range(8)],1);v-=v.mean();return v/(np.linalg.norm(v)+1e-9)
def feat(a):
    y=librosa.resample(a.mean(1),orig_sr=sr,target_sr=22050);S=np.log(librosa.feature.melspectrogram(y=y,sr=22050,n_fft=1024,hop_length=110,n_mels=40,fmin=60,fmax=9000)+1e-6);t=(PRE/sr+np.arange(U*16)*60/bpm/16)*22050/110;v=np.stack([S[:,int(i):int(i)+6].mean(1) for i in t],1).reshape(40,U,16);v-=v.mean((1,2),keepdims=True);w=v.transpose(1,0,2).reshape(U,-1);w/=np.linalg.norm(w,axis=1,keepdims=True)+1e-9;return float((w[1:]*w[:-1]).sum(1).mean())
for q in sec:
    if q['id'] in cfg.get('thin',[]):q['part']=True
    q['has']={k:(k in q and q['lev'][k]>TG[k]-10) for k in LAY};q['c']={k:chroma(q[k]) for k in('bass','mel','wind') if q['has'].get(k)};q['rep']=feat(q['drums']+q.get('bass',0))
    print('%2d src%d.%02d kick %3d%% fixed %2d repeat %.2f '%(q['id'],q['src'],q['p'],100*q['raw'],q['fix'],q['rep']),' '.join('%s %.0f'%(k,q['lev'][k]) for k in q['lev']))
ok=lambda k:[q['id'] for q in sec if q['has'][k] and q['id'] not in cfg.get('no',[])]
DR=[q['id'] for q in sec if q['kc']>=.6 and q['has']['drums'] and q['id'] not in cfg.get('no',[]) and q['id'] not in cfg.get('nodrums',[])];BA=ok('bass');ME=ok('mel');WI=[p for p in ok('wind') if p not in cfg.get('nowind',[])];BK=ok('brk')
print('drums',DR,'\nbass',BA,'\nmel',ME,'\nwind',WI,'\nbreak',BK)
fit=lambda a,ka,b,kb:float((sec[a]['c'][ka]*sec[b]['c'][kb]).sum())
W_={p:sorted((round(fit(p,'wind',b,'bass'),2) for b in BA),reverse=True) for p in WI};print('wind best',{p:(v[3],v[len(v)//2]) for p,v in W_.items()})
print('wind fit when untouched %.2f'%np.mean([fit(p,'wind',p,'bass') for p in WI if 'bass' in sec[p]['c']]) if WI else '')
used={};ago=lambda k,p,t:t-used.get((k,p),-80)
def both(p,d):
    # how a soloist fits the bass and the melody playing with it, by bar chords
    v=[fit(p,'wind',d[k],k) for k in('bass','mel') if d.get(k) is not None and k in sec[d[k]]['c']];return float(np.mean(v)) if v else 0.
def pick(k,pool,t,sc,w=1.4,tau=9):
    c=sorted((sc(p)-w*np.exp(-ago(k,p,t)/tau)+.08*rng.random(),p) for p in pool);return c[-1][1]
nxt=lambda p,pool:p+1 if p+1 in pool and sec[p+1]['src']==sec[p]['src'] else None
S=[('open',q) for q in cfg['intro']]
for c in range(cfg.get('cycles',1)):S+=[(m,i,L,c) for m,L in cfg.get('story') or(('deep',8),('answer',8),('myth',6),('climb',4),('peak',10)) for i in range(L)]
S+=[('close',q) for q in cfg['outro']];Z=len(S);plan=[];cur={}
for t,s in enumerate(S):
    if s[0] in('open','close'):
        q=s[1];d=dict(m=s[0],drums=q,bass=q,mel=q if sec[q]['has']['mel'] else None,wind=q if sec[q]['has']['wind'] and s[0]=='open' and t>cfg.get('windfrom',6)-1 else None,brk=None)
    else:
        m,i,L,c=s;d=dict(m=m,i=i,L=L)
        if i%2 and nxt(cur['drums'],DR) is not None:d['drums']=cur['drums']+1
        else:d['drums']=pick('drums',[p for p in DR if p!=cur.get('drums')],t,lambda p:-1.2*sec[p]['rep'])
        # the bass stays with its own drums half the time, otherwise crosses over
        own=d['drums'] if d['drums'] in BA else None
        if i%2 and nxt(cur['bass'],BA) is not None:d['bass']=cur['bass']+1
        elif own is not None and (i//2)%2==0:d['bass']=own
        else:d['bass']=pick('bass',[p for p in BA if p!=cur.get('bass')],t,lambda p:.3*(sec[p]['src']!=sec[d['drums']]['src']))
        need={'mel':m in('deep','climb','peak') or (m=='answer' and i%4<2),'wind':m in('answer','myth','climb') or (m=='peak' and i%4>1) or (m=='deep' and i>5),'brk':m in('climb','peak') or (m=='answer' and i%4==3) or (cfg.get('morebrk') and (m=='answer' and i%4>0 or m=='myth' and i>1 or m=='deep' and i>3))}
        need['brk']=need['brk'] or bool(sec[d['drums']].get('part'))
        for k,pool in(('mel',ME),('wind',WI),('brk',BK)):
            if not need[k]:d[k]=None;continue
            hole=lambda p:k=='brk' and cfg.get('free') and (~(sec[p]['on']['brk']|sec[d['drums']]['on']['drums'])).sum()>1
            if i%2 and cur.get(k) is not None and nxt(cur[k],pool) is not None and not hole(cur[k]+1) and not (k=='wind' and cfg.get('solofit') and both(cur[k]+1,d)<(-.03 if str(sec[cur[k]]['src']) in cfg.get('windmore',{}) else .2)) and not (cfg.get('pair') and k=='mel' and sec[cur[k]+1]['src']!=sec[d['bass']]['src']):d[k]=cur[k]+1
            else:d[k]=pick(k,[p for p in pool if p!=cur.get(k)],t,(lambda p:(cfg['solofit']*both(p,d)+(cfg.get('windmore',{}).get(str(sec[p]['src']),0) if both(p,d)>-.03 else 0)) if k=='wind' and cfg.get('solofit') else (cfg.get('fitw',2.8) if k=='wind' else 1.6)*fit(p,k,d['bass'],'bass')+(3. if cfg.get('pair') and k=='mel' and sec[p]['src']==sec[d['bass']]['src'] else 0)) if k!='brk' else (lambda p:-1.5*float((~(sec[p]['on']['brk']|sec[d['drums']]['on']['drums'])).sum())))
    for k in LAY:
        if d.get(k) is not None:used[(k,d[k])]=t
    cur=d;plan.append(d)
_b=[both(d['wind'],d) for d in plan if d.get('wind') is not None and 'wind' in sec[d['wind']]['c']];_u=[d['wind'] for d in plan if d.get('wind') is not None];print('solo fit to bass and melody %.3f, clashing (below zero) %d of %d, different solo sections used %d'%(np.mean(_b),sum(v<0 for v in _b),len(_b),len(set(_u))))
if cfg.get('planonly'):sys.exit()
TOT=Z*N;OUT={k:np.memmap('/tmp/lay_%s.dat'%k,'f4','w+',shape=(TOT+8*sr,2)) for k in LAY+('air',)};print(Z,'sections, %.1f minutes'%(TOT/sr/60))
FI=np.sin(np.linspace(0,np.pi/2,PRE))[:,None]**2
def put(z,k,p,a,g,cs,cn):
    out=OUT[k]
    s=a[:PRE+N]*(g[:PRE+N] if isinstance(g,np.ndarray) else g);s=s.copy()
    if not cn:s[-PRE:]*=1-FI
    o=0
    if cs:s=s[PRE:];o=PRE
    else:s[:PRE]*=FI
    out[z*N+o:z*N+o+len(s)]+=s
def echo(z,sig,start,g,fb=.66,n=8):
    out=OUT['wind']
    DL=int(round(.75*beat));a=z*N+start
    for q in range(1,n+1):
        i=a+q*DL;e=out[i:i+len(sig)];e+=sig[:len(e)]*(g*fb**q*np.array([1.3,.6] if q%2 else [.6,1.3],'f4'))
G=dict(open=dict(drums=1,bass=1,mel=1,wind=.6),close=dict(drums=1,bass=1,mel=1),deep=dict(drums=1,bass=1,mel=.8,wind=.45),answer=dict(drums=1,bass=1,mel=.75,wind=.85,brk=.5),myth=dict(drums=.82,bass=.8,wind=1.15),climb=dict(drums=.95,bass=.95,mel=.85,wind=.8,brk=.45),peak=dict(drums=1.05,bass=1.05,mel=.95,wind=.7,brk=.75))
G['deep']['brk']=.35;G['myth']['brk']=.35
for z,d in enumerate(plan):
    pv=plan[z-1] if z else {};nx=plan[z+1] if z+1<Z else {}
    for k in LAY:
        p=d.get(k)
        if p is None or k not in sec[p]:continue
        same=lambda e,o:e.get(k)==p+o and p+o<len(sec) and sec[p+o]['src']==sec[p]['src'] and G[e['m']].get(k)==G[d['m']].get(k)
        cs,cn=same(pv,-1),same(nx,1);a=sec[p][k];g=G[d['m']].get(k,0)
        if k=='brk':
            pt=sec[d['drums']].get('part');a=F(a,90 if pt else 140,'high',2);g=max(g,.7) if pt else g;cs=cn=False
        if k=='brk' and d['m']=='climb' and not sec[d['drums']].get('part'):g=(g*np.linspace((d['i'])/d['L'],(d['i']+1)/d['L'],len(a)))[:,None].astype('f4');cs=cn=False
        if k=='mel' and d['m']=='deep' and d['i']<4:
            u=np.linspace(d['i']/4,(d['i']+1)/4,len(a))[:,None].astype('f4');a=a*(.25+.75*u)+F(a,900,'low',2)*(.75*(1-u));cs=cn=False
        put(z,k,p,a,g,cs,cn)
        if k=='wind' and (d['m']=='myth' or d.get('i',0)%2==1):
            s0=int(PRE+(U-(8 if d['m']=='myth' else 4))*beat);sig=F(a,300,'high',2)[s0:PRE+N].copy();sig[:400]*=np.linspace(0,1,400)[:,None];sig[-400:]*=np.linspace(1,0,400)[:,None];echo(z,sig,s0,.42 if d['m']=='myth' else .28)
# atmosphere made from the wind part, stretched far
def stretch(a,L,win=.6):
    W=int(win*sr)//2*2;w=(1-np.linspace(-1,1,W)**2)**1.25;o=np.zeros((L+2*W,2),'f4');h=W//2;st=L//h+2;sp=(len(a)-W)/st
    for c in(0,1):
        for s in range(st):
            i=int(s*sp);A=np.abs(np.fft.rfft(a[i:i+W,c]*w));o[s*h:s*h+W,c]+=np.fft.irfft(A*np.exp(2j*np.pi*rng.random(len(A))),W)*w
    return o[h:h+L]
lv=dict(open=-60,close=-40,deep=-36,answer=-35,myth=-25,climb=-30,peak=-33);P=np.array([lv[d['m']] for d in plan],float)
for z in range(0,Z,4):
    w=[plan[q]['wind'] for q in range(z,min(Z,z+4)) if plan[q].get('wind') is not None and 'wind' in sec[plan[q]['wind']]]
    if not w and not WI:continue
    p=w[0] if w else max(WI,key=lambda p:fit(p,'wind',plan[z]['bass'],'bass') if 'bass' in sec[plan[z]['bass']]['c'] else 0);L=N*min(4,Z-z)+2*sr;a=F(F(stretch(F(sec[p]['wind'],200,'high'),L),4500,'low',2),220,'high');a/=np.sqrt((a**2).mean())+1e-9;a0=max(0,z*N-sr);g=lin(np.interp((a0+np.arange(L))/N,np.arange(Z)+.5,P));x=np.ones(L);x[:2*sr]=np.sin(np.linspace(0,np.pi/2,2*sr));x[-2*sr:]=np.cos(np.linspace(0,np.pi/2,2*sr));e=OUT['air'][a0:a0+L];e+=(a[:len(e)]*(g*x)[:len(e),None]).astype('f4')
out=np.zeros((TOT+sr,2),'f4')
for k in OUT:
    for a in range(0,TOT+sr,sr*60):out[a:a+sr*60]+=OUT[k][a:min(TOT+sr,a+sr*60)]
fl=1 if cfg.get('nofade') else int(16*beat);out[TOT-fl:TOT]*=(np.linspace(1,0,fl)**1.4)[:,None].astype('f4');out[TOT:]=0
pk=np.abs(out[::5]).max();g=.95/np.percentile(np.abs(out[::7]),99.99);out*=min(g,1.8);pk=np.abs(out).max(1);gr=uniform_filter1d(np.minimum(1,.9/np.maximum(maximum_filter1d(pk,400),1e-6)),400);out*=gr[:,None];print('gain %.2f, limiter over 1 dB %.4f'%(g,(gr<.89).mean()))
sf.write(outf,out,sr,subtype='FLOAT')
if cfg.get('layers'):
    # same gain, fade and limiter on every layer, so the layers add up to the mix exactly
    fc=np.ones(len(out),'f4');fc[TOT-fl:TOT]=np.linspace(1,0,fl)**1.4;fc[TOT:]=0;cv=fc*gr.astype('f4')*float(min(g,1.8));wr={k:sf.SoundFile(outf.replace('.wav','_L_'+k+'.wav'),'w',sr,2,subtype='PCM_24') for k in OUT};worst=0
    for a in range(0,len(out),sr*30):
        t=np.zeros_like(out[a:a+sr*30])
        for k in OUT:v=OUT[k][a:a+len(t)]*cv[a:a+len(t),None];wr[k].write(v);t+=v
        worst=max(worst,float(np.abs(t-out[a:a+len(t)]).max()))
    [w.close() for w in wr.values()];print('layers minus mix, loudest difference %.1f dB'%(20*np.log10(worst+1e-9)))
np.save(outf+'_b.npy',np.arange(Z*U)*60/bpm+PRE/sr)
import collections
print('most repeated pair',collections.Counter((d['drums'],d['bass'],d.get('mel'),d.get('wind')) for d in plan).most_common(2));print('wind to bass fit %.2f'%np.mean([fit(d['wind'],'wind',d['bass'],'bass') for d in plan if d.get('wind') is not None and 'wind' in sec[d['wind']]['c'] and 'bass' in sec[d['bass']]['c']]))
print('plan',' '.join('%s:%s/%s/%s/%s/%s'%(d['m'][:2],*[d.get(k) if d.get(k) is not None else '-' for k in LAY]) for d in plan))
