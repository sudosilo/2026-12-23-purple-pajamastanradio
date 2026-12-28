import sys,numpy as np,soundfile as sf
from scipy.signal import butter,sosfilt
n,a,b,st=sys.argv[1],*map(float,sys.argv[2:5]);so=butter(2,200,'high',fs=44100,output='sos')
for k in('drums','bass','mel','wind','brk','air'):
    f=sf.SoundFile(f'{n}_L_{k}.wav');f.seek(int(a*44100));x=f.read(int((b-a)*44100),dtype='float32').mean(1);x=sosfilt(so,x) if len(sys.argv)>5 else x;h=int(st*44100);print('%-6s'%k,' '.join('%4d'%(10*np.log10((x[i:i+h]**2).mean()+1e-10)) for i in range(0,len(x)-h+1,h)))
