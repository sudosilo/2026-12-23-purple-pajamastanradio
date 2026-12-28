"""Per section: how far a drum part sits from the grid, by all its hits against 16th notes, in ms. python3 drift2.py bpm files. ORANGE PHONE EDIT"""
import sys,numpy as np,librosa
bpm=float(sys.argv[1]);T=15/bpm
for f in sys.argv[2:]:
    y,sr=librosa.load(f,sr=22050);S=librosa.power_to_db(librosa.feature.melspectrogram(y=y,sr=sr,hop_length=32,n_fft=512,n_mels=40),top_db=70);w=np.maximum(0,S[:,4:]-S[:,:-4]).mean(0);t=(np.arange(len(w))+2)*32/sr;r=[]
    for q in range(int(t[-1]/(128*T))):
        s=(t>=q*128*T)&(t<(q+1)*128*T);ph=w[s]**2;a=2*np.pi*t[s]
        k=[abs((ph*np.exp(1j*a/(T*m))).sum())/ph.sum() for m in(2,)][0];r.append((int(1000*np.angle((ph*np.exp(1j*a/(2*T))).sum())/(2*np.pi)*2*T),round(float(k),1)))
    print(f,r)
