import { GoogleGenAI } from '@google/genai';

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s. Please retry.`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface RagContextDoc {
  medicine_name: string;
  generic_name: string;
  strength: string;
  verification_status: string;
  indian_approval_status: string;
  source_url: string;
  source_label: string;
  excerpt: string;
}

export interface ChatAssistantOutput {
  answer: string;
  is_emergency: boolean;
  confidence_label: 'Source-Grounded' | 'General Education Only' | 'Information Unavailable';
  citations: Array<{ title: string; url: string; note: string }>;
  follow_up_questions: string[];
  missing_info_note?: string;
}

export async function runMedicalAssistant(
  question: string,
  language: 'en' | 'te' | 'hi',
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  docs: RagContextDoc[]
): Promise<ChatAssistantOutput> {
  const ai = getClient();

  const contextBlock =
    docs.length > 0
      ? docs
          .map(
            (d, i) =>
              `[SOURCE ${i + 1}] ${d.medicine_name} (${d.generic_name}, ${d.strength})\n` +
              `Verification Status: ${d.verification_status}\n` +
              `Indian Regulatory Note: ${d.indian_approval_status}\n` +
              `Citation URL: ${d.source_url}\n` +
              `Source: ${d.source_label}\n` +
              `Facts: ${d.excerpt}`
          )
          .join('\n\n')
      : 'NO MATCHING VERIFIED MEDICINE DOCUMENTS FOUND IN THE LOCAL OR LIVE DATABASE.';

  const hasTeluguScript = /[\u0C00-\u0C7F]/.test(question);
  const hasHindiScript = /[\u0900-\u097F]/.test(question);
  const effectiveLang: 'en' | 'te' | 'hi' = hasTeluguScript
    ? 'te'
    : language === 'te'
    ? 'te'
    : hasHindiScript
    ? 'hi'
    : language;

  const langInstruction =
    effectiveLang === 'te'
      ? `Reply in SIMPLE, NATURAL, EVERYDAY ANDHRA/TELANGANA SPOKEN TELUGU (తెలుగు) — EVEN IF the user asks in English!
         DO NOT use heavy literary, bookish, or Sanskritized Telugu! Use simple daily-life words like:
         - "ఈ మందు దేనికి వాడతారు" (what it is used for)
         - "వచ్చే సమస్యలు" (possible side effects)
         - "తీవ్రమైన జాగ్రత్తలు" (serious warnings)
         - "తీసుకోవాల్సిన జాగ్రత్తలు" (precautions)
         - "ఇతర మందులతో కలిపి వాడితే సమస్యలు" (drug interactions)
         - "ఎలా వాడాలి" (how to use)
         - "డాక్టర్‌ను లేదా మెడికల్ షాప్‌ను అడగండి" (ask a doctor or pharmacist)
         - "ధర తెలుసుకోవడానికి అధికారిక లింక్ చూడండి" (check official link for price)
         Keep exact medicine names, salt/active ingredient names (e.g., Pantoprazole, Domperidone), strengths (like 500 mg, 40 mg, 625 mg, mcg), and official URLs unchanged in English script. Put citation titles/notes, missing_info_note, and follow_up_questions in simple everyday Telugu too.`
      : effectiveLang === 'hi'
      ? `Reply in SIMPLE, EVERYDAY CONVERSATIONAL HINDI (हिन्दी) that common people can understand easily.
         Avoid heavy Sanskrit-based medical words! Keep medicine names, active ingredients, strengths, and official URLs accurate. If the user writes in Telugu or English instead, match their language naturally.`
      : `Reply in SIMPLE, PLAIN, EVERYDAY ENGLISH. Instead of stiff jargon (e.g., "adverse reactions" or "contraindications"), use plain explanations ("possible side effects", "when you should not use this medicine") and mention the original medical term in parentheses when helpful. If the user asks in Telugu or Hindi, reply in that language simply and naturally.`;

  const systemInstruction = `You are MediVision AI Assistant, a friendly, trustworthy healthcare education helper focused on Indian medicines.

