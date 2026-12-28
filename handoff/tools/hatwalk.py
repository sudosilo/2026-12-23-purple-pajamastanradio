"""Finds hats that walk apart. Times each hat in two parts and prints how far apart the close pairs are, 8 beats at a time. python3 hatwalk.py a b bpm|beats.npy. ORANGE PHONE EDIT"""
import sys,numpy as np,subprocess
from scipy.signal import butter,sosfilt,find_peaks
SR=22050
def hats(f):
    x=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',f,'-ac','1','-ar',str(SR),'-f','f32le','-']),'f4');x=sosfilt(butter(4,6000,'high',fs=SR,output='sos'),x);h=22
    n=len(x)//h;e=np.sqrt((x[:n*h].reshape(n,h)**2).mean(1));e=np.convolve(e,np.ones(3)/3,'same');l=20*np.log10(e+1e-6);d=l[6:]-l[:-6];d=np.concatenate([np.zeros(3),d,np.zeros(3)])
    p,_=find_peaks(d,height=9,distance=35);p=p[[l[q:q+12].max()>-52 for q in p]];return p*h/SR
if __name__=='__main__':
    a,b=hats(sys.argv[1]),hats(sys.argv[2]);end=max(a[-1],b[-1])
    t=np.load(sys.argv[3]) if sys.argv[3].endswith('.npy') else np.arange(0,end,60/float(sys.argv[3]));out=[]
    for i in range(0,len(t)-8,8):
        A=a[(a>=t[i])&(a<t[i+8])];g=(t[i+8]-t[i])/8/4/2
        if not len(A) or not len(b):continue
        j=np.clip(np.searchsorted(b,A),1,len(b)-1);d=np.where(abs(b[j]-A)<abs(b[j-1]-A),b[j]-A,b[j-1]-A);d=d[abs(d)<min(g,.055)]
        if len(d)>=4:out.append((t[i],1000*np.median(d),1000*np.std(d),len(d)))
    o=np.array(out);print(len(o),'windows with both; median offset %.0f ms, windows over 15 ms: %d'%(np.median(o[:,1]),(abs(o[:,1])>15).sum()))
    print(' '.join('%d:%02d %+.0f(%.0f)'%(x[0]//60,x[0]%60,x[1],x[2]) for x in o))
