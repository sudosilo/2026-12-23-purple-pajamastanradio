import librosa,numpy as np,sys
N='C C# D D# E F F# G G# A A# B'.split();c=[]
for f in sys.argv[1:]:
    y,sr=librosa.load(f,sr=22050);H=librosa.effects.harmonic(y);v=librosa.feature.chroma_cqt(y=H,sr=sr).mean(1);v/=v.max();c.append(v);print(f,len(y)/sr,{n:round(float(a),2) for n,a in zip(N,v)})
    o=librosa.onset.onset_strength(y=y,sr=sr,hop_length=128);fr=sr/128;ac=librosa.autocorrelate(o-o.mean(),max_size=int(fr*8));r=sorted([(sum(np.interp(60/b*fr*k,np.arange(len(ac)),ac) for k in(1,2,4,8)),b) for b in np.arange(112,140,.1)],reverse=True)[0];print('bpm %.1f'%r[1])
if len(c)>1:print([round(float(np.corrcoef(c[0],np.roll(c[1],k))[0,1]),2) for k in range(12)])
