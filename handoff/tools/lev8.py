import sys,numpy as np,soundfile as sf
b=float(sys.argv[1])
for f in sys.argv[2:]:
    x,s=sf.read(f,dtype='float32');N=int(32*60/b*s);print('%-10s'%f,' '.join('%4d'%(20*np.log10(np.sqrt((x[i*N:(i+1)*N]**2).mean())+1e-5)) for i in range(int(len(x)/N+.2))))
