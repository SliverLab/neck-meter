from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE, MSO_CONNECTOR
from PIL import Image, ImageDraw, ImageFont
from pathlib import Path
import json

BASE = Path(__file__).resolve().parent


def make_trace():
    data = json.loads((BASE / "assets" / "session.json").read_text(encoding="utf-8"))
    samples = sorted(data["diagSamples"], key=lambda x: x["t"])
    raw = [(x["t"], x["fwd"]) for x in samples if x.get("fwd") is not None and 0.05 < x["fwd"] < 0.5]
    # 每 10 秒一个中位数，画姿势趋势，不画单帧噪声
    pts = []
    for start in range(0, 1860, 10):
        vals = sorted(v for t, v in raw if start <= t < start + 10)
        if vals:
            pts.append((start + 5, vals[len(vals) // 2]))
    W, H = 2400, 900
    img = Image.new("RGB", (W, H), (0x0B, 0x0F, 0x12))
    d = ImageDraw.Draw(img)
    L, R, T, B = 150, 70, 64, 84
    xmax, ymin, ymax = 1860.0, 0.05, 0.45

    def X(t):
        return L + (t / xmax) * (W - L - R)

    def Y(v):
        return T + (1 - (v - ymin) / (ymax - ymin)) * (H - T - B)

    mono = "C:/Windows/Fonts/consola.ttf"
    font = ImageFont.truetype(mono, 22)
    small = ImageFont.truetype(mono, 18)

    for m in range(0, 32, 5):
        t = m * 60
        if t > xmax:
            break
        x = X(t)
        d.line([(x, T), (x, H - B)], fill=(0x16, 0x20, 0x25), width=1)
        d.text((x - 18, H - B + 22), f"{m:02d}:00", font=small, fill=(0x5A, 0x6B, 0x72))
    for v in [0.10, 0.20, 0.30, 0.40]:
        y = Y(v)
        d.line([(L, y), (W - R, y)], fill=(0x16, 0x20, 0x25), width=1)
        d.text((L - 70, y - 10), f"{v:.2f}", font=small, fill=(0x5A, 0x6B, 0x72))

    y = Y(0.275)
    x = L
    while x < W - R:
        d.line([(x, y), (min(x + 18, W - R), y)], fill=(0xFF, 0xB4, 0x54), width=3)
        x += 34
    y0 = Y(0.155)
    d.line([(L, y0), (W - R, y0)], fill=(0x3B, 0xE0, 0xB0), width=2)

    for i in range(1, len(pts)):
        x1, y1 = pts[i - 1]
        x2, y2 = pts[i]
        if x2 - x1 > 15:
            continue
        above = (y1 + y2) / 2 >= 0.275
        d.line(
            [(X(x1), Y(y1)), (X(x2), Y(y2))],
            fill=(0x3B, 0xE0, 0xB0) if above else (0x6B, 0x7F, 0x86),
            width=5 if above else 3,
        )

    img.save(BASE / "assets" / "trace.png")


make_trace()

# ---------- design tokens ----------
BG      = RGBColor(0x0B, 0x0F, 0x12)
PANEL   = RGBColor(0x10, 0x18, 0x1E)
PANEL2  = RGBColor(0x15, 0x21, 0x28)
LINE    = RGBColor(0x24, 0x34, 0x3C)
TEXT    = RGBColor(0xE9, 0xF2, 0xF3)
DIM     = RGBColor(0x8F, 0xA5, 0xAD)
FAINT   = RGBColor(0x5A, 0x6B, 0x72)
ACCENT  = RGBColor(0x3B, 0xE0, 0xB0)
AMBER   = RGBColor(0xFF, 0xB4, 0x54)
RED     = RGBColor(0xFF, 0x6B, 0x6B)

L_BG    = RGBColor(0xEE, 0xF3, 0xF1)
L_TEXT  = RGBColor(0x0B, 0x15, 0x18)
L_DIM   = RGBColor(0x5E, 0x71, 0x77)
L_ACC   = RGBColor(0x0E, 0x8F, 0x72)
L_AMB   = RGBColor(0xC9, 0x7A, 0x1E)

FONT = "Microsoft YaHei"
MONO = "Consolas"

prs = Presentation()
prs.slide_width = Inches(13.333)
prs.slide_height = Inches(7.5)
BLANK = prs.slide_layouts[6]
SW, SH = 13.333, 7.5


def bg(slide, color):
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = color


def rect(slide, x, y, w, h, fill=None, line=None, lw=0.75, shape=MSO_SHAPE.RECTANGLE):
    s = slide.shapes.add_shape(shape, Inches(x), Inches(y), Inches(w), Inches(h))
    s.shadow.inherit = False
    if fill is None:
        s.fill.background()
    else:
        s.fill.solid()
        s.fill.fore_color.rgb = fill
    if line is None:
        s.line.fill.background()
    else:
        s.line.color.rgb = line
        s.line.width = Pt(lw)
    return s


def tx(slide, x, y, w, h, text, size=16, color=TEXT, bold=False, font=FONT,
       align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP, spacing=1.0, italic=False):
    box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = box.text_frame
    tf.word_wrap = True
    tf.margin_left = 0
    tf.margin_right = 0
    tf.margin_top = 0
    tf.margin_bottom = 0
    tf.vertical_anchor = anchor
    p = tf.paragraphs[0]
    p.alignment = align
    p.line_spacing = spacing
    r = p.add_run()
    r.text = text
    r.font.name = font
    r.font.size = Pt(size)
    r.font.bold = bold
    r.font.italic = italic
    r.font.color.rgb = color
    return box


def label(slide, text, dark=True):
    c = DIM if dark else L_DIM
    tx(slide, 0.62, 0.34, 6.0, 0.28, text, 9.5, c, font=MONO)


def page(slide, n, dark=True):
    c = FAINT if dark else L_DIM
    tx(slide, 12.2, 7.08, 0.7, 0.25, f"{n:02d}", 9, c, font=MONO, align=PP_ALIGN.RIGHT)


def hline(slide, x, y, w, color=LINE, lw=0.75):
    ln = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x), Inches(y), Inches(x + w), Inches(y))
    ln.line.color.rgb = color
    ln.line.width = Pt(lw)


def vline(slide, x, y, h, color=LINE, lw=0.75):
    ln = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x), Inches(y), Inches(x), Inches(y + h))
    ln.line.color.rgb = color
    ln.line.width = Pt(lw)


