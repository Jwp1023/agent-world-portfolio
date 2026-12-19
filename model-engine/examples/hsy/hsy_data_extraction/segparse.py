import sys,re; sys.path.insert(0,'.')
from parse import *; from files import FILES
KEYS=[('conf',r'^North America Confectionery'),('salty',r'^North America Salty'),('intl',r'^International'),('tot',r'^Total segment income'),('corp',r'^Unallocated corporate')]
def seg(k):
    t=open(f"txt/{FILES[k]}.txt").read()
    m=re.search(r'\n\s*Segment [Ii]ncome:\s*\n',t)
    if not m:
        lines=t.split('\n')
        for i,l in enumerate(lines):
            if l.strip().startswith('Total segment income'):
                v=nums(l)
                if len(v)>=4:
                    corp=None
                    for l2 in lines[i:i+5]:
                        if 'Unallocated corporate' in l2: corp=nums(l2)[-1] if nums(l2) else None
                    return {'conf':v[0]/1000,'salty':v[1]/1000,'intl':v[2]/1000,'tot':v[3]/1000,'corp':corp/1000}
    s=t[m.end():].split('\n')[:20]
    d={}
    def nn(line):
        line=re.sub(r'\((\d)\)','',line.split('  ',1)[1] if '  ' in line.strip() else line)
        out=[]
        for a in [z for z in re.findall(r'\(?[\d,]+\.?\d*\)?',line) if re.search(r'\d',z)]:
            neg=a.startswith('(');x=float(a.strip('()').replace(',','')); out.append(-x if neg else x)
        return out
    pairs=[]
    for raw in s:
        st=raw.strip()
        if not st: continue
        lab=re.split(r'\s{2,}|\$',st)[0]
        pairs.append((lab,nn(raw.strip())))
    for l,v in pairs:
        l=re.sub(r'\s+',' ',l).strip()
        if l.startswith('Operating profit'): break
        for key,pat in KEYS:
            if re.search(pat,l) and key not in d and v: d[key]=v[0]
    sc=1000.0 if d.get('tot',0)>50000 else 1.0
    return {x:y/sc for x,y in d.items()}
out={}
for y in (24,25,26):
    for q in (1,2,3):
        k=f"{q}Q{y}"
        if k in FILES: out[f"{q}Q-{y}"]=seg(k)
    if f"FY{y}" in FILES:
        fy=seg(f"FY{y}"); out[f"4Q-{y}"]={x:round(fy[x]-sum(out[f'{q}Q-{y}'][x] for q in (1,2,3)),3) for x in fy}
for l,d in out.items(): print(l,{k:round(v,1) for k,v in d.items()}, round(d['conf']+d['salty']+d['intl']-d['tot'],2))
import pprint; open('seg_data.py','w').write('SEG='+pprint.pformat(out))
