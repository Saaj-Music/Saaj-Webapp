import os
import numpy as np, json
from scipy.io import wavfile as sf
from scipy.signal import resample_poly
from pathlib import Path
from functools import lru_cache
root=Path(__file__).resolve().parents[1]
app=Path(os.environ.get("VISMAAD_IOS_ROOT",root.parent)) / 'App'
if not (app / 'VajaSamples').is_dir():
 raise SystemExit("Set VISMAAD_IOS_ROOT to your iOS checkout to rebuild the study.")
rng=np.random.default_rng(51)
sr=44100
b=60/96
n=round(sr*b*64)
a=np.zeros((3,n))
score=[]
@lru_cache(None)
def load(x):
 r,f=sf.read(app / (x+'.wav'))
 assert r==sr
 return f.astype(float)/32768
def lay(c,t,y,d,g,fade=.04):
 i=round(sr*t);l=min(round(d*sr),len(y),n-i)
 if l<=0:return
 y=y[:l].copy();k=min(l,int(fade*sr))
 y[-k:]*=np.linspace(1,0,k)
 a[c,i:i+l]+=g*y
for beat,x in enumerate('da dh dh da da dh dh da da tin tin ta ta dh dh da'.split()*4):
 slot=rng.integers(0,5)
 f='TablaSamples/bol_'+x+'_'+str(slot)
 v=1.22 if beat%16==0 else 1 if beat%4==0 else rng.uniform(.72,.93)
 t=beat*b+rng.uniform(.001,.009)
 lay(1,t,load(f),.78,v)
 if x in ('da','dh'):lay(1,t,load(f+'_bass'),.78,v)
 if beat%16 in (6,14,15):lay(1,t+.5*b,load('TablaSamples/bol_na_'+str(slot)),.39,.45)
 if beat%4==0:
  for m in [49,56]:lay(2,t,load('VajaSamples/vaja_'+str(m)),4*b,.15,.29)
lines=[
'0 2 4 7 6 4:2 2 -1 2 4 6 4 2 0:2',
'-1 2 4:2 4 6 7:2 9 7 6 4 6 4 2:2',
'4 6 7 9 11 12:2 11 9 7 6 4 2 4 6 7',
'9 7 6 4 6 4:2 2 -1 2 4 6 4 2 0:2']
i=0
for line in lines:
 for w in line.split():
  m=61+int(w.split(':')[0]);d=float(w.split(':')[-1]) if ':' in w else 1
  t=i*b;f=load('VajaSamples/vaja_'+str(min(72,m)))
  if m==73:f=resample_poly(f,100,106)
  lay(0,t,f,b*d-.014,.78*rng.uniform(.86,1.04),.086)
  score.append(dict(midi=m,start=t,end=t+b*d-.02,confidence=1));i+=d
assert i==64
for c in range(3):
 a[c]/=max(abs(a[c]));a[c]*=[.55,.5,.115][c]
 a[c,int(.116*sr):]+=.075*a[c,:-int(.116*sr)]
 a[c,-3500:]*=np.linspace(1,0,3500)
a*=.92/max(abs(a.sum(axis=0)))
sf.write(root / "assets/yaman.wav",sr//2,(32767*resample_poly(a.sum(axis=0),1,2)).astype(np.int16))
(root / 'assets/yaman.json').write_text(json.dumps(dict(notes=score,tonic=61,bpm=96,sam=0,beats=[b*i for i in range(64)],taal='Teentaal',confidence=1)))
