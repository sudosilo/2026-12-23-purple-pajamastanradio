import numpy as np,soundfile as sf,librosa,sys
def track(x,sr,bpm,out):
    m=librosa.resample(x.mean(1),orig_sr=sr,target_sr=22050);hop=128;fr=22050/hop
    S=librosa.feature.melspectrogram(y=m,sr=22050,hop_length=hop,n_fft=1024,n_mels=64,fmax=11000)
    L=librosa.power_to_db(S,ref=np.max,top_db=70);d=np.maximum(0,L[:,2:]-L[:,:-2]);
    low=d[:6].mean(0);rest=d[6:].mean(0)
    nrm=lambda v:v/(np.convolve(v,np.ones(int(8*fr))/int(8*fr),'same')+.3)
    o=np.r_[0,0,nrm(low)*1.3+nrm(rest)]
    o=np.convolve(o,np.hanning(7)/np.hanning(7).sum(),'same')
    P=60/bpm*fr; n=len(o);C=np.full(n,-1e9);B=np.full(n,-1);lo,hi=int(P*.94),int(np.ceil(P*1.06));lag=np.arange(lo,hi+1);pen=-600*np.log(lag/P)**2
    C[:hi+1]=o[:hi+1]
    for i in range(hi+1,n):
        c=C[i-lag]+pen;j=int(np.argmax(c));C[i]=o[i]+c[j];B[i]=i-lag[j]
    i=n-hi+int(np.argmax(C[n-hi:]));b=[]
    while i>=0:b.append(i);i=B[i]
    b=np.array(b[::-1])/fr;np.save(out,b);np.save(out+'_on',o);return b,o,fr
if __name__=='__main__':
    x,sr=sf.read(sys.argv[1],dtype='float32');b,o,fr=track(x,sr,float(sys.argv[2]),sys.argv[3])
    g=np.diff(b);print(len(b),'beats; median',round(np.median(g),4),'bpm',round(60/np.median(g),2))
    for t in range(0,int(b[-1]),60):
        s=(b[:-1]>=t)&(b[:-1]<t+60);k=(b[:-1][s]*fr).astype(int);half=((b[:-1][s]+np.median(g)/2)*fr).astype(int);half=half[half<len(o)]
        print('%2d min bpm %.2f jitter %.0fms on/off strength %.2f/%.2f'%(t//60,60*s.sum()/(b[1:][s][-1]-b[:-1][s][0]),1000*np.std(g[s]),o[k].mean(),o[half].mean()))
