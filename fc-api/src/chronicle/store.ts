import { randomUUID } from 'node:crypto';
import { coverageLine, type BioSection } from './biography';
import { type ChapterCard } from './scan';
import { sequentialThrough, type ChapterScan } from './progress';
import { type ChronicleScanner } from './scanner';
import { splitBookText } from './split';

export type QueryFn = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;

export interface Identity {
  userId: string | null;
  deviceId: string | null;
}

export interface BookSummary {
  id: string;
  title: string;
  status: string;
  chapterCount: number;
  scannedThrough: number;
}

export interface BookChapter {
  id: string;
  chapterIndex: number;
  partIndex: number;
  partCount: number;
  title: string;
  content: string;
  scanStatus: string;
}

export interface BookDetail extends BookSummary {
  chapters: BookChapter[];
  error: string | null;
}

export interface PersonButton {
  id: string;
  name: string;
  branch: string;
  roleLine: string;
  coverage: string;
}

export interface PersonEventView {
  id: string;
  chapterIndex: number;
  chapterTitle: string;
  summary: string;
  quote: string;
  timeLabel: string;
  place: string;
  narrative: string;
}

export interface PersonKin {
  personId: string;
  name: string;
  label: string;
}

export interface PersonView {
  id: string;
  name: string;
  branch: string;
  generation: string;
  roleLine: string;
  coverage: string;
  events: PersonEventView[];
  kin: PersonKin[];
}

export interface ChronicleStore {
  createBook(input: {
    title: string;
    text: string;
    userId: string | null;
    deviceId: string | null;
  }): Promise<{ bookId: string; chapterCount: number }>;
  listBooks(identity: Identity): Promise<BookSummary[]>;
  getBook(bookId: string, identity: Identity): Promise<BookDetail | null>;
  listPeople(bookId: string, identity: Identity): Promise<PersonButton[] | null>;
  getPerson(bookId: string, personId: string, identity: Identity): Promise<PersonView | null>;
  locateName(bookId: string, name: string, identity: Identity): Promise<{ personId: string | null; count: number } | null>;
  retryBook(bookId: string, identity: Identity): Promise<boolean>;
  advanceRunningJobs(): Promise<number>;
}

function text(value: unknown): string {
  return String(value);
}

function num(value: unknown): number {
  return Number(value);
}

function toSummary(row: Record<string, unknown>): BookSummary {
  return {
    id: text(row.id),
    title: text(row.title),
    status: text(row.status),
    chapterCount: num(row.chapter_count),
    scannedThrough: num(row.scanned_through),
  };
}

const CHAPTER_SQL = `select id, book_id, chapter_index, part_index, part_count, title, scan_status
  from chronicle_chapters
  where book_id = $1
  order by chapter_index, part_index`;

function byChapterOrder(a: Record<string, unknown>, b: Record<string, unknown>): number {
  return num(a.chapter_index) - num(b.chapter_index) || num(a.part_index) - num(b.part_index);
}

