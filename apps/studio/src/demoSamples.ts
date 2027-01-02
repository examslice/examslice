import type { RenderedPageAsset } from "./pdfRenderer.js";

export type DemoSampleId =
  "math-2col" | "a3-three-col" | "asymmetric-65-35" | "mixed-1plus2" | "comprehensive-nested";

const FONT_SANS = '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
const FONT_SERIF = '"Noto Serif SC", "Songti SC", "SimSun", Georgia, serif';

function drawTriangleFigure(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  ctx.save();
  ctx.fillStyle = "#fafcff";
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1.5;
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);

  const ax = x + w * 0.44;
  const ay = y + h * 0.18;
  const bx = x + w * 0.18;
  const by = y + h * 0.8;
  const cx = x + w * 0.82;
  const cy = y + h * 0.8;
  const dx = x + w * 0.56;
  const dy = y + h * 0.8;

  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.lineTo(cx, cy);
  ctx.closePath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(dx, dy);
  ctx.stroke();

  ctx.strokeStyle = "#274fee";
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(bx + (ax - bx) * 0.5, by + (ay - by) * 0.5);
  ctx.lineTo(cx + (ax - cx) * 0.5, cy + (ay - cy) * 0.5);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = "#0f172a";
  ctx.font = `italic 18px ${FONT_SERIF}`;
  ctx.fillText("A", ax - 6, ay - 8);
  ctx.fillText("B", bx - 18, by + 6);
  ctx.fillText("C", cx + 6, cy + 6);
  ctx.fillText("D", dx - 6, dy + 20);
  ctx.restore();
}

function drawCoordFigure(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1.5;
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);

  // Grid
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1;
  const step = 24;
  for (let gx = x + step; gx < x + w; gx += step) {
    ctx.beginPath();
    ctx.moveTo(gx, y + 10);
    ctx.lineTo(gx, y + h - 10);
    ctx.stroke();
  }
  for (let gy = y + step; gy < y + h; gy += step) {
    ctx.beginPath();
    ctx.moveTo(x + 10, gy);
    ctx.lineTo(x + w - 10, gy);
    ctx.stroke();
  }

  // Axes
  const ox = x + w * 0.42;
  const oy = y + h * 0.62;
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + 16, oy);
  ctx.lineTo(x + w - 16, oy);
  ctx.moveTo(ox, y + h - 16);
  ctx.lineTo(ox, y + 16);
  ctx.stroke();

  // Shifted polygon
  ctx.strokeStyle = "#274fee";
  ctx.fillStyle = "rgba(39, 79, 238, 0.12)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(ox - 48, oy - 72);
  ctx.lineTo(ox - 72, oy - 24);
  ctx.lineTo(ox - 24, oy - 24);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = "#0d9488";
  ctx.fillStyle = "rgba(13, 148, 136, 0.12)";
  ctx.beginPath();
  ctx.moveTo(ox + 48, oy - 48);
  ctx.lineTo(ox + 24, oy);
  ctx.lineTo(ox + 72, oy);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#0f172a";
  ctx.font = `italic 15px ${FONT_SERIF}`;
  ctx.fillText("O", ox - 16, oy + 16);
  ctx.fillText("x", x + w - 24, oy - 8);
  ctx.fillText("y", ox + 8, y + 26);
  ctx.restore();
}

function drawLines(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  startY: number,
  lineHeight: number,
  font: string,
  color = "#1e293b",
): number {
  ctx.fillStyle = color;
  ctx.font = font;
  let y = startY;
  for (const line of lines) {
    ctx.fillText(line, x, y);
    y += lineHeight;
  }
  return y;
}

function finalizeCanvas(canvas: HTMLCanvasElement, filename: string): RenderedPageAsset {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D unavailable");
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const jpegDataUrl = canvas.toDataURL("image/jpeg", 0.9);
  return {
    pageIndex: 0,
    label: filename,
    previewUrl: jpegDataUrl,
    jpegDataUrl,
    imageData,
    width: canvas.width,
    height: canvas.height,
  };
}

/**
 * Generates crisp, zero-copyright built-in exam paper samples directly on canvas
 * so visitors can test real WebGPU splitting & nesting in a single click.
 */