def notes(slide, text):
    slide.notes_slide.notes_text_frame.text = text


# =====================================================================
# 01 COVER
# =====================================================================
s = prs.slides.add_slide(BLANK)
bg(s, BG)

# faint grid
for i in range(1, 12):
    vline(s, i * 1.1, 0, SH, RGBColor(0x13, 0x1C, 0x21), 0.5)
for i in range(1, 7):
    hline(s, 0, i * 1.1, SW, RGBColor(0x13, 0x1C, 0x21), 0.5)

# rings
cx, cy = 10.6, 3.35
for r, col in [(2.45, RGBColor(0x1A, 0x3A, 0x36)), (1.75, RGBColor(0x24, 0x5B, 0x50)), (1.05, RGBColor(0x2E, 0x8C, 0x76))]:
    ring = s.shapes.add_shape(MSO_SHAPE.OVAL, Inches(cx - r), Inches(cy - r), Inches(r * 2), Inches(r * 2))
    ring.fill.background()
    ring.line.color.rgb = col
    ring.line.width = Pt(1)
    ring.shadow.inherit = False
dot = s.shapes.add_shape(MSO_SHAPE.OVAL, Inches(cx - 0.09), Inches(cy - 0.09), Inches(0.18), Inches(0.18))
dot.fill.solid(); dot.fill.fore_color.rgb = ACCENT; dot.line.fill.background(); dot.shadow.inherit = False

