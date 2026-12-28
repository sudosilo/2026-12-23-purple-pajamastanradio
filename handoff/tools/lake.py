"""Dry Lake, one night crossing a dry lake bed. Built from separately recorded parts. ORANGE PHONE EDIT
python3 lake.py out.wav seed"""
import numpy as np,soundfile as sf,librosa,sys
from scipy.signal import butter,sosfiltfilt
from scipy.ndimage import uniform_filter1d,maximum_filter1d
outf,seed=sys.argv[1],int(sys.argv[2]);rng=np.random.default_rng(seed);sr=44100;U=32;bpm=127;beat=60/bpm*sr;N=int(round(U*beat));PRE=int(.012*sr);TL=int(.5*sr)
F=lambda x,f,t,o=4:sosfiltfilt(butter(o,f,t,fs=sr,output='sos'),x,axis=0).astype('f4');lin=lambda d:10**(d/20);db=lambda v:20*np.log10(np.sqrt(np.mean(np.square(v)))+1e-7)
TG=dict(drums=-20.5,bass=-21.5,duduk=-23.5,high=-24.5,pan=-26,brk=-23.5,air=-28);SRC=dict(drums='1234',bass='1234',duduk='1234',high='12',pan='12',brk='12',air='12');FN=dict(brk='break');Q={}
for k in TG:
    Q[k]=[]
    for t in SRC[k]:
        x,_=sf.read('K%s_%s.wav'%(t,FN.get(k,k)),dtype='float32')
        if k=='drums':x=x-F(x,30,'low',2)*0
        if k=='brk':x=F(x,130,'high',2)
        if k in('duduk','high','pan'):x=F(x,140,'high',2)
        if k=='air':x=F(x,45,'high',2)
        if k=='bass':x=F(x,28,'high',2);lo=F(x,120,'low',2);x=x-lo+lo.mean(1,keepdims=True)
        x=np.concatenate([np.zeros((PRE,2),'f4'),x,np.zeros((TL+N,2),'f4')]);ks=int(.0*sr)
        for p in range(7):
            a=x[p*N:p*N+PRE+N+TL].copy();lv=db(a[PRE:PRE+N]);nz=np.abs(a[PRE+N-int(3*beat):PRE+N]).max()
            q=dict(t=t,p=p,id=len(Q[k]),lv=lv,ok=lv>TG[k]-9 and not(k in('drums','bass','brk') and nz<.02));q['a']=a*lin(np.clip(TG[k]-lv,-8,8));Q[k].append(q)
    print(k,'levels',[int(round(q['lv'])) for q in Q[k]],'usable',sum(q['ok'] for q in Q[k]))
# missing kicks in the drums, put back from the same section
for q in Q['drums']:
    lo=F(q['a'],150,'low');e=np.abs(lo).max(1);s=lambda i:int(PRE+i*beat);k=np.array([e[s(i):s(i)+int(.16*sr)].max() for i in range(U)]);ref=np.percentile(k,70);bad=np.flatnonzero(k<.55*ref);q['kicks']=1-len(bad)/U;d=lo.copy()
    if len(bad)>U*.4:q['ok']=False
    for i in bad:
        if i==0:continue
        c=[j for j in range(1,U-1) if k[j]>.75*ref];j=min(c,key=lambda j:((j-i)%4!=0)*8+abs(j-i));a,b=s(i)-200,s(j)-200;m=int(beat);w=np.ones(m);w[:200]=np.linspace(0,1,200);w[-800:]=np.linspace(1,0,800);d[a:a+m]=d[a:a+m]*(1-w[:,None])+lo[b:b+m]*w[:,None]
    q['a']=q['a']-lo+d
print('kicks',[int(100*q['kicks']) for q in Q['drums']])
def chroma(a,oct=5,fm=65.4):
    y=librosa.resample(a[PRE:PRE+N].mean(1),orig_sr=sr,target_sr=11025);C=librosa.feature.chroma_cqt(y=y,sr=11025,hop_length=512,fmin=fm,n_octaves=oct);g=np.linspace(0,C.shape[1]-1,9).astype(int);v=np.stack([C[:,g[i]:g[i+1]].mean(1) for i in range(8)],1);v-=v.mean();return v/(np.linalg.norm(v)+1e-9)
for k in('duduk','high','pan','air'):
    for q in Q[k]:q['c']=chroma(q['a'],5,130.8 if k!='air' else 65.4)
