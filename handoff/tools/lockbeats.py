"""Straightens a part whose speed wanders, from its tracked beats. python3 lockbeats.py in.wav beats.npy out.wav outbpm nbeats. ORANGE PHONE EDIT"""
import sys,numpy as np,soundfile as sf,subprocess
from scipy.signal import savgol_filter
f,bf,o,B,n=sys.argv[1],sys.argv[2],sys.argv[3],float(sys.argv[4]),int(sys.argv[5]);t=np.load(bf)[:n+4];k=np.arange(len(t));l=np.polyfit(k,t,1);t=np.polyval(l,k)+savgol_filter(t-np.polyval(l,k),33,2)
x,s=sf.read(f,dtype='float32');P=int(.5*s);x=np.concatenate([np.zeros((P,2),'f4'),x[:int((t[-1]+1)*s)]]);u=t[0]+.5+60/B*k;R=[(0,0)]+[(int((t[i]+.5)*s),int(u[i]*s)) for i in range(0,len(t),2)];E=u[-1]+len(x)/s-t[-1]-.5;R.append((len(x),int(E*s)))
open('/tmp/m.txt','w').write('\n'.join('%d %d'%r for r in R));sf.write('/tmp/a.wav',x,s,subtype='FLOAT');subprocess.check_call(['rubberband','-q','-c','6','--timemap','/tmp/m.txt','-t',str(E*s/len(x)),'/tmp/a.wav','/tmp/b.wav'],stderr=subprocess.DEVNULL)
y,_=sf.read('/tmp/b.wav',dtype='float32');sf.write(o,y[int(round((t[0]+.5)*s)):],s,subtype='FLOAT')
