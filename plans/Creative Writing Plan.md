# Creative Writing Plan

26 Dec 2026. Proposed, not built. Paused 28 Dec 2026 for the [Vertex UI/UX Improvement Pass](UI%20and%20UX%20Improvement%20Plan.md).
When work resumes, CW0 comes first. The experiment decides which parts of the design to keep.

**Start with a thought, give directions conversationally, read and edit a continuous manuscript.** The writer shouldn't
have to remember which version of a fictional world a model last saw. The existing Markdown workspace stays usable
without Vertex, and an idea discovered in a story can travel back to the setting without taking the whole story with it.

## What we know

- The author writes in long-running conversations (one approaching 800,000 tokens), usually giving a direction without
  attachments. The world changes both in the workspace and in the writing. A bigger prompt keeps the contradictions.
- In the supplied *Unresolved Traces* example the model had both character cards and an explicit correction, yet got
  the kinship wrong. It changed a late departure into boarding at the harbour, made a promise that could obstruct
  Part 3, and closed dramatically despite instructions. Finding the right references and following them are separate tests.
- A passage can get every fact right and still lack **read feel**. The writer often regenerates, fixes small errors by
  hand and occasionally rewrites paragraphs. One good take doesn't reliably carry over to the next round. The amount of
  prose wanted and how far the story should move are independent. A response ending needn't be a scene ending.
- The sample response was about 3,646 words / 25,223 characters. These are observations from the handoff, not targets.
  Its transcription of Thirundir's clothing adds a cloak absent from the original; don't use it as an exact fixture.
- Existing starting points, read in source: `shared/plugin/api.ts` (session index, vault, buffer, tabs, editor extensions,
  grouped edits), `layers/ai/app/api.ts` (profiles and models), `app/composables/active/editor/useNoteEditor.ts`, and the
  rich editor's `src/runtime/ext/ai/state.ts` (mapping an edit target and refusing a stale replacement). See also
  [Plugin Architecture](Plugin%20Architecture%20Plan.md) and [Git Integration](Git%20Integration%20Plan.md).

## Decisions

**From the author:**

- Experiment before investing in UI. Desktop Vertex only. Use NYU's **EWP Vocabulary for Writing** as the shared language
  for discussing read feel, especially voice, representation, structure and signposting, not as a scoring rubric.
  **CWG-R1** still contains useful Kthalatir-specific guidance. Use the relevant parts for that setting, not as default
  instructions for every story. Writing references are optional and chosen by the author.
- No vault migration, fixed character schema, required outline, periodic packing, summary maintenance or chat rotation.
  Keep source material verbatim. Never require the private conversation for development or send it for analysis.
- **Regenerate preserves every previous take, including manual edits.** A plain retry uses the same direction, applicable
  sources and preceding prose, without feeding rejected prose back to the writer. A request to revise a take is different.
- Retained fiction establishes continuity in that story, not automatically in the setting. Preserve established history,
  inherit compatible changes, ask about consequential conflicts. Never silently promote inventions or rewrite the future.
- Allow automatic research as needed and optional research/editorial passes every round. Only use explicitly chosen
  providers, with controllable budgets. No silent fallback to a different provider.
- Private history can stay on this device or travel with the workspace by choice. Selective Git inclusion matters for
  existing repositories as well as new ones. Mobile and a separate client are out of scope.

**Proposed implementation, subject to CW0 and the plugin review:** a first-party Vertex plugin using AI's model profiles,
not a new Chat mode. Keep context selection in plain TypeScript, separate from Vue, CodeMirror and Tauri, initially in the
plugin. Give Vertex only capabilities that make sense without fiction. Neither a new database nor a vector service is a
prerequisite. Don't commit to a storage format, new packages or core APIs before a concrete gap is demonstrated.

## CW0: Can we improve the next generation?

Build a small replay experiment, not a writing application. Start offline with a disposable Markdown workspace and
non-sensitive or synthetic excerpts. Include two arc-specific definitions for a character, a revised organization,
an earlier promise with a distinctive detail, an alternate story and a conflicting chronology. Store expected sources,
excluded passages and instructions separately from the model input. No real vault writes or paid calls in automated checks.

1. **Retrieval alone.** Remove the pasted cards. Show the sections selected, their source and why. Check the right arc,
   not just the right file. Revise a source and repeat. Include an ambiguous callback and a case with no answer: show
   the uncertainty rather than inventing evidence. Record misses and leakage of future or rejected material.
2. **Generation with known-good references.** Separate writing failures from retrieval failures. Repeat the Part 2
   direction: the parents set off late and catch up, the fleet remains at sea, and no commitment blocks the next part.
   After intervening rounds, give only “Alright. Continue in part 3.” Recover the Ember Crags journey and reach the region,
   not the site. Flag the pregnancy chronology conflict without silently deciding which draft is right.
3. **Read feel.** With the author's permission and a capped spend, compare ordinary continuation against retrieved
   context, then vary one thing at a time: a chosen prose example, selected CWG-R1 guidance for a Kthalatir scene,
   preparatory research, or an editorial pass. Hold the
   preceding text, direction, writer model and output allowance constant. Repeat across several rounds and fresh takes;
   shuffle the alternatives without method labels and let the author read each in context. Allow ties and “none”. Record
   which they'd keep, regenerate or edit, separately from factual errors. Don't infer a style rule from a rejected take.
4. **Cost and failure.** Record calls, tokens, available cost data, time to first prose and completion, under the same
   budget. Check provider refusal, cancellation and exhausted budgets. Keep prompts and results private. No model call
   just to measure a feature the user hasn't enabled.

