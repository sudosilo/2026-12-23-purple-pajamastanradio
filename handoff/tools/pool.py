"""Pools several versions of a song into one source. ORANGE PHONE EDIT
python3 pool.py out.wav BPM UNIT  song.wav beats.npy firstbeat semitones  [next song ...]"""
import numpy as np,soundfile as sf,sys,subprocess
out,bpm,U=sys.argv[1],float(sys.argv[2]),int(sys.argv[3]);A=sys.argv[4:];g=60/bpm;sr=44100;L=[];ref=None;k=0
for q in range(0,len(A),4):
    f,bf,o,st=A[q],A[q+1],int(A[q+2]),float(A[q+3]);subprocess.check_call([sys.executable,'straighten.py',f,bf,'/tmp/st.wav',str(bpm)])
    x,_=sf.read('/tmp/st.wav',dtype='float32');t=np.load('/tmp/st.wav_g.npy')
    if st:
        sf.write('/tmp/s1.wav',x,sr,subtype='FLOAT');subprocess.check_call(['rubberband','-q','-c','5','-p',str(st),'/tmp/s1.wav','/tmp/s2.wav']);x,_=sf.read('/tmp/s2.wav',dtype='float32')
    n=(len(t)-1-o)//U;a=int(round(t[o]*sr));e=a+int(round(n*U*g*sr));x=x[a:e]
    r=np.sqrt(np.median((x[:len(x)//4410*4410].reshape(-1,4410,2)**2).mean((1,2))));ref=ref or r;x=x*(ref/r);print(f,'sections',k,'to',k+n-1);k+=n;L.append(x)
x=np.concatenate(L+[np.zeros((sr,2),'f4')]);x*=min(1,.9/np.abs(x).max());sf.write(out,x,sr,subtype='FLOAT');np.save(out+'_b.npy',np.arange(k*U+2)*g+.0)
