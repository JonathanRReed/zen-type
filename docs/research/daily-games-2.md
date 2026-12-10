# Daily games, second pass

The first pass ([daily-games.md](daily-games.md), [game-design-loops.md](game-design-loops.md)) worked out how a calm daily should behave: one shared passage per local date, a short finish, a spoiler-free share, and no guilt when someone skips a day. This pass asks a different question. What would make the two dailies fun enough that someone opens Zen Typer tomorrow because they want to see what it does?

The short answer from the research is that the best dailies of the last three years each have one small idea that only works in their medium. Krillion turns trivia upside down by rewarding the answer nobody else gave. Connections hides a trick group. Redactle makes reading the reward for guessing. Zen Typer's equivalent has to come from typing itself: what you type, what you remember, where your fingers stumble, and what the scene does in reply.

Sources checked December 9, 2026. Repository observations refer to `e1cdeb2` on `feel/seen`. Everything below is a proposal for the next implementation pass. No code changed in this branch.

## Where the two games stand in the code

**Daily Passage.** One passage per local date from a frozen 322-entry order in [`daily-order.ts`](../../src/utils/daily-order.ts), starting December 10, 2026. The writer stays hidden until the end, then four writer buttons appear (keys 1 to 4) and the player gets one guess. Proverbs skip the guess. The result shows speed, accuracy and time, a "Practice again" button, and an eight-week calendar ([`DailyPassage.tsx`](../../src/components/DailyPassage.tsx), [`DailyCalendar.tsx`](../../src/components/DailyCalendar.tsx)).

The share text in [`daily.ts`](../../src/utils/daily.ts) (`formatDailyShare`) differs from the brief for this task. It prints one row of up to twelve eight-level blocks (`▁▂▃▄▅▆▇█`) scaled between the run's own slowest and fastest groups, and it always includes words per minute and accuracy. The two-row, ten-symbol `▁▄█` grid with speed hidden, described in the first research pass, is not what ships today. The share link is the undated `zentype.jonathanrreed.com/daily`, and the page has no dated-link handling yet. Build item 1 below fixes this.

**Prompt of the day.** 189 prompts in [`prompts.ts`](../../src/data/prompts.ts), in four kinds (57 observe, 57 memory, 53 instruct, 22 play), rotated so neighbors differ. The list wraps in mid-June 2027. Zen Mode offers the prompt above an empty line. Choosing it opens a dated draft, and at 100 words a milestone says "100 words on today's prompt." The person can set it aside for the day and bring it back ([`dailyPrompt.ts`](../../src/utils/dailyPrompt.ts), [`ZenCanvas.tsx`](../../src/components/ZenCanvas.tsx)).

Both games are sound and calm. What they lack is surprise. Every day of Daily Passage plays the same way, and every prompt arrives the same way. Nothing in either one is there to be discovered.

## What I learned

### Krillion

Krillion is real, and it is the biggest new daily web game of 2026. It is a free browser trivia game at krillion.io, launched in July 2026 by a 23-year-old developer who goes by "kp." Euronews, citing kp's interview with Fast Company, puts it at six million daily active users. The name joins "krill" and "million." [Euronews, December 5, 2026](https://www.euronews.com/2026/12/05/krillion-whos-playing-the-online-trivia-game-thats-blowing-up-the-internet), [Dexerto](https://www.dexerto.com/twitch/krillion-creator-considers-scrapping-autocorrect-as-ludwig-gets-best-score-blindfolded-3431914/)