fit=lambda a,b:float((a['c']*b['c']).sum())
used={};ago=lambda k,i,t:t-used.get((k,i),-90)
def run(k,L,t,pool=None,sc=lambda q:0,tau=11,start=None):
    """L sections in a row from one take, least recently used"""
    B=[]
    for q in Q[k]:
        r=Q[k][q['id']:q['id']+L]
        if len(r)<L or any(x['t']!=q['t'] or not x['ok'] for x in r) or(pool and q['t'] not in pool):continue
        B.append((sum(sc(x)-2.2*np.exp(-ago(k,x['id'],t+i)/tau) for i,x in enumerate(r))/L+.05*rng.random(),q['id']))
    i=max(B)[1]
    for j in range(L):used[(k,i+j)]=t+j
    return list(range(i,i+L))
ST=[('dusk',8),('road',12),('night',16),('deep',10),('climb',6),('midnight',16),('still',6),('after',18),('sunrise',10)];Z=sum(n for _,n in ST);print(Z,'sections %.1f minutes'%(Z*N/sr/60))
plan=[dict() for _ in range(Z)];pos={};z=0
for n,L in ST:pos[n]=z;z+=L
def lay(k,z0,L,g,run_len=2,pool=None,sc=lambda q:0):
    z=z0
    while z<z0+L:
        l=min(run_len,z0+L-z)
        for i,p in enumerate(run(k,l,z,pool,sc)):plan[z+i][k]=[p,g(z+i-z0) if callable(g) else g]
        z+=l
P=pos
lay('air',0,8,1.5,4);lay('air',P['road'],12,.8,4);lay('air',P['night'],16,.5,4);lay('air',P['deep'],10,1.,2);lay('air',P['climb'],6,.8,2);lay('air',P['midnight'],16,.45,4);lay('air',P['still'],6,1.7,3);lay('air',P['after'],18,.7,3);lay('air',P['sunrise'],10,lambda i:.9+.09*i,2)
lay('drums',1,Z-3,1.,2)
harm=lambda z:[plan[z]['duduk'][0]] if 'duduk' in plan[z] else []
for s,o in(('dusk',(4,)),('road',(4,8)),('night',(0,6,10)),('midnight',(4,12)),('after',(3,11))):
    for i in o:lay('duduk',P[s]+i,4 if s not in('dusk',) else 4,dict(dusk=.55,road=.9,night=1.,midnight=.8,after=.85)[s],4)
lay('high',P['climb']+2,4,.6,4);lay('high',P['still'],6,1.05,3);lay('high',P['after'],3,.95,3);lay('high',P['after']+7,4,.95,4);lay('high',P['after']+15,3,1.,3);lay('high',P['sunrise'],10,lambda i:1.0 if i<8 else 1.1,5)
wsc=lambda z:(lambda q:sum(fit(q,Q[k][plan[z][k][0]]) for k in('duduk','high') if k in plan[z])*.8)
for s,a,L,g in(('night',4,2,.8),('night',8,8,.75),('deep',2,8,1.),('climb',0,6,1.),('midnight',0,4,.75),('midnight',8,4,.85),('after',5,13,.85),('sunrise',0,8,.8)):
    z=P[s]+a
    while z<P[s]+a+L:l=min(2,P[s]+a+L-z);lay('pan',z,l,g,l,None,wsc(z));z+=l
melo=lambda z:'duduk' in plan[z] or 'high' in plan[z]
z=5
while z<Z-2:
    m=melo(z) or melo(min(z+1,Z-1));l=min(2,Z-2-z);lay('bass',z,l,(lambda i,z=z:dict(still=.7).get(next(n for n,_ in reversed(ST) if pos[n]<=z+i),1.)),l,'34' if m else('12' if rng.random()<.72 else '34'));z+=l
lay('brk',P['climb']+2,4,lambda i:.18+.13*i,2);lay('brk',P['midnight'],16,1.,2);lay('brk',P['after']+10,8,.6,2)
LG=dict(drums='drums',bass='bass',duduk='duduk',high='duduk',pan='handpan',brk='break',air='atmosphere');names=['drums','bass','duduk','handpan','break','atmosphere'];TOT=Z*N;O={k:np.memmap('/tmp/lk_%s.dat'%k,'f4','w+',shape=(TOT+10*sr,2)) for k in names}
def echo(o,sig,at,g,fb,n):
    DL=int(round(.75*beat))
    for q in range(1,n+1):
        i=at+q*DL;e=o[i:i+len(sig)];e+=sig[:len(e)]*(g*fb**q*np.array([1.25,.65] if q%2 else [.65,1.25],'f4'))
