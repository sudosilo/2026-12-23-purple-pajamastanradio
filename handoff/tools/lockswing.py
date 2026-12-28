"""Gives a break the same swing as the drums, hit by hit, so hats never slide against each other. ORANGE PHONE EDIT
python3 lockswing.py break.wav bpm out.wav on_ms off_ms     on_ms and off_ms are where the drums place hats on and between the eighth notes, from hatwalk style timing"""
import sys,numpy as np,soundfile as sf,subprocess
from hatwalk import hats
f,bpm,o,on,off=sys.argv[1],float(sys.argv[2]),sys.argv[3],float(sys.argv[4])/1000,float(sys.argv[5])/1000;st=15/bpm
x,sr=sf.read(f,dtype='float32');h=hats(f);g=np.round((h-.008)/st).astype(int);tg=g*st+np.where(g%2==0,on,off);ok=abs(h-tg)<.045;A={}
for a,b,k in zip(h[ok],tg[ok],g[ok]):
    if k not in A or abs(a-b)<abs(A[k][0]-A[k][1]):A[k]=(a,b)
P=int(.5*sr);R=[(0,0)]
for k in sorted(A):
    a,b=int((A[k][0]-.004)*sr)+P,int((A[k][1]-.004)*sr)+P
    if a>R[-1][0]+900 and b>R[-1][1]+900:R.append((a,b))
y=np.concatenate([np.zeros((P,2),'f4'),x,np.zeros((P,2),'f4')]);R.append((len(y),len(y)));open('/tmp/ls.txt','w').write('\n'.join('%d %d'%r for r in R));sf.write('/tmp/ls_a.wav',y,sr,subtype='FLOAT')
subprocess.check_call(['rubberband','-q','-2','-c','6','--timemap','/tmp/ls.txt','-t','1','/tmp/ls_a.wav','/tmp/ls_b.wav'],stderr=subprocess.DEVNULL)
z,_=sf.read('/tmp/ls_b.wav',dtype='float32');z=np.pad(z,((0,max(0,P+len(x)-len(z))),(0,0)))[P:P+len(x)];sf.write(o,z,sr,subtype='FLOAT');print(f,'hits locked',len(R)-2,'of',len(set(g)))
