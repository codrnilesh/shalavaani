import "regenerator-runtime/runtime";
import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import QRCode from "qrcode";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { jsonError } from "@/lib/apiError";

function hasNonWinAnsi(text: string): boolean {
  // Check for characters outside basic Latin + Latin-1 range
  return /[^\x20-\x7E\xA0-\xFF]/.test(text);
}

function stripNonWinAnsi(text: string): string {
  return text.replace(/[^\x20-\x7E\xA0-\xFF]/g, " ").replace(/\s+/g, " ").trim();
}

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    const classRes = await dbQuery<{
      id: string;
      name: string;
      invite_code: string;
      teacher_id: string;
      school_name: string | null;
      teacher_name: string | null;
    }>(
      `SELECT c.id, c.name, c.invite_code, c.teacher_id, u.school_name, u.name AS teacher_name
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

    const appUrl = (
      process.env.NEXT_PUBLIC_APP_URL ||
      req.nextUrl.origin ||
      "http://localhost:3000"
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
    pdfDoc.registerFontkit(fontkit);

    const page = pdfDoc.addPage([595.28, 841.89]); // A4 portrait in points
    const { width, height } = page.getSize();

    const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const helveticaBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    let devanagariFont: PDFFont | null = null;
    const fontPath = path.join(
      process.cwd(),
      "assets",
      "fonts",
      "NotoSansDevanagari-Regular.ttf"
    );
    if (fs.existsSync(fontPath)) {
      const fontBytes = await fs.promises.readFile(fontPath);
      devanagariFont = await pdfDoc.embedFont(fontBytes);
    }

    const pickFont = (text: string, bold = false): { font: PDFFont; safeText: string } => {
      if (hasNonWinAnsi(text)) {
        if (devanagariFont) {
          return { font: devanagariFont, safeText: text };
        }
        return { font: bold ? helveticaBold : helvetica, safeText: stripNonWinAnsi(text) || "-" };
      }
      return { font: bold ? helveticaBold : helvetica, safeText: text };
    };

    const drawCentered = (
      text: string,
      y: number,
      size: number,
      color = rgb(0.06, 0.09, 0.16),
      bold = false
    ) => {
      const { font, safeText } = pickFont(text, bold);
      const textWidth = font.widthOfTextAtSize(safeText, size);
      page.drawText(safeText, {
        x: Math.max(36, (width - textWidth) / 2),
        y,
        size,
        font,
        color,
      });
    };

    // Header bar
    page.drawRectangle({
      x: 0,
      y: height - 110,
      width,
      height: 110,
      color: rgb(0.11, 0.43, 0.91),
    });

    drawCentered("ShalaVaani", height - 52, 28, rgb(1, 1, 1), true);
    const schoolTitle = cls.school_name || "School Communication";
    drawCentered(schoolTitle, height - 86, 16, rgb(0.92, 0.96, 1), true);

    // Class title
    drawCentered(`Class: ${cls.name}`, height - 160, 26, rgb(0.06, 0.09, 0.16), true);
    if (cls.teacher_name) {
      drawCentered(`Teacher: ${cls.teacher_name}`, height - 190, 14, rgb(0.28, 0.33, 0.41));
    }

    // QR Code card box
    const qrSize = 250;
    const qrX = (width - qrSize) / 2;
    const qrY = height - 475;
    page.drawRectangle({
      x: qrX - 18,
      y: qrY - 18,
      width: qrSize + 36,
      height: qrSize + 36,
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

    // Large 6-char invite code box
    const codeBoxY = qrY - 92;
    page.drawRectangle({
      x: 110,
      y: codeBoxY,
      width: width - 220,
      height: 64,
      color: rgb(0.94, 0.97, 1),
      borderColor: rgb(0.11, 0.43, 0.91),
      borderWidth: 2,
    });

    drawCentered("CLASS INVITE CODE", codeBoxY + 44, 11, rgb(0.11, 0.43, 0.91), true);
    drawCentered(
      cls.invite_code.split("").join("  "),
      codeBoxY + 14,
      26,
      rgb(0.06, 0.09, 0.16),
      true
    );

    drawCentered(joinUrl, codeBoxY - 22, 11, rgb(0.35, 0.4, 0.48));

    // Trilingual Instructions Box
    const instY = 72;
    page.drawRectangle({
      x: 42,
      y: instY,
      width: width - 84,
      height: 205,
      color: rgb(0.98, 0.98, 0.99),
      borderColor: rgb(0.85, 0.88, 0.92),
      borderWidth: 1,
    });

    const drawInstLine = (label: string, y: number, size = 12, bold = false) => {
      const { font, safeText } = pickFont(label, bold);
      page.drawText(safeText, {
        x: 60,
        y,
        size,
        font,
        color: rgb(0.12, 0.16, 0.24),
      });
    };

    if (devanagariFont) {
      drawInstLine("मराठी: मोबाइल कॅमेराने QR स्कॅन करा किंवा शाळावाणीवर हा कोड टाका.", instY + 172, 12);
      drawInstLine("       मुलाचे नाव व रोल नंबर टाकून शिक्षकांच्या मंजुरीची वाट पहा.", instY + 150, 12);
      drawInstLine("हिन्दी: मोबाइल से QR कोड स्कैन करें या शालावाणी ऐप में यह कोड डालें।", instY + 116, 12);
      drawInstLine("       बच्चे का नाम और रोल नंबर भरकर शिक्षक की मंजूरी की प्रतीक्षा करें।", instY + 94, 12);
    } else {
      drawInstLine("Marathi: ShalaVaani madhye QR scan kara kinva Class Code taka.", instY + 168, 12);
      drawInstLine("Hindi: ShalaVaani app mein QR scan karein ya Class Code daalein.", instY + 128, 12);
    }

    drawInstLine(
      `English: 1. Open ${appUrl}  2. Verify mobile OTP  3. Scan QR or enter code ${cls.invite_code}`,
      instY + 54,
      11,
      true
    );
    drawInstLine(
      "         4. Enter child's name & roll number to receive voice notices in your language.",
      instY + 32,
      11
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
