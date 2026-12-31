"""Writes the tempo map of a finished mix, so Stompbox Lab and Dust Devil can play in time with it on the air. BLUE PHONE EDIT
python3 grid.py settings.json "FileNameOnTheStation.mp3" seconds_of_the_layers grids_folder [ms_of_the_first_beat]
The settings are the ones build-mix.sh or stemmix.py used, so the bars come from the same sums that built the mix.
A map is {bars, seg:[[bar, ms, bpm], ...]}. Each entry says where a bar begins in the song and the tempo from there on."""
import json,sys,os,hashlib,base64
# stemmix.py puts the first beat 12 ms in. Didgeri Did measured at 0, so listen to the drums layer and give a sixth word, in ms, when a song differs.
FIRST=float(sys.argv[5])/1000 if len(sys.argv)>5 else .012
def size(v):return len(v.get('intro',[]))+v.get('cycles',1)*sum(n for _,n in (v.get('story') or (('deep',8),('answer',8),('myth',6),('climb',4),('peak',10))))+len(v.get('outro',[]))
def steady(bpm,sections,first):return [first+i*60/bpm for i in range(sections*32+1)]
def climb(J,end):
    M=[(float(v['bpm']),size(v)) for v in J.values()];t=[0.]
    def beats(a,b,n):
        for k in range(n):
            u=(k+.5)/n;t.append(t[-1]+60/(a*(b/a)**(u*u*(3-2*u))))
    for i,(b,z) in enumerate(M):
        beats(b,b,z*32-(96 if i==0 else 192 if i<3 else 224));beats(b,M[i+1][0] if i<3 else end,128)
    return t
def beats_of(J,seconds):
    if J.get('tool')=='lake.py':return steady(127,round((seconds-4)/(32*60/127)),0.),4
    if 'bpm' in J:return steady(J['bpm'],size(J),FIRST),1
    # the ending tempo is not in the settings, so it is found from the length: the finished layers run one second past the last beat
    first=float(next(iter(J.values()))['bpm']);c=[e/2 for e in range(120,520)];best=min(c,key=lambda e:(round(abs(climb(J,e)[-1]+1-seconds),2),abs(e-first)));return climb(J,best),1
def squeeze(b,tol=.0015):
    """Straight runs of bars become one entry. No bar moves by more than a millisecond and a half."""
    seg=[];i=0;n=len(b)-1
    while i<n:
        j=i+1
        while j<n and all(abs(b[i]+(b[j+1]-b[i])*(k-i)/(j+1-i)-b[k])<=tol for k in range(i+1,j+1)):j+=1
        seg.append([i,round(b[i]*1000,2),round(240*(j-i)/(b[j]-b[i]),4)]);i=j
    return dict(bars=n,seg=seg)
if __name__=='__main__':
    J=json.load(open(sys.argv[1]));sec=float(sys.argv[3]);t,tail=beats_of(J,sec)
    if abs(t[-1]+tail-sec)>.25:sys.exit('STOP: these settings make %.1f seconds and the layers run %.1f, so this is not the same mix'%(t[-1]+tail,sec))
    track=base64.urlsafe_b64encode(hashlib.sha256(('song/'+sys.argv[2]).encode()).digest()).decode()[:12];g=squeeze(t[::4]);g['name']=sys.argv[2]
    json.dump(g,open(os.path.join(sys.argv[4],track+'.json'),'w'),separators=(',',':'));print(sys.argv[2],track,g['bars'],'bars',len(g['seg']),'entries, off by %.3f s'%(t[-1]+tail-sec), 'ends at %.1f bpm'%g['seg'][-1][2])
