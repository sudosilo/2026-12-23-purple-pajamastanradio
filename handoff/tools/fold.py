"""Folds a part over 2 bars and prints kick, snare and hat strength on 32 steps, plus the best offset. python3 fold.py bpm start_s end_s files. ORANGE PHONE EDIT"""
import sys,librosa,numpy as np
bpm,a,b=map(float,sys.argv[1:4]);st=15/bpm
off=None
for f in sys.argv[4:]:
    y,sr=librosa.load(f,sr=22050,offset=a,duration=b-a);S=librosa.power_to_db(librosa.feature.melspectrogram(y=y,sr=sr,hop_length=64,n_fft=1024,n_mels=48),top_db=70);d=np.maximum(0,S[:,2:]-S[:,:-2]);t=a+(np.arange(d.shape[1])+1)*64/sr;w=d.mean(0)
    z=(w*np.exp(-2j*np.pi*t/st)).sum();o=(-np.angle(z)/(2*np.pi)*st)%st
    if off is None:off=o
    print(f,'grid offset %.0f ms'%(o*1000),'used %.0f'%(off*1000));k=np.round((t-off)/st).astype(int)%32
    for n,g in(('kick',d[:3].mean(0)),('snare',d[14:28].mean(0)),('hat',d[36:].mean(0))):
        # strongest hit near each step, averaged over bars
        q=np.round((t-off)/st).astype(int);u=np.unique(q);m={}
        for s in u:m.setdefault(s%32,[]).append(g[q==s].max())
        v=[int(round(np.mean(m.get(i,[0])))) for i in range(32)];print('  ',n,v[:16],v[16:])
