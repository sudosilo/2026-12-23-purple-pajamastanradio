import numpy as np,librosa,sys
for f,bf in zip(sys.argv[1::2],sys.argv[2::2]):
    b=np.load(bf);y,sr=librosa.load(f,sr=22050);H,P=librosa.effects.hpss(y)
    C=librosa.feature.chroma_cqt(y=H,sr=sr,hop_length=512);S=np.log(librosa.feature.melspectrogram(y=y,sr=sr,hop_length=512,n_mels=48)+1e-5);fr=sr/512
    def bt(X,k=4):
        q=np.interp(np.arange((len(b)-1)*k)/k,np.arange(len(b)),b)*fr;Z=np.array([X[:,int(a)] for a in q]).reshape(len(b)-1,-1);Z=Z-np.array([Z[max(0,i-16):i+16].mean(0) for i in range(len(Z))]);return Z/(np.linalg.norm(Z,axis=1,keepdims=True)+1e-9)
    for nm,X in(('chroma',C),('spec',S)):
        Z=bt(X);print(f,nm,{L:round(float((Z[L:]*Z[:-L]).sum(1).mean()),2) for L in(2,3,4,6,8,12,16,20,24,28,32,36,48,64,96)})