tx(s, 0.85, 0.62, 6, 0.3, "NECK-METER  /  SPIKE 0", 10, ACCENT, font=MONO)
tx(s, 0.85, 1.55, 8.0, 2.4, "脖子前倾\n趋势测量仪", 52, TEXT, bold=True, spacing=1.02)
rect(s, 0.88, 3.72, 1.5, 0.05, ACCENT)
tx(s, 0.88, 4.0, 6.8, 0.8, "以你自己的基线，测你每天多探了多久", 19, DIM)
tx(s, 0.88, 6.55, 7.5, 0.35, "答辩汇报  ·  2026.12  ·  浏览器本地运行", 10.5, FAINT, font=MONO)
tx(s, 9.25, 6.55, 3.4, 0.35, "DATA STAYS ON DEVICE", 9, FAINT, font=MONO, align=PP_ALIGN.RIGHT)
notes(s, "开场只说一句话：这不是一个矫正工具，是一个测量仪。今天讲三件事：为什么测、怎么测、测到了什么。")

# =====================================================================
# 02 PROBLEM
# =====================================================================
s = prs.slides.add_slide(BLANK)
bg(s, BG)
label(s, "01  /  PROBLEM")

tx(s, 0.62, 1.35, 7.4, 2.6, "你看不见\n自己的脖子。", 46, TEXT, bold=True, spacing=1.05)
tx(s, 0.65, 4.35, 6.6, 0.9, "镜子角度不对，录视频要等结束，\n而且不知道“多前倾算严重”。", 15, DIM, spacing=1.5)

items = [
    ("01", "没有参照系", "通用 AI 给的是即时感觉，不是你的基线。"),
    ("02", "没有历史", "单次判断无法回答“今天比昨天好还是差”。"),
    ("03", "提醒疲劳", "实时弹窗的工具，第一天就会被关掉。"),
]
y = 1.55
for num, title, desc in items:
    tx(s, 8.55, y, 0.6, 0.3, num, 10, ACCENT, font=MONO)
    tx(s, 9.15, y - 0.04, 3.5, 0.35, title, 16, TEXT, bold=True)
    tx(s, 9.15, y + 0.38, 3.5, 0.7, desc, 11.5, DIM, spacing=1.45)
    hline(s, 8.55, y + 1.05, 4.1, LINE)
    y += 1.42

tx(s, 8.58, 6.55, 4.1, 0.3, "结果：一个每天发生 6–10 小时的问题，没有任何记录。", 9.5, FAINT)
page(s, 2)
notes(s, "痛点不是“不知道正确姿势”，而是“看不见自己的变化”。把问题停在感受层面，不要展开医学。")

# =====================================================================
# 03 DEFINITION (split screen)
# =====================================================================
s = prs.slides.add_slide(BLANK)
bg(s, BG)
rect(s, 0, 0, 6.3, SH, RGBColor(0x0E, 0x1D, 0x1A))
tx(s, 0.9, 0.75, 5, 0.3, "WHAT IT IS", 10, ACCENT, font=MONO)
tx(s, 0.9, 1.25, 4.8, 0.7, "它是", 30, ACCENT, bold=True)
for i, line in enumerate(["测量仪", "个人基线", "本地运行"]):
    tx(s, 0.9, 2.35 + i * 0.56, 4.8, 0.45, line, 22, TEXT)
tx(s, 0.9, 4.42, 4.6, 0.4, "只记录，不评判", 22, ACCENT, bold=True)

tx(s, 7.1, 0.75, 5, 0.3, "WHAT IT IS NOT", 10, RED, font=MONO)
tx(s, 7.1, 1.25, 4.8, 0.7, "它不是", 30, RED, bold=True)
for i, line in enumerate(["裁判", "教练", "聊天伙伴", "医疗设备"]):
    tx(s, 7.1, 2.35 + i * 0.56, 5.2, 0.45, line, 22, DIM)

vline(s, 6.666, 1.0, 5.4, LINE, 1)
tx(s, 0.9, 6.35, 5.3, 0.5, "一句话：它只回答“你今天比平时多探了多久”。", 11, DIM)
page(s, 3)
notes(s, "这一页定边界，后面所有质疑都回到这里：测量仪，不是裁判，不是教练，不是医疗设备。")

