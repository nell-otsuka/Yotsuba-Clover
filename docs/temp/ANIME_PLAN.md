# Anime Plan

Temporary. Delete this folder in the pull request that finishes step 7.

Checked against the code, the ID list and real airing data on 2026-12-29. Numbers below come from that check.

## The Idea
AniList decides everything about anime. TMDB decides everything about movies and TV shows that are not anime. The two are never mixed in one list.

What stays Yotsuba's own:

| | Rule |
|---|---|
| Which episode a file is | Sonarr knows it, the ID list translates it to AniList |
| Downloading | Sonarr, Radarr and Bazarr as now |
| Progress and rewatching | `AGENTS.md` section 4 stays as it is. AniList is optional for each person |
| Continue Watching | From what was played, as now |

## Discover
| Tab | Source |
|---|---|
| Anime | AniList: series and anime movies |
| Movies | TMDB, without anime |
| TV Shows | TMDB, without anime |

- The Trending tab, called All while searching, goes. So does the Genre filter. The AniList Status filter stays.
- Discover opens on the first tab the server has a collection for. Old addresses with `tab=all`, without a tab or with a tab the server does not have open the same one.
- One AniList entry is one card. Name, cover, year and score come from AniList. English name, otherwise romaji, otherwise native.
- Anime is only taken out of Movies and TV Shows when the server has an anime collection. Otherwise it would be nowhere.
- What counts as anime there: it is in the ID list, or it is animation in Japanese.
- The first order is Popular: what is trending on AniList, then by number of people. Newest alone is mostly short films few people know.
- Newest leaves out what has no date yet. AniList puts those first otherwise.
- One page is one AniList page of 50, so one view is one request. Today it can be 2 to 5.
- Titles without a link are shown and not left out silently. Music videos and adult titles are left out.
- Lists are kept 10 minutes on the server, for everyone. Two people asking the same thing cause one request.
- AniList not answering: the last kept list of the same question. Without one: Try Again. Never TMDB in its place.

### Until step 4, while the library still has one card for each series
- A card is marked Installed only when its series has a single entry. Otherwise all cards of a series in the library say In Library.
- Opening a card opens today's page of the series.
- Adding saves the series as TMDB knows it, never the name and cover of one entry. All cards of the series change together, and the toast names the series.
- Watch and Pick Release open the page of the series when it has several entries, so the wrong season is never started.
- In Library stays the list of the library, one card for each series.

## Search
- Waits 500 ms after the last letter. At least 3 letters, or 2 in Japanese, Chinese and Korean. An address with a shorter search still works.
- Enter searches at once in Discover. While Japanese is being typed, Enter belongs to the keyboard and does nothing else.
- In the search at the top, Enter opens the marked title. Without one, it searches at once.
- Answers are kept for an hour, for everyone. Capitals, extra spaces and full-width letters make no difference.
- The search at the top shows Library, Anime, Movies and TV Shows as groups, each with its own loading and error.

## AniList Limit
30 requests in a minute for the whole server. Every page inside one request counts.
- Yotsuba counts what it sent in the last 60 seconds. Browsing and searching stop at 20.
- Saving a watched episode, and the reads that belong to it, always go first.
- A watched episode that could not be saved is kept on the server and sent when AniList answers again.

## Cards
- Id: `al-<AniList id>`. Episodes that no entry claims stay on the card of the Jellyfin series.
- Saved once for the server: the AniList facts, whether it was added, where the link came from, and its places (series or movie, season, first and last episode). A card can have several places.
- Places use TheTVDB and TMDB ids and real episode numbers, never the ids of Jellyfin or Sonarr. Those change.
- Worked out each time: installed, watched, where to resume, size, specials, sequel.
- The address keeps the real season and episode. Only the number on the screen changes. Watch parties, progress and downloads go on working.
- Several cards can share one series in Sonarr.

**Every action uses the exact episodes of the card.** Today they use the whole series or season:

| Action | Today | New |
|---|---|---|
| Delete | Removes the series or season with all files | Only the card's episodes. The series only with its last card |
| Mark as watched | The whole series, and then every season on AniList | Only the card's episodes |
| Follow new episodes | The whole season | The card's episodes one by one. Seasons are never monitored |
| Clean up empty series | Goes by monitored seasons | Asks which cards still need it |
| Download | One season | A set of episodes |
| Rewatch, subtitles, artwork, collections | One for each series | One for each card |

- A file that two cards share is only deleted when no other card needs it.
- Adding a card saves it and downloads nothing, as now.

## Page of an Anime
Rows: Episodes, Specials, Others, Related, More Like This.
- **Episodes:** everything AniList counts, also when it is a special in Sonarr. Not installed episodes are listed too. Name, picture and text come from Sonarr and Jellyfin. Without them: Episode 5 with the banner.
- **Episode 0:** the ID list never uses the number 0. In 38 entries AniList's first episode is a special and the rest move by one. The first one then shows as Episode 0 only when AniList's total counts it, and progress on AniList is one higher than the number shown.
- **Specials:** what has no AniList entry of its own. It belongs to the main series entry (TV or ONA) of the library that was airing or had aired last. Before the first one: the first one. If that card is removed, it moves to the next match. Installed ones are never hidden. They do not count for progress.
- **Recaps** such as 5.5 keep their place between the episodes, as now.
- **Others:** openings, endings and trailers, only when such files exist.
- **Related:** what AniList links directly, with its label. All of them. Not manga, novels, music, adult titles or shared characters.
- **After the last episode:** the direct sequel that aired first, movies included, when it is installed. Otherwise nothing.
- **Total not known:** never Completed by itself.
- **Not released:** the page says so, with the date.
- Airing and upcoming anime are asked again every day, finished ones every week.