export function buildDemoSamplePage(sampleId: DemoSampleId): {
  docName: string;
  asset: RenderedPageAsset;
} {
  const isLandscape = sampleId === "a3-three-col";
  const width = isLandscape ? 1680 : 1240;
  const height = isLandscape ? 1188 : 1660;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D unavailable");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  if (sampleId === "a3-three-col") {
    ctx.fillStyle = "#0f172a";
    ctx.font = `bold 28px ${FONT_SANS}`;
    ctx.textAlign = "center";
    ctx.fillText("2026学年高一物理 A3 三栏模拟试卷", width / 2, 74);
    ctx.textAlign = "left";

    const g1 = 560;
    const g2 = 1120;
    ctx.strokeStyle = "#cbd5e1";
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(g1, 114);
    ctx.lineTo(g1, height - 56);
    ctx.moveTo(g2, 114);
    ctx.lineTo(g2, height - 56);
    ctx.stroke();
    ctx.setLineDash([]);

    // Column 1
    const c1 = 58;
    let y1 = 148;
    y1 = drawLines(
      ctx,
      ["一、选择题（每题 4 分）"],
      c1,
      y1,
      34,
      `bold 21px ${FONT_SANS}`,
      "#0f172a",
    );
    y1 += 10;
    y1 = drawLines(
      ctx,
      [
        "1. 一物体做匀加速直线运动，初速度为",
        "2 m/s，加速度为 3 m/s²，则第 4 s 末",
        "的速度大小为（    ）",
        "A. 10 m/s    B. 12 m/s",
        "C. 14 m/s    D. 16 m/s",
      ],
      c1,
      y1,
      36,
      `19px ${FONT_SERIF}`,
    );
    y1 += 24;
    y1 = drawLines(
      ctx,
      [
        "2. 关于牛顿运动定律，下列说法中",
        "正确的是（    ）",
        "A. 力是维持物体运动的原因",
        "B. 惯性大小仅与物体质量有关",
        "C. 作用力与反作用力可以相互抵消",
        "D. 加速度方向与速度方向一定相同",
      ],
      c1,
      y1,
      36,
      `19px ${FONT_SERIF}`,
    );
    y1 += 24;
    drawLines(
      ctx,
      [
        "3. 质量为 2 kg 的木块静止在水平",
        "桌面上，受 10 N 水平拉力恰好匀速",
        "运动，则动摩擦因数为（g=10）（   ）",
        "A. 0.2   B. 0.3   C. 0.4   D. 0.5",
      ],
      c1,
      y1,
      36,
      `19px ${FONT_SERIF}`,
    );

    // Column 2
    const c2 = g1 + 32;
    let y2 = 148;
    y2 = drawLines(ctx, ["二、实验与计算题"], c2, y2, 34, `bold 21px ${FONT_SANS}`, "#0f172a");
    y2 += 10;
    y2 = drawLines(
      ctx,
      [
        "4. 如图所示，斜面倾角为 30°，物块",
        "从顶端由静止下滑，已知斜面长 4 m，",
        "忽略一切摩擦（g = 10 m/s²）：",
      ],
      c2,
      y2,
      36,
      `19px ${FONT_SERIF}`,
    );
    drawTriangleFigure(ctx, c2 + 24, y2 + 8, 400, 200);
    y2 += 234;
    y2 = drawLines(
      ctx,
      ["(1) 求物块沿斜面下滑的加速度大小；", "(2) 求物块滑至斜面底端时的速度。"],
      c2,
      y2,
      36,
      `19px ${FONT_SERIF}`,
    );
    y2 += 26;
    drawLines(
      ctx,
      [
        "5. 一小球从高 H = 45 m 处水平抛出，",
        "初速度 v0 = 20 m/s，不计空气阻力：",
        "(1) 求小球在空中飞行的时间 t；",
      ],
      c2,
      y2,
      36,
      `19px ${FONT_SERIF}`,
    );

    // Column 3
    const c3 = g2 + 32;
    let y3 = 148;
    y3 = drawLines(
      ctx,
      ["(2) 求小球落地时的水平位移 x；", "(3) 求小球落地瞬间速度与水平方向", "夹角的正切值。"],
      c3,
      y3,
      36,
      `19px ${FONT_SERIF}`,
    );
    y3 += 28;
    y3 = drawLines(
      ctx,
      [
        "6. 如图，在坐标系中画出质点运动的",
        "v-t 图像，已知 0~4 s 内做匀加速直线",
        "运动，4~8 s 内保持匀速直线运动。",
      ],
      c3,
      y3,
      36,
      `19px ${FONT_SERIF}`,
    );
    drawCoordFigure(ctx, c3 + 20, y3 + 10, 410, 210);
    y3 += 242;
    drawLines(
      ctx,
      ["(1) 求 0~4 s 内的加速度大小；", "(2) 求质点在 0~8 s 内的总位移。"],
      c3,
      y3,
      36,
      `19px ${FONT_SERIF}`,
    );

    return {
      docName: "sample-a3-three-col.png",
      asset: finalizeCanvas(canvas, "sample-a3-three-col.png"),
    };
  }

  if (sampleId === "mixed-1plus2") {
    ctx.fillStyle = "#0f172a";
    ctx.font = `bold 30px ${FONT_SANS}`;
    ctx.textAlign = "center";
    ctx.fillText("综合材料阅读测试卷（上单栏材料 + 下双栏试题）", width / 2, 86);
    ctx.textAlign = "left";

    const mx = 74;
    let my = 152;
    my = drawLines(
      ctx,
      ["一、材料分析题（阅读下列材料，回答第 1~3 题）"],
      mx,
      my,
      36,
      `bold 23px ${FONT_SANS}`,
      "#0f172a",
    );
    my += 12;
    ctx.fillStyle = "#f8fafc";
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1.5;
    ctx.fillRect(mx - 12, my - 26, width - 124, 232);
    ctx.strokeRect(mx - 12, my - 26, width - 124, 232);
    drawLines(
      ctx,
      [
        "【阅读材料】植物的光合作用速率受光照强度、二氧化碳浓度及温度等多种环境因素共同影响。",
        "某生物兴趣小组选取长势一致的菠菜叶片，在密闭透明玻璃容器内测定不同光照强度下的氧气",
        "释放速率，并记录 25℃ 与 35℃ 两组对照实验曲线。实验发现：当光照强度低于光补偿点时，",
        "呼吸作用速率大于光合作用速率；超过光饱和点后，限制光合速率的主要因素转为 CO2 浓度。",
      ],
      mx + 6,
      my + 10,
      44,
      `20px ${FONT_SERIF}`,
    );

    const bandY = 442;
    const midX = Math.round(width * 0.5);
    ctx.strokeStyle = "#cbd5e1";
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(62, bandY);
    ctx.lineTo(width - 62, bandY);
    ctx.moveTo(midX, bandY + 24);
    ctx.lineTo(midX, height - 64);
    ctx.stroke();
    ctx.setLineDash([]);

    const lx = 72;
    let ly = bandY + 62;
    ly = drawLines(
      ctx,
      [
        "1. 根据上述材料，当光照强度处于",
        "光补偿点时，菠菜叶肉细胞中（    ）",
        "A. 光合速率等于呼吸速率",
        "B. 不进行细胞呼吸作用",
        "C. 停止吸收二氧化碳",
        "D. 氧气释放速率达到最大值",
      ],
      lx,
      ly,
      40,
      `20px ${FONT_SERIF}`,
    );
    ly += 34;
    drawLines(
      ctx,
      [
        "2. 结合 25℃ 与 35℃ 两组对照数据，",
        "回答下列问题：",
        "(1) 超过光饱和点后，适当提高哪种",
        "气体浓度可继续增大光合速率？",
        "(2) 简要说明温度主要通过影响细胞内",
        "什么物质的活性来改变光合速率。",
      ],
      lx,
      ly,
      40,
      `20px ${FONT_SERIF}`,
    );

    const rx = midX + 38;
    let ry = bandY + 62;
    ry = drawLines(
      ctx,
      ["3. 下图为该小组绘制的光照强度与", "氧气释放速率关系曲线示意图："],
      rx,
      ry,
      40,
      `20px ${FONT_SERIF}`,
    );
    drawCoordFigure(ctx, rx + 10, ry + 14, 480, 260);
    ry += 300;
    drawLines(
      ctx,
      [
        "(1) 图中纵轴截距代表的生理含义",
        "是什么？",
        "(2) 若将实验环境改为缺镁培养液，",
        "光补偿点将向哪一侧移动？请说明理由。",
      ],
      rx,
      ry,
      40,
      `20px ${FONT_SERIF}`,
    );

    return {
      docName: "sample-mixed-1plus2.png",
      asset: finalizeCanvas(canvas, "sample-mixed-1plus2.png"),
    };
  }

  if (sampleId === "math-2col") {
    // Header & title
    ctx.fillStyle = "#64748b";
    ctx.font = `16px ${FONT_SANS}`;
    ctx.fillText("ExamSlice 开源切题演示样例 · 七年级数学阶段测评", 60, 48);
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(60, 62);
    ctx.lineTo(width - 60, 62);
    ctx.stroke();

    ctx.fillStyle = "#0f172a";
    ctx.font = `bold 32px ${FONT_SANS}`;
    ctx.textAlign = "center";
    ctx.fillText("第五章 相交线与平行线 单元检测卷", width / 2, 118);
    ctx.textAlign = "left";

    // Center divider
    ctx.strokeStyle = "#cbd5e1";
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(620, 155);
    ctx.lineTo(620, height - 80);
    ctx.stroke();
    ctx.setLineDash([]);

    // Left Column
    const lx = 68;
    let ly = 195;
    ly = drawLines(
      ctx,
      ["一、选择题（本大题共 2 小题，每小题 4 分）"],
      lx,
      ly,
      36,
      `bold 23px ${FONT_SANS}`,
      "#0f172a",
    );
    ly += 14;
    ly = drawLines(
      ctx,
      [
        "1. 下列现象中，属于图形平移的是（    ）",
        "A. 钟摆的左右摆动          B. 汽车雨刷的运动",
        "C. 电梯的上下移动          D. 风车叶片的转动",
      ],
      lx,
      ly,
      36,
      `20px ${FONT_SERIF}`,
    );
    ly += 28;
    ly = drawLines(
      ctx,
      [
        "2. 如图，已知 AB // CD，∠1 = 55°，则 ∠2 的度数为（    ）",
        "A. 35°        B. 55°        C. 125°        D. 145°",
      ],
      lx,
      ly,
      36,
      `20px ${FONT_SERIF}`,
    );
    drawTriangleFigure(ctx, lx + 90, ly + 8, 320, 185);
    ly += 235;

    ly = drawLines(
      ctx,
      ["二、解答题（含多级嵌套小问）"],
      lx,
      ly,
      36,
      `bold 23px ${FONT_SANS}`,
      "#0f172a",
    );
    ly += 14;
    ly = drawLines(
      ctx,
      [
        "3. 如图，三角形 ABC 中，AB = 6 cm，BC = 8 cm，将",
        "三角形 ABC 沿射线 BC 方向平移得到三角形 DEF。",
        "(1) 若平移距离为 3 cm，求线段 BF 的长度；",
        "(2) 若点 D 为 AB 中点，求阴影部分面积；",
        "(3) 请写出平移前后对应边与对应角的关系。",
      ],
      lx,
      ly,
      38,
      `20px ${FONT_SERIF}`,
    );
    ly += 36;
    ly = drawLines(
      ctx,
      [
        "4. 已知平面直角坐标系中，三角形 ABC 三个顶点",
        "均在格点上，将其先向右平移 4 个单位长度，再向",
        "下平移 2 个单位长度得到三角形 A'B'C'。",
        "(1) 在网格中画出平移后的三角形 A'B'C'；",
      ],
      lx,
      ly,
      38,
      `20px ${FONT_SERIF}`,
    );

    // Right Column (starts with continuation of Q4!)
    const rx = 664;
    let ry = 195;
    ry = drawLines(
      ctx,
      ["(2) 直接写出点 A'，B'，C' 的坐标；", "(3) 求线段 AC 在平移过程中扫过的图形面积。"],
      rx,
      ry,
      38,
      `20px ${FONT_SERIF}`,
    );
    drawCoordFigure(ctx, rx + 70, ry + 12, 360, 220);
    ry += 276;

    ry = drawLines(ctx, ["三、综合探究题"], rx, ry, 36, `bold 23px ${FONT_SANS}`, "#0f172a");
    ry += 16;
    ry = drawLines(
      ctx,
      [
        "5. 已知直线 l1 // l2，点 P 为两平行线间一动点，",
        "连接 PA，PB 构成折线 APB。",
        "(1) 当点 P 在直线 l1 与 l2 之间时，探究 ∠APB 与",
        "∠1、∠2 之间的数量关系并给出证明；",
        "(2) 当点 P 运动到直线 l1 上方时，(1) 中的结论",
        "是否仍然成立？若不成立，请写出新的关系式；",
        "(3) 若 ∠1 = 42°，∠2 = 28°，求 ∠APB 的度数。",
      ],
      rx,
      ry,
      38,
      `20px ${FONT_SERIF}`,
    );
    drawTriangleFigure(ctx, rx + 85, ry + 18, 330, 195);
    ry += 250;

    ry = drawLines(
      ctx,
      [
        "6. 某公园长方形草地长为 a 米，宽为 b 米，现修",
        "建一条横向与一条纵向宽度均为 2 米的弯曲小路。",
        "(1) 用含 a，b 的代数式表示剩余草地面积；",
        "(2) 当 a = 24，b = 15 时，求剩余草地面积。",
      ],
      rx,
      ry,
      38,
      `20px ${FONT_SERIF}`,
    );

    ctx.fillStyle = "#94a3b8";
    ctx.font = `16px ${FONT_SANS}`;
    ctx.textAlign = "center";
    ctx.fillText("— 第 1 页 —", width / 2, height - 34);
    ctx.textAlign = "left";

    return {
      docName: "sample-math-2col-nested.png",
      asset: finalizeCanvas(canvas, "sample-math-2col-nested.png"),
    };
  }

  if (sampleId === "asymmetric-65-35") {
    // 65/35 asymmetric workbook layout!
    ctx.fillStyle = "#0f172a";
    ctx.font = `bold 28px ${FONT_SANS}`;
    ctx.fillText("第 11 章  平面直角坐标系 · 教材解读与变式训练", 64, 88);
    ctx.strokeStyle = "#274fee";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(64, 108);
    ctx.lineTo(width - 64, 108);
    ctx.stroke();

    // Vertical asymmetric divider at ~63% (x = 780)
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(780, 140);
    ctx.lineTo(780, height - 70);
    ctx.stroke();

    // Left 65% wide main lecture column (x: 64..740)
    const lx = 68;
    let ly = 182;
    ly = drawLines(
      ctx,
      ["典例精讲 · 根据点的坐标变化描述图形平移"],
      lx,
      ly,
      36,
      `bold 24px ${FONT_SANS}`,
      "#1e3a8a",
    );
    ly += 16;
    ly = drawLines(
      ctx,
      [
        "1. 如图 11.2-4，三角形 A'B'C' 是由三角形 ABC 平移得到的，已知",
        "三角形 ABC 中任意一点 P(x0, y0) 经平移后的对应点为 P'(x0+5, y0-2)。",
        "(1) 试说明三角形 A'B'C' 是如何由三角形 ABC 平移得到的；",
        "(2) 写出三角形 A'B'C' 三个顶点的坐标，并求三角形面积。",
      ],
      lx,
      ly,
      38,
      `20px ${FONT_SERIF}`,
    );
    drawCoordFigure(ctx, lx + 120, ly + 16, 400, 240);
    ly += 296;

    ly = drawLines(
      ctx,
      [
        "2. 已知点 M(2a - 3, a + 1) 在第二象限，且到 x 轴的距离为 4。",
        "(1) 求实数 a 的值及点 M 的坐标；",
        "(2) 将点 M 向右平移 6 个单位得到点 N，判断点 N 所在象限；",
        "(3) 求线段 MN 的中点坐标。",
      ],
      lx,
      ly,
      38,
      `20px ${FONT_SERIF}`,
    );
    ly += 44;

    ly = drawLines(
      ctx,
      ["能力提升 · 坐标系中的动点与面积"],
      lx,
      ly,
      36,
      `bold 24px ${FONT_SANS}`,
      "#1e3a8a",
    );
    ly += 16;
    ly = drawLines(
      ctx,
      [
        "3. 在平面直角坐标系中，已知 A(-2, 0)，B(4, 0)，C(1, 5)。",
        "(1) 在坐标轴上是否存在点 Q，使三角形 ABQ 的面积等于 12？",
        "(2) 若点 P 在 y 轴正半轴上运动，求四边形 ABCP 的面积表达式。",
      ],
      lx,
      ly,
      38,
      `20px ${FONT_SERIF}`,
    );
    drawTriangleFigure(ctx, lx + 130, ly + 18, 360, 210);

    // Right 35% side exercise column (x: 816..1180)
    const rx = 816;
    let ry = 182;
    ry = drawLines(ctx, ["对点变式训练"], rx, ry, 36, `bold 22px ${FONT_SANS}`, "#0f766e");
    ry += 14;
    ry = drawLines(
      ctx,
      [
        "4. 若三角形 ABC 内部一点",
        "P(a, b) 平移后的对应点为",
        "P'(a - 3, b + 4)，则平移方向",
        "是（    ）",
        "A. 左3上4    B. 右3上4",
        "C. 左3下4    D. 右3下4",
      ],
      rx,
      ry,
      36,
      `19px ${FONT_SERIF}`,
    );
    ry += 38;
    ry = drawLines(
      ctx,
      [
        "5. 如图，在网格中完成：",
        "(1) 画出向下平移 3 格后的",
        "图形；",
        "(2) 标出顶点 A', B', C' 坐标。",
      ],
      rx,
      ry,
      36,
      `19px ${FONT_SERIF}`,
    );
    drawCoordFigure(ctx, rx + 10, ry + 12, 320, 210);
    ry += 265;
    ry = drawLines(
      ctx,
      [
        "6. 点 P(-2, 5) 关于 x 轴对称",
        "的点坐标为________，向右",
        "平移 4 个单位后坐标为",
        "________。",
      ],
      rx,
      ry,
      36,
      `19px ${FONT_SERIF}`,
    );

    return {
      docName: "sample-asymmetric-65-35.png",
      asset: finalizeCanvas(canvas, "sample-asymmetric-65-35.png"),
    };
  }

  // comprehensive-nested: single column rich multi-part nested questions + multiple figures
  ctx.fillStyle = "#0f172a";
  ctx.font = `bold 30px ${FONT_SANS}`;
  ctx.textAlign = "center";
  ctx.fillText("压轴综合解答题专项训练（多问嵌套 + 多图关联）", width / 2, 92);
  ctx.textAlign = "left";

  const x = 84;
  let y = 160;
  y = drawLines(ctx, ["一、几何综合探究题"], x, y, 36, `bold 24px ${FONT_SANS}`, "#0f172a");
  y += 16;
  y = drawLines(
    ctx,
    [
      "1. 如图 1，在等腰直角三角形 ABC 中，∠ACB = 90°，AC = BC，点 D 为斜边 AB 上一动点，",
      "连接 CD，将线段 CD 绕点 C 逆时针旋转 90° 得到线段 CE，连接 AE，BE。",
      "(1) 求证：三角形 BCD ≌ 三角形 ACE；",
      "(2) 猜想线段 AD，BD，DE 之间满足的数量关系，并给出严格证明；",
      "(3) 如图 2，当点 D 运动到 AB 延长线上时，(2) 中的结论是否发生变化？请说明理由。",
    ],
    x,
    y,
    40,
    `21px ${FONT_SERIF}`,
  );
  drawTriangleFigure(ctx, x + 60, y + 18, 420, 235);
  drawTriangleFigure(ctx, x + 560, y + 18, 420, 235);
  y += 305;

  y = drawLines(ctx, ["二、函数与图形变换综合题"], x, y, 36, `bold 24px ${FONT_SANS}`, "#0f172a");
  y += 16;
  y = drawLines(
    ctx,
    [
      "2. 如图，在平面直角坐标系中，一次函数 y = kx + b 的图像经过点 A(-2, 0) 与 B(0, 4)，",
      "将三角形 AOB 沿 x 轴正方向平移 m 个单位长度（m > 0）得到三角形 A'O'B'。",
      "(1) 求直线 AB 的函数解析式；",
      "(2) 当平移距离 m = 3 时，求重叠部分图形的面积；",
      "(3) 若点 P 为直线 A'B' 上一动点，是否存在点 P 使得三角形 POP' 为直角三角形？",
      "    若存在，直接写出所有符合条件的点 P 坐标；若不存在，请说明理由。",
    ],
    x,
    y,
    40,
    `21px ${FONT_SERIF}`,
  );
  drawCoordFigure(ctx, x + 280, y + 20, 500, 270);

  return {
    docName: "sample-comprehensive-nested.png",
    asset: finalizeCanvas(canvas, "sample-comprehensive-nested.png"),
  };
}