RULES:
1. ${langInstruction}
2. Base medicine facts STRICTLY on the [SOURCE N] documents provided below. NEVER invent prices, discounts, stock availability, Indian CDSCO approvals, personalized doses, or citation URLs.
3. If reliable information is missing or not in the retrieved sources, clearly explain WHICH specific information is unavailable (do NOT reject everything or make things up), and point the user to check their doctor, pharmacist, or official ABDM / CDSCO / NPPA / Jan Aushadhi portals.
4. Clearly separate retrieved official facts from general educational explanations.
5. NEVER diagnose diseases, prescribe medicines, tell someone to start/stop prescribed treatment, or calculate personalized doses.
6. EMERGENCY CHECK: If the user mentions chest pain, severe breathing trouble, fainting, sudden weakness/slurred speech, severe allergic swelling, overdose, suicidal thoughts, or heavy bleeding, set is_emergency = true and tell them right away to seek urgent hospital care (call 112 or 108 in India).
7. Only include citation URLs that literally appear inside the [SOURCE N] block.
8. Keep the answer concise, well-organized, warm, and easy to read.`;

  const historySnippet = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n');

  const prompt = `Retrieved Verified Context:\n${contextBlock}\n\nRecent Conversation:\n${historySnippet || 'None'}\n\nUser Question: ${question}`;

  const callModel = async () =>
    ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: prompt,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'minimal' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            answer: { type: 'string' },
            is_emergency: { type: 'boolean' },
            confidence_label: {
              type: 'string',
              enum: ['Source-Grounded', 'General Education Only', 'Information Unavailable'],
            },
            citations: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  url: { type: 'string' },
                  note: { type: 'string' },
                },
                required: ['title', 'url', 'note'],
              },
            },
            follow_up_questions: {
              type: 'array',
              items: { type: 'string' },
            },
            missing_info_note: { type: 'string' },
          },
          required: ['answer', 'is_emergency', 'confidence_label', 'citations', 'follow_up_questions'],
        },
      },
    });

  let interaction;
  try {
    interaction = await withTimeout(callModel(), 22000, 'AI response');
  } catch (firstErr: any) {
    // One clean retry on transient timeout/network blip
    const msg = String(firstErr?.message || '');
    if (msg.includes('API_KEY') || msg.includes('403') || msg.includes('401')) {
      throw firstErr;
    }
    interaction = await withTimeout(callModel(), 22000, 'AI response retry');
  }

  const raw = interaction.output_text?.trim() || '{}';
  let parsed: Partial<ChatAssistantOutput> = {};
  try {
    parsed = JSON.parse(raw) as Partial<ChatAssistantOutput>;
  } catch {
    // Graceful fallback if model returned plain prose
    return {
      answer: raw || 'I could not format a complete answer right now. Please try again.',
      is_emergency: false,
      confidence_label: docs.length > 0 ? 'Source-Grounded' : 'General Education Only',
      citations: docs.slice(0, 3).map((d) => ({ title: d.source_label, url: d.source_url, note: d.medicine_name })),
      follow_up_questions: [],
    };
  }

  const allowedUrls = new Set(docs.map((d) => d.source_url));
  const verifiedCitations = (parsed.citations || []).filter((c) => allowedUrls.has(c.url));

  return {
    answer: parsed.answer || 'No verified information could be retrieved for this question.',
    is_emergency: Boolean(parsed.is_emergency),
    confidence_label: parsed.confidence_label || (docs.length > 0 ? 'Source-Grounded' : 'Information Unavailable'),
    citations: verifiedCitations,
    follow_up_questions: Array.isArray(parsed.follow_up_questions) ? parsed.follow_up_questions.slice(0, 3) : [],
    missing_info_note: parsed.missing_info_note,
  };
}

export interface ScanExtractionResult {
  extracted_name: string;
  brand_name: string | null;
  generic_name: string | null;
  active_ingredients: string | null;
  composition: string | null;
  strength: string | null;
  dosage_form: string | null;
  manufacturer: string | null;
  expiry_date: string | null;
  batch_number: string | null;
  confidence: 'High' | 'Medium' | 'Low' | 'Unreadable';
  visible_text_summary: string;
  warnings_visible: string | null;
}

export async function extractMedicineFromImage(base64Data: string, mimeType: string): Promise<ScanExtractionResult> {
  const ai = getClient();

  const interaction = await withTimeout(
    ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      system_instruction:
        'You are an OCR extraction tool for medicine packaging photographs. Extract ONLY text clearly visible in the image. Never guess or invent missing text. Never certify that a medicine is authentic, genuine, or safe to take.',
      generation_config: { thinking_level: 'minimal' },
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: base64Data,
        },
        {
          type: 'text',
          text: 'Read the medicine packaging label and extract visible product name, brand name, generic/active ingredients, composition line, strength, dosage form, manufacturer, expiry date (EXP), batch number (B.No / Batch), and printed warning text. If unreadable or not medicine packaging, set confidence to Unreadable and extracted_name to empty string.',
        },
      ],
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            extracted_name: { type: 'string' },
            brand_name: { type: 'string' },
            generic_name: { type: 'string' },
            active_ingredients: { type: 'string' },
            composition: { type: 'string' },
            strength: { type: 'string' },
            dosage_form: { type: 'string' },
            manufacturer: { type: 'string' },
            expiry_date: { type: 'string' },
            batch_number: { type: 'string' },
            confidence: { type: 'string', enum: ['High', 'Medium', 'Low', 'Unreadable'] },
            visible_text_summary: { type: 'string' },
            warnings_visible: { type: 'string' },
          },
          required: ['extracted_name', 'confidence', 'visible_text_summary'],
        },
      },
    }),
    24000,
    'Medicine label scan'
  );

  const raw = interaction.output_text?.trim() || '{}';
  return JSON.parse(raw) as ScanExtractionResult;
}

export interface TranslationItem {
  key: string;
  text: string;
}

// Strict medical-faithfulness translator: converts verified source snippets into simple,
// natural everyday Andhra/Telangana spoken Telugu WITHOUT inventing any medical facts.
export async function translateBatchToTelugu(
  items: TranslationItem[]
): Promise<{ translations: Record<string, string>; error: string | null }> {
  if (items.length === 0) return { translations: {}, error: null };
  let ai: GoogleGenAI;
  try {
    ai = getClient();
  } catch (err: any) {
    return { translations: {}, error: err?.message || 'GEMINI_API_KEY missing' };
  }

  const trimmedItems = items.map((item) => ({
    key: item.key,
    text: item.text.slice(0, 1800),
  }));

  const systemInstruction = `You are a careful medical translator for Indian patients.
