"""How late part b plays its rhythm against part a, in ms, over two bars. python3 off.py bpmA a bpmB b [t0 t1]"""
import sys,numpy as np,librosa
def F(f,bpm,t0,t1):
    y,sr=librosa.load(f,sr=22050,offset=t0,duration=t1-t0);S=librosa.power_to_db(librosa.feature.melspectrogram(y=y,sr=sr,hop_length=32,n_fft=512,n_mels=24),top_db=60);d=np.maximum(0,S[:,4:]-S[:,:-4]);t=t0+(np.arange(d.shape[1])+2)*32/sr;L=120/bpm*2;b=((t%L)/L*1500).astype(int)%1500;o=np.stack([np.bincount(b,weights=v,minlength=1500)/np.maximum(1,np.bincount(b,minlength=1500)) for v in d]);k=np.hanning(9);k/=k.sum();o=np.stack([np.convolve(np.r_[v,v,v],k,'same')[1500:3000] for v in o]);return o-o.mean(1,keepdims=True),L
A=sys.argv;t0,t1=(float(A[5]),float(A[6])) if len(A)>5 else (36,136);a,L=F(A[2],float(A[1]),t0,t1);b,_=F(A[4],float(A[3]),t0,t1)
r=sum(np.fft.ifft(np.fft.fft(y)*np.conj(np.fft.fft(x))).real for x,y in zip(a,b));o=np.argsort(r)[::-1];P=[]
for i in o:
    v=(i if i<750 else i-1500)*L/1.5
    if all(abs(v-p[0])>40 for p in P):P.append((round(v),round(r[i]/r[o[0]],2)))
    if len(P)==6:break
print(A[2],A[4],P)
