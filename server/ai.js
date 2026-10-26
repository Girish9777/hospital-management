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
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + apiKey,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content:
            "Reply in JSON with keys summary, notableSymptoms (array), questionsForClinician (array), and disclaimer. Never include a diagnosis or medication advice."
        },
        {
          role: "user",
          content: buildPrompt(symptoms, relevantHistory)
        }
      ]
    })
  });

  if (!response.ok) {
    const error = new Error("The AI service is unavailable.");
    error.status = 503;
    error.code = "AI_UNAVAILABLE";
    throw error;
  }

  const payload = await response.json();
  const text = payload.choices && payload.choices[0] && payload.choices[0].message
    ? payload.choices[0].message.content
    : "";

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (_error) {
    parsed = {
      summary: text || "The model did not return a usable summary.",
      notableSymptoms: [],
      questionsForClinician: [],
      disclaimer: "AI-generated. Requires clinician review. Not a diagnosis."
    };
  }

  return {
    generated: true,
    requiresClinicianReview: true,
    summary: parsed.summary || "",
    notableSymptoms: Array.isArray(parsed.notableSymptoms) ? parsed.notableSymptoms : [],
    questionsForClinician: Array.isArray(parsed.questionsForClinician)
      ? parsed.questionsForClinician
      : [],
    disclaimer:
      parsed.disclaimer ||
      "AI-generated content for clinician review only. This is not a diagnosis and does not prescribe treatment."
  };
}

module.exports = { generateSymptomSummary };
