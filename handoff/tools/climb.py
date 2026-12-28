"""Joins movements at different tempos into one mix that never stops, with a climb between each. ORANGE PHONE EDIT
Each climb is 4 sections of 8 bars. The old movement plays the first 3, the new one plays the last 3, and both follow one smooth tempo curve, so every beat of the two lands together.
python3 climb.py name settings.json [ending bpm]. The settings hold four movements in play order, each already built by stemmix.py. build-mix.sh runs all of it."""
import numpy as np,soundfile as sf,subprocess,sys,json
sr=44100;PRE=int(.012*sr);LAY=('drums','bass','mel','wind','brk','air')
N=sys.argv[1];J=json.load(open(sys.argv[2]));MV=[(k,float(v['bpm']),len(v.get('intro',[]))+sum(n for _,n in v['story'])+len(v.get('outro',[])),0.) for k,v in J.items()];END=float(sys.argv[3]) if len(sys.argv)>3 else MV[0][1]
assert len(MV)==4,'the settings need exactly four movements'
import re
lufs=lambda f:float(re.findall(r'I:\s+(-?[\d.]+) LUFS',subprocess.run(['ffmpeg','-hide_banner','-i',f,'-af','ebur128','-f','null','-'],capture_output=True,text=True).stderr)[-1])
G=[10**((-14-lufs(m[0]+'.wav'))/20) for m in MV];print('gains',np.round(G,2))
# one long list of beat times for the whole mix
cur=0.;t=[0.];owner=[];pos=[]
def beats(T0,T1,n):
    for k in range(n):
        u=(k+.5)/n;s=u*u*(3-2*u);t.append(t[-1]+60/(T0*(T1/T0)**s))
beg=[]
for i,(n,b,z,_) in enumerate(MV):
    B=z*32
    if i==0:beg.append(0);beats(b,b,B-96)
    else:beg.append(len(t)-1-96);beats(b,b,B-96-96-(0 if i<3 else 32))
    nx=MV[i+1][1] if i<3 else END
    beats(b,nx,128)
    if i==3:print('end beats',len(t)-1-beg[-1],B)
t=np.array(t);print('beats',len(t)-1,'minutes %.2f'%(t[-1]/60),'movements start at',['%d:%02d'%(t[b]//60,t[b]%60) for b in beg])
TOT=int(t[-1]*sr)+3*sr;OUT={k:np.lib.format.open_memmap(N+'_R_%s.npy'%k,'w+','f4',(TOT,2)) for k in LAY}
def fade(n,up):return (np.sin(np.linspace(0,np.pi/2,n))**2 if up else np.cos(np.linspace(0,np.pi/2,n))**2)[:,None].astype('f4')
for i,(n,b,z,_) in enumerate(MV):
    B=z*32;bt=t[beg[i]:beg[i]+B+1];src=PRE/sr+np.arange(B+1)*60/b
    for k in LAY:
        x,_s=sf.read(f'{n}_L_{k}.wav',dtype='float32');x=x*G[i]
        # straight middle is copied untouched, only the climbs are stretched
        a=0 if i==0 else 96;e=B-128 if i==3 else B-96
        def warp(b0,b1):
            pad=8;s0=int((src[b0])*sr)-int(.25*sr);s1=int(src[b1]*sr)+int(.25*sr);y=x[max(0,s0):s1];off=max(0,-s0);y=np.pad(y,((off,max(0,(s1-s0)-off-len(y))),(0,0)))
            r=(bt[b1]-bt[b0]+.5)/((s1-s0)/sr);L=int((bt[b1]-bt[b0]+.5)*sr);m=[(0,0)]+[(int(src[q]*sr)-s0,int((bt[q]-bt[b0]+.25)*sr)) for q in range(b0,b1+1,2)]+[(s1-s0,L)]
            open('/tmp/cm.txt','w').write('\n'.join('%d %d'%q for q in m));sf.write('/tmp/ca.wav',y,sr,subtype='FLOAT')
            subprocess.check_call(['rubberband','-q','-c','6' if k in('drums','brk') else '3','--timemap','/tmp/cm.txt','-t',str(L/(s1-s0)),'/tmp/ca.wav','/tmp/cb.wav'],stderr=subprocess.DEVNULL);w,_=sf.read('/tmp/cb.wav',dtype='float32');print(k,b0,b1,len(y),L,len(w)) if abs(len(w)-L)>300 or b1==0 else None;return w[int(.25*sr)-PRE:int(.25*sr)+int((bt[b1]-bt[b0])*sr)+PRE]
        parts=[]
        if i:parts.append((0,96,warp(0,96)))
        parts.append((a,e,x[int(src[a]*sr)-PRE:int(src[e]*sr)+PRE]));parts.append((e,B,warp(e,B)))
        F=2*PRE
        for j,(b0,b1,y) in enumerate(parts):
            y=y.copy();s=int(bt[b0]*sr)-PRE
            if j or i:y[:F]*=fade(F,1)
            y[-F:]*=fade(F,0)
            # who carries what during the shared 64 beats: melodies cross slowly, drums and bass change hands on a phrase
            if i and b0==0:
                q=lambda bb:int((bt[bb]-bt[0])*sr)+PRE;g=np.zeros(len(y),'f4')
                if k in('drums','bass'):g[q(32 if k=='drums' else 32)-PRE:]=1
                else:g[:q(64)]=np.linspace(0,1,q(64));g[q(64):]=1
                if k in('drums','bass'):g[q(32)-PRE:q(32)+PRE]=np.linspace(0,1,2*PRE)
                y*=g[:,None]
            if i<3 and b1==B:
                if k=='drums':print('tail',b0,b1,len(y),q(64),flush=True) if 0 else None
                q=lambda bb:int((bt[B-96+bb]-bt[B-96])*sr)+PRE;g=np.ones(len(y),'f4')
                if k in('drums','bass'):g[q(64)-PRE:q(64)+PRE]=np.linspace(1,0,2*PRE);g[q(64)+PRE:]=0
                else:g[q(32):]=np.linspace(1,0,len(y)-q(32))
                y*=g[:,None]
            if s<0:y=y[-s:];s=0
            m=min(len(y),TOT-s);OUT[k][s:s+m]+=y[:m]
        del x
    print(n,'done',flush=True)
np.save(N+'.beats.npy',t);json.dump(dict(TOT=TOT,beg=beg),open(N+'.beg.json','w'))
