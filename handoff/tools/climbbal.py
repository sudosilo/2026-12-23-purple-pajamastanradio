"""Keeps the drums in balance with the melody, then writes the mix and matching layers. Replaces climbfin.py. ORANGE PHONE EDIT
python3 climbbal.py name [most dB the drums may sit over the melody, default 3]
Needs name.beats.npy, and layers name_R_drums.npy and so on, or finished name_L_*.wav files.
Rule one: above 200 Hz, drums plus break may be at most this much louder than melody plus soloist. Rule two: drums and break may never jump more than 3 dB from one 8 bar section to the next, the old volume glides to the new one."""
import numpy as np,soundfile as sf,sys,os
from scipy.signal import butter,sosfilt
from scipy.ndimage import uniform_filter1d,maximum_filter1d
n=sys.argv[1];CAP=float(sys.argv[2]) if len(sys.argv)>2 else 3.;src=sys.argv[3] if len(sys.argv)>3 else n;sr=44100;LAY=('drums','bass','mel','wind','brk','air')
t=np.load(src+'.beats.npy');E=int(t[-1]*sr);N=E+sr;R=[sf.SoundFile(f'{src}_L_{k}.wav') for k in LAY] if src!=n else None
if R:rd=lambda i,a,b:(R[i].seek(min(a,R[i].frames)),R[i].read(b-a,dtype='float32',fill_value=0))[1]
else:
    O=[np.load(f'{src}_R_{k}.npy',mmap_mode='r') for k in LAY];rd=lambda i,a,b:np.asarray(O[i][a:b])
B=len(t)-1;H=8;nb=B//H;so=butter(2,200,'high',fs=sr,output='sos');P=np.zeros((6,nb))
for q in range(nb):
    a,b=int(t[q*H]*sr),int(t[(q+1)*H]*sr)
    for i in range(6):v=sosfilt(so,rd(i,a,b).mean(1));P[i,q]=(v**2).mean()
L=lambda *i:10*np.log10(sum(P[j] for j in i)+1e-10)
# half phrases are measured, then averaged over two sections so the tune's own breathing is not followed
S=lambda v,w=8:10*np.log10(uniform_filter1d(10**(v/10),w)+1e-10)
rh,tu=S(L(0,4),4),S(L(2,3),8);tu=np.maximum(tu,np.percentile(tu,20));over=rh-tu-CAP
cut=-np.clip(over,0,9);lift=np.clip(over-9,0,3)
# jump rule, looks both ways so a loud arrival is reached by a glide
lev=rh+cut;tgt=lev.copy()
for q in range(1,nb):tgt[q]=min(tgt[q],tgt[q-1]+1.0)
tgt=np.maximum(tgt,lev-5);cut=cut+(tgt-lev);cut=uniform_filter1d(cut,3)
print('rhythm over tune before: worst %.1f, 9 in 10 under %.1f'%((rh-tu).max(),np.percentile(rh-tu,90)),'after: worst %.1f, 9 in 10 under %.1f'%((rh+cut-tu).max(),np.percentile(rh+cut-tu,90)),'turned down most %.1f dB'%cut.min())
tm=np.array([(t[q*H]+t[(q+1)*H])/2 for q in range(nb)]);G=lambda i,a,b:(10**(np.interp(np.arange(a,b)/sr,tm,cut)/20)).astype('f4')[:,None] if i in(0,4) else np.float32(1)
W={k:sf.SoundFile(f'{n}_L_{k}.wav','w',sr,2,subtype='PCM_24') for k in LAY} if n!=src or not R else None;M=sf.SoundFile(n+'.wav','w',sr,2,subtype='FLOAT');fl=int((t[-1]-t[-17])*sr);pd=2000;SS=sr*60
fc=np.ones(N,'f4')
if not R:fc[E-fl:E]=np.linspace(1,0,fl)**1.2
fc[E:]=0;red=0
for a in range(0,N,SS):
    b=min(N,a+SS);p,q=max(0,a-pd),min(N,b+pd);X=[rd(i,p,q)*G(i,p,q) for i in range(6)];X=[np.pad(x,((0,q-p-len(x)),(0,0))) for x in X];pk=np.abs(sum(X)).max(1);g=uniform_filter1d(np.minimum(1,.9/np.maximum(maximum_filter1d(pk,400),1e-6)),400)[a-p:a-p+b-a]*fc[a:b];red+=(g<.89*fc[a:b]).sum();tot=0
    for k,x in zip(LAY,X):v=x[a-p:a-p+b-a]*g[:,None];W[k].write(v);tot=tot+v
    M.write(tot)
[w.close() for w in W.values()];M.close();np.save(n+'.beats.npy',t);print('minutes %.2f'%(N/sr/60),'limited %.4f'%(red/N))
