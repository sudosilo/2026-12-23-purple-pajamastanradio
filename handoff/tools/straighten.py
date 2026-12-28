"""Holds a drifting song at one tempo. python3 straighten.py song.wav beats.npy out.wav BPM  ORANGE PHONE EDIT"""
import numpy as np,soundfile as sf,sys,subprocess,os,tempfile
from scipy.ndimage import gaussian_filter1d
src,bf,out,bpm=sys.argv[1],sys.argv[2],sys.argv[3],float(sys.argv[4]);x,sr=sf.read(src,dtype='float32');b=np.load(bf)
k=np.arange(len(b));g=60/bpm;p=np.polyfit(k,b,1);s=np.polyval(p,k)+gaussian_filter1d(b-np.polyval(p,k),3,mode='nearest')
idx=k[::4];t=s[0]+g*idx
with tempfile.NamedTemporaryFile('w',suffix='.txt',delete=False) as f:
    f.write('0 0\n');[f.write('%d %d\n'%(round(s[i]*sr),round(v*sr))) for i,v in zip(idx,t) if round(s[i]*sr)>0]
    L=t[-1]+len(x)/sr-s[idx[-1]];f.write('%d %d\n'%(len(x),round(L*sr)))
subprocess.check_call(['rubberband','-q','-c','5','--timemap',f.name,'-t',str(L/(len(x)/sr)),src,out]);os.unlink(f.name)
np.save(out+'_g.npy',s[0]+g*k);print('done',L)
