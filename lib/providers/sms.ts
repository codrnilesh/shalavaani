export interface SendOtpResult {
  sent: boolean;
  demo_otp?: string;
}

export async function sendOtpSms(phone: string, otp: string): Promise<SendOtpResult> {
  const mode = (process.env.OTP_DELIVERY_MODE || "demo_inbox").toLowerCase();

  if (mode === "demo_inbox") {
    return {
      sent: true,
      demo_otp: otp,
    };
  }

  const apiKey = process.env.SMS_API_KEY;
  if (!apiKey) {
    throw new Error("SMS_API_KEY is not configured for live OTP delivery.");
  }

  if (mode === "msg91") {
    const templateId = process.env.MSG91_TEMPLATE_ID || "";
    const response = await fetch("https://control.msg91.com/api/v5/otp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        authkey: apiKey,
      },
      body: JSON.stringify({
        mobile: phone.replace("+", ""),
        otp,
        template_id: templateId,
      }),
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`MSG91 delivery failed (${response.status}): ${body}`);
    }
    return { sent: true };
  }

  if (mode === "twilio") {
    const accountSid = process.env.TWILIO_ACCOUNT_SID || "";
    const fromNumber = process.env.TWILIO_FROM_NUMBER || "";
    if (!accountSid || !fromNumber) {
      throw new Error("TWILIO_ACCOUNT_SID and TWILIO_FROM_NUMBER are required for twilio mode.");
    }
    const authHeader = Buffer.from(`${accountSid}:${apiKey}`).toString("base64");
    const params = new URLSearchParams({
      To: phone,
      From: fromNumber,
      Body: `Your ShalaVaani verification code is ${otp}. Valid for 5 minutes.`,
    });
    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${authHeader}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
      }
    );
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Twilio delivery failed (${response.status}): ${body}`);
    }
    return { sent: true };
  }

  throw new Error(
    `Unsupported OTP_DELIVERY_MODE "${mode}". Use "demo_inbox", "msg91", or "twilio".`
  );
}
