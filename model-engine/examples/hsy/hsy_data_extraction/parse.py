import re, glob, json, sys
NUM = re.compile(r'\(?-?[\d,]+(?:\.\d+)?\)?|—')
def nums(s):
    out=[]
    for t in re.findall(r'\(?\$?\s*[\d]{1,3}(?:,\d{3})+\)?|\(?\b\d+\)?|—', s):
        t=t.replace('$','').replace(' ','')
        if t=='—': out.append(0.0); continue
        neg=t.startswith('(')
        v=float(t.strip('()').replace(',',''))
        out.append(-v if neg else v)
    return out
def section(txt, start_pat, end_pat, maxlines=120):
    lines=txt.split('\n')
    for i,l in enumerate(lines):
        if re.search(start_pat,l):
            out=[]
            for l2 in lines[i:i+maxlines]:
                out.append(l2)
                if re.search(end_pat,l2): break
            return out
    return []
def parse(lines):
    rows=[]; pending=''
    for l in lines:
        m=re.match(r'^\s*([A-Za-z—\'’,\(\)\.&\-/ :]+?)\s{2,}(.*)$', l)
        if m and re.search(r'\d|—', m.group(2)):
            lab=(pending+' '+m.group(1)).strip(); pending=''
            v=nums(m.group(2))
            if v: rows.append((lab, v)); continue
        s=l.strip()
        if s and not re.search(r'\d{3}', s) and len(s)<90: pending=s if not s.endswith(':') else ''
        else: pending=''
    return rows
