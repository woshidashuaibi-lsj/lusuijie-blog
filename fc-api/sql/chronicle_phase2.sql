create table if not exists chronicle_people (
  id text primary key,
  book_id text not null references chronicle_books(id) on delete cascade,
  name text not null,
  aliases text[] not null default '{}',
  branch text not null default '',
  generation text not null default '',
  role_line text not null default '',
  first_chapter_index integer not null,
  last_chapter_index integer not null,
  bio_text text not null default '',
  bio_through integer not null default -1
);

create table if not exists chronicle_events (
  id text primary key,
  book_id text not null references chronicle_books(id) on delete cascade,
  chapter_id text not null references chronicle_chapters(id) on delete cascade,
  chapter_index integer not null,
  summary text not null,
  quote text not null,
  time_label text not null default '',
  place text not null default '',
  thread_label text not null default '',
  storyline_id text
);

create table if not exists chronicle_event_people (
  event_id text not null references chronicle_events(id) on delete cascade,
  person_id text not null references chronicle_people(id) on delete cascade,
  primary key (event_id, person_id)
);

create table if not exists chronicle_kinship (
  id text primary key,
  book_id text not null references chronicle_books(id) on delete cascade,
  from_person_id text not null references chronicle_people(id) on delete cascade,
  to_person_id text not null references chronicle_people(id) on delete cascade,
  relation text not null,
  quote text not null,
  chapter_index integer not null,
  state text not null
);

alter table chronicle_chapters add column if not exists scan_attempts integer not null default 0;
alter table chronicle_chapters add column if not exists priority boolean not null default false;

create index if not exists chronicle_people_book_idx on chronicle_people(book_id);
create index if not exists chronicle_events_book_idx on chronicle_events(book_id, chapter_index);
create index if not exists chronicle_kinship_book_idx on chronicle_kinship(book_id);

alter table chronicle_people enable row level security;
alter table chronicle_events enable row level security;
alter table chronicle_event_people enable row level security;
alter table chronicle_kinship enable row level security;

revoke all privileges on table chronicle_people from anon, authenticated;
revoke all privileges on table chronicle_events from anon, authenticated;
revoke all privileges on table chronicle_event_people from anon, authenticated;
revoke all privileges on table chronicle_kinship from anon, authenticated;

update chronicle_chapters c
set scan_status = 'pending', scan_attempts = 0
where c.scan_status = 'done'
  and not exists (select 1 from chronicle_events e where e.chapter_id = c.id);

update chronicle_books b
set scanned_through = -1, status = 'reading', error = null
where exists (
  select 1 from chronicle_chapters c
  where c.book_id = b.id and c.scan_status = 'pending'
);

update chronicle_jobs j
set status = 'running', cursor_chapter_index = 0, cursor_part_index = 0, updated_at = now()
where exists (
  select 1 from chronicle_chapters c
  where c.book_id = j.book_id and c.scan_status = 'pending'
);
