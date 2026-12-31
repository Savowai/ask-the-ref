import corpusData from "@/data/ifab.json";

export type CorpusChunk = {
  section_key: string;
  kind: "section" | "definition" | "protocol" | "guidance";
  law_article: string;
  section_title: string;
  heading_path: string[];
  body: string;
  page_start: number | null;
  page_end: number | null;
  section_url: string;
};

export type SearchResult = CorpusChunk & { score: number; excerpt: string };

export const corpus = corpusData as CorpusChunk[];
export const EDITION = "2026/27";
export const LAST_CHECKED = "September 28, 2026";

const expansions: Record<string, string[]> = {
  pen: ["penalty", "penalty kick"],
  dogso: ["denying goal obvious goal-scoring opportunity"],
  "second yellow": ["second caution", "sent off"],
  "back pass": ["deliberately kicked goalkeeper indirect free kick"],
  "back-pass": ["deliberately kicked goalkeeper indirect free kick"],
  handball: ["hand ball hand arm"],
  "offside trap": ["offside position interfering play opponent"],
  var: ["video assistant referee review check"],
  studs: ["serious foul play excessive force"],
  sub: ["substitution substitute maximum"],
  substitution: ["substitute maximum"],
  linesman: ["assistant referee"],
  "stoppage time": ["allowance for time lost additional time"],
  "injury time": ["allowance for time lost additional time"],
  "added time": ["allowance for time lost additional time"],
  "half time": ["half-time interval"],
  halftime: ["half-time interval"],
  "extra time": ["extra time periods"],
  pitch: ["field of play"],
  keeper: ["goalkeeper"],
  goalie: ["goalkeeper"],
  shootout: ["penalties penalty shoot-out"],
  "shoot out": ["penalties penalty shoot-out"],
};

/**
 * Everyday questions whose governing section shares few words with the question.
 * Each entry also marks the question as on topic.
 */
const authorities: { pattern: RegExp; sections: string[] }[] = [
  { pattern: /\b(second|2nd|two|2) (yellow|booking|caution)/, sections: ["law-12/4/sending-off-offences"] },
  { pattern: /\b(red card|sent off|sending off)/, sections: ["law-12/4/sending-off-offences"] },
  { pattern: /\bhow many\b.*\b(sub|substitution|substitute)\b/, sections: ["law-3/2/official-competitions", "law-3/2/other-matches"] },
  { pattern: /\bhow many\b.*\b(player|people)\b/, sections: ["law-3/1"] },
  { pattern: /\b(half time|halftime)\b/, sections: ["law-7/2"] },
  { pattern: /\bhow long\b.*\b(game|match|half)\b(?! time)/, sections: ["law-7/1"] },
  { pattern: /\b(stoppage|injury|added|additional) time\b/, sections: ["law-7/3"] },
  { pattern: /\b(big|size|dimension|long|wide|length|width)\b.*\b(pitch|field)\b/, sections: ["law-1/3", "law-1/4"] },
  { pattern: /\b(shin ?guard|shin ?pad|jersey|jewellery|jewelry)\b|\bequipment\b.*\b(player|wear)\b|\bplayer\b.*\bequipment\b/, sections: ["law-4/2", "law-4/1"] },
  { pattern: /\badvantage\b.*\b(rule|play|foul|referee|ref|law)\b|\bplay(ing)? advantage\b/, sections: ["law-5/3/advantage", "law-12/4/advantage"] },
  { pattern: /\b(linesman|linesmen|assistant referee)\b/, sections: ["law-6/1"] },
  { pattern: /\boffside\b.*\bgoal kick\b/, sections: ["law-11/3"] },
  { pattern: /\bextra time\b/, sections: ["law-7/1", "law-10/2"] },
];

const soccerVocabulary = new Set([
  "ball", "card", "corner", "foul", "free", "goal", "goalkeeper", "handball", "ifab",
  "kick", "match", "offside", "penalty", "player", "ref", "referee", "restart", "soccer",
  "substitute", "substitution", "sub", "tackle", "throw", "var", "yellow", "red", "dogso",
  "football", "law", "linesman", "pitch", "keeper", "goalie", "shootout",
]);

