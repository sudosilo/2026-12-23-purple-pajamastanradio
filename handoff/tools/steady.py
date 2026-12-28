"""Long mix drum fixer. ORANGE PHONE EDIT
python3 steady.py mix.wav BPM out.wav [seconds of the original song at the front, default 300] [clean-kick.npz, when the core has no clean kick]
Tracks the beat, cuts one clean kick and single hat hits out of the original song,
puts the same kick on every beat, holds the hats at one level, and fades once at the end."""
import numpy as np,soundfile as sf,sys
from scipy.signal import butter,sosfiltfilt
from scipy.ndimage import maximum_filter1d,uniform_filter1d
from beats import track
src,bpm,outf=sys.argv[1],float(sys.argv[2]),sys.argv[3];core=float(sys.argv[4]) if len(sys.argv)>4 else 300.
fi=sf.SoundFile(src);sr=fi.samplerate;T=len(fi)
F=lambda x,f,t,o=4:sosfiltfilt(butter(o,f,t,fs=sr,output='sos'),x,axis=0).astype('f4')
def rd(a,z):fi.seek(max(0,a));return fi.read(min(T,z)-max(0,a),dtype='float32')
x=rd(0,T);b,_,_=track(x,sr,bpm,outf+'_trk');del x
g=float(np.median(np.diff(b)))
while b[0]-g>=0:b=np.r_[b[0]-g,b]
while b[-1]+g<T/sr-.05:b=np.r_[b,b[-1]+g]
n=len(b);bs=(b*sr).astype(int);w=rd(0,int(core*sr));nb=int((b<core-1).sum())
# kick punch and hat level per beat in the original
lo=F(w.mean(1),120,'low');wh=F(w,4500,'high');k=np.array([np.abs(lo[a:a+int(.1*sr)]).max() for a in bs[:nb]]);h=np.array([np.sqrt((wh[a:a+int(g*sr)]**2).mean()) for a in bs[:nb]])
good=[i for i in range(4,nb-2) if k[i]>.7*np.percentile(k,75)][:260];ref=None
for it in range(3):
    K=[]
    for i in good:
        a=bs[i];s=lo[a-1500:a+14000]
        if len(s)<15500:continue
        if ref is None:ref=s.copy()
        cc=[np.dot(ref[1200:7000],lo[a-1500+q+1200:a-1500+q+7000]) if a-1500+q+7000<len(lo) else -9 for q in range(-500,501,5)];q=int(range(-500,501,5)[int(np.argmax(cc))]);p=w[a-1500+q:a+14000+q].mean(1)
        if len(p)==15500:K.append(p)
    K=np.mean(K,0);ref=F(K,120,'low')