# =====================================================================
# 04 PIPELINE
# =====================================================================
s = prs.slides.add_slide(BLANK)
bg(s, BG)
label(s, "02  /  HOW")
tx(s, 0.62, 0.95, 9.5, 0.7, "一条确定性的流水线", 30, TEXT, bold=True)
tx(s, 0.65, 1.62, 8.5, 0.4, "没有 LLM 参与判定。同样的输入，永远得到同样的输出。", 12, DIM)

nodes = [
    ("01", "摄像头", "1280×720\n30–45 FPS"),
    ("02", "关键点", "MediaPipe Pose\n33 个点"),
    ("03", "几何量", "耳–肩前移 / 肩宽\nfwd"),
    ("04", "规则", "中值 + 阈值\n滞回 + 2 秒"),
    ("05", "累计", "时长 / 事件\n本地存储"),
]
x = 0.62
for i, (num, title, desc) in enumerate(nodes):
    rect(s, x, 2.55, 2.16, 2.3, PANEL, LINE)
    tx(s, x + 0.22, 2.75, 0.6, 0.3, num, 9.5, ACCENT, font=MONO)
    tx(s, x + 0.22, 3.12, 1.75, 0.4, title, 15, TEXT, bold=True)
    tx(s, x + 0.22, 3.62, 1.8, 0.9, desc, 10.5, DIM, spacing=1.5)
    if i < 4:
        tx(s, x + 2.16, 3.55, 0.35, 0.3, "›", 22, ACCENT, font=MONO)
    x += 2.52

hline(s, 0.62, 5.35, 12.1, LINE)
specs = [("45°", "侧前方机位"), ("2D", "不用 3D 重建"), ("wasm", "本地推理"), ("0", "网络请求")]
x = 0.62
for big, small in specs:
    tx(s, x, 5.55, 1.4, 0.5, big, 22, ACCENT, font=MONO)
    tx(s, x, 6.05, 1.9, 0.3, small, 10, DIM)
    x += 3.0

page(s, 4)
notes(s, "讲流水线时强调：判定只经过几何和规则，模型只负责关键点。LLM 拿掉，系统仍然成立。")

# =====================================================================
# 05 BASELINE (dark, full-width axis)
# =====================================================================
s = prs.slides.add_slide(BLANK)
bg(s, BG)
label(s, "03  /  BASELINE")
tx(s, 0.62, 0.9, 9.5, 0.7, "尺子，每次重新画", 32, TEXT, bold=True)
tx(s, 0.65, 1.68, 8.0, 0.8, "不假设机位永久不变，也不假设你的姿势永远一样。\n每次会话，用你当次的状态重新定零。", 12.5, DIM, spacing=1.55)
tx(s, 0.65, 2.62, 7.4, 0.35, "零点不是“正确姿势”，是你当次的工作姿势。", 10.5, FAINT)

ax_y = 5.45
ax_x0, ax_x1 = 0.8, 12.5
hline(s, ax_x0, ax_y, ax_x1 - ax_x0, RGBColor(0x3A, 0x4A, 0x50), 1.5)

def xmap(v):
    return ax_x0 + (v - 0.10) / 0.30 * (ax_x1 - ax_x0)

for v in [0.10, 0.20, 0.30, 0.40]:
    xx = xmap(v)
    vline(s, xx, ax_y, 0.08, RGBColor(0x3A, 0x4A, 0x50), 0.8)
    tx(s, xx - 0.22, ax_y + 0.14, 0.5, 0.25, f"{v:.2f}", 8.5, FAINT, font=MONO)

# hysteresis band
b0, b1 = xmap(0.245), xmap(0.275)
rect(s, b0, ax_y - 0.72, b1 - b0, 0.72, RGBColor(0x12, 0x3A, 0x32))
tx(s, (b0 + b1) / 2 - 0.62, ax_y - 0.98, 1.4, 0.25, "滞回带 0.03", 8.5, ACCENT, font=MONO)
vline(s, b0, ax_y - 0.72, 0.72, RGBColor(0x3A, 0x4A, 0x50), 0.8)
vline(s, b1, ax_y - 0.72, 0.72, AMBER, 0.8)

