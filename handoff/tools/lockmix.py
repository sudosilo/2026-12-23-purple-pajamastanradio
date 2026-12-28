"""Locks the break layer of a finished mix to its drum layer, hit by hit, then writes the mix and layers again. ORANGE PHONE EDIT
python3 lockmix.py in_name out_name [most ms a hit may move, default 40, or the song's beats.npy to follow the tempo] [layer to lock, default brk]"""
import sys,os,numpy as np,soundfile as sf,subprocess
from scipy.ndimage import uniform_filter1d,maximum_filter1d
from hatwalk import hats
n,o=sys.argv[1:3];A=sys.argv[3] if len(sys.argv)>3 else '40';BT=np.load(A) if A.endswith('.npy') else None;M=None if BT is not None else float(A)/1000;K=sys.argv[4] if len(sys.argv)>4 else 'brk';LAY=('drums','bass','mel','wind','brk','air');sr=44100
def lock(f,out):
    a=hats(f'{n}_L_drums.wav');b=hats(f);j=np.clip(np.searchsorted(a,b),1,len(a)-1);t=np.where(abs(a[j]-b)<abs(a[j-1]-b),a[j],a[j-1]);lim=M if M else .44/4*np.interp(b,BT[:-1],np.diff(BT));ok=abs(t-b)<lim;R=[(0,0)]
    for s,d in zip(b[ok],t[ok]):
        s,d=int((s-.004)*sr),int((d-.004)*sr)
        if s>R[-1][0]+1500 and d>R[-1][1]+1500:R.append((s,d))
    L=sf.info(f).frames;R.append((L,L));open('/tmp/lm.txt','w').write('\n'.join('%d %d'%r for r in R));subprocess.check_call(['rubberband','-q','-2','-c','6','--timemap','/tmp/lm.txt','-t','1',f,out],stderr=subprocess.DEVNULL);print('hits locked',len(R)-2,'of',len(b))
lock(f'{n}_L_{K}.wav','/tmp/lm1.wav');lock('/tmp/lm1.wav','/tmp/lm2.wav')
F={k:sf.SoundFile('/tmp/lm2.wav' if k==K else f'{n}_L_{k}.wav') for k in LAY if os.path.exists(f'{n}_L_{k}.wav')};N=F['drums'].frames;W={k:sf.SoundFile(f'{o}_L_{k}.wav','w',sr,2,subtype='PCM_24') for k in F};X=sf.SoundFile(o+'.wav','w',sr,2,subtype='FLOAT');red=0;P=2000
for a in range(0,N,sr*60):
    p,q=max(0,a-P),min(N,a+sr*60+P);e=min(N,a+sr*60);Y={}
    for k,h in F.items():h.seek(min(p,h.frames));Y[k]=h.read(q-p,dtype='float32',fill_value=0)
    pk=np.abs(sum(Y.values())).max(1);g=uniform_filter1d(np.minimum(1,.9/np.maximum(maximum_filter1d(pk,400),1e-6)),400);red+=(g<.89).sum();t=0
    for k in Y:v=(Y[k]*g[:,None])[a-p:e-p];W[k].write(v);t=t+v
    X.write(t)
[w.close() for w in W.values()];X.close();print('limited %.4f'%(red/N))
