"""Put the sub bass back where Suno drops it. ORANGE PHONE EDIT
python3 bassfill.py mix.wav beats.npy out.wav"""
import numpy as np,soundfile as sf,sys
from scipy.signal import butter,sosfiltfilt,sosfilt
src,bf,outf=sys.argv[1:4];b=np.load(bf);n=len(b);f=sf.SoundFile(src);sr=f.samplerate;T=len(f)
F=lambda x,q,t,o=4:sosfiltfilt(butter(o,q,t,fs=sr,output='sos'),x,axis=0).astype('f4')
def rd(a,z):f.seek(max(0,a));return f.read(min(T,z)-max(0,a),dtype='float32')
g=float(np.median(np.diff(b)));bs=(b*sr).astype(int);PAD=sr
edges=[0]+[int(bs[i]) for i in range(128,n-32,128)]+[T]
lev=np.full(n,-60.);CH=np.zeros((n,12))
for s0,s1 in zip(edges[:-1],edges[1:]):
    a=max(0,s0-PAD);x=rd(a,min(T,s1+PAD)).mean(1);lo=F(x,(30,110),'band')**2;m=F(x,(105,1100),'band')
    for i in np.where((bs>=s0)&(bs<s1)&(bs+int(g*sr)+100<T))[0]:
        p=bs[i]-a;v=lo[p+int(.2*sr):p+int(.45*sr)];lev[i]=10*np.log10(v.mean()+1e-7)
        s=m[p:p+int(g*sr)];S=np.abs(np.fft.rfft(s*np.hanning(len(s)),65536))**2;fr=np.fft.rfftfreq(65536,1/sr);k=(fr>110)&(fr<1050);c=np.round(69+12*np.log2(fr[k]/440)).astype(int)%12;np.add.at(CH[i],c,S[k])
CH=np.sqrt(CH);CH/=CH.sum(1,keepdims=True)+1e-9
G=np.array([np.percentile(lev[max(0,i//16*16):i//16*16+16],60) for i in range(n)])
ok=G>-30;TG=float(np.median(G[ok]));print('bass present on %.0f%% of beats, normal level %.1f dB'%(100*ok.mean(),TG))
# steadiest 256 beat stretch that has bass throughout
best=max((-(np.std(G[i:i+256])+.05*np.std(lev[i:i+256])) if ok[i:i+256].all() else -99,i) for i in range(16,n-300,16));d0=best[1];D=256
print('bassline taken from %d:%02d'%(b[d0]//60,b[d0]%60))
a=bs[d0]-PAD;X=rd(a,bs[d0+D]+PAD);DL=X-F(X,120,'high');db_=(b[d0:d0+D+1]*sr-a)
miss=~ok
# line it up to the bar by matching note content, separately for each missing run
def fold(i0,i1,P=16):
    M=np.zeros((P,12))
    for i in range(i0,i1):M[i%P]+=CH[i]
    M-=M.mean(0);return M/(np.linalg.norm(M)+1e-9)
FD=fold(d0,d0+D);shift=np.zeros(n,int);i=0
while i<n:
    if miss[i]:
        j=i
        while j<n and miss[j]:j+=1
        i0,i1=(i,j) if j-i>=64 else (max(0,i-64),min(n,j+64));Q=fold(i0,i1);sc=[float((np.roll(FD,s,0)*Q).sum()) for s in range(16)];shift[i:j]=0
        if j-i>=32:print('missing %d:%02d to %d:%02d shift %d match %.2f next %.2f'%(b[i]//60,b[i]%60,b[j-1]//60,b[j-1]%60,shift[i],max(sc),sorted(sc)[-2]))
        i=j
    else:i+=1
# steady level: existing bass nudged toward normal, missing bass swapped for the real line
nudge=np.where(ok,10**(np.clip(TG-G,-5,4)/20),0.);dl=np.median(lev[d0:d0+D]);fillg=np.where(ok,0.,10**((TG-dl)/20))
o=sf.SoundFile(outf,'w',sr,2,'FLOAT')
for s0,s1 in zip(edges[:-1],edges[1:]):
    a=max(0,s0-PAD);z=min(T,s1+PAD);x=rd(a,z);hi=F(x,120,'high');lo=x-hi;x=x[s0-a:s1-a];lo=lo[s0-a:s1-a]
    t=np.arange(s0,s1);bi=np.clip(np.interp(t,bs,np.arange(n)),0,n-1);k=np.minimum(bi.astype(int),n-1)
    # gains move only inside the first 40 ms of a beat, hidden under the kick
    fr=np.clip((bi-k)*g/.04,0,1);kp=np.maximum(k-1,0);nu=nudge[kp]*(1-fr)+nudge[k]*fr;fg=fillg[kp]*(1-fr)+fillg[k]*fr
    y=x-lo+lo*nu[:,None]
    if fg.max()>0:
        q=(bi-shift[k])%16+16*((k-shift[k])//16%(D//16));q=np.clip(q,0,D-1e-6);pos=np.interp(q,np.arange(D+1),db_);y=y+np.stack([np.interp(pos,np.arange(len(DL)),DL[:,c]) for c in(0,1)],1)*fg[:,None]
    o.write(y.astype('f4'))
o.close()
