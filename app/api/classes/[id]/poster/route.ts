import "regenerator-runtime/runtime";
import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import QRCode from "qrcode";
import {
  Blob as HbBlob,
  Buffer as HbBuffer,
  Face as HbFace,
  Font as HbFont,
  shape as hbShape,
} from "harfbuzzjs";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { isValidUuid, jsonError } from "@/lib/apiError";
import { formatPersonName } from "@/lib/salutation";

export const dynamic = "force-dynamic";

interface ScriptRun {
  isDevanagari: boolean;
  text: string;
}

function splitScriptRuns(text: string): ScriptRun[] {
  const runs: ScriptRun[] = [];
  // Match contiguous Devanagari letters, vowel signs, anusvara/visarga/virama, digits, danda
  const regex = /[\u0900-\u097F\u200C\u200D]+(?:\s+[\u0900-\u097F\u200C\u200D]+)*/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      runs.push({
        isDevanagari: false,
        text: text.slice(lastIdx, match.index),
      });
    }
    runs.push({
      isDevanagari: true,
      text: match[0],
    });
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < text.length) {
    runs.push({
      isDevanagari: false,
      text: text.slice(lastIdx),
    });
  }

  return runs;
}

function sanitizeWinAnsi(text: string): string {
  return text.replace(/[^\x20-\x7E\xA0-\xFF]/g, " ");
}

interface HbContext {
  hbFont: HbFont;
  upem: number;
}

function shapeDevanagariRun(
  ctx: HbContext,
  text: string,
  fontSize: number
): { svgPath: string; width: number } {
  const buf = new HbBuffer();
  buf.addText(text);
  buf.guessSegmentProperties();
  hbShape(ctx.hbFont, buf);

  const infos = buf.getGlyphInfos();
  const positions = buf.getGlyphPositions();
  const scale = fontSize / ctx.upem;

  let cursorX = 0;
  let cursorY = 0;
  const parts: string[] = [];

  for (let i = 0; i < infos.length; i++) {
    const gid = infos[i].codepoint;
    const pos = positions[i];
    const gx = cursorX + pos.xOffset;
    const gy = cursorY + pos.yOffset;

    const cmds = ctx.hbFont.glyphToJson(gid);
    for (const cmd of cmds) {
      const v = cmd.values;
      if (cmd.type === "M" || cmd.type === "L") {
        parts.push(`${cmd.type}${(gx + v[0]).toFixed(1)},${(-(gy + v[1])).toFixed(1)}`);
      } else if (cmd.type === "Q") {
        parts.push(
          `Q${(gx + v[0]).toFixed(1)},${(-(gy + v[1])).toFixed(1)} ${(gx + v[2]).toFixed(1)},${(-(gy + v[3])).toFixed(1)}`
        );
      } else if (cmd.type === "C") {
        parts.push(
          `C${(gx + v[0]).toFixed(1)},${(-(gy + v[1])).toFixed(1)} ${(gx + v[2]).toFixed(1)},${(-(gy + v[3])).toFixed(1)} ${(gx + v[4]).toFixed(1)},${(-(gy + v[5])).toFixed(1)}`
        );
      } else if (cmd.type === "Z") {
        parts.push("Z");
      }
    }

    cursorX += pos.xAdvance;
    cursorY += pos.yAdvance;
  }

  return {
    svgPath: parts.join(""),
    width: cursorX * scale,
  };
}

function measureMixedWidth(
  text: string,
  fontSize: number,
  latinFont: PDFFont,
  hbCtx: HbContext | null
): number {
  let total = 0;
  for (const run of splitScriptRuns(text)) {
    if (run.isDevanagari && hbCtx) {
      total += shapeDevanagariRun(hbCtx, run.text, fontSize).width;
    } else {
      const safe = sanitizeWinAnsi(run.text);
      if (safe) total += latinFont.widthOfTextAtSize(safe, fontSize);
    }
  }
  return total;
}

function drawMixedLine(
  page: PDFPage,
  text: string,
  x: number,
  y: number,
  fontSize: number,
  color: RGB,
  latinFont: PDFFont,
  hbCtx: HbContext | null
): void {
  let cursorX = x;
  for (const run of splitScriptRuns(text)) {
    if (run.isDevanagari && hbCtx) {
      const shaped = shapeDevanagariRun(hbCtx, run.text, fontSize);
      if (shaped.svgPath) {
        page.drawSvgPath(shaped.svgPath, {
          x: cursorX,
          y,
          scale: fontSize / hbCtx.upem,
          color,
        });
      }
      cursorX += shaped.width;
    } else {
      const safe = sanitizeWinAnsi(run.text);
      if (safe) {
        page.drawText(safe, {
          x: cursorX,
          y,
          size: fontSize,
          font: latinFont,
          color,
        });
        cursorX += latinFont.widthOfTextAtSize(safe, fontSize);
      }
    }
  }
}

