import sys,re,pprint; sys.path.insert(0,'.')
from parse import *; from files import FILES
def norm(l): return re.sub(r'^(Operating|Investing|Financing) Activities ','',re.sub(r'\s+',' ',l)).strip()
CFMAP=[('ni',r'^Net income'),('da',r'^Depreciation and amort'),('sbc',r'^Stock-based comp'),('dtax',r'^Deferred income taxes'),
 ('deriv',r'^Unrealized'),('oth_nc',r'^(Write-down|Other$|Goodwill impairment|Contingent consideration adj)'),
 ('ar',r'^Accounts receivable'),('inv',r'^Inventories'),('prep',r'^Prepaid'),('ap',r'^Accounts payable and accrued'),
 ('acctax',r'^Accrued income taxes'),('pension',r'^Contributions to pension'),('oth_al',r'^Other assets and liab'),
 ('cfo',r'^Net cash provided by operating'),('capex',r'^Capital additions'),('acq',r'^Business acquisitions'),
 ('oth_inv',r'^(Equity investments in tax|Receipts|Purchase of intangible|Other investing)'),('cfi',r'^Net cash (used in|provided by) investing'),
 ('std',r'^Net (increase|decrease|\(decrease\) increase|increase \(decrease\)) in short-term debt'),('ltb',r'^Long-term borrowings'),
 ('ltr',r'^Repayment of long-term'),('div',r'^Cash dividends'),('repo',r'^Repurchase of common'),
 ('issue',r'^(Exercise of stock options|Proceeds from exercised)'),('oth_fin',r'^(Taxes withheld|Contingent consideration paid)'),
 ('cff',r'^Net cash (used in|provided by|\(used in\) provided by|provided by \(used in\)) financing'),('fx',r'^Effect of exchange'),
 ('beg',r'^Cash and cash equivalents, beginning'),('end',r'^Cash and cash equivalents, end')]
def cf_ytd(k):
    t=open(f"txt/{FILES[k]}.txt").read()
    s=section(t,r'CONSOLIDATED STATEMENTS OF CASH FLOWS\s*$',r'Cash and cash equivalents, end of (period|year)',maxlines=100)
    d={}; un=[]
    for l,v in parse(s):
        l=norm(l)
        if not v or l.startswith(('Three','Six','Nine','Net income including')) and 'Net income including' not in l: continue
        if l.startswith('Net income including'): l='Net income'
        for key,pat in CFMAP:
            if re.search(pat,l): d[key]=d.get(key,0)+v[0]; break
        else: un.append(l)
    return d,un
ISMAP=[('sales',r'^Net sales'),('cogs',r'^Cost of sales'),('gp',r'^Gross profit'),('sga',r'^Selling, marketing'),
 ('realign',r'^Business realignment'),('impair',r'^Goodwill (and intangible asset )?impairment'),('oi',r'^Operating profit'),('int',r'^Interest expense'),
 ('oth',r'^Other \(income\)'),('pti',r'^Income before income taxes'),('tax',r'^Provision for income taxes'),('ni',r'^Net income$')]
def is_cur(k):
    t=open(f"txt/{FILES[k]}.txt").read()
    s=section(t,r'CONSOLIDATED STATEMENTS OF INCOME\s*$',r'Net income\s',maxlines=40)
    d={}
    for l,v in parse(s):
        l=norm(l)
        for key,pat in ISMAP:
            if re.search(pat,l) and key not in d: d[key]=v[0]; break
    return d
BSMAP=[('cash',r'^Cash and cash'),('ar',r'^Accounts receivable'),('inv',r'^Inventories'),('prep',r'^Prepaid'),('ppe',r'^Property'),
 ('gw',r'^Goodwill'),('intang',r'^Other intangibles'),('onca',r'^Other non-current assets'),('dta',r'^Deferred income taxes'),('ta',r'^Total assets'),
 ('ap',r'^Accounts payable'),('accr',r'^Accrued liabilities'),('acctax',r'^Accrued income taxes'),('std',r'^Short-term debt'),('cpltd',r'^Current portion'),
 ('ltd',r'^Long-term debt'),('oltl',r'^Other long-term liab'),('dtl',r'^Deferred income taxes'),('tl',r'^Total liabilities$'),('eq',r'^Total stockholders')]
def bs(k):
    t=open(f"txt/{FILES[k]}.txt").read()
    d={};prior={}
    seen_dta=False
    for l,v in parse(section(t,r'CONSOLIDATED BALANCE SHEETS\s*$',r'Total liabilities and stockholders')):
        l=norm(l)
        for key,pat in BSMAP:
            if re.search(pat,l):
                if key=='dta':
                    key='dtl' if seen_dta else 'dta'; seen_dta=True
                if key in d: break
                d[key]=v[0]; prior[key]=v[1] if len(v)>1 else None; break
    return d,prior
out=dict(CF={},IS={},BS={})
Q=lambda q,y:f"{q}Q-{y}"
for y in (24,25,26):
    ytd={}
    for q in (1,2,3,4):
        k=f"{q}Q{y}" if q<4 else f"FY{y}"
        if k not in FILES: continue
        d,un=cf_ytd(k)
        if un: print(k,'UNMAPPED',un)
        ytd[q]=d
        prev=ytd.get(q-1,{})
        out['CF'][Q(q,y)]={kk:d.get(kk,0)-(prev.get(kk,0) if kk not in('beg','end') else 0) for kk in set(d)|set(prev)}
        out['CF'][Q(q,y)]['beg']=(ytd[q-1]['end'] if q>1 else d['beg']); out['CF'][Q(q,y)]['end']=d['end']
    # IS
    ys={}
    for q in (1,2,3):
        k=f"{q}Q{y}"
        if k in FILES: out['IS'][Q(q,y)]=is_cur(k)
    if f"FY{y}" in FILES:
        fy=is_cur(f"FY{y}")
        out['IS'][Q(4,y)]={kk:fy.get(kk,0)-sum(out['IS'][Q(q,y)].get(kk,0) for q in (1,2,3)) for kk in fy}
for k in FILES:
    if k=='FY23':
        d,_=bs(k); out['BS']['4Q-23']=d
    else:
        d,_=bs(k); lab=Q(int(k[0]),k[2:]) if k[0]!='F' else Q(4,k[2:]); out['BS'][lab]=d
open('hsy_data.py','w').write('DATA='+pprint.pformat(out,width=200))
for lab,d in out['CF'].items():
    chk=d['cfo']+d['cfi']+d['cff']+d['fx']-(d['end']-d['beg'])
    s_cfo=sum(d.get(x,0) for x in ['ni','da','sbc','dtax','deriv','oth_nc','ar','inv','prep','ap','acctax','pension','oth_al'])-d['cfo']
    s_cfi=sum(d.get(x,0) for x in ['capex','acq','oth_inv'])-d['cfi']; s_cff=sum(d.get(x,0) for x in ['std','ltb','ltr','div','repo','issue','oth_fin'])-d['cff']
    print('CF',lab,round(chk),round(s_cfo),round(s_cfi),round(s_cff), round(d['da']/1000,1))
for lab,d in out['IS'].items():
    print('IS',lab,{k:round(v/1000,1) for k,v in d.items()})
for lab,d in out['BS'].items():
    a=d['cash']+d['ar']+d['inv']+d['prep']+d['ppe']+d['gw']+d['intang']+d['onca']+d['dta']-d['ta']
    l=d['ap']+d['accr']+d['acctax']+d['std']+d['cpltd']+d['ltd']+d['oltl']+d['dtl']-d['tl']
    print('BS',lab,round(a),round(l),round(d['ta']-d['tl']-d['eq']),len(d))
