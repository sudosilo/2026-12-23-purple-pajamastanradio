"""Puts every Dry Lake take on one exact 127 BPM grid, bar 1 at zero. ORANGE PHONE EDIT"""
import numpy as np,soundfile as sf,subprocess
from scipy.ndimage import gaussian_filter1d
sr=44100;G=60/127
def fitmap(f,first=0,sm=4):
    b=np.load('b_'+f+'.npy');k=np.arange(len(b));p=np.polyfit(k,b,1);s=np.polyval(p,k)+gaussian_filter1d(b-np.polyval(p,k),sm,mode='nearest');return s[first:]
def straightline(f,shiftbeats=0):
    b=np.load('b_'+f+'.npy');k=np.arange(len(b));g,t=np.polyfit(k,b,1);return t+g*(k+shiftbeats)
M={}
D1=straightline('lake1_drums');D2=straightline('lake2_drums');D3=straightline('lake3_drums',-1);D4=straightline('lake4_drums',-1)
for t,m in(('lake1_drums',D1),('lake2_drums',D2),('lake3_drums',D3),('lake4_drums',D4)):M[t]=m
for a in(1,2):
    for k in('bass','duduk','high','air'):M['lake%d_%s'%(a,k)]=D2
    M['lake%d_break'%a]=fitmap('lake%d_break'%a,3);M['lake%d_pan'%a]=fitmap('lake%d_pan'%a)
for a in(3,4):
    for k in('bass','duduk'):M['lake%d_%s'%(a,k)]=D4
for f,m in M.items():
    x,_=sf.read(f+'.wav',dtype='float32');P=int(sr*.5);x=np.concatenate([np.zeros((P,2),'f4'),x,np.zeros((sr*3,2),'f4')]);sf.write('/tmp/a.wav',x,sr,subtype='FLOAT')
    s=m+.5;n=len(s);t=s[0]+G*np.arange(n);R=[(0,0)]+[(int(round(s[i]*sr)),int(round(t[i]*sr))) for i in range(0,n,4)];R=[r for i,r in enumerate(R) if i==0 or r[0]>R[i-1][0]];L=t[-1]+len(x)/sr-s[-1];R.append((len(x),int(L*sr)))
    open('/tmp/m.txt','w').write('\n'.join('%d %d'%r for r in R));subprocess.check_call(['rubberband','-q','-c','6' if('drums' in f or 'break' in f) else '3','--timemap','/tmp/m.txt','-t',str(L*sr/len(x)),'/tmp/a.wav','/tmp/b.wav'],stderr=subprocess.DEVNULL)
    y,_=sf.read('/tmp/b.wav',dtype='float32');a=int(round(s[0]*sr));sf.write('K'+f[4:]+'.wav',y[a:],sr,subtype='FLOAT')