export function createChronicleStore(query: QueryFn, scanner?: ChronicleScanner): ChronicleStore {
  return {
    async createBook(input) {
      const parts = splitBookText(input.text);
      const chapterCount = new Set(parts.map(part => part.chapterIndex)).size;
      const bookId = randomUUID();
      await query(
        `insert into chronicle_books (id, owner_user_id, owner_device_id, title, status, chapter_count, scanned_through)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [bookId, input.userId, input.deviceId, input.title, 'reading', chapterCount, -1]
      );
      const batchSize = 40;
      for (let offset = 0; offset < parts.length; offset += batchSize) {
        const batch = parts.slice(offset, offset + batchSize);
        const values: string[] = [];
        const params: unknown[] = [];
        batch.forEach((part, index) => {
          const base = index * 8;
          values.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8})`);
          params.push(
            randomUUID(),
            bookId,
            part.chapterIndex,
            part.partIndex,
            part.partCount,
            part.title,
            part.content,
            'pending',
          );
        });
        await query(
          `insert into chronicle_chapters (id, book_id, chapter_index, part_index, part_count, title, content, scan_status)
           values ${values.join(', ')}`,
          params,
        );
      }
      await query(
        `insert into chronicle_jobs (book_id, cursor_chapter_index, cursor_part_index, status)
         values ($1, $2, $3, $4)`,
        [bookId, 0, 0, 'running']
      );
      return { bookId, chapterCount };
    },

    async listBooks(identity) {
      const result = await query(
        `select id, title, status, chapter_count, scanned_through
         from chronicle_books
         where owner_user_id = $1 or owner_device_id = $2`,
        [identity.userId, identity.deviceId]
      );
      return result.rows.map(toSummary);
    },

    async getBook(bookId, identity) {
      const result = await query(
        `select id, title, status, chapter_count, scanned_through, error
         from chronicle_books
         where id = $1 and (owner_user_id = $2 or owner_device_id = $3)`,
        [bookId, identity.userId, identity.deviceId]
      );
      const row = result.rows[0];
      if (!row) return null;
      const chapters = await query(CHAPTER_SQL, [bookId]);
      return {
        ...toSummary(row),
        error: row.error == null ? null : text(row.error),
        chapters: chapters.rows.map(toChapter),
      };
    },

    async listPeople(bookId, identity) {
      const book = await ownedBook(query, bookId, identity);
      if (!book) return null;
      return personButtons(query, book);
    },

    async getPerson(bookId, personId, identity) {
      const book = await ownedBook(query, bookId, identity);
      if (!book) return null;
      const people = await loadPeople(query, bookId);
      const person = people.find(item => item.id === personId);
      if (!person) return null;
      const events = await personEvents(query, bookId, personId);
      const ahead = events.map(event => event.chapterIndex).filter(index => index > num(book.scanned_through));
      let sections: BioSection[] = parseStoredBio(person.bioText);
      const needsBio = events.some(event => event.chapterIndex > person.bioThrough);
      if (needsBio && scanner && events.length > 0) {
        try {
          sections = await scanner.writeBio(person.name, events.map(event => ({
            id: event.id,
            chapterIndex: event.chapterIndex,
            chapterTitle: event.chapterTitle,
            summary: event.summary,
            quote: event.quote,
            timeLabel: event.timeLabel,
            place: event.place,
          })));
          const bioThrough = events.reduce((max, event) => Math.max(max, event.chapterIndex), -1);
          await query(
            `update chronicle_people set bio_text = $1, bio_through = $2 where id = $3`,
            [JSON.stringify(sections), bioThrough, person.id],
          );
          person.bioThrough = bioThrough;
        } catch (error) {
          console.error(error);
        }
      }
      const narrative = new Map(sections.map(section => [section.eventId, section.text]));
      return {
        id: person.id,
        name: person.name,
        branch: person.branch,
        generation: person.generation,
        roleLine: person.roleLine,
        coverage: coverageLine({
          chapterCount: num(book.chapter_count),
          scannedThrough: num(book.scanned_through),
          aheadChapters: ahead,
          bioThrough: person.bioThrough,
          lastSeen: person.lastChapterIndex,
        }),
        events: events.map(event => ({ ...event, narrative: narrative.get(event.id) || '' })),
        kin: await personKin(query, bookId, personId, people),
      };
    },

    async locateName(bookId, name, identity) {
      if (!await ownedBook(query, bookId, identity)) return null;
      const trimmed = name.trim();
      const people = await loadPeople(query, bookId);
      const existing = people.find(person => person.name === trimmed || person.aliases.includes(trimmed));
      const parts = await query(
        `select id, content, scan_status from chronicle_chapters where book_id = $1`,
        [bookId],
      );
      let count = 0;
      for (const part of parts.rows) {
        if (text(part.scan_status) !== 'pending' || !text(part.content).includes(trimmed)) continue;
        await query(`update chronicle_chapters set priority = true where id = $1`, [part.id]);
        count += 1;
      }
      return { personId: existing?.id || null, count };
    },

    async retryBook(bookId, identity) {
      if (!await ownedBook(query, bookId, identity)) return false;
      const chapters = await query(CHAPTER_SQL, [bookId]);
      for (const chapter of chapters.rows) {
        if (text(chapter.scan_status) !== 'failed') continue;
        await query(
          `update chronicle_chapters set scan_status = $1, scan_attempts = $2 where id = $3`,
          ['pending', 0, chapter.id],
        );
      }
      const refreshed = await query(CHAPTER_SQL, [bookId]);
      const through = sequentialThrough(asScans([...refreshed.rows].sort(byChapterOrder)));
      await finishBook(query, bookId, through, 'reading', null, 0, 0);
      return true;
    },

    async advanceRunningJobs() {
      if (!scanner) throw new Error('未配置模型');
      const running = await query(
        `select book_id, cursor_chapter_index, cursor_part_index, status
         from chronicle_jobs
         where status = 'running'`
      );
      let advanced = 0;
      for (const job of running.rows) {
        const bookId = text(job.book_id);
        const pending = await query(
          `select id, chapter_index, part_index, part_count, title, scan_status, priority, scan_attempts
           from chronicle_chapters
           where book_id = $1 and scan_status = 'pending'
           order by priority desc, chapter_index, part_index
           limit 1`,
          [bookId],
        );
        const part = pending.rows[0];
        const loaded = await query(CHAPTER_SQL, [bookId]);
        const rows = [...loaded.rows].sort(byChapterOrder);
        if (!part) {
          const through = sequentialThrough(asScans(rows));
          await finishBook(query, bookId, through, 'complete', null, num(job.cursor_chapter_index), num(job.cursor_part_index));
          advanced += 1;
          continue;
        }
        const chapterIndex = num(part.chapter_index);
        const partIndex = num(part.part_index);
        const body = await query(`select content, title from chronicle_chapters where id = $1`, [part.id]);
        const content = text(body.rows[0]?.content);
        const previousId = previousPartId(rows, chapterIndex, partIndex);
        const previousQuotes = previousId ? await quotesFor(query, previousId) : [];
        const known = (await loadPeople(query, bookId))
          .sort((a, b) => b.lastChapterIndex - a.lastChapterIndex)
          .slice(0, 200);
        try {
          const card = await scanner.scan({
            title: text(part.title),
            content,
            known: known.map(person => ({ name: person.name, aliases: person.aliases })),
            previousQuotes,
          });
          await saveCard(query, bookId, text(part.id), chapterIndex, card);
          await query(
            `update chronicle_chapters set scan_status = $1, scan_attempts = $2 where id = $3`,
            ['done', attempts(part) + 1, part.id],
          );
          const refreshed = await query(CHAPTER_SQL, [bookId]);
          const scans = asScans([...refreshed.rows].sort(byChapterOrder));
          const through = sequentialThrough(scans);
          const chapterDone = scans.filter(item => item.chapterIndex === chapterIndex).every(item => item.done);
          if (chapterDone && (chapterIndex + 1) % 10 === 0) {
            try {
              await mergeFreshPeople(query, scanner, bookId, chapterIndex);
            } catch (error) {
              console.error(error);
            }
          }
          const complete = scans.every(item => item.done);
          await finishBook(query, bookId, through, complete ? 'complete' : 'reading', null, chapterIndex, partIndex);
        } catch (error) {
          const message = error instanceof Error ? error.message : '阅读失败';
          const nextAttempts = attempts(part) + 1;
          const failed = nextAttempts >= 3 || message.includes('未配置');
          await query(
            `update chronicle_chapters set scan_status = $1, scan_attempts = $2 where id = $3`,
            [failed ? 'failed' : 'pending', nextAttempts, part.id],
          );
          if (failed) {
            const through = sequentialThrough(asScans(rows));
            await finishBook(query, bookId, through, 'failed', message, chapterIndex, partIndex);
          }
          console.error(error);
        }
        advanced += 1;
      }
      return advanced;
    },
  };
}

