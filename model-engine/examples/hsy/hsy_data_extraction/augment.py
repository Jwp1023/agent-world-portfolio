import openpyxl, copy, sys
sys.path.insert(0,'.')
from hsy_data import DATA
from openpyxl.styles import Font
SRC='/mnt/user-data/uploads/8426eed1-HSY_Model.xlsx'; OUT='/home/claude/hsy/HSY_BAM_aug.xlsx'
wb=openpyxl.load_workbook(SRC); ws=wb['Model']
BLUEF=lambda: Font(name='Calibri',size=11,color='0000FF')
# ---- 3Q26 column (BV=74) from 3Q26 10-Q / earnings release exhibit 99.1
BV=74; BU=73
v3={7:.13,8:-.11,9:.016,10:0,11:.016,12:0,15:.01,16:.01,17:.023,18:.20,19:.223,20:0,21:.223,
    23:.04,24:-.14,25:-.097,26:0,27:-.097,28:.022,29:-.075,31:.11,32:-.10,33:.008,34:.021,35:.029,36:.001,37:.030,
    40:2656.461,41:392.683,42:226.366,43:3275.510,45:3275.510,47:1397.958,50:753.979,53:53.190,54:-4.515,55:0.975,
    60:580.814,62:532.728,65:201.692}
for r in range(3,66):
    src=ws.cell(r,BU); dst=ws.cell(r,BV)
    if src.has_style: dst._style=copy.copy(src._style)
    if r in v3:
        dst.value=v3[r]; dst.font=BLUEF()
    elif isinstance(src.value,str) and src.value.startswith('='):
        dst.value=src.value.replace('BU','BV').replace('BT','BU').replace('BP','BQ') if r!=5 else src.value
# fix formula translations explicitly
F={13:'=BV40/BQ40-1',37:'=BV43/BQ43-1',46:'=BV45-BV47',49:'=BV47-BV50',57:'=BV50-SUM(BV53:BV56)',59:'=BV57-BV60',61:'=BV62-BV60',64:'=BV62/BV65',5:'=CONCATENATE("Q3","-",RIGHT(BU5,4))'}
for r,f in F.items():
    if ws.cell(r,BU).value is not None and isinstance(ws.cell(r,BU).value,str) and ws.cell(r,BU).value.startswith('='):
        ws.cell(r,BV).value=f
for r in (3,4):
    ws.cell(r,BV).value=ws.cell(r,BU).value if r==3 else None
import datetime; ws.cell(4,BV).value=datetime.datetime(2026,9,27); ws.cell(4,BV).number_format=ws.cell(4,BU).number_format
ws.cell(3,BV).value=91
# ---- balance sheet block appended below BAM's rows
COL={'4Q-23':60,'1Q-24':62,'2Q-24':63,'3Q-24':64,'4Q-24':65,'1Q-25':67,'2Q-25':68,'3Q-25':69,'4Q-25':70,'1Q-26':72,'2Q-26':73,'3Q-26':74}
FYCOL={61:60,66:65,71:70}
LINES=[('cash','Cash and cash equivalents'),('ar','Accounts receivable - trade, net'),('inv','Inventories'),('prep','Prepaid expenses and other'),
 ('ppe','Property, plant and equipment, net'),('gw','Goodwill'),('intang','Other intangibles'),('onca','Other non-current assets'),('dta','Deferred income taxes (asset)'),
 ('ta','Total assets'),('ap','Accounts payable'),('accr','Accrued liabilities'),('acctax','Accrued income taxes'),('std','Short-term debt'),('cpltd','Current portion of long-term debt'),
 ('ltd','Long-term debt'),('oltl','Other long-term liabilities'),('dtl','Deferred income taxes (liability)'),('tl','Total liabilities'),('eq',"Total stockholders' equity")]
r0=68
ws.cell(r0,2,'Balance Sheet ($mm, 10-Q / 10-K)').font=Font(name='Calibri',size=11,bold=True)
ROWS={}
for i,(k,lab) in enumerate(LINES):
    r=r0+1+i; ROWS[k]=r
    ws.cell(r,2,lab).font=Font(name='Calibri',size=11)
    for lab_,c in COL.items():
        cell=ws.cell(r,c,round(DATA['BS'][lab_][k]/1000,3)); cell.font=BLUEF(); cell.number_format=ws.cell(40,73).number_format
    for fc,qc in FYCOL.items():
        L=openpyxl.utils.get_column_letter
        ws.cell(r,fc,f'={L(qc)}{r}').number_format=ws.cell(40,73).number_format
r=r0+1+len(LINES); ROWS['debt']=r
ws.cell(r,2,'Total debt').font=Font(name='Calibri',size=11,bold=True)
for c in list(COL.values())+list(FYCOL):
    L=openpyxl.utils.get_column_letter(c)
    ws.cell(r,c,f'={L}{ROWS["std"]}+{L}{ROWS["cpltd"]}+{L}{ROWS["ltd"]}').number_format=ws.cell(40,73).number_format
wb.save(OUT); print(ROWS)
