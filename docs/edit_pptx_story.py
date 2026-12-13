from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pathlib import Path
import shutil

SRC = Path(r"D:\my_all_project\neck-meter\docs\脖子前倾趋势测量仪.pptx")
BACKUP = SRC.with_name("脖子前倾趋势测量仪.backup.pptx")
OUT = SRC.with_name("脖子前倾趋势测量仪-v2.pptx")

if not BACKUP.exists():
    shutil.copy2(SRC, BACKUP)

prs = Presentation(str(SRC))

BLUE = RGBColor(0x38, 0xBD, 0xF8)
PALE = RGBColor(0x93, 0xC5, 0xFD)
GRAY = RGBColor(0x94, 0xA3, 0xB8)
SOFT = RGBColor(0xCB, 0xD5, 0xE1)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
FONT_CN = "Noto Sans SC"
FONT_MONO = "JetBrains Mono"
FONT_TITLE = "Cormorant Garamond"


def set_text(shape, text):
    tf = shape.text_frame
    p = tf.paragraphs[0]
    if not p.runs:
        r = p.add_run()
    else:
        r = p.runs[0]
        for extra in p.runs[1:]:
            extra._r.getparent().remove(extra._r)
    r.text = text


# ---------- 1. cover: what it is for ----------
s1 = prs.slides[0]
for sh in s1.shapes:
    if sh.has_text_frame and sh.text.strip() == "以你自己的基线，测你每天多探了多久":
        set_text(sh, "只做测量：用你的基线，记录每天头相对肩的前移。")

# ---------- 3. definition: add a plain purpose line ----------
s3 = prs.slides[2]
box = s3.shapes.add_textbox(Inches(0.75), Inches(1.38), Inches(11.8), Inches(0.38))
tf = box.text_frame
tf.word_wrap = True
tf.margin_left = 0
tf.margin_right = 0
tf.margin_top = 0
tf.margin_bottom = 0
p = tf.paragraphs[0]
r1 = p.add_run()
r1.text = "用途："
r1.font.name = FONT_CN
r1.font.size = Pt(14.5)
r1.font.bold = True
r1.font.color.rgb = BLUE
r2 = p.add_run()
r2.text = "每天记录“头相对肩”的前移时间占比，看个人趋势。"
r2.font.name = FONT_CN
r2.font.size = Pt(14.5)
r2.font.bold = False
r2.font.color.rgb = SOFT

for sh in s3.shapes:
    if sh.has_text_frame and sh.text.strip() == "一句话：它只回答“你今天比平时多探了多久”。":
        set_text(sh, "一句话：它只回答“你今天比平时多探了多久”，不诊断、不矫正。")

# ---------- 11. replace Doubao comparison with reproducible takeaways ----------
s11 = prs.slides[10]

for sh in s11.shapes:
    if not sh.has_text_frame:
        continue
    t = sh.text.strip()
    if t == "09 / DIFFERENCE":
        set_text(sh, "09 / REPRODUCIBLE")
    elif t == "和豆包，不是同一类东西":
        set_text(sh, "我真正带走的东西")
    elif t == "一句话：豆包给“感觉”，这个工具给“测量”。":
        set_text(sh, "这些不是这个题的做法，是我下次还能重复的做法。")

# subtitle above the table
sub = s11.shapes.add_textbox(Inches(0.75), Inches(1.42), Inches(11.6), Inches(0.32))
stf = sub.text_frame
stf.word_wrap = True
stf.margin_left = 0
stf.margin_right = 0
stf.margin_top = 0
stf.margin_bottom = 0
sp = stf.paragraphs[0]
sr = sp.add_run()
sr.text = "四样能复用的资产，加一个判断方式。"
sr.font.name = FONT_CN
sr.font.size = Pt(14)
sr.font.color.rgb = GRAY

rows = [
    ("带走的东西", "具体是什么", "下个项目怎么复用"),
    ("测量协议", "定义指标 → 定基线 → 采数据 → 稳定性 → 扰动 → 失败分类", "换指标，不换流程"),
    ("状态机骨架", "噪声 → 滤波 → 滞回 → 保持 → 状态 → 事件", "换信号，不换骨架"),
    ("评估资产", "JSON 导出 / replay / 分段统计 / 失败库", "换字段，不换工具"),
    ("本地 demo", "浏览器 + WASM + 离线资产 + 静态服务", "换模型，不换展台"),
    ("判断方式", "模型是传感器；感知与判定分离；先测边界，再谈准确", "带到下一个 AI 项目"),
]

for sh in s11.shapes:
    if not sh.has_table:
        continue
    table = sh.table
    for ri, row in enumerate(rows):
        for ci, text in enumerate(row):
            cell = table.cell(ri, ci)
            cell.text = text
            cell.margin_left = Inches(0.12)
            cell.margin_right = Inches(0.08)
            cell.margin_top = Inches(0.04)
            cell.margin_bottom = Inches(0.03)
            for para in cell.text_frame.paragraphs:
                for run in para.runs:
                    run.font.name = FONT_CN
                    if ri == 0:
                        run.font.size = Pt(12.5)
                        run.font.bold = True
                        run.font.color.rgb = WHITE
                    elif ci == 0:
                        run.font.size = Pt(12)
                        run.font.bold = True
                        run.font.color.rgb = PALE
                    elif ci == 1:
                        run.font.size = Pt(10.5)
                        run.font.bold = False
                        run.font.color.rgb = GRAY
                    else:
                        run.font.size = Pt(11)
                        run.font.bold = True
                        run.font.color.rgb = BLUE

# save next to source first; if the source is locked, this still succeeds
prs.save(str(OUT))
print("saved", OUT)