if len(sys.argv)>5:K=np.load(sys.argv[5])['K'];print('using borrowed kick')
e=maximum_filter1d(np.abs(F(K,30,'high',2)),200);pk=e[1000:5000].max();on=1000+int(np.argmax(e[1000:5000]>.3*pk));K=F(K,30,'high',2);PRE=min(on,929);K=K[on-PRE:].copy()
q=int(.15*sr);K[PRE+q:]*=np.exp(-np.arange(len(K)-PRE-q)/(.03*sr));K=K[:PRE+int(.3*sr)];K[:200]*=np.linspace(0,1,200);offs=on-1500
c=np.random.default_rng(1).standard_normal(265)*np.exp(-np.arange(265)/53);K=K/np.abs(K).max();K[PRE:PRE+265]+=c*.1;K=(K/np.abs(K).max()).astype('f4')
level=float(np.percentile(k,60))*(1.3 if len(sys.argv)>5 else 1)
print('beats',n,'bpm %.2f'%(60/g),'kick sits %+.1f ms from grid'%(offs/sr*1000),'level %.3f'%level)
# steadiest 128 beats for hat hits
sc=[(np.median(h[i:i+128])-1.5*h[i:i+128].std(),i) for i in range(16,max(17,nb-130),8)];i0=max(sc)[1];print('hats from %d:%02d'%(b[i0]//60,b[i0]%60))
def pick(ph,L,m=12):
    o=[]
    for i in range(i0,min(i0+128,nb-2)):
        a=int((b[i]+ph*g)*sr);v=np.abs(wh[a-900:a+1400]).max(1);a=a-900+int(np.argmax(v>.35*v.max()))-60;u=wh[a:a+L].copy();p=np.sqrt((u[:1800]**2).mean());o.append((p/(np.sqrt((wh[max(0,a-1500):a-100]**2).mean())+1e-5),p,u))
    med=np.median([v[1] for v in o]);o=sorted([v for v in o if .7*med<v[1]<1.4*med],key=lambda v:-v[0]);r=[]
    for _,p,u in o[:m]:
        u=u/p;u[:40]*=np.linspace(0,1,40)[:,None];z=int(.35*L);u[z:]*=(np.linspace(1,0,L-z)**2)[:,None];r.append(u)
    return r,med
OFF,mo=pick(.5,int(.2*sr));SIX,ms=pick(.25,int(.1*sr));ON,mn=pick(0.,int(.1*sr));print('hat hits off %.4f on %.4f sixteenth %.4f'%(mo,mn,ms))
hat=np.zeros((T+sr,2),'f4');rng=np.random.default_rng(7);last={}
def put(t,bank,key,amp):
    j=int(rng.integers(len(bank)));j=(j+1)%len(bank) if j==last.get(key) else j;last[key]=j;p=int(t*sr)-60;u=bank[j]*amp
    if p>=0:hat[p:p+len(u)]+=u
A=max(mo,1e-4)
for i in range(n-1):
    d=b[i+1]-b[i];f=min(1,i/16);put(b[i]+.5*d,OFF,'o',A*f);put(b[i]+.004,ON,'n',A*.42*f);put(b[i]+.25*d,SIX,'s',A*.34*f);put(b[i]+.75*d,SIX,'s',A*.4*f)
tgt=float(np.median(h[i0:i0+128]));bed=float(np.sqrt((hat[bs[i0]:bs[i0+100]]**2).mean()));hat*=min(2.,max(.5,.95*tgt/bed));bed=float(np.sqrt((hat[bs[i0]:bs[i0+100]]**2).mean()));cap=.3*bed
edges=[0]+[int(bs[i]) for i in range(128,n-32,128)]+[T];PAD=int(1.5*sr);o=sf.SoundFile(outf,'w',sr,2,'FLOAT')
for s0,s1 in zip(edges[:-1],edges[1:]):
    a=max(0,s0-PAD);z=min(T,s1+PAD);x=rd(a,z);N=z-a;bi=np.interp(np.arange(a,z)/sr,b,np.arange(n))
    hi=F(x,4500,'high');r=np.sqrt(uniform_filter1d((hi**2).mean(1),int(.25*sr)));gc=uniform_filter1d(np.minimum(1,cap/np.maximum(r,1e-6)),int(.1*sr));x=x-hi*(1-gc[:,None])
    low=x-F(x,120,'high');ph=((bi+.02)%1)*g;duck=np.clip(1-.97*np.exp(-np.maximum(0,ph-.09)/.05),0,1);y=(x-low)*(1-.22*np.exp(-ph/.08))[:,None]+low*duck[:,None]+hat[a:z]
    for i in np.where((bs>=a-len(K))&(bs<z+PRE))[0]:
        p=bs[i]+offs-PRE-a;k0=max(0,-p);u=K[k0:];p=max(p,0);u=u[:max(0,N-p)];y[p:p+len(u)]+=(u*level)[:,None]
    gr=uniform_filter1d(np.minimum(1,.84/np.maximum(maximum_filter1d(np.abs(y).max(1),264),1e-6)),264);y=np.clip(y*gr[:,None],-.89,.89)[s0-a:s1-a]
    y*=np.clip((T/sr-.3-np.arange(s0,s1)/sr)/(16*g),0,1)[:,None]**1.3;o.write(y.astype('f4'))
o.close();np.save(outf+'_b.npy',b)