# zero
zx = xmap(0.155)
vline(s, zx, ax_y - 1.05, 1.05, ACCENT, 1.8)
tx(s, zx - 0.12, ax_y - 1.42, 1.4, 0.26, "ZERO", 8, ACCENT, font=MONO)
tx(s, zx - 0.08, ax_y - 1.85, 1.8, 0.45, "0.155", 24, ACCENT, bold=True, font=MONO)

# enter
ex = xmap(0.275)
tx(s, ex - 0.1, ax_y - 1.42, 1.4, 0.26, "ENTER", 8, AMBER, font=MONO)
tx(s, ex - 0.06, ax_y - 1.85, 1.7, 0.45, "0.275", 20, AMBER, bold=True, font=MONO)

tx(s, 8.55, 2.35, 4.3, 2.7,
   "① 零点 = 当次自然打字的中位数\n② 进入 = 零点 + 0.12\n③ 退出 = 零点 + 0.09\n④ 换机位 → 重新定零",
   10.5, TEXT, spacing=1.9)

tx(s, 0.8, 6.55, 5.6, 0.3, "固定阈值：对一个人太松，对另一个人太紧。", 9.5, FAINT)
tx(s, 6.9, 6.55, 5.6, 0.3, "个人零点：只和今天的自己比。", 9.5, ACCENT)

page(s, 5)
notes(s, "这是产品最核心的设计：不是固定阈值，也不是永久基线，而是每次会话的零点。代价是零点采集必须真实。")

# =====================================================================
# 06 DEMO
# =====================================================================
s = prs.slides.add_slide(BLANK)
bg(s, BG)
label(s, "04  /  DEMO")
tx(s, 0.62, 0.95, 4.0, 0.7, "现场只演示\n三件事", 28, TEXT, bold=True, spacing=1.15)

steps = [
    ("01", "坐直", "零点建立，状态回到正常"),
    ("02", "前伸", "状态切到前伸，开始累计"),
    ("03", "解释", "调试视图给出 fwd、阈值、规则"),
]
y = 2.55
for num, title, desc in steps:
    tx(s, 0.62, y, 0.55, 0.3, num, 10, ACCENT, font=MONO)
    tx(s, 1.2, y - 0.05, 3.2, 0.4, title, 17, TEXT, bold=True)
    tx(s, 1.2, y + 0.38, 3.3, 0.6, desc, 10.5, DIM, spacing=1.4)
    y += 1.18

tx(s, 0.62, 6.55, 3.9, 0.5, "所有判断可当场回溯，不是模型在猜。", 10, FAINT)

# image frame (crop to the video stage: the HUD is cut mid-row in the source)
src_img = Image.open(BASE / "assets" / "demo.png")
w0, h0 = src_img.size
crop = src_img.crop((0, 0, w0, int(h0 * 0.80)))
img_path = str(BASE / "assets" / "demo_crop.png")
crop.save(img_path)

img = Image.open(img_path)
iw, ih = img.size
box_x, box_y, box_w, box_h = 4.95, 1.55, 7.85, 4.05
scale = min(box_w / iw, box_h / ih)
dw, dh = iw * scale, ih * scale
px = box_x + (box_w - dw) / 2
py = box_y + (box_h - dh) / 2
rect(s, box_x, box_y, box_w, box_h, PANEL, LINE)
s.shapes.add_picture(img_path, Inches(px), Inches(py), Inches(dw), Inches(dh))

page(s, 6)
notes(s, "演示时先站定，不要边动边讲。前伸后等 3–5 秒再解释，让观众看到状态切换的延迟是设计。")

# =====================================================================
# 07 SIGNAL TRACE
# =====================================================================
s = prs.slides.add_slide(BLANK)
bg(s, BG)
label(s, "05  /  SIGNAL")
tx(s, 0.62, 0.85, 8.8, 0.7, "31 分钟，一条线", 30, TEXT, bold=True)
tx(s, 0.65, 1.55, 10.8, 0.4, "每一次前伸都在这里留下痕迹；上面的数字，全部从这条线来。", 11.5, DIM)

