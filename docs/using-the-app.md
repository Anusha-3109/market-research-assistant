# Using the app

Run it with `npm run dev`, then open **http://localhost:3000**. The same steps apply on the live site.

`npm run dev`, then open http://localhost:3000.

0. **Sign in:** the first account needs no invite code and becomes the owner (it also
   keeps the runs made before accounts existed). *Forgot password?* emails a reset link. Every later account needs the
   `INVITE_CODE` from `.env.local`; without one set, nobody else can sign up.
1. **Start:** choose *Market for a product* (product and country) or *Incumbent
   deep-dive* (a listed company with its ticker, and its market). Input that is not a
   name, or looks like instructions, is refused with a plain message. The line
   under the form shows the model the run will use (chosen in Settings).
2. **While it runs:** progress in plain words, the cost so far, and a **Stop** button.
   The run works on the server, so you can open other reports meanwhile. Stop ends it
   after its current step; what was found is kept and you are still asked before saving.
3. **Your review:** keep or remove companies, add one (market); remove, relabel or add
   companies (deep-dive). Each comes with the quote that supports it.
4. **Approval to save:** what was found, and everything the checks left out or
   changed, with the reason. Edit the title, then save or discard.
5. **The report:** numbered sources [1] [2] with their quotes on hover and an "own
   website" or "official filing" badge; analysis and estimates are labelled.
6. **Ask:** the robot button at the bottom right (on a report's page and on the home
   page, where you first pick one of your saved reports) opens a small chat in the
   corner, with follow-up questions answered only from the report's facts and its own
   analysis (said to be analysis, cited by the facts it rests on), with numbered
   sources; a question the report cannot answer gets "not covered". Nothing new is
   searched. Questions are kept with the report. The tone (neutral, friendly, formal)
   and length (short, balanced, detailed) of the answers are set in Settings.
   **Rating:** thumbs up or down under each answer, and "Was this report useful?" at the
   end of a saved report; a thumbs down asks what could be better (reasons and an
   optional comment). Clicking the same thumb again takes the rating back. When your last
   10 answer ratings say "too long" (or "too short") at least twice, the Ask panel suggests
   the Length setting that fits. **Learning from ratings** (as in Sprint 3): a reason given
   at least twice in your last 10 answer ratings (wrong facts, missing sources, off topic,
   too long, too short) adds a fixed tip to your Ask instructions, e.g. "a source for every
   sentence". Only these fixed sentences are added, never a comment you typed; the rules
   and checks stay the same, and research runs are not changed, so the evaluation still
   holds. The Ask panel shows what was learned, with **Forget** (earlier ratings then stop
   counting). "Too long" and "too short" cancel out, and a Length you chose in Settings wins.
7. **Evaluation** (top bar): how well Markavi does its job, from the saved evaluation
   rounds: the headline, each case with its cost and time, the three judges next to each
   other and to a person's ratings, and round 1 next to every agent model's latest round
   (each as a chart or a table). Read-only: it never runs an evaluation.
8. **Download:** a saved report as Markdown, PDF or slides (.pptx, editable in
   PowerPoint, Keynote or Google Slides). All three are made from the saved report in
   code, without a model call, so they say exactly what the report page says: every fact
   with its source number, the source list with links, analysis and estimates labelled,
   unnamed customers unnamed. A deep-dive deck has a revenue chart with one-off items
   shown apart. Text from web pages stays plain text in every format.

