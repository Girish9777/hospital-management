const { generateSymptomSummary } = require("../server/ai");
const { errorHandler } = require("../server/middleware/errors");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("existing AI provider contract", () => {
  it.each([null, [], { summary: { unsafe: "object" } }, { summary: "" }])("rejects invalid provider content %j without an application crash", async (content) => {
    vi.stubEnv("OPENAI_API_KEY", "fictional-test-key");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(content) } }] }) }));
    await expect(generateSymptomSummary({ symptoms: "Fictional symptoms", relevantHistory: "" })).rejects.toMatchObject({ status: 503, code: "AI_UNAVAILABLE" });
  });

  it("normalizes provider transport failures without exposing upstream details", async () => {
    vi.stubEnv("OPENAI_API_KEY", "fictional-test-key");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("private upstream details")));
    await expect(generateSymptomSummary({ symptoms: "Fictional symptoms", relevantHistory: "" })).rejects.toMatchObject({ status: 503, code: "AI_UNAVAILABLE", message: "The AI service is unavailable." });
  });

  it("aborts an unresponsive provider within the configured timeout", async () => {
    vi.stubEnv("OPENAI_API_KEY", "fictional-test-key");
    vi.stubEnv("OPENAI_TIMEOUT_MS", "25");
    vi.stubGlobal("fetch", vi.fn((_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
    })));
    await expect(generateSymptomSummary({ symptoms: "Fictional symptoms", relevantHistory: "" })).rejects.toMatchObject({ status: 503, code: "AI_UNAVAILABLE" });
  }, 2000);

  it("preserves structured summaries and the clinician review requirement", async () => {
    vi.stubEnv("OPENAI_API_KEY", "fictional-test-key");
    const provider = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: "Reported dry skin.",
                notableSymptoms: ["Dry skin"],
                questionsForClinician: ["Duration?"],
                disclaimer: "Requires clinician review.",
              }),
            },
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", provider);
    const result = await generateSymptomSummary({
      symptoms: "Reported dry skin for two weeks.",
      relevantHistory: "",
    });
    expect(result.summary).toBe("Reported dry skin.");
    expect(result.requiresClinicianReview).toBe(true);
    const requestBody = JSON.parse(provider.mock.calls[0][1].body);
    expect(requestBody.messages[1].content).toContain("Do not diagnose");
  });

  it("returns explicit service-unavailable feedback when configuration is absent", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    let failure;
    try {
      await generateSymptomSummary({
        symptoms: "Fictional skin symptoms.",
        relevantHistory: "",
      });
    } catch (error) {
      failure = error;
    }
    expect(failure.status).toBe(503);
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    errorHandler(failure, {}, res, () => {});
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith({
      error: "AI summary is not configured.",
    });
  });

  it("handles unavailable providers without returning upstream details", async () => {
    vi.stubEnv("OPENAI_API_KEY", "fictional-test-key");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    await expect(
      generateSymptomSummary({
        symptoms: "Fictional symptoms.",
        relevantHistory: "",
      }),
    ).rejects.toMatchObject({ status: 503, code: "AI_UNAVAILABLE" });
  });

  it("keeps unstructured provider output labeled for review", async () => {
    vi.stubEnv("OPENAI_API_KEY", "fictional-test-key");
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue({
          ok: true,
          json: async () => ({
            choices: [
              { message: { content: "Reported symptoms require review." } },
            ],
          }),
        }),
    );
    const result = await generateSymptomSummary({
      symptoms: "Fictional symptoms.",
      relevantHistory: "",
    });
    expect(result.summary).toBe("Reported symptoms require review.");
    expect(result.notableSymptoms).toEqual([]);
    expect(result.disclaimer).toContain("clinician review");
  });
});
