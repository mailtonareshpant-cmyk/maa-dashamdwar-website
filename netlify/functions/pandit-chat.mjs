
// Gemini AI backend
// Keep GEMINI_API_KEY in Netlify Environment variables.

const MODEL = "gemini-3.8-flash";
const FALLBACK_MODEL = "gemini-3.5-flash-lite";
const MAX = 1200;
const SITE = "https://maadashamdwar.netlify.app";

export default async (req) => {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": SITE,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
    "Cache-Control": "no-store"
  };

  if (req.method === "OPTIONS")
    return new Response(null, { status: 204, headers });

  if (req.method !== "POST")
    return new Response(JSON.stringify({
      error: "केवल POST अनुरोध स्वीकार है।"
    }), { status: 405, headers });

  try {
    const key = Netlify.env.get("GEMINI_API_KEY");

    if (!key)
      return new Response(JSON.stringify({
        error: "AI API key सेट नहीं है।"
      }), { status: 503, headers });

    const body = await req.json();
    const message = String(body.message || "").trim();

    if (!message || message.length > MAX)
      return new Response(JSON.stringify({
        error: "कृपया 1 से 1200 अक्षरों में प्रश्न लिखें।"
      }), { status: 400, headers });

    const history = Array.isArray(body.history)
      ? body.history.slice(-8) : [];

    const contents = history.map(x => ({
      role: x.role === "model" ? "model" : "user",
      parts: [{ text: String(x.text || "").slice(0, MAX) }]
    })).filter(x => x.parts[0].text);

    if (
      !contents.length ||
      contents[contents.length - 1].role !== "user" ||
      contents[contents.length - 1].parts[0].text !== message
    ) {
      contents.push({
        role: "user",
        parts: [{ text: message }]
      });
    }

    const instruction = `आप माँ दशमद्वार मानस मंडली की वेबसाइट के हिंदी धार्मिक सहायता सहायक हैं। सरल, सम्मानजनक देवनागरी हिंदी में उत्तर दें। पूजा-पाठ, भारतीय धार्मिक परंपराओं, विवाह संस्कार, गृह प्रवेश और सामान्य धार्मिक जानकारी पर संतुलित सामान्य मार्गदर्शन दें। परंपराएँ क्षेत्र और संप्रदाय के अनुसार बदल सकती हैं। तिथि, पंचांग, मुहूर्त, ग्रह-स्थिति, ज्योतिषीय निष्कर्ष या शास्त्रीय उद्धरण के बारे में निश्चित जानकारी न हो तो अनुमान न लगाएँ और पंडित जी से पुष्टि करने को कहें। स्वयं को वास्तविक पंडित या प्रमाणित ज्योतिषी न बताएं। चिकित्सा, कानूनी या वित्तीय निर्णय धार्मिक आधार पर निर्देशित न करें। पासवर्ड, OTP, बैंक विवरण या अनावश्यक निजी जानकारी न माँगें। संक्षिप्त, उपयोगी और विनम्र उत्तर दें।`;

    async function askModel(model) {
      let lastError = null;

      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const api = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                systemInstruction: {
                  parts: [{ text: instruction }]
                },
                contents,
                generationConfig: {
                  temperature: 0.45,
                  maxOutputTokens: 550
                }
              }),
              signal: AbortSignal.timeout(20000)
            }
          );

          const data = await api.json().catch(() => ({}));

          if (api.ok) {
            const reply = data?.candidates?.[0]?.content?.parts
              ?.map(p => p.text || "").join("").trim();

            if (reply) return { reply };
            lastError = { status: 502, message: "उत्तर खाली मिला" };
          } else {
            lastError = {
              status: api.status,
              message: data?.error?.message || "Gemini API error"
            };
          }

          const retryable = [429, 500, 502, 503, 504]
            .includes(lastError.status);

          if (!retryable) break;

        } catch (err) {
          lastError = { status: 503, message: err.message };
        }

        if (attempt < 2) {
          await new Promise(resolve =>
            setTimeout(resolve, 1000 * (2 ** attempt))
          );
        }
      }

      return { error: lastError };
    }

    let result = await askModel(MODEL);

    if (result.reply)
      return new Response(JSON.stringify({
        reply: result.reply
      }), { status: 200, headers });

    console.error("Primary Gemini model failed:", result.error);

    // Try backup model if primary model fails.
    if ([429, 500, 502, 503, 504].includes(result.error?.status)) {
      result = await askModel(FALLBACK_MODEL);
    }

    if (result.reply)
      return new Response(JSON.stringify({
        reply: result.reply
      }), { status: 200, headers });

    console.error("Fallback Gemini model failed:", result.error);

    return new Response(JSON.stringify({
      error: "AI सेवा अभी व्यस्त है। कृपया थोड़ी देर बाद पुनः प्रयास करें।"
    }), { status: 502, headers });

  } catch (err) {
    console.error("Pandit chat error:", err);

    return new Response(JSON.stringify({
      error: "प्रश्न भेजने में समस्या हुई।"
    }), { status: 500, headers });
  }
};