**The core loop.** Everyone gets the same seven open-ended prompts each day, such as "Name a country ending in -ia," with 25 seconds for each. Any valid answer counts, and rarer valid answers score more. India earns little and Czechia earns a lot. Answers land in named rarity tiers, from Plankton (10 points) for the obvious answer up through Deep Cut (85) to One in a Krillion (100), and each tier gets its own pixel-art fish. Your total sets how deep your krill dives, and a perfect day reaches 7,000 meters. Euronews says it was partly inspired by the British quiz show *Pointless*. A Straight Dope poster described it as "Family Feud except instead of finding the most popular response you are trying to give the most obscure or rare factual answer." [Euronews](https://www.euronews.com/2026/12/05/krillion-whos-playing-the-online-trivia-game-thats-blowing-up-the-internet), [MobileSyrup](https://mobilesyrup.com/2026/11/30/trivia-game-krillion-dive-deep-rare-answers), [Dexerto](https://www.dexerto.com/twitch/krillion-creator-considers-scrapping-autocorrect-as-ludwig-gets-best-score-blindfolded-3431914/), [Straight Dope thread](https://boards.straightdope.com/t/krillion-another-daily-web-game-to-play/1035441)

**Why it's fun.** Krillion flips the usual trivia reward. Knowing the common answer is worth almost nothing, so the game asks you to dig for the odd thing you happen to know, and that makes every player's knowledge feel personal. Euronews describes the appeal as the pleasure of knowing something unexpected. The depth framing turns a score into a place. A good day means your krill reached the deep water, which feels better to say than 540 points. And the prompts are open-ended, so two friends can both do well with completely different answers, which is exactly what they then want to compare.

**The share and the conversation.** None of the pages I read quoted the share text verbatim, so its exact format is unverified. The press coverage agrees that players post daily scores in group chats, and Euronews reports it has become "a small evening ritual for couples." The conversation is about answers ("you put *what* for fictional ducks?"), which a score alone can't carry. Krillion's official Instagram said players typed "James" 1,275,309 times in two days, which shows the scale of the shared moment. [Euronews](https://www.euronews.com/2026/12/05/krillion-whos-playing-the-online-trivia-game-thats-blowing-up-the-internet), [Dexerto](https://www.dexerto.com/twitch/krillion-creator-considers-scrapping-autocorrect-as-ludwig-gets-best-score-blindfolded-3431914/)

**Why people return.** The prompts change every day, and your own odd knowledge gets a new chance to pay off. There's an archive for missed days, themed packs of 30 questions, an Unlimited mode (a paid unlock, per secondary coverage), and a party mode called Puffer Party. [MobileSyrup](https://mobilesyrup.com/2026/11/30/trivia-game-krillion-dive-deep-rare-answers), [krillion.io](https://krillion.io/)

**What went wrong.** Krillion's forgiving spelling match backfired. Players found that typing "James" into every prompt let autocorrect land on rare valid answers, and the streamer Ludwig scored better than 99% of players blindfolded and called it "a broken game." The creator then considered dropping autocorrect for long Deep Cut answers. Some players also find the 25-second clock stressful. [Dexerto](https://www.dexerto.com/twitch/krillion-creator-considers-scrapping-autocorrect-as-ludwig-gets-best-score-blindfolded-3431914/), [Euronews](https://www.euronews.com/2026/12/05/krillion-whos-playing-the-online-trivia-game-thats-blowing-up-the-internet)

**What transfers to Zen Typer.** Krillion's rarity needs everyone's answers, which means a server, so it can't come over directly. Two parts can. The first is the delight of the unusual answer. Zen Typer can measure rarity against a bundled English word-frequency list instead of against other players, all in the browser (prompt idea 3). The second is depth as a gentle frame for "you went further today," which suits an optional second layer on the Daily Passage (passage idea 5). The autocorrect lesson matters too. Any rarity measure has to ignore words that aren't in the list, or a typo becomes the best answer.

Coverage also mentions a reverse sibling called Noillirk, where the most common answer wins. The only source is an AI-assisted article built from press releases, so treat it as unverified. [Webiano](https://webiano.digital/noillirks-name-is-its-sibling-game-spelled-backwards-and-so-is-its-rule/)

### The daily-game field, 2023 to 2026

For each game, the one mechanic that makes it delightful, and whether it carries over to typing.

| Game | The delightful mechanic | Transfers to typing? |
| --- | --- | --- |
| **NYT Connections** (2023) | Sixteen words, four hidden groups, and one devious group that's usually purple. The share's color rows show the order you solved them, so the conversation is "did you get purple first?" [NYT help](https://thenewyorktimeshelpcenter.helpjuice.com/360011158491-New-York-Times-Games/28525912587924-Connections), [Kotaku on purple](https://kotaku.com/nyt-connections-groups-and-answers-sunday-september-15-1851648676/5) | Partly. A daily passage can have one hidden trick, and the share can say whether you caught it. |
| **NYT Strands** (2024) | A theme hides in a letter grid, and the spangram crosses the whole board and names the theme. Finding it is the click moment. [NYT help](https://thenewyorktimeshelpcenter.helpjuice.com/360011158491-New-York-Times-Games/28214352967700-Strands) | Weakly. The idea of one word that explains the whole thing fits the writer reveal. |
| **NYT Spelling Bee** | Seven letters and a ladder of ranks you can stop climbing whenever you like. One day can satisfy a light player and a deep one. [NYT help](https://thenewyorktimeshelpcenter.helpjuice.com/360011158491-New-York-Times-Games/23675493312404-Spelling-Bee) | Yes. A restricted keyboard is a typing mechanic (third game, candidate A). |
| **NYT Pips** (August 2025) | Dominoes placed into colored regions with sum and match rules, in Easy, Medium and Hard every day. It came out of an internal game jam and is the Times' first original logic game. [TODAY via AOL](https://www.aol.com/meet-pips-newest-game-york-125507120.html), [Fast Company](https://www.fastcompany.com/91386818/pips-new-game-nyt-the-next-wordle) | The three daily sizes transfer. The logic does not. |
| **Framed** | Each wrong guess reveals another still from the film. Failing gives you more to look at. [Framed](https://framed.wtf/instructions) | Yes. A wrong writer guess can reveal a clue (passage idea 2). |
| **Bandle** | The song starts with drums and adds an instrument per guess, so you hear the track assemble itself. [App listing](https://apps.apple.com/us/app/bandle-guess-the-song-games/id6471419531) | Yes, as layered clues about the writer. |
| **Costcodle** | Guess a Costco price with higher or lower hints. The subject is so mundane that the game is funny. [Costcodle](https://costcodle.com/index.html) | The tone transfers. Ordinary subjects make good prompts. |
| **Travle** | Connect two countries through shared borders. Each guess can be any country, and the game counts how far your route is from the shortest. Hints are one-time and named. [Travle FAQ](https://travle.earth/extra_info) | Weakly. The named, limited hints are a good model for writer clues. |
| **Squaredle** | Find every word in a letter grid. A paid archive unlocks past days. Official bonus-word rules weren't checked here. [TV Tropes summary](https://www.tvtropes.org/pmwiki/pmwiki.php/VideoGame/Squaredle) | Not directly. |
| **Waffle** | All the letters are already on the board. You only swap them, with a budget of 15 and a par of 10. [Arkadium help](https://support.arkadium.com/en/support/solutions/articles/44002668280--waffle-how-to-play-tips-scoring) | Partly. A passage with its punctuation removed, restored by the typist, uses the same "everything is here, put it right" feeling (passage idea 10). |
| **Octordle** | One guess plays on eight boards at once, so every word does several jobs. [Britannica tutorial](https://britannica.com/games/octordle/tutorial) | No. |
| **LinkedIn Queens, Tango, Zip** (2024 to 2025) | Tiny logic grids that take a couple of minutes. LinkedIn reported 84% next-day return and said 40% of new players arrive through shared links. Leaderboards compare you with your connections and streak freezes protect streaks, both of which Zen Typer avoids. [LinkedIn Tango announcement](https://news.linkedin.com/2024/October/linkedin-announces-tango-), [LinkedIn Zip announcement](https://news.linkedin.com/2025/linkedin-announces-zip-) | The size transfers. The friends leaderboard needs accounts. |
| **Redactle** (2022 onward) | A Wikipedia article with nearly every word blacked out. Each guess reveals every copy of that word, so reading is the reward. [How to play](https://redactle.net/how-to-play), [PC Gamer](https://www.pcgamer.com/redactle-is-a-brutal-spin-on-wordle-that-may-take-you-hundreds-of-guesses) | Yes. A passage with one word missing is a typing-native cloze (passage idea 4). |
| **Bracket City** (The Atlantic, 2025) | Nested clues collapse one bracket at a time, and the final answer is a fact about that date in history. [Nieman Lab](https://www.niemanlab.org/2025/06/wordle-who-the-atlantic-launches-a-suite-of-new-daily-puzzles-and-games/), [Engadget](https://www.engadget.com/gaming/bracket-city-could-be-your-latest-word-game-obsession-151405964.html) | Yes. The date itself can be content (passage idea 3). |
| **Clues by Sam** (May 2025) | A 4 by 5 grid of suspects. Each correct deduction reveals a new clue, and the puzzle never requires a guess. More than 50,000 daily players by early 2026. [Aftermath](https://aftermath.site/clues-by-sam-wordle-daily-puzzle-game), [Wikipedia](https://en.wikipedia.org/wiki/Clues_By_Sam) | The structure transfers. Progress earns the next piece of information. |
| **Krillion** (July 2026) | Rarest valid answer wins. See above. | Partly, with a local word list. |
| **The Password Game** (Neal Agarwal, 2023) | The most famous typing-box game of the period, released once rather than daily. Each rule is a new joke on top of the last, starting sensible and ending absurd. [Wikipedia](https://en.wikipedia.org/wiki/The_Password_Game) | Yes. Live rules that watch what you type (prompt idea 6). |

**Daily typing games.** No major typing site has a shared daily passage. Monkeytype has daily and weekly leaderboards and gives an XP bonus for the first test each day, which is a speed competition. [Monkeytype docs mirror](https://www.mintlify.com/monkeytypegame/monkeytype/guides/progression) TypeLit.io has people type public-domain novels chapter by chapter, with no daily. [TypeLit FAQ](https://www.typelit.io/faq) Small projects exist, such as `typle`, a daily typeracer test with leaderboards, and quotype on itch.io, which serves daily quotes. [typle](https://github.com/iaudouard/typle), [quotype](https://gg-undroid-games.itch.io/quotype) The loudest typing game of the period is *Final Sentence*, a battle royale where a typo can cost you a revolver chamber. [Steam](https://store.steampowered.com/app/2413950/Final_Sentence/) It proves typing errors can carry real drama, and it is everything Zen Typer is not. The niche of a calm, shared, literary typing daily appears to be open.

**Daily writing prompts.** OneWord gives everyone one word and 60 seconds, and members can read each other's entries afterward. [OneWord](https://oneword.com/), [NewPages review](https://www.newpages.com/blog/blog-items/oneword-online-writing-exercise/) WordPress.com's Bloganuary sends a prompt a day each January and tags answers so bloggers can find each other. Bloggers published 33,639 tagged answers in January 2024. [Bloganuary wrap-up via Goodreads mirror](https://www.goodreads.com/author_blog_posts/24489547-congratulations-to-everyone-who-completed-bloganuary-2024) In both, the shared answers are the social part. Zen Typer can't host other people's answers, so its share has to be one line the writer chooses to copy.

### What makes a daily feel inspired

1. **Fun is learning a pattern, and boredom is running out of one.** Koster's theory is that a game stops being fun once the brain has fully learned it. A daily that plays identically every day is learned in a week. [Koster, *A Theory of Fun* excerpt](https://www.theoryoffun.com/excerpt.shtml), [*Theory of Fun: 10 Years Later*](https://www.raphkoster.com/gaming/gdco12/Koster_Raph_Theory_Fun_10.pdf) Zen Typer needs small variations inside the fixed ritual.
2. **Surprise is the cheapest delight, and it's easy to forget.** Schell's Lens of Surprise asks what will surprise players, and whether the rules, art and technology each contain a surprise. His Lens of Curiosity asks what questions the game puts in the player's mind. [Schell lens notes](https://gamefroot-developer.gitbooks.io/jesse-schell-the-art-of-game-design-lenses-1-to-1/content/002.html), [Schell's book preview](https://api.pageplace.de/preview/DT0400.9781351803649_A38251642/preview-9781351803649_A38251642.pdf)
3. **A twist works when the routine is already familiar.** Hayashida describes *kishōtenketsu* in Mario levels as introduce, develop, twist, conclude. [Hayashida interview](https://www.gamedeveloper.com/design/the-structure-of-fun-learning-from-i-super-mario-3d-land-i-s-director) The NYT Crossword uses the week the same way. Monday is easiest, and Thursday is known for tricks such as rebus squares, which only land because solvers know what a normal grid looks like. [Wikipedia, NYT Crossword](https://www.wikipedia.org/wiki/New_York_Times_crossword), [Crossword Fiend on a Thursday trick](https://crosswordfiend.com/2025/09/24/thursday-september-25-2025/) A weekly twist day gives a calm daily surprise without making every day unpredictable.
4. **Response makes the player feel seen.** Newell's line about the world ignoring the player is the release theme. Swink defines game feel as real-time control with interactions emphasized by polish, and Jonasson and Purho showed the same collision feeling completely different once it had motion and sound. [Valve documentary](https://www.youtube.com/watch?v=TbZ3HzvFEto), [Swink ch. 1](https://mycours.es/gamedesign2014/files/2014/10/Game-Feel-Steve-Swink-chapter-1.pdf#page=6), [Juice it or lose it](https://www.youtube.com/watch?v=Fy0aCDmgnxg) For a typing toy, the most personal response is one that answers the actual words you typed.
5. **Build the toy before the game.** The Experimental Gameplay Project's prototyping rules start with "Build the Toy First." [Gabler et al., 2005](https://www.gamedeveloper.com/game-platforms/how-to-prototype-a-game-in-under-7-days) Will Wright called SimCity a software toy with no goals. [Cote, DiGRA](https://dl.digra.org/index.php/dl/article/download/2115/2114/2111) Keita Takahashi said at GDC that what interests him is "creating a fun experience" rather than game design, and he has described wanting to make everyday life a little more fun. [Takahashi GDC lecture](https://www.gamedeveloper.com/game-platforms/gdc-keita-takahashi---the-complete-gdc-lecture), [Vice interview](https://www.vice.com/en/article/ezae97/the-world-is-a-playground-katamaris-keita-takahashi-expands-his-empire) Zen Mode is already a toy. A daily prompt should add to the toy, and a word count alone won't do that.
6. **The first seconds teach by doing.** Miyamoto and Tezuka explained that World 1-1 opens on a safe stretch so the player can try the controls, then sends a Goomba so they learn to jump by running into it. [Game Developer on Miyamoto's 1-1 breakdown](https://gamedeveloper.com/design/how-miyamoto-built-i-super-mario-bros-i-legendary-world-1-1) A twist day should explain itself through the first word typed, with no rules screen.
7. **Discovery should feel like the world was always this way.** Blow and ten Bosch's IndieCade 2011 talk, "Designing to Reveal the Nature of the Universe," argues for mechanics that let the player uncover truths that were already in the system. [ten Bosch's post](https://marctenbosch.com/news/?p=181), [Game Developer coverage](https://gamedeveloper.com/design/indiecade-inside-jonathan-blow-s-puzzle-design-process) Andrew Shouldice's GDC 2023 talk on *Tunic* treats secrets as loose ends and asks how one secret can lead to the next. [GDC Vault](https://gdcvault.com/play/1029384/-TUNIC-This-Was-Here), [GDC session notes](https://gdconf.com/news/unlock-secrets-tunic-gdc-2023-design-session) A word that makes the scene snow is better found than announced.
8. **A loop needs arcs to be about something.** Daniel Cook separates loops, which a player repeats and gets better at, from arcs, which are consumed once. [Cook, *Loops and Arcs*](https://lostgarden.com/2012/04/30/loops-and-arcs/) The daily typing is the loop. Writer clues, the sentence that comes after a passage, and a week with one writer are small arcs that give the loop new content.
9. **Restraint is what makes the day matter.** Wardle wanted a game that asked for about three minutes a day, and said one puzzle a day made people want more. He also told TechCrunch that if everyone had gotten a different word, the game wouldn't have caught on the way it did. [Wikipedia, citing Wardle](https://en.wikipedia.org/wiki/Wordle), [TechCrunch interview](https://techcrunch.com/?p=2256733), [Wardle at GDC, via Game Developer](https://www.gamedeveloper.com/marketing/josh-wardle-reflects-on-the-the-unconventional-road-to-wordle-s-success) Every idea below keeps a single shared daily, and adds surprise inside it.
10. **The share should start a conversation and stop short of a ranking.** Connections players talk about purple. Krillion players talk about their odd answers. A good share holds back the content and keeps a hook that only makes sense once your friend has played. LinkedIn's report that 40% of new players come from shared links shows how much the share carries. [LinkedIn](https://news.linkedin.com/2024/October/linkedin-announces-tango-)

## Daily Passage redesign

Ranked by fun per unit of effort. **S** fits inside an existing component. **M** needs a new state or input path. **L** needs ongoing editorial work or a new renderer behavior.

### 1. A share that starts a conversation (S)

**What the player sees and does.** The result copies a short, spoiler-free card.

```text
Zen Typer · Daily Passage No. 12
▄ ▁ ▄ █ ▄
▁ ▄ █ ▄ ▁
Writer on the 2nd guess · Slowest at word 14 of 31
zentype.jonathanrreed.com/daily
```

The grid uses the first pass's ▁▄█ spec: ten groups, two rows of five, each group compared with the median of the person's own run. Speed and accuracy appear only if the person turns on "Include speed" in the share preview, and that choice is remembered. The slowest word appears as a position only, so a friend has to play to know which word it was. On the result screen, the word itself is shown ("You slowed down at *necessarily*").

**Why it's fun.** The position gives friends something specific to compare after both have played ("word 14 got me too"). That's the Connections purple effect applied to a shared text. Everyone types the same words, so a position means the same thing for everyone, which isn't true of a speed. The guess line carries the writer game into the share. (Principle 10.)

**Effort.** S. **Files.** [`daily.ts`](../../src/utils/daily.ts) (`formatDailyShare`), [`DailyShare.tsx`](../../src/components/DailyShare.tsx), [`DailyPassage.tsx`](../../src/components/DailyPassage.tsx), settings in [`storage.ts`](../../src/utils/storage.ts).

**Calm and local.** Speed is off by default, there's no rank, and the text is copied only on request. The slowest-word index comes from the per-word timings already stored in `DailyRun.rhythm`, and it skips the first word, whose time includes the reaction to starting.

### 2. A writer guess with clues, like Framed (S)

**What the player sees and does.** After finishing, the four writer buttons appear as now. A wrong guess dims that name and reveals a clue line under the passage, such as "Wrote in Concord, Massachusetts, in the 1840s and 50s." A second wrong guess dims another name and reveals a second clue, the title of a work ("Also wrote *Walden*"). The third guess is between the two remaining names. Then the writer is revealed whatever happened, with the clues still on screen.

**Why it's fun.** Framed and Bandle turn a wrong guess into more to look at, so missing still pays off. The clues teach you something about the writers over time, which is Koster's pattern learning. After a month a player starts to recognize Epictetus by his rhythm, and that recognition is the real reward of the writer game. (Principles 1 and 8.)

**Effort.** S. **Files.** [`DailyPassage.tsx`](../../src/components/DailyPassage.tsx), [`daily.ts`](../../src/utils/daily.ts) (add `tries` to `DailyRun`, accept old records without it), a new `src/data/writers.ts` with two clues for each of the 21 named writers, [`DailyCalendar.tsx`](../../src/components/DailyCalendar.tsx) for the label.

**Calm and local.** No timer and no penalty beyond the share line. Proverbs still skip the guess.

### 3. On this day (S)

**What the player sees and does.** On a writer's birthday, or on a solstice or equinox, the day's passage comes from a small override list, and a single line under the label says why: "Ralph Waldo Emerson was born on this day in 1803." On the winter solstice the passage is about stillness or light. The line sits there quietly, without a banner.

**Why it's fun.** It's the cheapest way to make the app feel like it knows what day it is. Bracket City's daily fact, Animal Crossing's calendar, and the NYT's selective use of holidays all do this. It also gives friends a reason to mention the passage on that date. (Principles 2 and 7.)

Candidate dates to verify before shipping: Montaigne (February 28), Schopenhauer (February 22), Marcus Aurelius (April 26), Emerson (May 25), Whitman (May 31), Pascal (June 19), Thoreau (July 12), Nitobe (September 1), Dickinson (December 10). Dickinson's birthday is the launch day, December 10. The schedule already opens with Lao Tzu, so that date is used for this year.

**Effort.** S. **Files.** A new `src/data/daily-overrides.ts`, [`daily.ts`](../../src/utils/daily.ts) (`pickDailyPassage` checks overrides first), [`DailyPassage.tsx`](../../src/components/DailyPassage.tsx) for the line.

**Calm and local.** Overrides may only name dates after the build that adds them. A past day must never change its passage, or saved runs in `zt.daily` would point at the wrong text. A test should check this against a fixed "added on" date in the override file.

### 4. Thursday's blank (M)

**What the player sees and does.** On Thursdays, one word of the passage is missing. The label says "Thursday · one word is missing," and the gap shows as an underline the length of the word. When the caret reaches the gap, the person types whatever word they think belongs there and presses space. The writer's word then fades in above their guess and typing carries on from the next word. If they matched it, the gap settles in the accent color. The result says either "You found the writer's word" or "Your word: *quiet*. The writer's: *still*."

The missing word is chosen at build time: a word of five letters or more, never the first or last word, and never a capitalized name. An editor can override the pick.

**Why it's fun.** It's Redactle's reading-as-reward squeezed into one word, and it's a mechanic only a typing game can do. The typing itself becomes a guess. It's also the Krillion conversation in a calm form: "what did you put for the blank?" has a different, personal answer for each friend. Thursday is the NYT's trick day, so the twist sits inside a familiar routine. (Principles 2, 3 and 10.)

**Effort.** M. **Files.** [`typingEngine.ts`](../../src/utils/typingEngine.ts) (a free-entry span that accepts any letters up to the next space and doesn't count as errors), [`QuoteTyper.tsx`](../../src/components/QuoteTyper.tsx) (a `blank` prop and rendering), [`daily.ts`](../../src/utils/daily.ts) (a `twistFor(dateKey)` helper and the guessed word in `DailyRun`), a new `src/data/daily-blanks.ts` for editor picks, [`DailyPassage.tsx`](../../src/components/DailyPassage.tsx), share text.

**Calm and local.** A "Type it plain" link before the first key shows the full passage, and Practice again always uses the plain passage. The blank doesn't affect accuracy. The weekday comes from the date key rather than the clock, so a run that crosses midnight keeps its twist.

### 5. Go deeper: type it from memory (M)

**What the player sees and does.** After the result, a quiet "Type it from memory" button. The passage text fades to blank lines that show only word lengths. As the person types, correct letters appear in place, and a wrong letter shows briefly and then clears. Pausing for three seconds reveals the next word faintly. At the end the result says "From memory, with 2 words shown." The share gains a line: "Then from memory."

**Why it's fun.** Spelling Bee lets one day satisfy both a light player and a keen one, and Krillion frames doing more as going deeper. Typing a line you just copied, but from memory, is a different skill with the same text. It also changes how people read the passage the first time, because they know they might want to keep it. Memorizing passages is an old practice. Locke wrote that a commonplace book should hold only what is "Choice and Excellent," and copying was meant to fix lines in the mind. [Public Domain Review on Locke](https://publicdomainreview.org/collection/john-lockes-method-for-common-place-books-1685) (Principles 1 and 5.)

**Effort.** M. **Files.** [`QuoteTyper.tsx`](../../src/components/QuoteTyper.tsx) (a hidden-text render mode with hint timing), [`DailyPassage.tsx`](../../src/components/DailyPassage.tsx), [`daily.ts`](../../src/utils/daily.ts) (a `recall` field: finished, hints used).

**Calm and local.** It's optional, only offered after the main run, and it never counts as the day's result or affects the calendar color.

### 6. Pass it on: type alongside a friend (M)

**What the player sees and does.** The share has a second option, "Copy a link to type alongside me." The link carries the person's per-word timings in the URL fragment, about 30 small numbers. A friend who opens it plays the same passage and sees a faint second caret moving at the sharer's pace, labeled with nothing more than "a friend." At the end, both rhythm strips appear one above the other with no winner line.

**Why it's fun.** TypeRacer's ghosts are the most compelling feature in typing games, and this gets them without accounts or a server. Two rhythm strips side by side show where two people slowed down on the same words, which is a conversation about the sentence. (Principles 4 and 10.)

**Effort.** M. **Files.** [`DailyShare.tsx`](../../src/components/DailyShare.tsx), [`daily.ts`](../../src/utils/daily.ts) (encode and decode), [`DailyPassage.tsx`](../../src/components/DailyPassage.tsx) (read the fragment on load), [`QuoteTyper.tsx`](../../src/components/QuoteTyper.tsx) and [`rhythm.ts`](../../src/utils/rhythm.ts) (the existing ghost caret takes character offsets, so word timings need interpolating).

**Calm and local.** URL fragments are never sent to the server, so the timings travel only in the message the person chose to send. The link contains no text and no name. The friend can hide the second caret, and it is off for Practice again.

### 7. A seal for a clean run (S)

**What the player sees and does.** Finish a daily with no corrections and the last word gets a small ink seal, and that day's calendar square gets a matching mark. Nothing announces it in advance, and Help only says "Some runs leave a mark."

**Why it's fun.** It's a small secret that a player finds on their own, and then it's something to mention to a friend. Shouldice's point is that a good secret leads to the next question, and here that question is "what else leaves a mark?" (Principle 7.)

**Effort.** S. **Files.** [`DailyPassage.tsx`](../../src/components/DailyPassage.tsx), [`DailyCalendar.tsx`](../../src/components/DailyCalendar.tsx), [`daily.ts`](../../src/utils/daily.ts) (derive from accuracy 100 and zero corrections), [`daily.css`](../../src/styles/daily.css).

**Calm and local.** No count of seals anywhere, so there's nothing to collect or lose. Only the first run of the day can earn it.

### 8. A commonplace book (M)

**What the player sees and does.** Every finished daily passage goes into a local "Commonplace book," grouped under writer headings in the order the person met them. Each entry shows the passage, its source, the date and the guess result. One action exports the book as plain text.

**Why it's fun.** Neko Atsume's Catbook and Animal Crossing's museum make a record of what you met. The commonplace book is a real reading practice with centuries behind it, which fits a literary typing toy better than badges. After a few months, the person has a small anthology of their own. (Principle 8, and the first pass's shelf idea in a stronger form.)

**Effort.** M. **Files.** A new `src/components/CommonplaceBook.tsx`, [`ProgressOverlay.tsx`](../../src/components/ProgressOverlay.tsx) or [`AppOverlays.tsx`](../../src/components/AppOverlays.tsx) for the entry point, [`daily.ts`](../../src/utils/daily.ts) for reading the log, [`backup.ts`](../../src/utils/backup.ts) so the book survives a backup.

**Calm and local.** No empty slots, no "12 of 21 writers," and no list of missing writers. It's built from `zt.daily`, which already exists.

### 9. Read on: the sentence after (M, with content work)

**What the player sees and does.** After the writer is revealed, a "Read on" link shows the sentence that follows the passage in the original book in lighter type, plus a link to the full public-domain text on Project Gutenberg or Standard Ebooks.

**Why it's fun.** Heardle's reveal let you hear the whole song whether or not you guessed it. The passage stops being a fragment and becomes a place in a book, which gives curious players somewhere to go. (Principles 2 and 8.)

**Effort.** M for the code. The content is the real cost, since each scheduled passage needs its next sentence checked against the same translation. Start with the next 60 scheduled days. **Files.** [`quotes.json`](../../public/quotes.json) (an optional `next` and `url`), [`PassageCredit.tsx`](../../src/components/PassageCredit.tsx), [`DailyPassage.tsx`](../../src/components/DailyPassage.tsx).

**Calm and local.** It's reading, with no score, and the outbound link is a plain link.

### 10. A second Thursday twist: put the punctuation back (M to L)

**What the player sees and does.** On some Thursdays (alternating with the blank), the passage appears in lowercase with no punctuation. The person types it as they think the writer punctuated it. Letters must match, while capitals and punctuation are free. The result shows their version above the writer's and counts the marks that matched.

**Why it's fun.** It's Waffle's "everything is already here" feeling in typing form, and it makes you read for rhythm. Comparing your punctuation with Montaigne's is quietly funny. (Principles 1 and 3.)

**Effort.** M to L, because the typing engine's exact-match model needs a second mode. **Files.** [`typingEngine.ts`](../../src/utils/typingEngine.ts), [`QuoteTyper.tsx`](../../src/components/QuoteTyper.tsx), [`daily.ts`](../../src/utils/daily.ts).

**Calm and local.** Same escape hatch as idea 4. Build this only after the blank shows that people like Thursday twists.

### 11. A week with one writer (L)

**What the player sees and does.** A few times a year, seven days run in order through one book, such as a week of *Walden* or the *Enchiridion*. The label says "Thoreau week, 3 of 7." Each day stands alone, and the week reads as a short arc.

**Why it's fun.** Cook's arcs give a loop something to be about. It also gives friends a shared thread for a week. (Principle 8.)

**Effort.** L. `DAILY_ORDER` is frozen and its comment says a new schedule needs a new start date, so this needs a versioned schedule with a future epoch and an editorial pass. **Files.** [`daily-order.ts`](../../src/utils/daily-order.ts), [`daily.ts`](../../src/utils/daily.ts), [`quotes.json`](../../public/quotes.json).

**Calm and local.** Missing a day of the week leaves nothing incomplete, and every day stays playable in the archive.

### 12. Hear it back (L)

**What the player sees and does.** On the result, a small play button turns the run's word timings into a short phrase of soft tones, one per word, spaced the way the person typed.

**Why it's fun.** It's a second sense for the same feedback, and it's the most Takahashi-like idea here, a bit silly and personal. (Principles 4 and 5.)

**Effort.** L for the sound design to feel good. **Files.** [`audioEngine.ts`](../../src/utils/audioEngine.ts), [`DailyPassage.tsx`](../../src/components/DailyPassage.tsx).

**Calm and local.** It only plays when pressed and has no grading tones. The rhythm strip carries the same information silently.

## Prompt of the day redesign

### 1. The prompt arrives in the scene (S)

**What the player sees and does.** On opening Zen Mode, the prompt types itself onto the empty line one letter at a time, with the soft key sound if sound is on, as if someone at another desk were writing to you. Then it settles into its current place above the line. With reduced motion it simply appears.

**Why it's fun.** The first seconds should feel like the toy is alive (Miyamoto's safe opening, Takahashi's everyday fun). Right now the prompt arrives as interface text. This turns it into the scene's first move. (Principles 5 and 6.)

**Effort.** S. **Files.** [`ZenCanvas.tsx`](../../src/components/ZenCanvas.tsx), [`daily-prompt.css`](../../src/styles/daily-prompt.css), [`motion.ts`](../../src/utils/motion.ts).

**Calm and local.** It runs once per day, any key skips it, and it never delays input.

### 2. Words the scene answers (M)

**What the player sees and does.** About two dozen words make the scene respond in the current theme's own material when typed in Zen Mode: *snow*, *rain*, *moon*, *light*, *leaf*, *bird*, *wind*, *star*, *tea*, *wave*, *candle*, *bell*. Type "snow" and a few flakes drift from where the word lifted. Nothing lists them. Several prompts already lead toward them ("The snow you remember best," "The sky right now"), so the first discovery often comes from the prompt.

**Why it's fun.** It's the most direct version of the release theme, because the world answers the meaning of what you wrote as well as the keystroke. It's also a secret that spreads by conversation ("did you know if you type *moon*..."). Per Blow and ten Bosch, it should feel like a property the world always had. (Principles 4 and 7.)

**Effort.** M. **Files.** A new `src/data/echoes.ts`, [`feel.ts`](../../src/utils/feel.ts) (a new `echo` kind carrying the word), [`ZenCanvas.tsx`](../../src/components/ZenCanvas.tsx) (check on word commit), [`AmbientLayer.tsx`](../../src/components/AmbientLayer.tsx) and the theme renderer for the effects.

**Calm and local.** Effects are small and brief, rate-limited, and have a still version for reduced motion. They never cover text.

### 3. Your deepest word (M)

**What the player sees and does.** When the prompt draft reaches its word goal, the milestone gains a second line: "Deepest word today: *gloaming*." The deepest word is the rarest word in the draft according to a bundled English frequency list. Tapping it shows "About 41,000th most common in English." It's saved with the day's prompt record and shows in the draft list.

**Why it's fun.** This is the part of Krillion that can work locally. Reaching for an unusual word pays off, and the reveal is a little surprise about your own writing. It nudges toward richer writing without any score. (Krillion, principle 2.)

**Effort.** M. **Files.** [`dailyPrompt.ts`](../../src/utils/dailyPrompt.ts) (record field), [`ZenCanvas.tsx`](../../src/components/ZenCanvas.tsx) (milestone), a lazy-loaded word list in `public/` (a 50,000-word rank list is roughly 150 KB gzipped). The [wordfreq](https://github.com/rspeer/wordfreq) project publishes such lists, and its data license needs checking before it's bundled.

**Calm and local.** Computed in the browser, and the list loads only after the goal. Words missing from the list are ignored, so a typo can never be the deepest word (Krillion's autocorrect lesson). Words that appear in the prompt itself are excluded. There's a setting to turn it off.

### 4. Answer today's writer (S)

**What the player sees and does.** On days when the person has finished the Daily Passage, Zen Mode offers a second choice under the prompt: "Or answer today's writer," followed by the passage's first clause. Choosing it opens a draft titled with the writer's name.

**Why it's fun.** It ties the two dailies into one day. You read Epictetus, and then you get to argue with him. The game remembers what you did, which is the Hades idea from the first pass. (Principle 8.)

**Effort.** S. **Files.** [`ZenCanvas.tsx`](../../src/components/ZenCanvas.tsx), [`dailyPrompt.ts`](../../src/utils/dailyPrompt.ts) (read the `passage` field of the same `zt.daily` day), [`daily.ts`](../../src/utils/daily.ts).

**Calm and local.** It's one more option, and the regular prompt stays first.

### 5. When a prompt comes back (S)

**What the player sees and does.** The prompt list wraps every 189 days. When a prompt the person answered before comes around again, the offer adds a line: "You wrote to this on December 10." A button opens that draft. Its text stays hidden until they ask.

**Why it's fun.** Seeing what you wrote half a year ago is a real reason to come back, and it rewards the earlier visit without any streak. (Principle 8.)

**Effort.** S. **Files.** [`dailyPrompt.ts`](../../src/utils/dailyPrompt.ts) (find an earlier record with the same index), [`ZenCanvas.tsx`](../../src/components/ZenCanvas.tsx), [`draftStore.ts`](../../src/lib/draftStore.ts).

**Calm and local.** The old text is never shown unasked, since Zen may be on a shared screen.

### 6. Wednesday's constraint (M)

**What the player sees and does.** One day a week the prompt carries an Oulipo-style rule: no letter *e*, every sentence starting with the next letter of the alphabet, or exactly fifty words. On a no-*e* day, the scene quietly marks any word with an *e* when it lifts away, and the milestone says "112 words without an e." A "Write it freely" link drops the rule.

**Why it's fun.** Georges Perec wrote a whole novel without the letter *e*, and constraints are how the Oulipo made writing into play. [Wikipedia, *A Void*](https://en.wikipedia.org/wiki/A_Void), [Oulipo](https://en.wikipedia.org/wiki/Oulipo) A typing app can watch the rule live, which a paper prompt can't. That's The Password Game's live rule-checking made gentle. (Principles 3 and 6.)

**Effort.** M. **Files.** [`prompts.ts`](../../src/data/prompts.ts) (an optional `rule` field, appended only on entries for constraint days, with the order unchanged), [`dailyPrompt.ts`](../../src/utils/dailyPrompt.ts), [`ZenCanvas.tsx`](../../src/components/ZenCanvas.tsx).

**Calm and local.** It never blocks a key, and breaking the rule only shows a mark. A real Oulipo lipogram is very hard in English, so the word goal on those days should be lower.

### 7. Share one line (S)

**What the player sees and does.** After the goal, a "Share a line" button lets the person pick one sentence from their draft. It copies the prompt number, the prompt, their line and the link.

**Why it's fun.** OneWord and Bloganuary show the social side of a shared prompt is reading other people's answers. Zen Typer can't host them, but one chosen line pasted into a group chat does the same job. (Principle 10.)

**Effort.** S. **Files.** [`ZenCanvas.tsx`](../../src/components/ZenCanvas.tsx), reuse [`DailyShare.tsx`](../../src/components/DailyShare.tsx).

**Calm and local.** Nothing is copied without a chosen line, and the draft never leaves the device otherwise.

### 8. Small days and big days (S)

**What the player sees and does.** Some prompts carry their own goal: "In six words," "In one sentence," or "Take your time, 300 words." The milestone matches the prompt.

**Why it's fun.** Pips offers three sizes every day. Here the size changes by day, so the ritual keeps its shape while the effort varies. A six-word day is a small joke after a 300-word day. (Principles 1 and 3.)

**Effort.** S. **Files.** [`prompts.ts`](../../src/data/prompts.ts) (optional `goal` field), [`dailyPrompt.ts`](../../src/utils/dailyPrompt.ts) (`PROMPT_GOAL_WORDS` becomes a default).

**Calm and local.** A goal is only a milestone, and writing past it is always fine.

## A possible third daily game

Both candidates are typing-native, take two to five minutes, and need no server.

**A. Seven Keys.** Each day has seven letters, one of them required, as in Spelling Bee. Only those keys, plus space and punctuation, do anything. The person writes one sentence that makes sense. Other keys dim on screen. Unknown words get a soft underline from a bundled word list. The share shows the day's letters and the word count, and optionally the sentence itself, which is the part friends will want to read. *Why it's fun:* a restricted keyboard is a constraint only a typing game can enforce, and every player's sentence is different, which gives the Krillion conversation without a server. *Effort:* M. It reuses the Zen input, a letter-set schedule, and the word list from prompt idea 3. *Risk:* some letter sets make good sentences nearly impossible, so each set needs a human check before it goes in the schedule.

**B. One line, recalled.** A single short line is shown for as long as you like. Then it disappears and you type it from memory. The share grid marks each word as exact, close (one letter off) or missing. *Why it's fun:* memory plus typing is a fresh pairing, and the grid reads like Wordle's. *Overlap:* it's passage idea 5 on its own. Build idea 5 first, and only split it out if people use it a lot.

Seven Keys is the stronger candidate. Don't start either until the two existing dailies have their twists.

## Recommended build order

The top five for the next pass, ranked by fun per effort. Each can ship alone.

### 1. The share that starts a conversation (passage idea 1)

Acceptance criteria:
- `formatDailyShare` outputs the header line, two rows of five symbols from `▁▄█` (with `·` for a group without timing), the guess line, the slowest-word line, and the link, in that order.
- Symbol thresholds: a group's median word speed divided by the run's median word speed is `▁` below 0.8, `▄` from 0.8 up to 1.2, and `█` at 1.2 or above. Groups split at `floor(i × n / 10)`.
- Speed and accuracy appear only when "Include speed" is on. The choice persists in local settings and defaults to off.
- The slowest-word line names a 1-based position and total ("word 14 of 31"), skips word 1, and is left out when there are fewer than 5 words. The result screen shows the word itself. The share does not.
- Unit tests in `src/utils/__tests__/` cover a run with fewer than 10 words, a run with zero timings, a proverb (no guess line) and each guess outcome.
- Copy, Share and the select-text fallback all carry the new text.

### 2. Writer clues on wrong guesses (passage idea 2)

Acceptance criteria:
- `src/data/writers.ts` has two clues (a place and period, then a work) for every non-proverb author in `DAILY_ORDER`. A test fails if one is missing.
- A wrong guess disables that button and shows the next clue. A test covers the third guess, the reveal, and keyboard shortcuts skipping disabled buttons.
- `DailyRun` gains `tries` (1 to 3) for a right guess. `parseDailyLog` still accepts records without it and treats them as `tries: 1`.
- The share line reads "Writer on the 1st guess" (or 2nd or 3rd) or "Writer revealed."
- Screen readers hear each clue through the existing status region.
- The calendar day label still marks guessed days, with the number of tries.

### 3. Thursday's blank (passage idea 4)

Acceptance criteria:
- `twistFor(dateKey)` returns `'blank'` for Thursdays from the date key alone. A test pins a run that starts at 11:59 p.m. on Thursday and keeps the blank after midnight.
- The blank word for every scheduled Thursday in the first cycle is computed at build time or from `daily-blanks.ts`, is at least five letters, is never the first or last word, and is never capitalized mid-sentence. A test checks every Thursday in `DAILY_ORDER`.
- In the blank span, any letters are accepted until space, nothing counts toward errors or accuracy, and Backspace works within the span.
- After space, the writer's word is shown and the caret continues at the next word. A case-insensitive match counts as found.
- "Type it plain" before the first key, and every Practice again, use the full text.
- Reduced motion shows the reveal without the fade. The share adds "Found the missing word" or "Wrote my own word."

### 4. Words the scene answers (prompt idea 2)

Acceptance criteria:
- `src/data/echoes.ts` maps at least 20 words (lowercase, with plain plural `-s` folded) to an echo kind. Each theme has an effect for every kind, or falls back to the theme's normal word response.
- Echoes fire only in Zen Mode and only on committed words, at the word's origin, through a new `echo` feel kind.
- No more than one echo every four seconds, and the same word at most once every 30 seconds. Unit tests cover matching and rate limits.
- With reduced motion, the echo is a still tint near the word's origin for under one second.
- On the real Metal GPU (see the perf notes), a burst of echo words causes no dropped input and no visible stutter in committed text.
- The Help sheet says only "Some words do something."

### 5. Your deepest word (prompt idea 3)

Acceptance criteria:
- The word list sits in `public/`, its license is recorded in the repo, and it is fetched only after the person reaches the day's prompt goal. It is cached by the service worker if one exists, and the milestone still shows if the fetch fails.
- The deepest word is the listed word in the draft with the highest rank, at least four letters long, excluding words in the prompt text. Unlisted words are never chosen.
- The result is saved in the day's `DailyPromptRecord` as `deepest: { word, rank }` and shown again when the draft reopens.
- A setting turns the feature off. When it's off, the list is never fetched.
- Unit tests cover typos, prompt words, ties (the first occurrence wins) and an empty draft.

Fast follow-ups, all size S: the writer's birthday overrides (passage idea 3), the prompt typing itself in (prompt idea 1), answer today's writer (prompt idea 4), and when a prompt comes back (prompt idea 5).

## Evidence limits

Krillion's facts come from press coverage in late 2026. The player count is the creator's own figure as relayed by Euronews. The tier names and points come from Dexerto's reporting, and the share format was not seen first-hand. The Noillirk sibling comes from one AI-assisted article. LinkedIn's retention and discovery figures are the company's own. The Clues by Sam player count comes from Wikipedia, whose article was nominated for deletion. Schell's lens wording comes from secondary notes on the book. The birthday dates in passage idea 3 need checking before they go into the override file. None of these sources measures whether a twist or a secret brings people back to a calm typing toy. Test the first two build items with a few players before building the rest.