const stopWords = new Set([
  "about", "after", "against", "also", "and", "are", "ball", "before", "being", "can",
  "directly", "does", "during", "for", "from", "has", "have", "how", "into", "may", "must",
  "not", "player", "players", "should", "that", "the", "their", "then", "there", "this",
  "what", "when", "where", "which", "with", "would",
]);

function normalize(value: string) {
  return value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
}

function tokens(value: string) {
  return normalize(value).split(" ").filter((token) => token.length > 1);
}

/** Drops a plural "s" so "substitutions" and "penalties" match the singular vocabulary. */
function singular(token: string) {
  if (token.length > 4 && token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  return token.length > 3 && token.endsWith("s") && !token.endsWith("ss") ? token.slice(0, -1) : token;
}

function singularized(value: string) {
  return normalize(value).split(" ").map(singular).join(" ");
}

/** Whole-word phrase match, so "pen" does not fire on "open". */
function hasPhrase(question: string, phrase: string) {
  const padded = ` ${normalize(phrase)} `;
  return ` ${normalize(question)} `.includes(padded) || ` ${singularized(question)} `.includes(padded);
}

function authoritySections(question: string) {
  const forms = [normalize(question), singularized(question)];
  return new Set(
    authorities
      .filter(({ pattern }) => forms.some((form) => pattern.test(form)))
      .flatMap(({ sections }) => sections),
  );
}

function expandedQuery(question: string) {
  const extras = Object.entries(expansions)
    .filter(([phrase]) => hasPhrase(question, phrase))
    .flatMap(([, values]) => values);
  return `${question} ${extras.join(" ")}`;
}

export function isRulesQuestion(question: string) {
  const queryTokens = tokens(expandedQuery(question));
  return queryTokens.some((token) => soccerVocabulary.has(token) || soccerVocabulary.has(singular(token))) ||
    Object.keys(expansions).some((phrase) => hasPhrase(question, phrase)) ||
    authoritySections(question).size > 0;
}

function excerpt(body: string, queryTokens: string[]) {
  const lines = body.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  let best = lines[0] || body;
  let bestScore = -1;
  for (const line of lines) {
    const haystack = normalize(line);
    const score = queryTokens.reduce((sum, token) => sum + (haystack.includes(token) ? 1 : 0), 0);
    if (score > bestScore && line.length > 20) {
      best = line;
      bestScore = score;
    }
  }
  return best.length > 420 ? `${best.slice(0, 417).trimEnd()}…` : best;
}

export function searchCorpus(question: string, limit = 6): SearchResult[] {
  const expanded = expandedQuery(question);
  const query = normalize(expanded);
  const queryTokens = [...new Set(tokens(expanded).filter((token) => !stopWords.has(token)))];
  const governing = authoritySections(question);

  return corpus
    // Some sections are only a heading for their subsections; they hold no rule text to quote.
    .filter((chunk) => normalize(chunk.body) !== normalize(chunk.section_title))
    .map((chunk) => {
      const title = normalize(chunk.heading_path.join(" "));
      const body = normalize(chunk.body);
      let score = 0;
      for (const token of queryTokens) {
        if (title.includes(token)) score += 7;
        if (body.includes(token)) score += 2;
        if (normalize(chunk.section_title).includes(token)) score += 5;
      }
      const originalTerms = tokens(question).filter((token) => token.length > 2 && !stopWords.has(token));
      if (originalTerms.length && originalTerms.every((token) => `${title} ${body}`.includes(token))) {
        score += 14;
      }
      if (query.length > 4 && body.includes(query)) score += 20;
      const normalizedQuestion = normalize(question);
      if (normalizedQuestion.includes("offside") && normalizedQuestion.includes("throw in") && chunk.section_key === "law-11/3") score += 50;
      if (normalizedQuestion.includes("careless") && normalizedQuestion.includes("reckless") && chunk.section_key === "law-12/1") score += 50;
      if (governing.has(chunk.section_key)) score += 60;
      if (chunk.kind === "definition") score += 0.25;
      return { ...chunk, score, excerpt: excerpt(chunk.body, queryTokens) };
    })
    .filter((result) => result.score > 2)
    .sort((a, b) => b.score - a.score || (a.page_start ?? 9999) - (b.page_start ?? 9999))
    .slice(0, limit);
}
