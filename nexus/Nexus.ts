// What there is on the platform. Only shapes: every field is a superposition (`tags` is many strings, declared as string),
// saved, synced and permissioned by where it is.
import type { Ref } from '../ray/Ray.ts'

/** The name below the logo: the only place it is written. */
export const NAME = process.env.NEXT_PUBLIC_NAME || 'Nexus'

export type Each<T> = { [id: string]: T }
export type File = { file: string, name: string, type: string, size: number, from?: string }
/** What was read in a file: `of` which, how many pages (or chapters) and how large, whether there are pictures of them, and how much is written in it. */
export type FileAbout = { of: string, pages?: number, w?: number, h?: number, drawn?: boolean, tried?: boolean, title?: string, by?: string, words?: number }

export type Player = {
  handle: string, name: string, about: string, avatar: string | File, sites: string
  /** Share links made, by the hash of their key. */
  links: Each<{ of: Ref, label: string, uses: number, until: number, edit: boolean }>
  /** Issued by the server. */
  accounts: Each<string>, groups: string
  projects: Each<Project>
  notes: Each<Import>
  reading: Each<Reading>
  follows: Ref
  inbox: Each<Notice>
  settings: { board: Ref }
  secret: Each<string>
}

/** A Space: bounded from outside, infinite inside. A project is one, and may hold others. */
export type Project = {
  title: string, about: string, tags: string, draft: boolean
  /** What it looks like from afar: a file of its own, where a picture is, or its address. `false` is none. Without anyone choosing it is the first picture put in it. */
  icon: File | Ref | string | false
  /** When it began, kept once its title is written again: what order projects lie in. */
  made: number
  items: Each<Item>
  comments: Each<Comment>
  projects: Each<Project>
  reading: Ref
}

export const KINDS = ['note', 'text', 'sticky', 'rectangle', 'ellipse', 'diamond', 'frame', 'draw', 'line', 'arrow', 'image', 'embed', 'space', 'ref', 'reading', 'chat', 'question', 'panel', 'gone'] as const
export type Kind = typeof KINDS[number]
export type Item = {
  kind: Kind
  x: number, y: number, w: number, h: number, z: number
  text: string, color: string, fill: string, size: string, dash: string
  locked: boolean, group: string
  /** A pen stroke: x, y, x, y, … within the item. */
  points: number[]
  /** A line or arrow: where it ends, each a place or another item. */
  from: End, to: End
  /** What it shows, kept elsewhere: a note, a project, a book, a conversation. */
  of: Ref
  url: string, file: File, preview: Preview
  answer: Answer, standing: boolean
}
export type End = { x: number, y: number, item?: string }
export type Preview = { title?: string, about?: string, image?: string, site?: string, frame?: string | null }
export type Answer = { text: string, sources: Found[], model: string }

export type Comment = { x: number, y: number, text: string, resolved: boolean, replies: Each<{ text: string }> }

export type Import = {
  /** The project it was put in. Without one it lies on its owner's own place. */
  on: Ref
  kind: string, title: string, url: string, icon: File | Ref | string | false
  status: string, error: string, count: number, revision: string
  /** What is being done, in words; when it was last the same as where it came from; how many notes that no longer has, when so many are gone that it is asked about. */
  doing: string, synced: number, missing: number
  /** Which way of reading it made it what it is: with another one it is read again. */
  reads: number
  /** The folder on someone's computer it is kept the same as. */
  folder: string
  /** How it is best seen, and why: decided by what is in it. Whoever looks can choose otherwise, for themselves. */
  way: string, why: string
  /** What its notes are about. */
  topics: Each<{ title: string, about: string, n: number, kind: string, in: Ref }>
  /** A field of its own, so listing notes doesn't load them. */
  pages: Each<Note>
}
export type Note = {
  /** `loose`: an image that no note shows, and so is something by itself. */
  loose: boolean
  title: string, path: string, url: string, tags: string, links: Ref, content: { text: string, file: File }
  /** What it was where it came from, the last time: what is different here since was written here. */
  from: From
  /** The topic it is in, and how telling it is for it: the most comes first. */
  in: Ref, n: number
  /** The first picture in it, to know it by from afar. */
  picture: Ref | string
  /** What it was kept in, when its path doesn't say. */
  folder: string
  /** The note it is a detail of: it lies around that one, smaller. */
  up: Ref
  /** When it is of. */
  when: number
}
export type From = { links?: string[], text?: string, title?: string, tags?: string[], stamp?: string }

