# Reads a .pptx and writes (1) a copy with every click-to-reveal shape removed and
# (2) manifest.json with the clickable areas (slide jumps and reveal buttons) in
# fractions of the slide size. Used by scripts/pptx-to-slides.sh.
# Usage: python3 scripts/pptx_slides_manifest.py deck.pptx base.pptx manifest.json  (needs python-pptx)
import sys, json, copy
from pptx import Presentation
from lxml import etree
NS={'p':'http://schemas.openxmlformats.org/presentationml/2006/main','a':'http://schemas.openxmlformats.org/drawingml/2006/main','r':'http://schemas.openxmlformats.org/officeDocument/2006/relationships'}
src, out_base, out_json = sys.argv[1:4]
prs=Presentation(src)
W,H=prs.slide_width,prs.slide_height
idx={s.slide_id:i for i,s in enumerate(prs.slides)}
part2i={s.part:i for i,s in enumerate(prs.slides)}
def walk(shapes, tf):
  for sh in shapes:
    x,y,w,h=sh.left or 0, sh.top or 0, sh.width or 0, sh.height or 0
    ax,ay=tf(x,y); bx,by=tf(x+w,y+h)
    yield sh,(ax,ay,bx,by)
    if sh.shape_type==6:  # group
      xfrm=sh._element.find('p:grpSpPr/a:xfrm',NS)
      off=xfrm.find('a:off',NS); ext=xfrm.find('a:ext',NS); co=xfrm.find('a:chOff',NS); ce=xfrm.find('a:chExt',NS)
      ox,oy,ex,ey=int(off.get('x')),int(off.get('y')),int(ext.get('cx')),int(ext.get('cy'))
      cx,cy,cex,cey=int(co.get('x')),int(co.get('y')),int(ce.get('cx')) or 1,int(ce.get('cy')) or 1
      def t2(px,py,tf=tf,ox=ox,oy=oy,ex=ex,ey=ey,cx=cx,cy=cy,cex=cex,cey=cey):
        return tf(ox+(px-cx)*ex/cex, oy+(py-cy)*ey/cey)
      yield from walk(sh.shapes,t2)
r4=lambda v:round(v,4)
slides=[]; removed={}
for i,s in enumerate(prs.slides):
  boxes={}; links=[]
  for sh,(ax,ay,bx,by) in walk(s.shapes, lambda x,y:(x,y)):
    box=[r4(ax/W),r4(ay/H),r4((bx-ax)/W),r4((by-ay)/H)]
    boxes[sh.shape_id]=box
    # shape-level and run-level slide jumps
    hl=sh._element.findall('.//a:hlinkClick',NS)
    for h in hl:
      act=h.get('action') or ''; rid=h.get('{%s}id'%NS['r'])
      if 'hlinksldjump' in act and rid:
        tgt=s.part.related_part(rid); 
        if tgt in part2i: links.append({'box':box,'to':part2i[tgt]}); break
      elif 'jump=nextslide' in act: links.append({'box':box,'to':min(i+1,len(prs.slides)-1)}); break
      elif 'jump=previousslide' in act: links.append({'box':box,'to':max(i-1,0)}); break
      elif 'jump=firstslide' in act: links.append({'box':box,'to':0}); break
  reveals=[]; tgts=set()
  for seq in s._element.findall('.//p:cTn[@nodeType="interactiveSeq"]',NS):
    trig=seq.find('p:stCondLst/p:cond/p:tgtEl/p:spTgt',NS)
    ts=sorted({int(t.get('spid')) for t in seq.findall('p:childTnLst//p:spTgt',NS)})
    if trig is None or not ts: continue
    tid=int(trig.get('spid'))
    reveals.append({'trigger':boxes.get(tid),'show':[boxes[t] for t in ts if t in boxes]})
    tgts|=set(ts)
  slides.append({'links':links,'reveals':reveals})
  # remove revealed shapes for the "before" render
  for sp in list(s._element.iter()):
    nv=sp.find('*/p:cNvPr',NS)
    if nv is not None and sp.tag.split('}')[1] in ('sp','pic','grpSp','graphicFrame','cxnSp') and int(nv.get('id')) in tgts:
      sp.getparent().remove(sp)
prs.save(out_base)
json.dump({'w':W,'h':H,'slides':slides},open(out_json,'w'),indent=0)
print(len(slides), sum(len(x['links']) for x in slides), sum(len(x['reveals']) for x in slides))
