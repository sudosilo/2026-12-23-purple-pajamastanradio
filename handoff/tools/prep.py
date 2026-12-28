"""Puts every part on one tempo with bar one at zero, in key and level. python3 prep.py plan.json. ORANGE PHONE EDIT
plan: {"bpm":212,"parts":[["in.wav","out.wav",bpm,shift,"kind",semitones,max sections or 0]]}"""
import json,sys,numpy as np,soundfile as sf,subprocess
P=json.load(open(sys.argv[1]));B=P['bpm'];sr=44100;N=int(round(32*60/B*sr));db=lambda x:20*np.log10(np.sqrt((x**2).mean())+1e-7);TG=dict(drums=-21,bass=-21.5,mel=-24,wind=-24,brk=-21)
for f,o,bpm,sh,kind,semi,mx in P['parts']:
    cmd=['rubberband','-q','-c','6' if kind in('drums','brk') else '3','-t',str(bpm/B)]+(['-p',str(semi)] if semi else [])
    subprocess.check_call(cmd+[f,'/tmp/pq.wav'],stderr=subprocess.DEVNULL);x,_=sf.read('/tmp/pq.wav',dtype='float32');s=int(sh*bpm/B*sr);x=x[s:] if s>=0 else np.pad(x,((-s,0),(0,0)))
    if mx:x=x[:mx*N+4000]
    n=len(x);v=[db(x[i*N:(i+1)*N]) for i in range(int(n/N+.1))];m=np.median([a for a in v if a>max(v)-14]);x*=10**((TG[kind]-m)/20);L=P.get('len',250)*sr if not mx else mx*N+2000;x=np.pad(x[:L],((0,max(0,L-n)),(0,0)));sf.write(o,x,sr,subtype='FLOAT');print(o,len(v),[int(a+TG[kind]-m) for a in v])
