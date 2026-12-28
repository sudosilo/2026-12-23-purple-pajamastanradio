"""Finds a song's true tempo, whole and in 20 second windows, by how well its hits line up on a steady grid. python3 truebpm.py lo hi files. ORANGE PHONE EDIT"""
import sys,librosa,numpy as np
lo,hi=float(sys.argv[1]),float(sys.argv[2])
for f in sys.argv[3:]:
    y,sr=librosa.load(f,sr=22050);S=librosa.power_to_db(librosa.feature.melspectrogram(y=y,sr=sr,hop_length=64,n_fft=1024,n_mels=40),top_db=60);w=np.maximum(0,S[:,2:]-S[:,:-2]).mean(0);w=np.maximum(0,w-np.median(w)*1.5);t=np.arange(len(w))*64/sr;print(f)
    def fit(a,b):
        m=(t>=a)&(t<b);W=w[m];T=t[m]
        if W.sum()<50:return None
        B=np.arange(lo,hi,.02 if b-a>60 else .1);s=[abs((W*np.exp(2j*np.pi*T*x/60*4)).sum())/W.sum() + .7*abs((W*np.exp(2j*np.pi*T*x/60*2)).sum())/W.sum() for x in B];o=np.argsort(s)[::-1];return round(float(B[o[0]]),2),round(float(s[o[0]]),2)
    print('  whole',fit(0,t[-1]),' windows',[fit(a,a+20) for a in range(0,int(t[-1])-15,20)])