function drawWrappedMixedText(
  page: PDFPage,
  text: string,
  x: number,
  startY: number,
  maxWidth: number,
  fontSize: number,
  lineHeight: number,
  color: RGB,
  latinFont: PDFFont,
  hbCtx: HbContext | null
): number {
  const words = text.split(/\s+/).filter(Boolean);
  let line = "";
  let y = startY;

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (measureMixedWidth(candidate, fontSize, latinFont, hbCtx) > maxWidth && line) {
      drawMixedLine(page, line, x, y, fontSize, color, latinFont, hbCtx);
      y -= lineHeight;
      line = word;
    } else {
      line = candidate;
    }
  }

  if (line) {
    drawMixedLine(page, line, x, y, fontSize, color, latinFont, hbCtx);
    y -= lineHeight;
  }

  return y;
}

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  let hbBlob: HbBlob | null = null;
  let hbFace: HbFace | null = null;
  let hbFont: HbFont | null = null;

  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }
    if (!isValidUuid(params.id)) {
      return jsonError("Invalid class ID.", "INVALID_ID", 400);
    }

    const classRes = await dbQuery<{
      id: string;
      name: string;
      invite_code: string;
      teacher_id: string;
      school_name: string | null;
      teacher_salutation: string | null;
      teacher_name: string | null;
    }>(
      `SELECT
         c.id,
         c.name,
         c.invite_code,
         c.teacher_id,
         u.school_name,
         u.salutation AS teacher_salutation,
         u.name AS teacher_name
       FROM classes c
       JOIN users u ON u.id = c.teacher_id
       WHERE c.id = $1`,
      [params.id]
    );

    if (classRes.rows.length === 0) {
      return jsonError("Class not found.", "CLASS_NOT_FOUND", 404);
    }

    const cls = classRes.rows[0];
    if (cls.teacher_id !== session.userId) {
      return jsonError("You do not own this class.", "FORBIDDEN", 403);
    }

    const hostHeader = req.headers.get("x-forwarded-host") || req.headers.get("host");
    const protoHeader =
      req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
      (req.nextUrl.protocol === "https:" ? "https" : "http");
    const requestOrigin = hostHeader ? `${protoHeader}://${hostHeader}` : req.nextUrl.origin;
    const configuredAppUrl = (process.env.NEXT_PUBLIC_APP_URL || "").trim();
    const appUrl = (
      configuredAppUrl && !configuredAppUrl.includes("localhost")
        ? configuredAppUrl
        : requestOrigin || configuredAppUrl || "http://localhost:3000"
    ).replace(/\/+$/, "");
    const joinUrl = `${appUrl}/join/${cls.invite_code}`;

    const qrPngBuffer = await QRCode.toBuffer(joinUrl, {
      type: "png",
      width: 520,
      margin: 2,
      color: {
        dark: "#0f172a",
        light: "#ffffff",
      },
    });

    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([595.28, 841.89]); // A4 portrait
    const { width, height } = page.getSize();

    const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const helveticaBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    let hbCtx: HbContext | null = null;
    const fontPath = path.join(
      process.cwd(),
      "assets",
      "fonts",
      "NotoSansDevanagari-Regular.ttf"
    );
    if (fs.existsSync(fontPath)) {
      const fontBytes = await fs.promises.readFile(fontPath);
      hbBlob = new HbBlob(fontBytes);
      hbFace = new HbFace(hbBlob, 0);
      hbFont = new HbFont(hbFace);
      hbCtx = { hbFont, upem: hbFace.upem };
    }

    const drawCentered = (
      text: string,
      y: number,
      size: number,
      color = rgb(0.06, 0.09, 0.16),
      bold = false
    ) => {
      const latinFont = bold ? helveticaBold : helvetica;
      const maxWidth = width - 72;
      let fitSize = size;
      let w = measureMixedWidth(text, fitSize, latinFont, hbCtx);
      while (w > maxWidth && fitSize > 9) {
        fitSize -= 1;
        w = measureMixedWidth(text, fitSize, latinFont, hbCtx);
      }
      const x = Math.max(36, (width - w) / 2);
      drawMixedLine(page, text, x, y, fitSize, color, latinFont, hbCtx);
    };

    // 1. Header bar (y = 732..842)
    page.drawRectangle({
      x: 0,
      y: height - 110,
      width,
      height: 110,
      color: rgb(0.11, 0.43, 0.91),
    });

    drawCentered("ShalaVaani", height - 50, 28, rgb(1, 1, 1), true);
    const schoolTitle = cls.school_name || "School Communication";
    drawCentered(schoolTitle, height - 84, 16, rgb(0.92, 0.96, 1), true);

    // 2. Class & Teacher (y = 656..704)
    drawCentered(`Class: ${cls.name}`, height - 148, 25, rgb(0.06, 0.09, 0.16), true);
    const formattedTeacher = formatPersonName(
      cls.teacher_salutation,
      cls.teacher_name,
      "en"
    );
    if (formattedTeacher) {
      drawCentered(
        `Teacher: ${formattedTeacher}`,
        height - 178,
        14,
        rgb(0.28, 0.33, 0.41)
      );
    }

    // 3. QR Code Card (y = 398..642)
    const qrSize = 224;
    const qrX = (width - qrSize) / 2;
    const qrY = 408;
    page.drawRectangle({
      x: qrX - 12,
      y: qrY - 12,
      width: qrSize + 24,
      height: qrSize + 24,
      borderColor: rgb(0.8, 0.85, 0.92),
      borderWidth: 2,
      color: rgb(1, 1, 1),
    });

    const qrImage = await pdfDoc.embedPng(qrPngBuffer);
    page.drawImage(qrImage, {
      x: qrX,
      y: qrY,
      width: qrSize,
      height: qrSize,
    });

    // 4. Invite Code Box (y = 318..380)
    const codeBoxY = 318;
    page.drawRectangle({
      x: 120,
      y: codeBoxY,
      width: width - 240,
      height: 62,
      color: rgb(0.94, 0.97, 1),
      borderColor: rgb(0.11, 0.43, 0.91),
      borderWidth: 2,
    });

    drawCentered("CLASS INVITE CODE", codeBoxY + 43, 10, rgb(0.11, 0.43, 0.91), true);
    drawCentered(
      cls.invite_code.split("").join("  "),
      codeBoxY + 13,
      24,
      rgb(0.06, 0.09, 0.16),
      true
    );

    // 5. Join URL (y = 294)
    drawCentered(joinUrl, 294, 11, rgb(0.32, 0.38, 0.46));

    // 6. Trilingual Instructions Box (y = 38..276)
    const instY = 38;
    const instHeight = 238;
    page.drawRectangle({
      x: 42,
      y: instY,
      width: width - 84,
      height: instHeight,
      color: rgb(0.98, 0.98, 0.99),
      borderColor: rgb(0.84, 0.88, 0.93),
      borderWidth: 1.5,
    });

    const textLeft = 60;
    const maxInstWidth = width - 120;
    const darkText = rgb(0.12, 0.16, 0.24);
    let cursorY = instY + instHeight - 28;

    cursorY = drawWrappedMixedText(
      page,
      "मराठी: मोबाइल कॅमेराने QR स्कॅन करा किंवा शाळावाणीवर हा कोड टाकून मुलाचे नाव व रोल नंबर भरा.",
      textLeft,
      cursorY,
      maxInstWidth,
      12,
      19,
      darkText,
      helvetica,
      hbCtx
    );
    cursorY -= 8;

    cursorY = drawWrappedMixedText(
      page,
      "हिन्दी: मोबाइल से QR कोड स्कैन करें या शालावाणी ऐप में यह कोड डालकर बच्चे का नाम और रोल नंबर भरें।",
      textLeft,
      cursorY,
      maxInstWidth,
      12,
      19,
      darkText,
      helvetica,
      hbCtx
    );
    cursorY -= 10;

    drawWrappedMixedText(
      page,
      `English: Open ${appUrl}, verify your mobile OTP, scan QR or enter code ${cls.invite_code}, and enter your child's name & roll number to receive voice notices in your language.`,
      textLeft,
      cursorY,
      maxInstWidth,
      11,
      17,
      darkText,
      helveticaBold,
      hbCtx
    );

    const pdfBytes = await pdfDoc.save();

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="shalavaani-${cls.invite_code}-poster.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("GET /api/classes/[id]/poster error:", err);
    return jsonError("Failed to generate QR poster PDF.", "POSTER_FAILED", 500);
  }
}
