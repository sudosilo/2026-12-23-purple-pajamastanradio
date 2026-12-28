"""How well an added part fits the song at each of 12 shifts. python3 keyfit.py part.wav song_prefix bpm. ORANGE PHONE EDIT"""
import sys,numpy as np,librosa
p,s,bpm=sys.argv[1],sys.argv[2],float(sys.argv[3]);h=512
C=lambda y:librosa.feature.chroma_cqt(y=y,sr=11025,hop_length=h,fmin=65.4,n_octaves=5)
L=lambda f:librosa.load(f,sr=11025)[0]
a=L(p);b=L(s+'_mel.wav');c=L(s+'_bass.wav');n=min(map(len,(a,b,c)));A=C(a[:n]);B=C(b[:n]+c[:n]);w=int(240/bpm*11025/h);f=lambda X:np.stack([X[:,i:i+w].mean(1) for i in range(0,X.shape[1]-w,w)],1)
A,B=f(A),f(B);A-=A.mean(0);B-=B.mean(0);A/=np.linalg.norm(A,axis=0)+1e-9;B/=np.linalg.norm(B,axis=0)+1e-9
r=[(round(float((np.roll(A,k,0)*B).sum(0).mean()),2),k if k<7 else k-12) for k in range(12)];print(p,sorted(r)[::-1][:5])
q=np.array([[(np.roll(A[:,i:i+16],k,0)*B[:,i:i+16]).sum(0).mean() for k in range(12)] for i in range(0,A.shape[1]-8,16)]);print('best shift through the song',[int((k+5)%12-5) for k in q.argmax(1)])
