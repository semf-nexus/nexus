# Project board

Where people of [SEMF](https://semf.org.es) share projects, notes and what they read. Its name is a placeholder: `NEXT_PUBLIC_NAME`.

```sh
nvm use          # Node 26
npm install      # Next, React and TypeScript: nothing else
npm run dev      # http://localhost:4000, with /login/dev?as=ada&groups=@semf,@semf.discord to be anyone
npm run check && npm test
```

To run it: copy `.env.example` to `.env`, then `npm run build && npm start`. Both that and `npm run dev` read `.env` in this folder; what is set in the shell goes before it. One process serves the static pages and the graph; put something that does https in front of it (and lets WebSockets through), and set `PUBLIC_URL`. Everything is in the `DATA` folder: that is the backup. Keep `key` with it, or the tokens in it can't be read.

## To reverse before production

For now the server runs `npm run dev` with `HOST=0.0.0.0`, open to the internet. **Anyone can log in there as any handle made that way, and as a member of SEMF, so nothing in it is private.** Next's own tools are closed to others, but it is slower, shows the source, and over http everything can be read along. When it goes live:

- [ ] `npm run build && npm start` instead of `npm run dev`
- [ ] `HOST=127.0.0.1` in `.env`, with something in front that does https (Caddy: `nexus.example.org { reverse_proxy 127.0.0.1:4000 }`)
- [ ] `PUBLIC_URL=https://…` in `.env`, and the same address with each login provider (`PUBLIC_URL/login/<which>/back`)
- [ ] Close `PORT` in the firewall; leave 80 and 443
- [ ] A login provider set up in `.env`: logging in as anyone is only there with `npm run dev`
- [ ] An empty `DATA` folder, or at least no sessions (`sqlite3 .data/nexus.sqlite 'delete from sessions'`): whoever logged in as someone stays that for 60 days. Handles made as anyone have no login after that

## Setting up

**Discord.** Make an application at discord.com/developers. Under *Bot*, turn on the *Server Members* and *Message Content* intents. Invite it with View Channels and Read Message History. `DISCORD_MEMBER_ROLE_ID` is the role that makes someone a SEMF member. Only channels everyone in the server can see are read. `/nexus forget` removes someone's messages and stops keeping them.

**Logging in.** For each of Google, Discord, GitHub and ORCID: an OAuth application that comes back to `PUBLIC_URL/login/<which>/back`. Nobody's email is asked for.

**Models.** Without any, search still works by words and by likeness of words, and boards are suggested but named after their words. For more:

```sh
ollama pull nomic-embed-text && ollama pull qwen3
MODEL_URL=http://localhost:11434/v1 EMBED_MODEL=nomic-embed-text CHAT_MODEL=qwen3
```

Changing `EMBED_MODEL` goes through everything again by itself. People can also use a model on their own computer, in their settings: then the server only finds the passages.

## How it works

There is one graph. Everything is at a location in it, `@ada/projects/7f3/title`, and any number of things can be there at once: two people who write at the same time are both there, until someone makes it one. The page holds the part of the graph it looks at, the server holds all of it, and they tell each other what changes. So there is no API to write for something new: write to a location.

```ts
const it = useRay<Project>('@ada/projects/7f3', 1)
it.title.one                // one of them
it.title.set('Numerosity')  // saved, sent to everyone here who may read it, and can be undone
it.tags.all                 // all of them
```

- `ray/` the graph: `Many` (none, one, or many of something), `Location`, `Graph`, `Access`, `Ray`. Runs the same on both sides. This is the part to replace by Ray.
- `nexus/` what is kept where, and reading notes.
- `server/` `Store` keeps the graph in SQLite, `Connection` checks every change and who may see it, `Auth` logs in. `programs/` follow the graph and do things: search, imports, boards, reading, Discord.
- `components/`, `app/` the canvas. Static: the server sends files and the graph, never html it made.

**There are no pages, only one canvas.** An address is a place on it. Outermost is everyone; zoomed into `@ada` is their place, with their projects, what they read, and what they imported; in there a project, and whatever Spaces are in that. `components/Board.tsx` draws all of them alike. What isn't drawn by someone has a place of its own accord (`components/board/spaces.ts`), until it is moved. What someone says about themselves, `@ada/about`, is a Space too: who they are is always in it, the rest are pieces (`PIECES`) that can be put on any board. Something to look at there is a panel: add it to `PANELS` in `components/board/Panel.tsx`, and give it a place. Importing and settings are buttons in the corner, and open over wherever one is.

**Who may.** As in Ray's `Access`, the only thing said is who: `x/.who` may read, `x/=/.who` may change, `x/&=/.who` may add. What is said nearest counts. Names are `@ada`, `@public`, `@semf`, `@semf.<role>`, `@semf.discord`, and `#<hash>` for whoever holds a link. Only the owner can change who may. Search, answers and suggestions use only what whoever sees them may read.

**A program on the server** follows locations, or does something when asked:

```ts
when('@{p}/reading/{r}/title', ({ p, r }) => …)
can({ related: ({ at, caller }) => … })   // await nexus.run(at, 'related')
```

**Websites on a board** are shown in a sandboxed frame by the browser. The server only fetches titles and imports, and never from addresses on its own network.

## Notes, files and how they are seen

- **Linked, not copied.** An Obsidian folder is held on to by the browser (Chrome, Edge) and looked at again while the site is open; Notion every 10 minutes, repositories hourly, feeds every 3 hours, websites daily. The same source again is the same import. What was changed here and there keeps both versions; when most is gone at once it is asked about.
- **Topics and levels.** `programs/topics.ts` puts notes in topics, says which are details of which (`up`), and decides whether the directories or a general graph show them best (`way`, `why`): the chat model when there is one, otherwise by measuring. Map, Graph, Timeline and Folders are only ways of looking (`components/board/ways.ts`); what matters more is larger, so there is something to read at every distance.
- **Looking for papers** (`server/papers.ts`) asks arXiv, OpenAlex and Crossref at once; a preprint and what was published of it are one result, which leads to arXiv when it is there. Google Scholar has no way for programs to ask it. `OPENALEX_KEY` is optional: without it about a hundred searches a day there.
- **A list of books** (`server/books.ts`) can be pasted as it was written down. Open Library is asked for each line; a title has to be in the line as a whole, and only counts by itself when its author is there too or nothing else of that name comes near it. A title and its subtitle are looked for together and apart. Papers are looked up the same way at Crossref, OpenAlex and arXiv (titles, references, DOIs, BibTeX); posts and videos by their links. What is left in doubt is asked, the rest is left out. With a language model, what is only described is tried as well, and then has to exist.
- **One kind of thing.** Wherever it came from, an import is read the same (`nexus/links.ts`, `nexus/notes.ts`): the same files of it, links however they are written (names, paths, addresses on the web), and the folders it was in (in Notion: the pages and databases around it). A repository looks like the same folder would; of a very large program only what is written in it. When `READS` in `programs/imports.ts` goes up, what is there already is read again.
- **Files.** Anything kept with notes comes along, and any file can be dropped on a board. Files chosen under Import go on the board one is at too; only a folder, a `.zip` or more than a hundred become a Space of their own. Everything imported goes into the project that is selected, or else the one where one is (Import says which, and it can be moved under “About this import”); without one it is on one's own place. The first picture put in a project is its icon from afar (`programs/icons.ts`), until another is chosen. `programs/files.ts` reads the words of PDFs, EPUBs and office documents in a thread of its own, for search and topics. With `pdftoppm` (poppler-utils) on the server, pages of PDFs are pictures as sharp as one zooms in (very near, in pieces), and are seen from afar as well, like the first picture of a note (`picture`); without it the browser shows them. A phone has no such viewer: it gets the words, so do install it (`apt install poppler-utils`; PDFs that were there already get their pages at the next start). Papers one reads bring their own open copy (arXiv, OpenAlex). Everything can be downloaded: files as they are, notes as `.md`, an import as `.zip` (`/zip/…`).
