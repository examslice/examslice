import type { RenderedPageAsset } from "./pdfRenderer.js";

export type DemoSampleId = "math-2col" | "asymmetric-65-35" | "comprehensive-nested";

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

function finalizeCanvas(
  canvas: HTMLCanvasElement,
  filename: string,
): RenderedPageAsset {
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
  const width = 1240;
  const height = 1660;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D unavailable");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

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
    ly = drawLines(ctx, ["一、选择题（本大题共 2 小题，每小题 4 分）"], lx, ly, 36, `bold 23px ${FONT_SANS}`, "#0f172a");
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

    ly = drawLines(ctx, ["二、解答题（含多级嵌套小问）"], lx, ly, 36, `bold 23px ${FONT_SANS}`, "#0f172a");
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
      [
        "(2) 直接写出点 A'，B'，C' 的坐标；",
        "(3) 求线段 AC 在平移过程中扫过的图形面积。",
      ],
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
    ly = drawLines(ctx, ["典例精讲 · 根据点的坐标变化描述图形平移"], lx, ly, 36, `bold 24px ${FONT_SANS}`, "#1e3a8a");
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

    ly = drawLines(ctx, ["能力提升 · 坐标系中的动点与面积"], lx, ly, 36, `bold 24px ${FONT_SANS}`, "#1e3a8a");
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
