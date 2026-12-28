import numpy as np,soundfile as sf,sys
x,sr=sf.read(sys.argv[1],dtype='float32');m=x.mean(1);h=441;e=20*np.log10(np.sqrt((m[:len(m)//h*h].reshape(-1,h)**2).mean(1))+1e-7)
r=np.convolve(e,np.ones(50)/50,'same');end=len(r)-1200
print('minutes %.1f'%(len(m)/sr/60),'peak %.2f'%np.abs(x).max(),'half second dips below -28:',[(int(i/100//60),int(i/100%60)) for i in np.flatnonzero((r[1:end]<-28)&(r[:end-1]>=-28))][:12])
d=np.abs(np.diff(m));t=np.percentile(d[::11],99.99);i=np.flatnonzero(d>4*t);print('clicks',len(np.unique(i//4410)))
