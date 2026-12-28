"""Long arrangement from the original song only. ORANGE PHONE EDIT
python3 arrange.py song.wav beats.npy OFFSET out.wav seed   (OFFSET = beat number where an 8 bar phrase starts)
Rhythm (kick, bass, percussion) and melody are split, then real 8 bar sections are recombined. No cloned beats, no pumping."""
import numpy as np,soundfile as sf,librosa,sys,json
from scipy.signal import butter,sosfiltfilt,lfilter
from scipy.ndimage import uniform_filter1d
src,bf,OFF,outf,seed=sys.argv[1],sys.argv[2],int(sys.argv[3]),sys.argv[4],int(sys.argv[5]);cfg=json.loads(sys.argv[6]) if len(sys.argv)>6 else {}
rng=np.random.default_rng(seed);sr=44100;U=cfg.get("U",32)
F=lambda x,f,t,o=4:sosfiltfilt(butter(o,f,t,fs=sr,output='sos'),x,axis=0).astype('f4')
db=lambda v:20*np.log10(np.sqrt(np.mean(np.square(v)))+1e-7);lin=lambda d:10**(d/20)
x,_=sf.read(src,dtype='float32');b=np.load(bf);k=np.arange(len(b))
g,t0=np.polyfit(k,b,1);res=b-(t0+g*k);print('period %.5f = %.2f BPM, grid error max %.1f ms'%(g,60/g,1000*np.abs(res[4:-4]).max()))
N=int(round(U*g*sr));beat=g*sr;pos=lambda i:int(round((t0+g*i)*sr))
# split
low=x-F(x,130,'high');hi=x-low;per=[];har=[]
for c in hi.T:
    S=librosa.stft(c,n_fft=4096,hop_length=1024);H,P=librosa.decompose.hpss(S,kernel_size=(31,31),margin=1.0);har.append(librosa.istft(H,hop_length=1024,length=len(c)));per.append(librosa.istft(P,hop_length=1024,length=len(c)));del S,H,P
har=np.array(har,'f4').T;per=hi-har;rhy=low+per;del hi
np_=(len(b)-1-OFF)//U;start=[pos(OFF+U*p) for p in range(np_)];TAIL=int(.12*sr);PRE=int(.012*sr)
start=[s for s in start if s+N+TAIL<len(x)];n=len(start)
cut=lambda a,p:a[start[p]-PRE:start[p]+N+TAIL] if start[p]>=PRE else np.concatenate([np.zeros((PRE-start[p],2),'f4'),a[:start[p]+N+TAIL]])
def feat(a):
    y=librosa.resample(a.mean(1),orig_sr=sr,target_sr=22050);S=np.log(librosa.feature.melspectrogram(y=y,sr=22050,n_fft=1024,hop_length=110,n_mels=40,fmin=100,fmax=9000)+1e-6)
    q=(PRE/sr+np.arange(U*16)*g/16)*22050/110;v=np.stack([S[:,int(i):int(i)+6].mean(1) for i in q],1).reshape(40,U,16);v-=v.mean((1,2),keepdims=True);return v
def sims(v):
    w=v.transpose(1,0,2).reshape(U,-1);w=w/(np.linalg.norm(w,axis=1,keepdims=True)+1e-9);return float((w[1:]*w[:-1]).sum(1).mean()),float((w[4:]*w[:-4]).sum(1).mean())
def chroma(a):
    y=librosa.resample(a.mean(1),orig_sr=sr,target_sr=11025);C=librosa.feature.chroma_cqt(y=y,sr=11025,hop_length=512,fmin=65.4,n_octaves=5);q=np.linspace(0,C.shape[1]-1,17).astype(int);v=np.stack([C[:,q[i]:q[i+1]].mean(1) for i in range(16)],1);v-=v.mean();return v/np.linalg.norm(v)