for lx, col, lab in [(9.55, ACCENT, "零点 0.155"), (11.0, AMBER, "进入 0.275")]:
    d = s.shapes.add_shape(MSO_SHAPE.OVAL, Inches(lx), Inches(1.63), Inches(0.1), Inches(0.1))
    d.fill.solid(); d.fill.fore_color.rgb = col; d.line.fill.background(); d.shadow.inherit = False
    tx(s, lx + 0.14, 1.57, 1.3, 0.25, lab, 9, DIM, font=MONO)

trace_path = BASE / "assets" / "trace.png"
tw, th = Image.open(trace_path).size
trace_w = 12.1
trace_h = trace_w * th / tw
s.shapes.add_picture(str(trace_path), Inches(0.62), Inches(2.05), Inches(trace_w), Inches(trace_h))

tx(s, 0.62, 6.72, 12.1, 0.3,
   "S4  ·  31 min  ·  8,556 samples  ·  38 FPS  ·  zero 0.155  ·  enter 0.275",
   9, FAINT, font=MONO)
page(s, 7)
notes(s, "这一页不讲技术，让观众看线。每一条青色凸起，就是一次被计入的前伸。")

# =====================================================================
# 07 STABILITY
# =====================================================================
s = prs.slides.add_slide(BLANK)
bg(s, BG)
label(s, "06  /  EVIDENCE")
tx(s, 0.62, 0.9, 8.5, 0.6, "先证明它稳，再谈它准", 30, TEXT, bold=True)
tx(s, 0.65, 1.5, 8.6, 0.4, "同一天、同一机位、三段独立会话。", 11.5, DIM)

kpis = [("99", "有效测量 / min"), ("27.7k", "采样点"), ("40", "最大断档 / s"), ("38–46", "推理帧率 / FPS")]
x = 0.62
for big, small in kpis:
    tx(s, x, 2.15, 2.9, 0.75, big, 34, TEXT, bold=True, font=MONO)
    tx(s, x, 2.95, 2.7, 0.3, small, 9.5, DIM)
    x += 3.1

hline(s, 0.62, 3.62, 12.1, LINE)

sessions = [
    ("S1", "38 min", 0.132, "电脑 12.8% / 写字 24.4%"),
    ("S2", "30 min", 0.154, "电脑 11.4%"),
    ("S4", "31 min", 0.155, "电脑 12.0% / 写字 7.5%"),
]
y = 3.95
for name, dur, zero, desc in sessions:
    tx(s, 0.62, y, 0.5, 0.3, name, 10, ACCENT, font=MONO)
    tx(s, 1.15, y - 0.02, 0.9, 0.3, dur, 10.5, TEXT, font=MONO)
    # duration bar
    rect(s, 2.15, y + 0.05, {"38 min": 3.0, "30 min": 2.4, "31 min": 2.5}[dur], 0.06, RGBColor(0x2B, 0x50, 0x48))
    tx(s, 5.5, y - 0.04, 2.0, 0.3, f"零点 {zero:.3f}", 10.5, DIM, font=MONO)
    tx(s, 7.9, y - 0.04, 4.5, 0.3, desc, 10.5, DIM)
    hline(s, 0.62, y + 0.55, 12.1, RGBColor(0x1A, 0x25, 0x2A))
    y += 0.78

tx(s, 0.62, 6.55, 12.1, 0.4, "零点在 0.132–0.155 之间，三次会话的测量几何一致。", 10.5, FAINT)
page(s, 8)
notes(s, "先讲稳定，再讲准。断档只有一次 40 秒，是切后台造成的；这组数据可以支撑“测量稳定”。")

# =====================================================================
# 08 TASK RATIO
# =====================================================================
s = prs.slides.add_slide(BLANK)
bg(s, BG)
label(s, "07  /  FINDING")
tx(s, 0.62, 0.95, 8.8, 0.7, "任务标签，不决定姿势", 30, TEXT, bold=True)
tx(s, 0.65, 1.58, 8.6, 0.4, "同样叫“写字”，姿势可以比电脑更前，也可以更直。", 11.5, DIM)

