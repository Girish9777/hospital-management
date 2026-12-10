function buildPrompt(symptoms, relevantHistory) {
  return [
    "You are a clinical documentation assistant.",
    "Create a structured summary of patient-reported symptoms for a licensed clinician.",
    "Do not diagnose, do not prescribe, and do not invent facts.",
    "If information is missing, say so. Label the result as AI-generated and requiring clinician review.",
    "",
    "Symptoms:",
    symptoms,
    "",
    "Relevant history provided by the clinician (may be empty):",
    relevantHistory || "None provided."
  ].join("\n");
}

async function generateSymptomSummary({ symptoms, relevantHistory }) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    const error = new Error("AI summary is not configured.");
    error.status = 503;
    error.code = "AI_NOT_CONFIGURED";
    throw error;
  }

  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  const timeout = Number(process.env.OPENAI_TIMEOUT_MS || 30000);
  try {
    if (!Number.isInteger(timeout) || timeout < 1 || timeout > 120000) throw new Error("Invalid AI timeout.");
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      signal: AbortSignal.timeout(timeout),
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_completion_tokens: 1500,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: "Reply in JSON with keys summary (string), notableSymptoms (array of strings), questionsForClinician (array of strings), and disclaimer (string). Never include a diagnosis or medication advice." },
          { role: "user", content: buildPrompt(symptoms, relevantHistory) }
        ]
      })
    });
    if (!response.ok) throw new Error("Provider request failed.");
    const payload = await response.json();
    const text = payload?.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text.trim() || text.length > 20000) throw new Error("Invalid provider content.");
    let parsed;
    try { parsed = JSON.parse(text); }
    catch { parsed = { summary: text }; }
    const { z } = require("zod");
    const schema = z.object({
      summary: z.string().trim().min(1).max(12000),
      notableSymptoms: z.array(z.string().trim().min(1).max(1000)).max(30).optional().default([]),
      questionsForClinician: z.array(z.string().trim().min(1).max(1000)).max(30).optional().default([])
    });
    const checked = schema.safeParse(parsed);
    if (!checked.success) throw new Error("Invalid provider fields.");
    return {
      generated: true, requiresClinicianReview: true, ...checked.data,
      disclaimer: "AI-generated content for clinician review only. This is not a diagnosis and does not prescribe treatment."
    };
  } catch (_error) {
    const error = new Error("The AI service is unavailable.");
    error.status = 503;
    error.code = "AI_UNAVAILABLE";
    throw error;
  }
}

module.exports = { generateSymptomSummary };