for z,d in enumerate(plan):
    pv=plan[z-1] if z else {};nx=plan[z+1] if z+1<Z else {}
    for k,(p,g) in d.items():
        q=Q[k][p];cs=k in pv and pv[k][0]==p-1 and Q[k][p-1]['t']==q['t'];cn=k in nx and nx[k][0]==p+1 and Q[k][p+1]['t']==q['t'];g0=pv[k][1] if cs else g
        X=PRE if k in('drums','bass','brk') else int({'pan':.08,'air':.5}.get(k,.3)*sr);a=q['a'];s=a[PRE:PRE+N].copy() if cn else a[PRE:PRE+N+X].copy()
        if not cn:s[N:]*=np.cos(np.linspace(0,np.pi/2,X))[:,None]**2 if k not in('drums','bass','brk') else 0
        if not cn and k in('drums','bass','brk'):s=s[:N];s[-PRE:]*=np.cos(np.linspace(0,np.pi/2,PRE))[:,None]**2
        if not cs:
            if k in('drums','bass','brk'):s[:88]*=np.linspace(0,1,88)[:,None]
            else:s[:X]*=np.sin(np.linspace(0,np.pi/2,X))[:,None]**2
        G=np.full(len(s),g,'f4');n=int(4*beat);G[:n]=np.linspace(g0,g,n);s*=G[:,None]
        if k=='drums' and z<=6:
            u=np.linspace((z-1)/6,z/6,len(s))[:,None].astype('f4');s=F(s,170,'low',2)*(.55+.45*u)+(s-F(s,170,'low',2))*u**1.6
        if k=='drums' and z==1:s*=np.linspace(0,1,len(s))[:,None]**.7
        if k=='drums' and z>=Z-5:
            u=np.linspace((z-Z+5)/3,(z-Z+6)/3,len(s))[:,None].astype('f4').clip(0,1);s=F(s,170,'low',2)*(1-.75*u)+(s-F(s,170,'low',2))*(1-u)
        if k=='bass' and z>=Z-4:s*=np.linspace(1-(z-Z+4)/2,max(0,1-(z-Z+5)/2),len(s))[:,None]**1.2
        i=z*N;o=O[LG[k]];o[i:i+len(s)]+=s
        if k in('duduk','high') and not cn:
            sig=s[-int(4*beat):].copy();sig[:600]*=np.linspace(0,1,600)[:,None];sig[-600:]*=np.linspace(1,0,600)[:,None];echo(o,sig,i+len(s)-len(sig),.38,.62,7)
        elif k in('duduk','high'):echo(o,s,i,.16,.5,3)
out=np.zeros((TOT+4*sr,2),'f4')
for k in names:
    for a in range(0,len(out),sr*60):out[a:a+sr*60]+=O[k][a:min(len(out),a+sr*60)]
fl=int(20*beat);fc=np.ones(len(out),'f4');fc[TOT-fl:]=np.linspace(1,0,fl+4*sr)**1.6;out*=fc[:,None]
g=.95/np.percentile(np.abs(out[::7]),99.99);g=min(g,1.9);out*=g;pk=np.abs(out).max(1);gr=uniform_filter1d(np.minimum(1,.9/np.maximum(maximum_filter1d(pk,400),1e-6)),400).astype('f4');out*=gr[:,None];print('gain %.2f limiter over 1 dB %.4f'%(g,(gr<.89).mean()))
sf.write(outf,out,sr,subtype='FLOAT');W={k:sf.SoundFile(outf.replace('.wav','_L_'+k+'.wav'),'w',sr,2,subtype='PCM_24') for k in names};wst=0
for a in range(0,len(out),sr*30):
    t=np.zeros_like(out[a:a+sr*30]);c=(fc*gr)[a:a+sr*30]*g
    for k in names:v=O[k][a:a+len(t)]*c[:,None];W[k].write(v);t+=v
    wst=max(wst,float(np.abs(t-out[a:a+len(t)]).max()))
[w.close() for w in W.values()];print('layers minus mix %.0f dB'%(20*np.log10(wst+1e-9)));np.save(outf+'_b.npy',np.arange(Z*U)*60/bpm)
import collections
for k in('drums','bass','duduk','high','pan','brk','air'):c=collections.Counter(d[k][0] for d in plan if k in d);print(k,'sections used',len(c),'most repeats',c.most_common(1)[0][1],'of',sum(c.values()))
for n,L in ST:print(n,'%d:%02d'%divmod(int(pos[n]*N/sr),60),' '.join('/'.join(k[:2]+str(d[k][0]) for k in d) for d in plan[pos[n]:pos[n]+min(L,3)]))