R=[];M=[];info=[]
lob=F(low.mean(1),(30,110),'band')
for p in range(n):
    r=cut(rhy,p).copy();m=cut(har,p).copy();l=cut(lob[:,None].repeat(2,1),p)[:,0]
    kk=np.array([np.abs(l[int(PRE+i*beat):int(PRE+i*beat+.13*sr)]).max() for i in range(U)]);h=F(r,5000,'high');hb=np.array([db(h[int(PRE+i*beat):int(PRE+(i+1)*beat)]) for i in range(U)])
    R.append(r);M.append(m);info.append(dict(kick=kk,hat=hb,hl=float(np.median(hb)),ml=db(m),rl=db(r),bb=sims(feat(r+m)),cl=chroma(m),cr=chroma(cut(har,p)*.5+cut(low,p))))
KT=np.median(np.concatenate([i['kick'] for i in info]));HT=float(np.median([i['hl'] for i in info]));MT=float(np.median([i['ml'] for i in info]));RT=float(np.median([i['rl'] for i in info]))
for p,i in enumerate(info):
    i['kc']=float((i['kick']>.5*KT).mean());i['hs']=float((i['hat']>HT-9).mean());print('sec %2d %d:%02d kick %3d%% hats %3d%% (%.0f) rhythm %.0f melody %.0f copy %.2f bar %.2f'%(p,(start[p]/sr)//60,(start[p]/sr)%60,100*i['kc'],100*i['hs'],i['hl'],i['rl'],i['ml'],*i['bb']))
RP=[p for p in range(n) if info[p]['kc']>=cfg.get('kc',.9) and info[p]['hs']>=cfg.get('hs',.8) and abs(info[p]['rl']-RT)<4];MP=[p for p in range(n) if info[p]['ml']>MT-6]
no=cfg.get('no',[]);nr=cfg.get('norhythm',[]);RP=[p for p in RP if p not in no and p not in nr];MP=[p for p in MP if p not in no];print('rhythm sections',RP);print('melody sections',MP)
# even out the volume between sections, both layers together
if cfg.get('even',0):
    for p in range(n):
        d=cfg['even']*float(np.clip(RT-info[p]['rl'],-5,5)) if info[p]['kc']>.5 else 0;R[p]=R[p]*lin(d);M[p]=M[p]*lin(d)
        for q in('rl','ml','hl'):info[p][q]+=d
# level every rhythm section's hats to one level so they never come and go
for p in range(n):
    h=F(R[p],5000,'high');R[p]=R[p]+h*(lin(np.clip(HT-info[p]['hl'],-8,8))-1);info[p]['bright']=1
HR=[F(R[p],6000,'high') for p in RP]
# wide atmosphere: the song's own melody stretched 12 times
def stretch(a,L,win=.55):
    W=int(win*sr)//2*2;w=(1-np.linspace(-1,1,W)**2)**1.25;o=np.zeros((L+2*W,2),'f4');h=W//2;steps=L//h+2;sp=(len(a)-W)/steps
    for c in (0,1):
        for s in range(steps):
            i=int(s*sp);A=np.abs(np.fft.rfft(a[i:i+W,c]*w));o[s*h:s*h+W,c]+=np.fft.irfft(A*np.exp(2j*np.pi*rng.random(len(A))),W)*w
    return o[h:h+L]
def pad(p,L):
    a=stretch(F(cut(har,p),180,'high'),L);a=F(a,5500,'low',2);oc=np.stack([np.interp(np.arange(L)*2%L,np.arange(L),a[:,c]) for c in(0,1)],1);a=a+.25*F(oc,400,'high',2);return a/(np.sqrt((a**2).mean())+1e-9)
match=lambda r,m:float((info[r]['cr']*info[m]['cl']).sum())
OWN=np.median([match(p,p) for p in range(n)]);print('melody fit when untouched %.2f'%OWN)
used={};lastuse=lambda kind,p,t:t-used.get((kind,p),-60)
PC=[]
def score(r,m,t):
    v,q=pair[(r,m)];return 1.6*v-.5*q-1.0*min(match(r,m),OWN)+1.3*np.exp(-lastuse('r',r,t)/5)+1.6*np.exp(-lastuse('m',m,t)/9)
print('testing combinations');Fr={p:feat(R[p]) for p in RP};pair={}
for r in RP:
    for m in MP:pair[(r,m)]=sims(feat(R[r]+M[m]))
# story
sec=lambda name,L:[(name,i,L) for i in range(L)]
story=[]
for c in range(cfg.get('cycles',3)):story+=sec('deep',8)+sec('answer',8)+sec('myth',4)+sec('climb',4)+sec('peak',8)
intro=cfg['intro'];outro=cfg['outro'];plan=[('orig',p,p,None) for p in intro];t=len(plan);cur=None
for j,(nm,i,L) in enumerate(story):
    if i%2==0:
        c=sorted((score(r,m,t)+.05*rng.random(),r,m) for r in RP for m in MP if m!=(cur or (0,-1))[1] and r!=(cur or (-1,0))[0]);r,m=c[0][1:]
    else:
        r2=r+1 if r+1 in RP else r;m2=m+1 if m+1 in MP and match(r2,m+1)>.5*OWN else m
        if r2==r and m2==m:
            c=sorted((score(q,m,t),q) for q in RP if q!=r);r2=c[0][1]
        r,m=r2,m2
    m3=None
    if nm in('answer','peak','climb'):
        c=sorted((-match(r,q)+.8*np.exp(-lastuse('m',q,t)/6)+.1*rng.random(),q) for q in MP if q!=m);m3=c[0][1]
    plan.append((nm,r,m,m3,i,L));used[('r',r)]=t;used[('m',m)]=t;cur=(r,m);t+=1
fits=[match(q[1],q[2]) for q in plan if q[0]!='orig'];print('melody fit in plan: mean %.2f lowest %.2f'%(np.mean(fits),min(fits)));fit3=[match(q[1],q[3]) for q in plan if q[0]!='orig' and q[3] is not None];print('answer fit mean %.2f lowest %.2f'%(np.mean(fit3),min(fit3)))
plan+=[('orig',p,p,None) for p in outro];Z=len(plan);TOT=Z*N;print(Z,'sections, %.1f minutes'%(TOT/sr/60))
out=np.zeros((TOT+TAIL+PRE+sr*6,2),'f4');pads=np.zeros(1);DL=int(round(.75*beat))
def lay(sig,z,gain,first,last,fade=TAIL):
    s=sig*1.;fi=int(.012*sr)
    if not first:s[:PRE+0]*=np.sin(np.linspace(0,np.pi/2,PRE))[:,None]**2
    if last:s[N+PRE:]*=(np.linspace(1,0,TAIL)[:,None])**2
    a=z*N;out[a:a+len(s)]+=s*gain
lpc={}
def LP(p,f):
    if (p,f) not in lpc:lpc[(p,f)]=F(M[p],f,'low',2)
    return lpc[(p,f)]
log=[]
for z,it in enumerate(plan):
    nm,r,m=it[:3];nx=plan[z+1] if z+1<Z else None;pv=plan[z-1] if z else None
    cr=nx is not None and nx[1]==r+1;cm=nx is not None and nx[2]==m+1
    def seg(a,cont,startcont):
        s=a.copy()
        if cont:s=s[:PRE+N]
        else:s[PRE+N-PRE:PRE+N]*=1;s=s[:PRE+N].copy();s[-PRE:]*=np.cos(np.linspace(0,np.pi/2,PRE))[:,None]**2
        if startcont:s=s[PRE:];return s,PRE
        s[:PRE]*=np.sin(np.linspace(0,np.pi/2,PRE))[:,None]**2;return s,0
    # sections overlap by 12 ms just before the downbeat
    def put(a,g_,cont,sc):
        s,o=seg(a,cont,sc);i=z*N+o;out[i:i+len(s)]+=s*(g_[:len(s)] if isinstance(g_,np.ndarray) else g_)
    sr_=pv is not None and pv[1]==r-1;sm=pv is not None and pv[2]==m-1
    put(R[r],1.,cr,sr_)
    if nm=='orig':put(M[m],1.,cm,sm);log.append((nm,r,m));continue
    i,L=it[4],it[5];lev=lin(np.clip(MT-info[m]['ml'],-4,4));u=np.linspace(i/L,(i+1)/L,PRE+N+TAIL)[:,None].astype('f4');fr=u[:]
    if nm=='deep':w=np.clip(.15+1.1*u,0,1);mel=(M[m]*w+LP(m,900)*(1-w))*lev*.9
    elif nm=='answer':mel=M[m]*lev
    elif nm=='myth':mel=(LP(m,1400)*.75+M[m]*.2)*lev
    elif nm=='climb':w=np.clip(.2+.9*u,0,1);mel=(M[m]*w+LP(m,1100)*(1-w))*lev
    else:mel=M[m]*lev*1.05
    put(mel,1.,cm and False,False)
    if it[3] is not None:
        q=it[3];gq={'answer':.38,'climb':.22+.2*i/L,'peak':.42}[nm];c=F(M[q],500,'high',2)*lin(np.clip(MT-info[q]['ml'],-4,4));gate=np.zeros(len(c),'f4')
        # answer phrase: plays in the second half of every two bars
        for bt in range(U):
            if (bt%8)>=4:gate[int(PRE+bt*beat):int(PRE+(bt+1)*beat)]=1
        gate=uniform_filter1d(gate,int(.03*sr));side=np.array([1.25,.75] if z%2 else [.75,1.25],'f4');put(c*gate[:,None]*side,gq,False,False)
    # second layer of percussion, real pattern from another section
    gh={'deep':.0,'answer':.18,'myth':.12,'climb':.3,'peak':.34}[nm]
    if gh:
        q=RP[(RP.index(r)+3)%len(RP)];put(F(R[q],1800,'high',2),gh,False,False)
    # echo throw off the end of each 8 bars
    if i%2==1 or nm=='myth':
        e=np.zeros((int(.0*sr)+int(beat*12),2),'f4');s0=int(PRE+(U-(4 if nm=='myth' else 2))*beat);tail=F(M[m][s0-2000:PRE+N],600,'high',2)[2000:]*lev;tail[:200]*=np.linspace(0,1,200)[:,None];tail[-400:]*=np.linspace(1,0,400)[:,None]
        a=z*N+s0
        for q in range(1,9):
            i0=a+q*DL;v=.5*.68**q*(1.5 if nm=='myth' else 1);sd=np.array([1.3,.6] if q%2 else [.6,1.3],'f4');e=out[i0:i0+len(tail)];e+=tail[:len(e)]*v*sd
    log.append(it)
# atmosphere across the whole piece, swelling in the myth parts
P=np.zeros(Z)
for z,it in enumerate(plan):P[z]={'orig':0 if z<8 else -26,'deep':-17,'answer':-18,'myth':-9,'climb':-13,'peak':-15}[it[0]] if not(it[0]=='orig' and z<8) else -60
blk=4
for z in range(0,Z,blk):
    m=max((plan[q][2] for q in range(z,min(Z,z+blk))),key=lambda p:info[p]['ml']);L=N*min(blk,Z-z)+2*sr;a=pad(m,L);a0=max(0,z*N-sr)
    c=np.interp((a0+np.arange(L))/N,np.arange(Z)+.5,P);gn=10**((c+RT+17)/20)*.14*1.6;xf=np.ones(L);xf[:2*sr]=np.sin(np.linspace(0,np.pi/2,2*sr));xf[-2*sr:]=np.cos(np.linspace(0,np.pi/2,2*sr));e=out[a0:a0+L];e+=(a[:len(e)]*(gn*xf)[:len(e),None]).astype('f4')
out=out[:TOT+int(1.*sr)]
fl=int(16*beat);out[TOT-fl:TOT]*=(np.linspace(1,0,fl)**1.4)[:,None].astype('f4');out[TOT:]=0
from scipy.ndimage import maximum_filter1d
for a in range(0,len(out),sr*60):
    q=out[a:a+sr*60];pk=np.abs(q).max(1);out[a:a+sr*60]=q
g_=.89/max(.89,np.percentile(np.abs(out[::7]),99.995));out*=g_;pk=np.abs(out).max(1);gr=uniform_filter1d(np.minimum(1,.88/np.maximum(maximum_filter1d(pk,300),1e-6)),300);out*=gr[:,None];print('gain %.2f limiter share over 1 dB %.4f'%(g_,(gr<.89).mean()))
sf.write(outf,out,sr,subtype='FLOAT');np.save(outf+'_b.npy',(np.arange(Z*U)*g)+PRE/sr);print('plan',' '.join('%s:%d/%d'%(q[0][:2],q[1],q[2]) for q in plan))
