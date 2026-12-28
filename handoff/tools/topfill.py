"""Bring back the bright layer (2 to 4.5 kHz) when Suno goes dull. ORANGE PHONE EDIT
python3 topfill.py mix.wav beats.npy out.wav [seconds of the original at the front, default 280]"""
import numpy as np,soundfile as sf,sys
from scipy.signal import butter,sosfiltfilt
from scipy.ndimage import uniform_filter1d
src,bf,outf=sys.argv[1:4];core=float(sys.argv[4]) if len(sys.argv)>4 else 280.
b=np.load(bf);n=len(b);f=sf.SoundFile(src);sr=f.samplerate;T=len(f);bs=(b*sr).astype(int);g=float(np.median(np.diff(b)));PAD=sr
SOS=butter(4,(2000,4600),'band',fs=sr,output='sos');F=lambda x:sosfiltfilt(SOS,x,axis=0).astype('f4')
def rd(a,z):f.seek(max(0,a));return f.read(min(T,z)-max(0,a),dtype='float32')
edges=[0]+[int(bs[i]) for i in range(128,n-32,128)]+[T];p=np.full(n,1e-9)
for s0,s1 in zip(edges[:-1],edges[1:]):
    a=max(0,s0-PAD);u=(F(rd(a,min(T,s1+PAD)))**2).mean(1)
    for i in np.where((bs>=s0)&(bs<s1)&(bs+int(g*sr)<T))[0]:p[i]=u[bs[i]-a:bs[i]-a+int(g*sr)].mean()
nc=int((b<core).sum());L=10*np.log10(p+1e-9);tg=np.median(L[32:nc])-1.5
D=256 if nc>330 else 128;d0=max((np.mean(L[i:i+D])-2*np.std([L[k:k+16].mean() for k in range(i,i+D,16)]),i) for i in range(32,nc-D-4,16))[1]
a=bs[d0]-PAD;X=F(rd(a,bs[d0+D]+PAD));db_=b[d0:d0+D+1]*sr-a;dl=10**(np.mean(L[d0:d0+D])/10)
# power needed to reach target, moved slowly over 64 beats so nothing pulses
need=np.maximum(0,10**(tg/10)-uniform_filter1d(p,64,mode='nearest'));fg=np.sqrt(uniform_filter1d(need,64,mode='nearest')/dl);fg[:nc-32]=0;fg=uniform_filter1d(fg,32,mode='nearest')
print('bright layer from %d:%02d, target %.1f dB, fill gain per 2 min'%(b[d0]//60,b[d0]%60,tg),np.round(fg[::max(1,int(120/g))],2))
o=sf.SoundFile(outf,'w',sr,2,'FLOAT')
for s0,s1 in zip(edges[:-1],edges[1:]):
    x=rd(s0,s1);bi=np.clip(np.interp(np.arange(s0,s1),bs,np.arange(n)),0,n-1);q=(bi-d0)%D;pos=np.interp(q,np.arange(D+1),db_);w=np.clip(np.minimum(q,D-q)*g/.004,0,1)*np.interp(bi,np.arange(n),fg)
    o.write((x+np.stack([np.interp(pos,np.arange(len(X)),X[:,c]) for c in(0,1)],1)*w[:,None]).astype('f4'))
o.close()
