import type { QueryFn } from './store';

type Row = Record<string, unknown>;

export function memoryQuery(options?: { reverseChapters?: boolean }): QueryFn {
  const books: Row[] = [];
  const chapters: Row[] = [];
  const jobs: Row[] = [];
  const people: Row[] = [];
  const events: Row[] = [];
  const eventPeople: Row[] = [];
  const kinship: Row[] = [];

  return async (sql: string, params: unknown[] = []) => {
    const q = sql.toLowerCase();
    if (q.includes('insert into chronicle_books')) {
      books.push({
        id: params[0],
        owner_user_id: params[1],
        owner_device_id: params[2],
        title: params[3],
        status: params[4],
        chapter_count: params[5],
        scanned_through: params[6],
      });
      return { rows: [] };
    }
    if (q.includes('insert into chronicle_chapters')) {
      for (let index = 0; index < params.length; index += 8) {
        chapters.push({
          id: params[index],
          book_id: params[index + 1],
          chapter_index: params[index + 2],
          part_index: params[index + 3],
          part_count: params[index + 4],
          title: params[index + 5],
          content: params[index + 6],
          scan_status: params[index + 7],
        });
      }
      return { rows: [] };
    }
    if (q.includes('insert into chronicle_jobs')) {
      jobs.push({
        book_id: params[0],
        cursor_chapter_index: params[1],
        cursor_part_index: params[2],
        status: params[3],
      });
      return { rows: [] };
    }
    if (q.includes('update chronicle_chapters') && q.includes('priority = true')) {
      const chapter = chapters.find(row => row.id === params[0]);
      if (!chapter) throw new Error('chapter not found');
      chapter.priority = true;
      return { rows: [] };
    }
    if (q.includes('update chronicle_chapters') && q.includes('scan_status')) {
      const chapter = chapters.find(row => row.id === params[2]);
      if (!chapter) throw new Error('chapter not found');
      chapter.scan_status = params[0];
      chapter.scan_attempts = params[1];
      return { rows: [] };
    }
    if (q.includes('update chronicle_books') && q.includes('scanned_through')) {
      const book = books.find(row => row.id === params[3]);
      if (!book) throw new Error('book not found');
      book.scanned_through = params[0];
      book.status = params[1];
      book.error = params[2];
      return { rows: [] };
    }
    if (q.includes('insert into chronicle_people')) {
      people.push({
        id: params[0],
        book_id: params[1],
        name: params[2],
        aliases: params[3],
        branch: params[4],
        generation: params[5],
        role_line: params[6],
        first_chapter_index: params[7],
        last_chapter_index: params[8],
        bio_text: params[9],
        bio_through: params[10],
      });
      return { rows: [] };
    }
    if (q.includes('update chronicle_people') && q.includes('bio_text')) {
      const person = people.find(row => row.id === params[2]);
      if (!person) throw new Error('person not found');
      person.bio_text = params[0];
      person.bio_through = params[1];
      return { rows: [] };
    }
    if (q.includes('update chronicle_people')) {
      const person = people.find(row => row.id === params[5]);
      if (!person) throw new Error('person not found');
      person.last_chapter_index = params[0];
      person.aliases = params[1];
      person.role_line = params[2];
      person.branch = params[3];
      person.generation = params[4];
      return { rows: [] };
    }
    if (q.includes('insert into chronicle_events')) {
      events.push({
        id: params[0],
        book_id: params[1],
        chapter_id: params[2],
        chapter_index: params[3],
        summary: params[4],
        quote: params[5],
        time_label: params[6],
        place: params[7],
        thread_label: params[8],
      });
      return { rows: [] };
    }
    if (q.includes('insert into chronicle_event_people')) {
      eventPeople.push({ event_id: params[0], person_id: params[1] });
      return { rows: [] };
    }
    if (q.includes('insert into chronicle_kinship')) {
      kinship.push({
        id: params[0],
        book_id: params[1],
        from_person_id: params[2],
        to_person_id: params[3],
        relation: params[4],
        quote: params[5],
        chapter_index: params[6],
        state: params[7],
      });
      return { rows: [] };
    }
    if (q.includes('delete from chronicle_event_people')) {
      const index = eventPeople.findIndex(row => row.person_id === params[0] && row.event_id === params[1]);
      if (index >= 0) eventPeople.splice(index, 1);
      return { rows: [] };
    }
    if (q.includes('update chronicle_event_people')) {
      for (const row of eventPeople) {
        if (row.person_id === params[1]) row.person_id = params[0];
      }
      return { rows: [] };
    }
    if (q.includes('update chronicle_kinship set from_person_id')) {
      for (const row of kinship) {
        if (row.from_person_id === params[1]) row.from_person_id = params[0];
      }
      return { rows: [] };
    }
    if (q.includes('update chronicle_kinship set to_person_id')) {
      for (const row of kinship) {
        if (row.to_person_id === params[1]) row.to_person_id = params[0];
      }
      return { rows: [] };
    }
    if (q.includes('delete from chronicle_people')) {
      const index = people.findIndex(row => row.id === params[0]);
      if (index >= 0) people.splice(index, 1);
      return { rows: [] };
    }
    if (q.includes('from chronicle_event_people')) {
      return { rows: eventPeople.filter(row => row.person_id === params[0]).map(row => ({ ...row })) };
    }
    if (q.includes('from chronicle_events') && q.includes('chapter_id =')) {
      return { rows: events.filter(row => row.chapter_id === params[0]).map(row => ({ quote: row.quote })) };
    }
    if (q.includes('from chronicle_events')) {
      return { rows: events.filter(row => row.book_id === params[0]).map(row => ({ ...row })) };
    }
    if (q.includes('from chronicle_kinship')) {
      return { rows: kinship.filter(row => row.book_id === params[0]).map(row => ({ ...row })) };
    }
    if (q.includes('from chronicle_people')) {
      return { rows: people.filter(row => row.book_id === params[0]).map(row => ({ ...row })) };
    }
    if (q.includes('update chronicle_jobs')) {
      const job = jobs.find(row => row.book_id === params[3]);
      if (!job) throw new Error('job not found');
      job.status = params[0];
      job.cursor_chapter_index = params[1];
      job.cursor_part_index = params[2];
      return { rows: [] };
    }
    if (q.includes('from chronicle_jobs')) {
      return { rows: jobs.filter(row => row.status === 'running').map(row => ({ ...row })) };
    }
    if (q.includes('from chronicle_chapters') && q.includes('where id')) {
      const chapter = chapters.find(row => row.id === params[0]);
      return { rows: chapter ? [{ ...chapter }] : [] };
    }
    if (q.includes('from chronicle_chapters') && q.includes("scan_status = 'pending'")) {
      const rows = chapters
        .filter(row => row.book_id === params[0] && row.scan_status === 'pending')
        .sort((a, b) =>
          Number(b.priority === true) - Number(a.priority === true)
          || Number(a.chapter_index) - Number(b.chapter_index)
          || Number(a.part_index) - Number(b.part_index)
        );
      return { rows: rows.slice(0, 1).map(row => ({ ...row })) };
    }
    if (q.includes('from chronicle_chapters')) {
      const rows = chapters.filter(row => row.book_id === params[0]);
      rows.sort((a, b) =>
        options?.reverseChapters
          ? Number(b.chapter_index) - Number(a.chapter_index) || Number(a.part_index) - Number(b.part_index)
          : Number(a.chapter_index) - Number(b.chapter_index) || Number(a.part_index) - Number(b.part_index)
      );
      return { rows: rows.map(row => ({ ...row })) };
    }
    if (q.includes('from chronicle_books')) {
      const owned = (row: Row, userId: unknown, deviceId: unknown) =>
        (userId != null && row.owner_user_id === userId) || (deviceId != null && row.owner_device_id === deviceId);
      const matched = q.includes('where id')
        ? books.filter(row => row.id === params[0] && owned(row, params[1], params[2]))
        : books.filter(row => owned(row, params[0], params[1]));
      return { rows: matched.map(row => ({ ...row })) };
    }
    throw new Error(`unsupported sql: ${sql}`);
  };
}
