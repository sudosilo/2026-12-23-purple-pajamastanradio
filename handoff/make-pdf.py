"""ORANGE PHONE EDIT: turns START-HERE.txt and MUSIC.txt into one PDF to hand to another chat. python3 handoff/make-pdf.py [out.pdf]"""
import sys,os
from xml.sax.saxutils import escape
from reportlab.lib.pagesizes import letter
from reportlab.platypus import SimpleDocTemplate,Paragraph,PageBreak
from reportlab.lib.styles import ParagraphStyle
H=os.path.dirname(os.path.abspath(__file__));out=sys.argv[1] if len(sys.argv)>1 else 'Music-and-radio-handoff.pdf'
B=ParagraphStyle('b',fontName='Helvetica',fontSize=11.5,leading=16,spaceAfter=9);T=ParagraphStyle('t',parent=B,fontSize=17,leading=22,spaceAfter=12);S=ParagraphStyle('s',parent=B,fontSize=13.5,leading=18,spaceBefore=10,spaceAfter=6,textColor='#1f4e79',keepWithNext=1);C=ParagraphStyle('c',parent=B,fontName='Courier',fontSize=9.5,leading=13,wordWrap='CJK')
F=[]
for n,f in enumerate(('START-HERE.txt','MUSIC.txt')):
    L=[l.strip() for l in open(os.path.join(H,f),encoding='utf-8') if l.strip()]
    if n:F.append(PageBreak())
    F.append(Paragraph(escape(L[0]),T))
    for l in L[1:]:F.append(Paragraph(escape(l.capitalize().replace("orange","Orange") if l.isupper() else l),S if l.isupper() else C if l.startswith('cd $HOME') else B))
SimpleDocTemplate(out,pagesize=letter,leftMargin=64,rightMargin=64,topMargin=56,bottomMargin=56,title='Music and radio handoff',author='').build(F);print(out)