Translate EACH input text accurately into SIMPLE, NATURAL, EVERYDAY SPOKEN ANDHRA / TELANGANA TELUGU (తెలుగు).

STRICT RULES:
1. Use easy daily-life spoken Telugu — NEVER heavy literary, bookish, or Sanskritized Telugu!
   Examples: "వచ్చే సమస్యలు" (side effects), "తీవ్రమైన జాగ్రత్తలు" (serious warnings), "ఎలా వాడాలి" (how to use), "దేనికి వాడతారు" (uses), "ఇతర మందులతో కలిపితే సమస్యలు" (interactions), "ఎలా భద్రపరచాలి" (storage), "డాక్టర్‌ను అడగండి" (ask a doctor).
2. KEEP EXACTLY AS WRITTEN in English:
   - Brand & medicine names (e.g., Augmentin, Pantovia-DSR, Dolo)
   - Active salt / ingredient names (e.g., Pantoprazole, Domperidone, Paracetamol, Amoxicillin, Clavulanic Acid)
   - Strengths & units (e.g., 40 mg, 500 mg, 625 mg, mcg, ml, %)
   - Official acronyms & URLs (CDSCO, NPPA, ABDM, PMBI, Jan Aushadhi, US FDA, OpenFDA, RxNorm, DailyMed, PvPI, 112, 108, https://...)
3. ZERO INVENTED FACTS: Translate ONLY what is present in the source text. NEVER add doses, prices, Indian approvals, or extra warnings that are not in the input.
4. Keep each translation concise, clear, and faithful to the meaning.
5. Return ONLY JSON matching the schema with the exact same "key" values.`;

  const callTranslate = async () =>
    ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      system_instruction: systemInstruction,
      input: JSON.stringify({ items: trimmedItems }),
      generation_config: { thinking_level: 'minimal' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            translations: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  key: { type: 'string' },
                  text: { type: 'string' },
                },
                required: ['key', 'text'],
              },
            },
          },
          required: ['translations'],
        },
      },
    });

  try {
    let interaction;
    try {
      interaction = await withTimeout(callTranslate(), 20000, 'Telugu translation');
    } catch (firstErr: any) {
      const msg = String(firstErr?.message || '');
      if (msg.includes('API_KEY') || msg.includes('403') || msg.includes('401')) throw firstErr;
      interaction = await withTimeout(callTranslate(), 20000, 'Telugu translation retry');
    }
    const raw = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(raw) as { translations?: Array<{ key: string; text: string }> };
    const out: Record<string, string> = {};
    const allowedKeys = new Set(items.map((i) => i.key));
    for (const row of parsed.translations || []) {
      if (row && allowedKeys.has(row.key) && typeof row.text === 'string' && row.text.trim()) {
        out[row.key] = row.text.trim();
      }
    }
    return { translations: out, error: null };
  } catch (err: any) {
    return { translations: {}, error: err?.message || 'Translation failed' };
  }
}