async function finishBook(
  query: QueryFn,
  bookId: string,
  through: number,
  status: string,
  error: string | null,
  cursorChapter: number,
  cursorPart: number,
) {
  await query(
    `update chronicle_books set scanned_through = $1, status = $2, error = $3 where id = $4`,
    [through, status, error, bookId],
  );
  await query(
    `update chronicle_jobs set status = $1, cursor_chapter_index = $2, cursor_part_index = $3 where book_id = $4`,
    [status === 'reading' ? 'running' : status, cursorChapter, cursorPart, bookId],
  );
}

function asScans(rows: Record<string, unknown>[]): ChapterScan[] {
  return rows.map(row => ({
    chapterIndex: num(row.chapter_index),
    partIndex: num(row.part_index),
    partCount: num(row.part_count),
    done: text(row.scan_status) === 'done',
  }));
}

function attempts(row: Record<string, unknown>): number {
  const value = Number(row.scan_attempts ?? 0);
  return Number.isFinite(value) ? value : 0;
}

function previousPartId(rows: Record<string, unknown>[], chapterIndex: number, partIndex: number): string | null {
  if (partIndex > 0) {
    const sibling = rows.find(row => num(row.chapter_index) === chapterIndex && num(row.part_index) === partIndex - 1);
    return sibling ? text(sibling.id) : null;
  }
  const earlier = rows.filter(row => num(row.chapter_index) === chapterIndex - 1);
  if (earlier.length === 0) return null;
  const last = [...earlier].sort((a, b) => num(a.part_index) - num(b.part_index)).at(-1);
  return last ? text(last.id) : null;
}

