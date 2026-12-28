"""Every stretch of a beat or more where drums and break together drop out. python3 beathole.py name bpm. ORANGE PHONE EDIT"""
import sys,numpy as np,soundfile as sf
n,bpm=sys.argv[1],float(sys.argv[2]);d=sf.read(n+'_L_drums.wav',dtype='float32')[0].mean(1);d+=sf.read(n+'_L_brk.wav',dtype='float32')[0].mean(1);b=60/bpm*44100;B=int(len(d)//b);e=np.array([20*np.log10(np.sqrt((d[int(i*b):int((i+1)*b)]**2).mean())+1e-6) for i in range(B)]);m=np.median(e);q=e<m-9;r=[];i=0
while i<B:
    if q[i]:
        j=i
        while j<B and q[j]:j+=1
        if j-i>1:r.append((i//32,'%d:%02d'%(i*b/44100//60,i*b/44100%60),i%32,j-i))
        i=j
    i+=1
print('median %.0f'%m,len(r),'holes over a beat',r)