# bars
base_y = 5.55
scale = 0.78
bars = [("S1", 1.9, "1.9×"), ("S2", 3.1, "3.1×"), ("S4", 0.63, "0.63×")]
x = 2.2
for name, val, lab in bars:
    h = max(0.18, val * scale)
    col = ACCENT if val >= 1 else AMBER
    rect(s, x, base_y - h, 1.25, h, col)
    if val < 1:
        tx(s, x, base_y - h + 0.08, 1.25, 0.28, lab, 11, BG, bold=True, font=MONO, align=PP_ALIGN.CENTER)
    else:
        tx(s, x, base_y - h - 0.42, 1.25, 0.3, lab, 13, TEXT, bold=True, font=MONO, align=PP_ALIGN.CENTER)
    tx(s, x, base_y + 0.12, 1.25, 0.3, name, 10, DIM, font=MONO, align=PP_ALIGN.CENTER)
    x += 2.1

hline(s, 2.0, base_y, 8.0, LINE)
# ratio 1 line
y1 = base_y - 1.0 * scale
hline(s, 2.0, y1, 8.0, RGBColor(0x3A, 0x4A, 0x50), 0.75)
tx(s, 8.25, y1 - 0.18, 1.6, 0.25, "无差异 1.0×", 8.5, FAINT, font=MONO)

tx(s, 10.55, 3.05, 2.3, 1.6, "0.6–3.1×", 30, AMBER, bold=True, font=MONO)
tx(s, 10.55, 4.55, 2.2, 1.2, "方向不稳定\n说明布置比标签重要", 10.5, DIM, spacing=1.5)

tx(s, 0.62, 6.35, 12.1, 0.5,
   "注：另一组写字零点 0.225 偏高，占比不可比，未列入。", 8.5, FAINT)
page(s, 9)
notes(s, "这是最诚实的一页：写字不一定更前。不要硬讲“写字更差”，讲“布置决定姿势”。")

# =====================================================================
# 09 LIMITATIONS (three strips)
# =====================================================================
s = prs.slides.add_slide(BLANK)
bg(s, BG)
label(s, "08  /  LIMITS")

strips = [
    ("01", "视角", "正面机位", "矢状面运动在投影里消失。\n正面摄像头测不了头前伸。", RGBColor(0x12, 0x1E, 0x24)),
    ("02", "参考系", "躯干盲区", "桌子挡住髋，拿不到躯干参考。\n趴桌、含胸测不到。", RGBColor(0x14, 0x22, 0x28)),
    ("03", "操作", "零点敏感", "写字零点差 0.06，\n占比从 12.9% 变 55%。", RGBColor(0x18, 0x27, 0x2C)),
]
x = 0
for i, (num, cat, title, desc, col) in enumerate(strips):
    rect(s, x, 0, 4.47, SH, col)
    tx(s, x + 0.55, 0.72, 1.0, 0.4, num, 12, ACCENT if num != "03" else AMBER, font=MONO)
    tx(s, x + 0.55, 1.32, 2.0, 0.25, cat, 9, FAINT, font=MONO)
    tx(s, x + 0.55, 2.15, 3.3, 0.7, title, 24, TEXT, bold=True)
    tx(s, x + 0.55, 3.15, 3.35, 1.6, desc, 12.5, DIM, spacing=1.65)
    x += 4.432

tx(s, 11.05, 0.34, 1.7, 0.25, "08  /  LIMITS", 9, DIM, font=MONO, align=PP_ALIGN.RIGHT)

tx(s, 0.62, 6.65, 12.0, 0.35, "这些不是“还没做”，是单目 2D + 桌面机位的物理边界。", 10, FAINT)
page(s, 10)
notes(s, "主动讲边界。评委最想知道的不是你多能，而是你知不知道自己不能什么。")

# =====================================================================
# 10 DIFFERENTIATION TABLE
# =====================================================================
s = prs.slides.add_slide(BLANK)
bg(s, BG)
label(s, "09  /  DIFFERENCE")
tx(s, 0.62, 0.9, 9.0, 0.6, "和豆包，不是同一类东西", 28, TEXT, bold=True)

