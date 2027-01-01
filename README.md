# Echo (extended version)

This is my extended version of [Echo](https://github.com/UMBC-Hackathon-2026/Echo), built at hackUMBC 2026 by a team of 4: **Aahan Rembersu** ([aahanrembersu07](https://github.com/aahanrembersu07)), **Arik Gershman** ([arikgershman](https://github.com/arikgershman)), **Aadi Rajan** ([RajanAadi](https://github.com/RajanAadi)) and **William Derrick** ([wfderrick](https://github.com/wfderrick)). The original repository stays as submitted; my later work lives here.

See [What I added after the hackathon](#what-i-added-after-the-hackathon).

> “If you want to master something, teach it” — Richard Feynman

Echo flips the traditional tutoring model: **you** are the teacher. Upload your own study material, explain the topic in your own words to a simulated learner, and watch it take a test based strictly on what you actually taught it.

## What it does

You upload one or more PDFs (lecture slides, notes, a study guide) and give the topic a name. Echo reads the documents and generates a teaching rubric — the concepts, misconceptions, and test questions for that subject — without ever showing you the rubric directly.

You then teach the simulated learner in your own words. After each explanation, the learner may ask a clarifying follow-up. When you're ready, you trigger an assessment: the learner answers a set of questions using *only* the concepts your explanation actually demonstrated. You can trace every wrong or incomplete answer straight back to what was and wasn't in your explanation, reteach the gap, and reassess with a second, matched set of questions to see whether the reteach actually helped.

The three panels stay in sync: **Teach** (your conversation with the learner), **Teaching record** (the concept map built from what you've verifiably taught, labelled with its record version), and **Assess & review** (the questions, answers, and before/after comparison).

## How the learner works

This is important, and we want to be precise about it: **the learner is not an LLM answering questions.** It's a rubric-driven simulation.

- In the hackathon version, Gemini is used in exactly two places (retrieval, [added later](#what-i-added-after-the-hackathon), also calls it for embeddings and grounded questions): (1) once, at topic creation, to read your uploaded PDFs and generate a rubric (concepts, misconceptions, and questions) grounded in that material; and (2) once per explanation you submit, to evaluate your explanation against that rubric and extract which concepts you demonstrated, with exact quoted evidence.
- Gemini's evaluation output is validated in code (exact character-span provenance against your original words — no invented quotes are accepted) before anything is persisted.
- A separate, fully deterministic function — not an LLM — decides everything the simulated learner says and scores. It only composes an answer from concepts that the validated record marks as verifiably taught.
- The learner's score reflects how completely your explanation covered the rubric, not your own mastery of the subject, and not a proven measure of human learning. See [Known limitations](#known-limitations) and [Proposed pilot](#proposed-pilot-not-yet-run) below.

## Key features

- **Any topic, not just one fixed subject.** Upload PDFs and Echo generates a topic-specific rubric via Gemini's native PDF understanding (no separate OCR/extraction step — the PDF files are uploaded directly to the model).
- **Three-panel live UI** — Teach, Teaching record, Assess & review — that cross-highlights: selecting a concept highlights the exact words that earned it and the questions that depend on it; selecting a question highlights only the concepts blocking it.
- **Evidence-linked review.** Every review row shows the persisted question, the learner's composed answer, which criteria were earned, and — for anything blocking — either the quoted span from your own explanation or "Not in your explanation yet."
- **Reteach → reassess → compare.** A second, matched question set assesses the same concepts after a reteach; the comparison view is built from the two *pinned* historical records (not the live/current one), so it can't drift if you keep teaching afterward.
- **Voice output.** An optional "Voice Output" toggle speaks the learner's messages and answers aloud via ElevenLabs TTS.
- **Immutable, versioned history.** Every learning-record snapshot and every assessment attempt is append-only; an earlier attempt never changes after a later reteach.

## Architecture overview

```mermaid
flowchart TB
  subgraph Client["Browser — /session/[id]"]
    TP[Teach panel]
    CM["Teaching record\n(concept map)"]
    AP["Assess & review panel"]
  end
  subgraph Routes["Next.js Route Handlers (Node runtime)"]
    RTOPIC["POST /api/topics/create"]
    RMSG["POST /api/sessions/[id]/messages"]
    RATT["POST /api/sessions/[id]/attempts"]
    RCOMP["POST /api/attempts/[id]/complete"]
    RRETEACH["POST /api/sessions/[id]/reteach"]
    RCMP["GET /api/sessions/[id]/comparison"]
  end
  EXTRACT[Topic extraction\ngemini-3.1-flash-lite\nnative PDF input]
  EVAL[Evaluator\nGemini, one bounded call\nper explanation]
  VALID[Validation gate\nexact-span provenance,\ncode only]
  GATE["Deterministic gate + composer\n(code only, no LLM)"]
  TTS[ElevenLabs TTS]
  DB[(PostgreSQL / Tiger Data\nvia Drizzle)]

  TP <--> RMSG
  CM <--> RMSG
  AP <--> RATT
  AP <--> RCOMP
  AP <--> RRETEACH
  AP <--> RCMP
  TP -. Voice Output .-> TTS
  RTOPIC --> EXTRACT --> DB
  RMSG --> EVAL --> VALID --> DB
  RATT --> GATE --> DB
  RCOMP --> DB
  RCMP --> DB
```

Apart from the [retrieval pipeline added later](#what-i-added-after-the-hackathon), the evaluator and the topic-extraction step are the only places Gemini is called. Everything that decides what the learner says, scores, or blocks on is deterministic code reading only the validated, persisted record.

**Phases and concurrency.** A session moves through an explicit server-enforced state machine: `teaching → assessing → reviewing → reteaching → reassessing → comparing`. Every mutating request carries an `Idempotency-Key` and an `expectedRevision`; a stale or duplicate request gets a `409` with the current phase/revision (idempotent replay) rather than a silent double-write. Sessions are owned by an httpOnly cookie token (hashed before storage) — a leaked session ID alone grants nothing.

## Tech stack

Verified directly against `package.json` at the documented commit.

**Framework / language**
- Next.js `16.3.6` (App Router, Node.js runtime route handlers)
- React `19.2.8`
- TypeScript `^5`, Zod `^4.6.5` for all contracts and request/response validation
- Tailwind CSS `^4`

**Database / ORM**
- PostgreSQL
- Drizzle ORM `^0.45.3` + `drizzle-kit ^0.31.11`, `pg ^8.23.0`

**AI providers**
- `@google/genai ^2.24.0` (Gemini — evaluator + topic extraction)
- `@elevenlabs/elevenlabs-js ^2.69.0` (voice output)

**Testing / quality**
- Vitest `^5.0.2`, `@playwright/test ^1.63.0`, `ajv ^8.20.0` (schema parity tests), ESLint `^9`

## Setup / running locally

**Prerequisites:** Node.js 22.12 or later (CI uses 22), and access to two PostgreSQL databases (one for development, one that the test suite is free to write into).

```sh
git clone https://github.com/aahanrembersu07/echo-rag.git
cd echo-rag
npm ci
cp .env.example .env.local
```

**Fill in `.env.local`** (see `.env.example` for the authoritative list; no values are given here):

| Variable | Needed for | Where to get it |
| --- | --- | --- |
| `GEMINI_API_KEY` | evaluator + topic extraction | Google AI Studio |
| `GEMINI_MODEL` | evaluator model id | e.g. `gemini-3.1-flash-lite` |
| `DATABASE_URL` | app database | your own PostgreSQL provider or local Postgres |
| `DATABASE_URL_TEST` | test suite only — **a separate database**, some scripts reset it | a second PostgreSQL database/host |
| `ELEVENLABS_API_KEY` | voice output | ElevenLabs dashboard |
| `ELEVENLABS_VOICE_ID` | voice output | a voice ID from your ElevenLabs account |
| `DEBUG_LLM_PAYLOADS` | optional; retains raw evaluator responses for debugging | set to `true` locally if needed, leave blank otherwise |

**Database setup:**

```sh
npm run db:generate   # regenerate migrations from lib/db/schema.ts, if you changed it
npm run db:migrate    # apply migrations to DATABASE_URL
npm run db:status      # check which migrations are applied
```

> [!WARNING]
> Migration `0002_superb_jocasta.sql` (the dynamic-topics migration) deletes existing session rows as part of a column-type change. Do not run migrations against a database with data you need to keep without reading the migration first.

**Run it:**

```sh
npm run dev
```

## Testing and verification

`npm run verify` runs the full gate: lint → typecheck → `vitest run` → `check:content` → `check:secrets` → production build → `check:bundle` → `check:prod-guard`.

At the commit this README documents, `npm run verify` passes: **506 tests across 30 files**, plus:

- **`check:content`** — validates the fixed recursion rubric/forms (2 forms, 8 questions) against six structural rules (every criterion has a matching fact fragment, every misconception has a fragment and a blocking criterion, matched pairs share concepts/steps/difficulty, etc.). This does **not** check generated (PDF-upload) topic quality — those are validated by strict Zod schemas at generation time instead (see `lib/topics/generation-schema.ts`).
- **`check:secrets`** — scans every tracked file for committed credential patterns (never prints matched values).
- **`check:bundle`** — scans the built production client *and* server output for anything that must never ship: answer-key text, provider secret-key names, the dev-mock sentinel, and the test-only scripted-evaluator sentinel.
- **`check:prod-guard`** — actually launches a real `next start` production server with each dangerous dev-only variable (`E2E_EVALUATOR`, `NEXT_PUBLIC_USE_MOCKS`, `DEBUG_LLM_PAYLOADS`) set, and confirms production startup refuses to boot.

Two Playwright suites exist outside `verify`: `npm run e2e:scripted` (a deterministic scripted evaluator, zero live Gemini calls — safe for CI) and `npm run e2e:live` (drives the real Gemini evaluator; not run in CI, intended for manual pre-demo verification). A separate `npm run eval:live` script runs the evaluator against a held-out fixture set to measure live accuracy; see [docs/VERIFICATION_LIVE.md](docs/VERIFICATION_LIVE.md) and [docs/PHASE5.md](docs/PHASE5.md) for the most recent recorded results on the fixed recursion rubric (54/54 held-out fixtures passed, zero observed over- or under-credit, using `gemini-3.1-flash-lite`) — that pass specifically covers the frozen recursion content; the generalized PDF-topic evaluator path has not had an equivalent live accuracy run recorded.

## Sponsor technology usage

- **Gemini (`@google/genai`).** Used in two roles in the hackathon version, both verified directly in code: (1) `lib/topics/extract.ts` uploads student-provided PDFs to Gemini's Files API and generates a structured teaching rubric (topic name, concepts, misconceptions, questions) from the documents' native content — rubric extraction uses no separate PDF-parsing library (the retrieval step added later does, see below); (2) `lib/evaluator/gemini.ts` makes one bounded, structured-output call per submitted explanation to extract which rubric concepts the student's own words demonstrated, with exact quoted evidence. Gemini never sees questions, answer keys, or grading criteria, and it never generates what the simulated learner says.
- **ElevenLabs (`@elevenlabs/elevenlabs-js`).** `app/api/voice/tts/route.ts` calls ElevenLabs' `textToSpeech.convert` (model `eleven_turbo_v2_5`) to synthesize audio for the learner's own already-approved text — never arbitrary text. Owner-verified, rate-limited, and cached in-memory per session. Gated behind a visible "Voice Output" toggle in the UI; speech is not required to use the app.
- **PostgreSQL / Tiger Data.** Every session, message, learning-record snapshot, assessment attempt, and result is persisted via Drizzle ORM over `pg`. Ten tables (`topics`, `topic_chunks`, `sessions`, `messages`, `learning_records`, `misconception_events`, `assessment_attempts`, `question_results`, `idempotency_keys`, `debug_llm_payloads`), four migrations.
- **DigitalOcean App Platform.** The hackathon submission was hosted there. This version has no deployment configuration.

## Known limitations

- **Dynamic (PDF-generated) topics currently require every concept to be individually demonstrated before any extracted question is marked "correct."** This is a coarser heuristic than the fixed recursion rubric's per-question, partial-credit criteria, and it means a generated topic won't show the same nuanced misconception-vs-partial-credit arc the recursion demo does. Documented as a known follow-up in `docs/GENERALIZATION_PHASE5.md`.
- **Rate limiting is in-memory and process-local.** It resets on restart and does not coordinate across replicas, so run a single instance.
- **No Speech-to-Text.** Voice output (TTS) is implemented; teaching input is typed only — there is no microphone/STT path in the code.
- **PDF upload requests are synchronous**, with no background job/status-polling endpoint; a large or slow extraction blocks the request until it completes or times out (240 s abort signal).
- **Live evaluator accuracy has been most thoroughly verified on the fixed recursion rubric**, not on arbitrary generated topics — see the testing section above.
- **The simulated learner's score is not evidence of human learning.** It measures how completely a piece of text (your explanation) covers a rubric; it says nothing about whether teaching it improved your own understanding. See the pilot proposal below for what would actually be needed to claim a learning-gains result.

## Proposed pilot (not yet run)

We propose a pilot with UMBC introductory programming students, opt-in, across one or two sections. Students would answer a short set of subject-matter questions **before and after** a practice session with Echo, with a comparison group completing an ordinary practice activity of the same length instead. The simulated learner's in-app score is not itself learning-gains evidence — only the students' own separately-collected pre/post answers, compared against the control group, could support a claim about learning gains. This pilot has not been run; no results exist yet.

## What I added after the hackathon

A retrieval (RAG) pipeline that writes assessment questions from the uploaded slides and cites the pages they came from. It runs during topic creation and is best-effort: if it fails, the topic is still created.

Learner sessions ask and grade these questions (`lib/session/questions.ts`):

- **All concepts covered:** every question comes from the slides and shows the pages it cites.
- **Some concepts covered:** each concept without a grounded question gets one general question made from its follow-up prompt. It is labelled "General question, not from your slides" and has no citation.
- **No concepts covered** (including topics created before this feature): the original extracted questions and grading are used unchanged.

At most 60 questions are asked, with at least one per concept.

**How the pipeline works**

- **Chunking** (`lib/rag/chunk.ts`): text is extracted per PDF page. Chunks follow page boundaries, pages under 200 characters are merged forward, and longer text is split at about 1,000 characters with 150 characters of overlap.
- **Embedding model:** `gemini-embedding-001`, truncated to 768 dimensions and normalised. Rate-limit responses are retried with exponential backoff.
- **Storage:** PostgreSQL table `topic_chunks` (migration `0003`), with vectors in a `real[]` column. No vector extension is needed; cosine similarity is computed in the application.
- **Retrieval:** for each concept, up to 5 chunks scoring at least **0.65**. Below that, the concept is treated as not covered by the slides. The threshold was calibrated on one 98-page lecture deck.
- **Grounded questions** (`lib/rag/ground.ts`): `gemini-3.1-flash-lite` sees only the retrieved excerpts and must cite them. Questions citing anything it was not shown are rejected. At most 60 are kept, trimmed evenly across concepts.
- **Grading:** grounded and general questions depend only on their own concept. Original extracted questions still depend on every concept.
- **Tests:** `tests/rag/` covers chunking, embedding retries, retrieval, citation checks and trimming with a fake embedder and a sample PDF. `tests/grounded-grading.test.ts` and `tests/session/grounded-questions.test.ts` cover grading, question selection and the fallback.
- **Setup:** follow [Setup](#setup--running-locally) below with your own Gemini key and database, then run `npm run db:migrate` to create `topic_chunks`.

**Limitations**

- A general question is only as good as the concept's follow-up prompt, and its model answer comes from the rubric, not the slides.
- The learner answers a question correctly once its concept has been taught; it does not reason over the slide text.
- Input is PDF only. Scanned or image-only pages have no extractable text and are not indexed.
- Coverage is thin on long decks: a 66-page deck gave 3 concepts and 4 questions, two of them overlapping.
- Grading can time out with some Gemini models. It is set by `GEMINI_MODEL`; `gemini-3.1-flash-lite` worked where `gemini-3.8-flash` timed out.
- Retrieval compares the query with every chunk of a topic, which suits small collections only.
- The 0.65 threshold depends on the embedding model and chunking, and has not been measured across other decks.
- Extracted slide text is stored in your database.
- If slide questions cannot be produced, the upload still succeeds, the session page says so and the server log gives the reason.

## Team

Built at hackUMBC 2026 by:

- **Aahan Rembersu** ([aahanrembersu07](https://github.com/aahanrembersu07))
- **Arik Gershman** ([arikgershman](https://github.com/arikgershman))
- **Aadi Rajan** ([RajanAadi](https://github.com/RajanAadi))
- **William Derrick** ([wfderrick](https://github.com/wfderrick))

## AI-assisted development disclosure

AI coding agents were used throughout development, under human direction and review. This is directly verifiable in the git history: multiple commits carry `Co-Authored-By: Claude Opus ...` trailers from Claude Code sessions used for implementation, debugging, auditing, and verification work (including, for example, the dynamic-topic answer-composer fix and this README). Other AI tools may also have been used by team members during planning and earlier implementation passes.

## License

No license file is present in this repository. All rights reserved by default unless a `LICENSE` file is added.