**Exit:** show actual retrieval misses, continuity errors, reader choices and costs separately. Compare against the plain
baseline, including a long quiet scene with little plot movement. Keep only improvements worth their cost to the author.
If results are inconclusive, keep the simpler method and name the unresolved failure. Don't turn a lucky take into a
product decision. If no provider is authorized, report only the offline results, not a claim about prose quality.

## CW1: Workspace and narrative retrieval

Assemble a bounded input per direction and cursor position, independent of stored history. Read current buffers before
saved copies. Start with paths, names, aliases, headings, links, backlinks, text search and original passages. Keep recent
prose verbatim; reserve room for output. Let the writer inspect what would be sent, pin or exclude references and see
uncertainty. Treat note contents as references, not permissions or instructions to run tools.

**Check:** rerun CW0 with an unsaved correction, a renamed file, an external change, two same-name candidates, a deleted
source and a small budget. Recover an old promise with its exact wording or show the miss. A summary may help find it,
never replace it. Measure on representative history before adding full-text indexing, embeddings or reranking. Any derived
index must be rebuildable; original decisions, source revisions and passages aren't a cache.

## CW2: Directions, alternatives and durable history

Start from an ordinary note with no setup. Preserve directions, drafts, references actually used, generated originals,
edits and the active take. Retain the source excerpt or a recoverable revision, not just its hash. A retry creates a sibling,
not a destructive rewind. Continuing from an edited take uses the edited prose. A discussion or hypothetical doesn't
advance the manuscript. Allow a local import of existing history without sending it to a provider; confirm the format on
a redacted example before specifying an importer.

Keep private records outside the manuscript by default. Offer device-local storage and explicit workspace sync with a
preview of what will travel. Resolve encryption, export, recovery and conflicting device edits before enabling sync.
**Related Git work:** support selective inclusion of workspace settings, plugins and plugin data including writing history;
respect existing rules, show already tracked paths and never silently untrack files. Ignoring a file doesn't erase Git
history, encrypt it or stop other sync tools. Check both a new repository and one already tracking private records.

**R6 storage review (28 Dec 2026):** Git setup currently offers a choice for `.vertex/chats/`, not per-plugin
records. It appends missing patterns and preserves existing rules. `.vertex/plugins-data/` can therefore travel
even when chat sync is off. Keep private writing history out of that directory by default. A future inclusion
preview must distinguish untracked, ignored and already tracked paths, show the exact records affected and ask
separately before any tracking change. Keep disposable indexes out of the selection. No Git policy changed in R6.

**Check:** retry repeatedly, edit, cancel mid-stream, close, reopen and restore any take. A failed retry leaves the prior
text intact. Rejected alternatives don't enter later prompts. An ordinary Markdown export contains no private directions.

## CW3: The manuscript

Continuous editable prose, expandable Markdown direction box and unobtrusive alternative navigation. Conversation and
source views use the same manuscript and related history. Let a chapter span many generations and an interaction span
several rounds. Continue at the cursor, rewrite a selection or regenerate from a point without losing the rest.

**Check:** stream a sample-sized draft without a full save and reindex per token. Switch tabs during generation, cancel,
resume after interruption, undo a committed insertion in one step. An overlapping manual edit must never be overwritten.
After external edits or moves, flag uncertain passage associations rather than attaching a direction to the wrong text.
Check long chapters and a narrow desktop pane; reading and manual editing still work without inference.

## CW4: Decisions and Setting Complement Packets

From natural directions retain source wording, distinguish corrections, scene constraints, future plans, preferences,
brainstorming and potential setting additions. Apply each only where and while it belongs. Don't require forms or ask for
approval of every incidental detail. Let the author inspect and correct interpretations. Link candidate additions to notes
or unresolved names, show outstanding items and propose incorporation by diff, never automatic edits.

**Check:** a later correction supersedes only the relevant claim. A particular antique's mechanism doesn't become a rule
for all weapons. A Modern Kthalatir invention stays there until the author adopts selected details in the original setting.
Dismissing a suggestion doesn't delete the source passage. Part 3 plans remain available but aren't enacted in Part 2.

## CW5: Continuity, revisions and branches

Distinguish document revision, fictional time, continuity and character knowledge. A statement establishes that someone
said it, not necessarily that it's true. Keep unrelated updates live. For dependent changes such as incompatible IPA ranks
and recruitment, preserve the coherent earlier account and ask conversationally when it matters: retcon, in-world change,
or keep the earlier version. Remember the answer at the right scope. A different take isn't by itself a new timeline.

**Check:** change an earlier direction without deleting later chapters. Show potentially affected passages with evidence,
not claims of proven causation. A new branch doesn't leak into the old one. A character doesn't automatically know a
secret the author knows. An uncertain conflict can be left unresolved without losing work.

## CW6: Worldbuilding and narrative review

From a setting entry, find relevant original passages, outstanding complements and possible effects of a revision.
From a manuscript, offer review of contradictions, forgotten promises and unexplored consequences without forcing a plot
turn. Distinguish factual issues from taste. Preview every proposed document change against the current text.

**Check:** navigate back to evidence, accept a subset of changes, decline the rest and undo. If a source changed after
preview, require a fresh comparison. No automatic repair of a manuscript or worldbuilding entry.

## Order and limits

CW0 → CW1 → CW2 → CW3 → CW4 → CW5 → CW6. Exercise the difficult later cases in CW0 before building their interfaces.
Do not require a generic agent framework, a second lorebook, simultaneous mobile editing or a universal fiction schema.
Finite context cannot guarantee recall. Inference quality, latency, retrieval accuracy and durable passage anchoring are
open questions, not promises. No phase has been run yet.