async function quotesFor(query: QueryFn, chapterId: string): Promise<string[]> {
  const result = await query(`select quote from chronicle_events where chapter_id = $1`, [chapterId]);
  return result.rows.map(row => text(row.quote));
}

interface StoredPerson {
  id: string;
  name: string;
  aliases: string[];
  branch: string;
  generation: string;
  roleLine: string;
  firstChapterIndex: number;
  lastChapterIndex: number;
  bioText: string;
  bioThrough: number;
}

function toPerson(row: Record<string, unknown>): StoredPerson {
  return {
    id: text(row.id),
    name: text(row.name),
    aliases: textList(row.aliases),
    branch: text(row.branch),
    generation: text(row.generation),
    roleLine: text(row.role_line),
    firstChapterIndex: num(row.first_chapter_index),
    lastChapterIndex: num(row.last_chapter_index),
    bioText: row.bio_text == null ? '' : text(row.bio_text),
    bioThrough: row.bio_through == null ? -1 : num(row.bio_through),
  };
}

function textList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(item => String(item)).filter(Boolean);
  return [];
}

async function loadPeople(query: QueryFn, bookId: string): Promise<StoredPerson[]> {
  const result = await query(
    `select id, name, aliases, branch, generation, role_line, first_chapter_index, last_chapter_index, bio_text, bio_through
     from chronicle_people where book_id = $1`,
    [bookId],
  );
  return result.rows.map(toPerson);
}

async function ownedBook(query: QueryFn, bookId: string, identity: Identity) {
  const result = await query(
    `select id, title, status, chapter_count, scanned_through, error
     from chronicle_books
     where id = $1 and (owner_user_id = $2 or owner_device_id = $3)`,
    [bookId, identity.userId, identity.deviceId],
  );
  return result.rows[0] || null;
}