9. **Settings** (top bar): **General** sets the model for new runs (GPT-4.1 mini
   recommended; GPT-4o mini, GPT-5.4 mini and Gemini 3.8 Flash, each shown with its
   evaluation results and cost per run), saved with your account. Only models on the
   list in code are accepted; the run page shows which model wrote the report, and Ask
   uses the same model. **How Ask answers** sets the tone (neutral, friendly, formal)
   and length (short, balanced, detailed) of Ask's answers; only the wording changes, the
   answers still use only the report's facts with source numbers and the same checks.
   **How it works** explains a run with two Mermaid diagrams (market
   and deep-dive), the tools and their backups, where the data comes from, the checks and
   the limits, with numbers read from the app's settings and the saved evaluation.
   **Admin** (the owner, i.e. the first account, only) has four parts. Dashboard and
   Analytics cover 7 days, 30 days, 90 days or a year, and every chart has *Show table*.
   - **Dashboard:** runs by outcome (finished, stopped, refused, limit reached, failed),
     run time (typical and slowest, without the review pauses), tool calls by provider
     with failures and cache hits, how the input check sorted requests, errors, tokens,
     model cost, Firecrawl and Tavily credits, the saved reports, sources, questions and
     active accounts, and whether each data service has a key and credits left.
   - **Analytics:** active accounts and how many came back on a second day; where runs
     drop out (started, past the competitor review, saved, asked, rated); the countries,
     modes and report languages researched, with the share saved; cost per saved report;
     quality by model (prices found, sources per report, thumbs up); and the top
     thumbs-down reasons. It uses only what the app already saves: a country is named only
     when the input check knows it, and products and companies are never shown.
   - **Monitoring:** health right now (database, OpenRouter key, runs stuck or slow,
     today's model cost), the latest 50 events the app saved (refused input, reached
     limits, errors and warnings, never what someone typed) and the alerts, with when each
     last warned (see [Deployment](#deployment)).
   - **Controls:** **Feedback**: the share of ratings that were helpful, what was rated,
     the top reason and the newest comments, each with the model, tone and length it was
     written with (last 7 days). **Learn from ratings**: on or off for every account, with
     the helpful share of answers written with and without lessons. **Temperature and max
     tokens** for the owner's own runs and their Ask answers (0 to 1, and no limit, 8,000,
     4,000 or 2,000 tokens per model call). The defaults are the tested values (0, no
     limit); other accounts always use them. Each run keeps its values, and the run page
     shows them when they differ. GPT-5.4 mini ignores temperature, and Settings says so.
     **Tools**: Firecrawl, Tavily, the free backups (Google News, DuckDuckGo, direct page
     download) and SEC EDGAR on or off for every account. A tool that is off is skipped
     like one without a key, and the next backup is used; "Source used" says it was
     turned off. At least one search tool stays on; with SEC EDGAR off the deep-dive cannot
     start (the start screen says so). Each run keeps the list it started with, and the run
     page and How it works show what is off. "Turn all on (tested)" goes back to the
     evaluated setup.
10. **Language:** the language menu at the top right switches every screen, message, the
   reset email and the downloads between English, German, French, Spanish, Italian and
   Dutch; the choice is saved with your account (and in a cookie, so pages start in it).
   A new report is written in the language chosen when it starts, and Ask answers in
   your language; quotes stay word for word in the language of
   their sources. Dates and numbers follow the language (3 déc., 1.234).
11. **Help** (top bar, and "New here?" under the start form): how to use Markavi in
   fixed text, so it opens at once and spends nothing: the five steps of a run, which
   mode to pick, what the source numbers and badges mean, the two pauses, Ask,
   downloads, limits (the numbers come from the app's settings) and who can see your
   reports. Two *Try* buttons fill in the start form with an example of each mode;
   nothing runs until you press Start. Settings, How it works has the technical side.

12. **Theme:** the sun or moon button next to the language menu switches between
   **Light** (a warm sunrise background), **Dark** (warm charcoal) and **System**
   (follows the device). The choice is kept on this device and applied before the page
   draws, so it never flashes the wrong colours. Cards stand out from the background
   with a border and a soft shadow, number tiles (Dashboard, Analytics, Monitoring,
   Usage, Evaluation) have a coloured top edge, and the selected tab or button is coral
   in light and amber in dark. The How it works diagrams redraw in the theme's colours.

Works at phone width: the top bar and the Evaluation page's per-case table were checked
at 360 and 375 px (no sideways scrolling, every language's column names fit).