export type Reading = {
  title: string, by: string, kind: 'book' | 'paper' | 'post' | 'video', url: string, image: string
  status: 'want' | 'reading' | 'read' | 'stopped'
  at: number, of: number, thoughts: string
  /** The paper or book itself. */
  file: File
  wikipedia: { title: string, url: string, about?: string, image?: string } | null
  /** The same thing read by others has the same work. */
  work: string
}

export type Channel = { name: string, topic: string, category: string, server: string, messages: Each<Message>
  /** Up to which message nothing is missing, and when anything there last became different. */
  upto: string, changed: number }
export type Message = {
  text: string, by: string, id: string, avatar?: string, color?: string, when: number, edited?: number
  reply?: string, files?: { name: string, url: string, type?: string, width?: number, height?: number }[]
  embeds?: { title?: string, url?: string, text?: string, image?: string, site?: string, color?: string }[]
  reactions?: { emoji: string, count: number }[], mentions?: Record<string, string>
}

export type Notice = { text: string, of: Ref, by: string, seen: boolean, count: number }

/** Something found: where it is, and the part of it that matched. */
export type Found = { at: string, kind: string, title: string, text: string, score: number, url?: string }

/** What can be executed on the server, and what it gives back. Adding one here and in server/programs is all it takes. */
export type Programs = {
  search: (a: { text: string, within?: string, kinds?: string[], count?: number }) => Found[]
  ask: (a: { text: string, within?: string, retrieve?: boolean }) => Answer
  answer: (a: {}) => null
  map: (a: {}) => { nodes: MapNode[], near: [number, number, number][], links: MapLink[] }
  people: (a: { text?: string }) => Person[]
  related: (a: {}) => (Person & { score: number, shared: string[] })[]
  /** Which books (or papers; of posts and videos, what their links lead to) these lines are, and which words of each line said so; `guess` asks a model about what is only described. */
  books: (a: { lines: string[], kind?: Reading['kind'], guess?: boolean }) => { state: 'found' | 'unsure' | 'none', books: { title: string, by: string[], url: string, image: string, year?: number, pages?: number, venue?: string, kind?: Reading['kind'] }[], words: [number, number][] }[]
  work: (a: { text: string, kind?: string }) => { title: string, by: string, url: string, about: string, image: string, pages?: number }[]
  readers: (a: {}) => { work: string, title: string, by: string, image?: string, wikipedia?: string, readers: { who: string, name: string, status: string, at: number, of: number, thoughts: string, reading: string }[] }[]
  preview: (a: { url: string }) => Preview
  /** An image of another site, as a data: address, for a picture of a board. */
  image: (a: { url: string }) => string
  import: (a: { kind: string, source?: string, token?: string, topics?: boolean }) => { at: string }
  /** Files on someone's computer, each with a stamp that changes when it does: which import they are, and which are wanted. */
  sync: (a: { at?: string, kind: string, title: string, files: [string, string][], whole: boolean, folder?: string }) => { at: string, want: string[], gone: number, had: boolean }
  take: (a: { pages: { path: string, stamp: string, text?: string }[] }) => null
  /** Of these files that aren't notes, the ones that aren't here as they are, and where each goes. */
  pictures: (a: { files: [string, string][] }) => [string, string][]
  indexed: (a: { topics?: boolean, sure?: boolean }) => null
  topics: (a: { again?: boolean }) => { count: number }
  /** Puts an import in a project; with nothing said, back on one's own place. */
  into: (a: { into: string }) => null
  history: (a: {}) => { when: number, who: string, count: number, what: string[] }[]
  restore: (a: { when: number }) => { count: number }
  backlinks: (a: {}) => { at: string, title: string, kind: string }[]
  chat: (a: { from?: string, count?: number, url?: string }) => { channel: string, name: string, first: string, last: string, earlier?: string, later?: string, messages: Message[] }
  heard: (a: { stop?: boolean }) => { linked: boolean, heard: boolean }
  channels: (a: {}) => { at: string, name: string, category: string }[]
  audience: (a: {}) => { names: string[], model: { chat: string, embed: string }, providers: { id: string, name: string }[], dev: boolean, discord: boolean }
  follow: (a: { stop?: boolean }) => null
  followers: (a: {}) => Person[]
}
export type Person = { at: string, name: string, about: string, avatar: string }
export type MapNode = Person & { kind: 'player' | 'project', tags: string[] }
export type MapLink = { from: number, to: number, why: 'by' | 'follows' | 'reading' | 'together' }

export const fileUrl = (at: string) => '/file/' + at.split('/').map(encodeURIComponent).join('/')
export const pageUrl = (at: string) => '/' + at.split('/').map(x => encodeURIComponent(x).replaceAll('%40', '@')).join('/')