rows = [
    ("参照系", "通用模型的即时感觉", "你自己的当次零点"),
    ("数据归属", "画面上传云端", "浏览器本地，不上传"),
    ("交互形态", "对话式伙伴", "值守式仪表"),
    ("反馈方式", "“你好像驼背了”", "可回溯的时长与占比"),
    ("可解释性", "黑盒", "规则、阈值、事件日志"),
]
tbl_x, tbl_y, tbl_w = 0.62, 1.85, 12.1
tbl = s.shapes.add_table(len(rows) + 1, 3, Inches(tbl_x), Inches(tbl_y), Inches(tbl_w), Inches(4.3)).table
tbl.columns[0].width = Inches(2.0)
tbl.columns[1].width = Inches(4.6)
tbl.columns[2].width = Inches(5.5)
for i, row in enumerate(tbl.rows):
    row.height = Inches(0.56 if i == 0 else 0.78)
headers = ["维度", "豆包", "本工具"]
for j, h in enumerate(headers):
    cell = tbl.cell(0, j)
    cell.fill.solid(); cell.fill.fore_color.rgb = PANEL2
    cell.text = h
    p = cell.text_frame.paragraphs[0]
    p.runs[0].font.size = Pt(11)
    p.runs[0].font.bold = True
    p.runs[0].font.color.rgb = ACCENT if j == 2 else DIM
    p.runs[0].font.name = FONT
    cell.margin_left = Inches(0.14); cell.margin_right = Inches(0.1)
    cell.margin_top = Inches(0.08); cell.margin_bottom = Inches(0.06)

for i, (a, b, c) in enumerate(rows, start=1):
    for j, val in enumerate([a, b, c]):
        cell = tbl.cell(i, j)
        cell.fill.solid()
        cell.fill.fore_color.rgb = PANEL if i % 2 else RGBColor(0x0E, 0x16, 0x1B)
        cell.text = val
        p = cell.text_frame.paragraphs[0]
        p.runs[0].font.size = Pt(11.5)
        p.runs[0].font.name = FONT
        p.runs[0].font.color.rgb = TEXT if j == 2 else DIM
        p.runs[0].font.bold = (j == 2)
        cell.margin_left = Inches(0.14); cell.margin_right = Inches(0.1)
        cell.margin_top = Inches(0.1); cell.margin_bottom = Inches(0.08)

tx(s, 0.62, 6.72, 12.0, 0.35, "一句话：豆包给“感觉”，这个工具给“测量”。", 10.5, ACCENT)
page(s, 11)
notes(s, "不要贬低豆包。只讲维度差异：参照系、数据归属、交互形态。")

# =====================================================================
# 12 CLOSING
# =====================================================================
s = prs.slides.add_slide(BLANK)
bg(s, BG)
# single thin ring
ring = s.shapes.add_shape(MSO_SHAPE.OVAL, Inches(5.45), Inches(0.55), Inches(2.45), Inches(2.45))
ring.fill.background(); ring.line.color.rgb = RGBColor(0x1E, 0x45, 0x3E); ring.line.width = Pt(1); ring.shadow.inherit = False

tx(s, 2.35, 2.75, 8.9, 2.2, "它不判断你好不好。\n它只让你看见，自己看不见的变化。", 34, TEXT, bold=True, spacing=1.35, align=PP_ALIGN.LEFT)
rect(s, 6.05, 5.25, 1.2, 0.05, ACCENT)
tx(s, 1.0, 5.65, 11.3, 0.4, "本地运行  ·  数据不出设备  ·  不是医疗设备", 11, DIM, align=PP_ALIGN.CENTER)
tx(s, 1.0, 6.55, 11.3, 0.3, "http://127.0.0.1:5173/", 9.5, FAINT, font=MONO, align=PP_ALIGN.CENTER)
notes(s, "最后一页不要总结技术，只留一句话。停两秒，等评委提问。")

prs.save(str(BASE / "neck-meter-defense-v2.pptx"))
print("saved", len(prs.slides._sldIdLst), "slides")
