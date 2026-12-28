"""Straightens a part whose speed drifts smoothly. python3 lockbreak.py in.wav out.wav startbpm endseconds outbpm. ORANGE PHONE EDIT"""
import numpy as np,soundfile as sf,librosa,sys,subprocess
from scipy.optimize import minimize
f,o,b0,T,B=sys.argv[1],sys.argv[2],float(sys.argv[3]),float(sys.argv[4]),float(sys.argv[5])
y,sr=librosa.load(f,sr=22050,duration=T+3);S=librosa.power_to_db(librosa.feature.melspectrogram(y=y,sr=sr,hop_length=64,n_fft=1024,n_mels=48),top_db=70);d=np.maximum(0,S[:,2:]-S[:,:-2]);w=np.r_[0,0,d[:6].mean(0)*1.5+d[6:].mean(0)];fr=sr/64
w=w/(np.convolve(w,np.ones(1400)/1400,'same')+.2);tt=np.arange(len(w))/fr
def sm(ms):
    k=np.hanning(max(3,int(ms*fr/1000)*2+1));return np.convolve(w,k/k.sum(),'same')
def beats(p,n):
    k=np.arange(n);u=k/n;return p[0]+60/b0*(k+n*(p[1]*u**2/20+p[2]*u**3/20+p[3]*u**4/20+p[4]*u/20))
n=int((T-1)*b0/60);best=None
for ph in np.arange(0,60/b0,.03):
    for c in np.arange(0,.41,.05):
        p=np.array([ph,c,0,0,0]);v=0;g=sm(40);t=beats(p,n);v=np.interp(t,tt,g).sum()+.35*np.interp(t[:-1]+np.diff(t)/2,tt,g).sum()
        if best is None or v>best[0]:best=(v,p)
p=best[1]
for ms in(60,40,25,12):
    g=sm(ms);r=minimize(lambda q:-(np.interp(beats(q,n),tt,g).sum()+.35*np.interp((beats(q,n)[:-1]+beats(q,n)[1:])/2,tt,g).sum()),p,method='Nelder-Mead',options=dict(maxiter=6000,xatol=1e-5,fatol=1e-4,initial_simplex=np.vstack([p]+[p+np.eye(5)[i]*(.01 if i==0 else .03)*ms/40 for i in range(5)])));p=r.x
t=beats(p,n);g=sm(8);print('bpm start %.2f end %.2f'%(60/np.diff(t)[:8].mean(),60/np.diff(t)[-8:].mean()),'on beat %.2f off %.2f quarter %.2f'%(np.interp(t,tt,g).mean(),np.interp(t[:-1]+np.diff(t)/2,tt,g).mean(),np.interp(t[:-1]+np.diff(t)*.25,tt,g).mean()))
L=np.r_[0,0,d[:4].mean(0)];M=np.r_[0,0,d[14:30].mean(0)]
for q in range(0,n-31,32):print(q//32,'low',[round(float(np.mean([L[max(0,int(x*fr)-4):int(x*fr)+6].max() for x in t[q+j:q+32:4]])),1) for j in range(4)],'snare',[round(float(np.mean([M[max(0,int(x*fr)-4):int(x*fr)+6].max() for x in t[q+j:q+32:4]])),1) for j in range(4)])
np.save(o+'_t.npy',t);x,s=sf.read(f,dtype='float32');P=int(.5*s);x=np.concatenate([np.zeros((P,2),'f4'),x[:int((T+2)*s)]]);tt2=t[0]+.5+60/B*np.arange(n);R=[(0,0)]+[(int((t[i]+.5)*s),int(tt2[i]*s)) for i in range(0,n,2)];LL=tt2[-1]+len(x)/s-t[-1]-.5;R.append((len(x),int(LL*s)));open('/tmp/m.txt','w').write('\n'.join('%d %d'%r for r in R));subprocess.check_call(['rubberband','-q','-c','6','--timemap','/tmp/m.txt','-t',str(LL*s/len(x)),'/tmp/a.wav' if sf.write('/tmp/a.wav',x,s,subtype='FLOAT') is None else '','/tmp/b.wav'],stderr=subprocess.DEVNULL)
yy,_=sf.read('/tmp/b.wav',dtype='float32');sf.write(o,yy[int(round((t[0]+.5)*s)):],s,subtype='FLOAT')