async function saveCard(query: QueryFn, bookId: string, chapterId: string, chapterIndex: number, card: ChapterCard) {
  const people = await loadPeople(query, bookId);
  const ids = new Map<string, string>();
  for (const person of card.people) {
    const existing = people.find(item => item.name === person.name || item.aliases.includes(person.name) || person.aliases.some(alias => item.name === alias || item.aliases.includes(alias)));
    if (existing) {
      const aliases = [...new Set([...existing.aliases, ...person.aliases])];
      await query(
        `update chronicle_people set last_chapter_index = $1, aliases = $2, role_line = $3, branch = $4, generation = $5 where id = $6`,
        [
          Math.max(existing.lastChapterIndex, chapterIndex),
          aliases,
          person.roleLine || existing.roleLine,
          person.branch || existing.branch,
          person.generation || existing.generation,
          existing.id,
        ],
      );
      existing.lastChapterIndex = Math.max(existing.lastChapterIndex, chapterIndex);
      existing.aliases = aliases;
      ids.set(person.name, existing.id);
    } else {
      const id = randomUUID();
      await query(
        `insert into chronicle_people
         (id, book_id, name, aliases, branch, generation, role_line, first_chapter_index, last_chapter_index, bio_text, bio_through)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [id, bookId, person.name, person.aliases, person.branch, person.generation, person.roleLine, chapterIndex, chapterIndex, '', -1],
      );
      people.push({
        id,
        name: person.name,
        aliases: person.aliases,
        branch: person.branch,
        generation: person.generation,
        roleLine: person.roleLine,
        firstChapterIndex: chapterIndex,
        lastChapterIndex: chapterIndex,
        bioText: '',
        bioThrough: -1,
      });
      ids.set(person.name, id);
    }
  }
  for (const event of card.events) {
    const eventId = randomUUID();
    await query(
      `insert into chronicle_events
       (id, book_id, chapter_id, chapter_index, summary, quote, time_label, place, thread_label)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [eventId, bookId, chapterId, chapterIndex, event.summary, event.quote, event.timeLabel, event.place, event.thread],
    );
    for (const name of event.people) {
      const personId = ids.get(name);
      if (!personId) continue;
      await query(
        `insert into chronicle_event_people (event_id, person_id) values ($1, $2)`,
        [eventId, personId],
      );
    }
  }
  const existingKin = await query(
    `select from_person_id, to_person_id, relation, state from chronicle_kinship where book_id = $1`,
    [bookId],
  );
  for (const edge of card.kinship) {
    const fromId = ids.get(edge.from);
    const toId = ids.get(edge.to);
    if (!fromId || !toId) continue;
    const same = existingKin.rows.find(row =>
      text(row.from_person_id) === fromId
      && text(row.to_person_id) === toId
      && text(row.relation) === edge.relation
    );
    if (same) continue;
    const conflict = existingKin.rows.some(row =>
      text(row.state) === 'confirmed'
      && text(row.from_person_id) === fromId
      && text(row.to_person_id) === toId
      && text(row.relation) !== edge.relation
    );
    await query(
      `insert into chronicle_kinship
       (id, book_id, from_person_id, to_person_id, relation, quote, chapter_index, state)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [randomUUID(), bookId, fromId, toId, edge.relation, edge.quote, chapterIndex, conflict || !edge.certain ? 'inferred' : 'confirmed'],
    );
  }
}

async function mergeFreshPeople(query: QueryFn, scanner: ChronicleScanner, bookId: string, chapterIndex: number) {
  const people = await loadPeople(query, bookId);
  const fresh = people.filter(person => person.firstChapterIndex >= chapterIndex - 9 && person.firstChapterIndex <= chapterIndex);
  const existing = people.filter(person => !fresh.some(item => item.id === person.id));
  if (fresh.length === 0 || existing.length === 0) return;
  const decisions = await scanner.merge({
    fresh: fresh.map(brief),
    existing: existing.map(brief),
  });
  for (const decision of decisions) {
    if (!decision.intoId) continue;
    const source = fresh.find(person => person.name === decision.name || person.aliases.includes(decision.name));
    if (!source || source.id === decision.intoId) continue;
    const sourceLinks = await query(`select event_id from chronicle_event_people where person_id = $1`, [source.id]);
    const targetLinks = await query(`select event_id from chronicle_event_people where person_id = $1`, [decision.intoId]);
    const targetEvents = new Set(targetLinks.rows.map(item => text(item.event_id)));
    for (const link of sourceLinks.rows) {
      if (!targetEvents.has(text(link.event_id))) continue;
      await query(`delete from chronicle_event_people where person_id = $1 and event_id = $2`, [source.id, link.event_id]);
    }
    await query(`update chronicle_event_people set person_id = $1 where person_id = $2`, [decision.intoId, source.id]);
    await query(`update chronicle_kinship set from_person_id = $1 where from_person_id = $2`, [decision.intoId, source.id]);
    await query(`update chronicle_kinship set to_person_id = $1 where to_person_id = $2`, [decision.intoId, source.id]);
    await query(`delete from chronicle_people where id = $1`, [source.id]);
  }
}

function brief(person: StoredPerson) {
  return {
    id: person.id,
    name: person.name,
    aliases: person.aliases,
    branch: person.branch,
    lastChapterIndex: person.lastChapterIndex,
  };
}

async function personButtons(query: QueryFn, row: Record<string, unknown>): Promise<PersonButton[]> {
  const bookId = text(row.id);
  const people = await loadPeople(query, bookId);
  const events = await query(
    `select id, chapter_index from chronicle_events where book_id = $1`,
    [bookId],
  );
  const links = await Promise.all(people.map(async person => {
    const joined = await query(`select event_id from chronicle_event_people where person_id = $1`, [person.id]);
    const eventIds = new Set(joined.rows.map(item => text(item.event_id)));
    return {
      person,
      chapters: events.rows.filter(event => eventIds.has(text(event.id))).map(event => num(event.chapter_index)),
    };
  }));
  return links
    .sort((a, b) => a.person.firstChapterIndex - b.person.firstChapterIndex || a.person.name.localeCompare(b.person.name, 'zh'))
    .map(({ person, chapters }) => ({
      id: person.id,
      name: person.name,
      branch: person.branch,
      roleLine: person.roleLine,
      coverage: coverageLine({
        chapterCount: num(row.chapter_count),
        scannedThrough: num(row.scanned_through),
        aheadChapters: chapters,
        bioThrough: person.bioThrough,
        lastSeen: person.lastChapterIndex,
      }),
    }));
}

async function personEvents(query: QueryFn, bookId: string, personId: string) {
  const events = await query(
    `select id, chapter_id, chapter_index, summary, quote, time_label, place from chronicle_events where book_id = $1`,
    [bookId],
  );
  const links = await query(`select event_id from chronicle_event_people where person_id = $1`, [personId]);
  const eventIds = new Set(links.rows.map(row => text(row.event_id)));
  const chapters = await query(CHAPTER_SQL, [bookId]);
  const titles = new Map(chapters.rows.map(row => [text(row.id), text(row.title)]));
  return events.rows
    .filter(row => eventIds.has(text(row.id)))
    .sort((a, b) => num(a.chapter_index) - num(b.chapter_index))
    .map(row => ({
      id: text(row.id),
      chapterIndex: num(row.chapter_index),
      chapterTitle: titles.get(text(row.chapter_id)) || `第 ${num(row.chapter_index) + 1} 章`,
      summary: text(row.summary),
      quote: text(row.quote),
      timeLabel: text(row.time_label),
      place: text(row.place),
    }));
}

async function personKin(query: QueryFn, bookId: string, personId: string, people: StoredPerson[]): Promise<PersonKin[]> {
  const result = await query(
    `select from_person_id, to_person_id, relation, state from chronicle_kinship where book_id = $1`,
    [bookId],
  );
  const nameOf = (id: string) => people.find(person => person.id === id)?.name || '';
  const kin: PersonKin[] = [];
  for (const row of result.rows) {
    if (text(row.state) === 'rejected') continue;
    const fromId = text(row.from_person_id);
    const toId = text(row.to_person_id);
    const relation = text(row.relation);
    if (toId === personId && (relation === 'parent' || relation === 'adopted')) {
      kin.push({ personId: fromId, name: nameOf(fromId), label: relation === 'parent' ? '父母' : '收养者' });
    } else if (fromId === personId && (relation === 'parent' || relation === 'adopted')) {
      kin.push({ personId: toId, name: nameOf(toId), label: relation === 'parent' ? '子女' : '被收养' });
    } else if ((fromId === personId || toId === personId) && relation === 'spouse') {
      const other = fromId === personId ? toId : fromId;
      kin.push({ personId: other, name: nameOf(other), label: '配偶' });
    } else if ((fromId === personId || toId === personId) && relation === 'sibling') {
      const other = fromId === personId ? toId : fromId;
      kin.push({ personId: other, name: nameOf(other), label: '兄弟姐妹' });
    }
  }
  return kin;
}

function parseStoredBio(value: string): BioSection[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap(item => {
      if (!item || typeof item !== 'object') return [];
      const source = item as { eventId?: unknown; text?: unknown };
      if (typeof source.eventId !== 'string' || typeof source.text !== 'string') return [];
      return [{ eventId: source.eventId, text: source.text }];
    });
  } catch {
    return [];
  }
}

function toChapter(chapter: Record<string, unknown>): BookChapter {
  return {
    id: text(chapter.id),
    chapterIndex: num(chapter.chapter_index),
    partIndex: num(chapter.part_index),
    partCount: num(chapter.part_count),
    title: text(chapter.title),
    content: '',
    scanStatus: text(chapter.scan_status),
  };
}
