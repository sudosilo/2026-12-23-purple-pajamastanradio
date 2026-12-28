"""Follows a part whose speed wanders, by the phase of its 16th notes, unwrapped, and saves beat times for lockbeats.py. python3 track.py in.wav bpm end_s start_late_ms out.npy. ORANGE PHONE EDIT"""
import sys,numpy as np,librosa
from scipy.ndimage import gaussian_filter1d
f,bpm,end,lag,o=sys.argv[1],float(sys.argv[2]),float(sys.argv[3]),float(sys.argv[4]),sys.argv[5]
y,sr=librosa.load(f,sr=22050,duration=end+1);S=librosa.power_to_db(librosa.feature.melspectrogram(y=y,sr=sr,hop_length=32,n_fft=512,n_mels=40),top_db=60);w=np.maximum(0,S[:,4:]-S[:,:-4]).mean(0)**2;t=(np.arange(len(w))+2)*32/sr;T=15/bpm;z=w*np.exp(2j*np.pi*t/T)
bar=16*T;n=int(end/bar);c=np.array([(i+.5)*bar for i in range(n)]);Z=np.array([(z*np.exp(-.5*((t-x)/(1.3*bar))**2)).sum() for x in c]);W=np.array([(w*np.exp(-.5*((t-x)/(1.3*bar))**2)).sum() for x in c])
p=np.unwrap(np.angle(Z))/(2*np.pi)*T*1000;p+=round((lag-p[0])/(T*1000))*T*1000;p=gaussian_filter1d(p,1.5,mode='nearest')
print(f,'late, ms',[int(v) for v in p],'steady',[round(float(v),1) for v in abs(Z)/W][::4]);b=np.arange(n*4+5);np.save(o,b*60/bpm+np.interp(b*60/bpm,c,p)/1000)
