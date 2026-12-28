"""Does any voice leak into a part? python3 bleed.py voice.wav parts. Coherence 300-3000 Hz where the voice sings; unrelated is the noise floor (part shifted 7 s). ORANGE PHONE EDIT"""
import sys,numpy as np,librosa
from scipy.signal import coherence
v,sr=librosa.load(sys.argv[1],sr=11025);e=librosa.feature.rms(y=v,hop_length=512)[0];on=np.repeat(e>e.max()*.08,512)[:len(v)]
for f in sys.argv[2:]:
    x,_=librosa.load(f,sr=11025);n=min(len(x),len(v),len(on));m=on[:n];
    def c(a):
        F,C=coherence(v[:n][m],a[:n][m],fs=sr,nperseg=2048);k=(F>300)&(F<3000);return C[k].mean(),np.percentile(C[k],95)
    print(f,'coherence %.3f top %.3f'%c(x),'floor %.3f top %.3f'%c(np.roll(x,7*sr)))