## Schedule
| | Source |
|---|---|
| Anime series | AniList's airing schedule |
| TV shows | Sonarr |
| Movies, also anime movies | Radarr |

- One row for each airing. Several episodes of one anime at the same minute are one row.
- AniList's time wins, also when TheTVDB is a week later. That is the usual difference: AniList has the early stream, TheTVDB the TV broadcast.
- What is installed shows as Installed, also before that time.
- An event belongs to an AniList entry, not to a TMDB series. Sonarr's events of linked anime are left out, whatever folder they are in.
- A day without a time is shown without a time. No day: not on the schedule. 55 of 86 Japanese anime airing now have no next time on AniList, mostly long children's shows.
- AniList not answering: the saved schedule.
- Downloading an upcoming release by itself is issue #656. The wish is saved on the card, and its episodes are marked every day as they show up. Many series have only episode 1 on TheTVDB at the start.

## Linking
1. **ID list** (AniBridge), rebuilt every day. 499 of the 500 most popular are in it.
2. **Sequel or prequel** on AniList of something in the list, over any number of steps, and only when its start is found in that series. Not parent or side story: about 7 of 9 of those led to another show.
3. **Exact title and same year** on TMDB, with exactly one match. 857 series right and none wrong, 750 movies right and 3 wrong.
4. **An admin** picks it.

Otherwise the card shows, says why it cannot be added yet, and is checked again every day. A link that was found is saved.

| Not linked by 1 to 3 | |
|---|---|
| Japanese, January to March 2027 | 6 of 70, before the stricter rule 2 |
| Chinese, 100 most popular | 1 |
| Chinese, airing now | 16 of 44 |
| Korean, 50 most popular | 4 |

### Episode numbers
From the list:
- A ratio is read from the two lengths, since the sign in the list is the opposite of its description. When the lengths do not fit, the range is refused.
- Several places for one episode are alternatives. The regular season wins over a special.
- An open end runs to the last known episode and stops before the next entry.
- With a movie id, Radarr is used and the same special is not wanted in Sonarr.
- When the list changes, new episodes are followed and old ones no longer. Files are never deleted by it.

Not in the list, tested on 342 airings: 339 right, 1 wrong (One Piece, which is in the list), 2 not found.
1. A regular season whose first episode is within 8 days of AniList's start.
2. Otherwise the episode within 1 day of that start, for second halves.
3. Count on from there, also into the next season. The start is saved. Dates after that never choose.
4. No start: the row shows, without Installed and without download, and is tried again every day.
5. Days are read in Japan time, or China time for Chinese anime.

Matching every episode by its date was tested and is wrong too often (19 to 23 of 342).

## Settings
Admin, for the whole server. AniList is the default for anime.

| Type | Choices |
|---|---|
| Anime Series | AniList, TheTVDB, TMDB |
| Anime Movies | AniList, TMDB |
| TV Shows | TheTVDB, or TMDB without Sonarr |
| Movies | TMDB |

- The Anime tab follows Anime Series, since one tab cannot sort two sources.
- The genre source of each collection goes.
- An admin can change the type and the link of one title.
- Watched marks belong to the episodes in Jellyfin and stay when the source changes.

## Moving the Library Over
Copy the data folder first. Old fields are read and never changed, and a switch goes back to the old view.

| Saved | Becomes |
|---|---|
| Watched marks | Unchanged |
| Running rewatch | Divided by the places |
| AniList matches | Only what a person chose differently, and Do Not Sync |
| Artwork | The first card of the series |
| Collections, removed titles | The old key counts until the card has its own |
| Saved series without files | Its first entry. The others are in Related |
| Old addresses | Lead to the card with that episode |

Before the switch, admins see a report: episodes no card has, episodes two cards have, and cards without a link. Watched counts are compared before and after.

## Steps
Each one ships by itself.
1. Done. The fixes that are already written.
2. Done. Discover and search: separate tabs, AniList limit. Then, on its own: a watched episode that could not be saved is kept and sent later.
3. Inside only: every action takes exact episodes and compares by card, nothing looks different.
   - Done: delete, clean up empty series, releases of second halves. Marking as watched could do it before.
   - With step 4: follow new episodes one by one. Seasons stay monitored until the places are checked every day, or episodes that are listed later would be missed.
   - With step 6: rewatch, subtitles, artwork and collections, since they need the id of the card.
4. Links and places are built and saved, with the report.
   - Done: the ID list, places from it, and the report at `/api/anime/report`.
   - Done: rules 2 to 4 for what is not in the list (`PUT /api/anime/:id/link` for admins), saved links and AniList facts, and following episodes one by one, checked every day.
   - With step 6: seasons that were followed whole before stay that way until the library moves over.
5. Old addresses, watch parties and sequels work across cards.
6. The library moves over: cards, pages, artwork, collections and the settings.
7. Schedule from AniList, then issue #656. Remove what is no longer used.

## Known Limits
- AniList down: new titles wait. The library and the saved schedule go on.
- AniList can lower its limit again.
- Longer collections: a long series can be more than ten cards.
- How well the places fit a real library is only known after the report in step 4.
