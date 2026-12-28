"""Finds true copies: how alike each beat, bar and phrase is to the one right after it, as raw sound. 1.0 is an exact loop. ORANGE PHONE EDIT"""
import sys,numpy as np,subprocess
f,bpm=sys.argv[1],float(sys.argv[2]);sr=4000
x=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',f,'-af','highpass=f=130','-ac','1','-ar',str(sr),'-f','f32le','-']),'f4');b=60/bpm*sr;o=[]
for n in(1,2,4,16,32):
    L=int(n*b);r=[]
    for i in np.arange(0,len(x)-L-int(n*b)-50,n*b if n>2 else 4*b):
        a=x[int(i):int(i)+L];best=0
        for s in range(-12,13):
            j=int(i+n*b)+s
            if j<0:continue
            c=x[j:j+L]
            if len(c)<L:continue
            best=max(best,float(a@c/np.sqrt((a@a)*(c@c)+1e-12)))
        r.append(best)
    r=np.array(r);o.append('%d beats mean %.2f over.9 %d%%'%(n,r.mean(),100*(r>.9).mean()))
print(f.split('/')[-1],'|',' | '.join(o))
