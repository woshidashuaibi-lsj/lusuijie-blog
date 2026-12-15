create table if not exists chronicle_books (
  id text primary key,
  owner_user_id text,
  owner_device_id text,
  title text not null,
  status text not null,
  chapter_count integer not null,
  scanned_through integer not null default -1,
  error text,
  created_at timestamptz not null default now(),
  constraint chronicle_books_owner_chk check (owner_user_id is not null or owner_device_id is not null)
);

create table if not exists chronicle_chapters (
  id text primary key,
  book_id text not null references chronicle_books(id) on delete cascade,
  chapter_index integer not null,
  part_index integer not null,
  part_count integer not null,
  title text not null,
  content text not null,
  scan_status text not null,
  unique (book_id, chapter_index, part_index)
);

create table if not exists chronicle_jobs (
  book_id text primary key references chronicle_books(id) on delete cascade,
  cursor_chapter_index integer not null,
  cursor_part_index integer not null,
  status text not null,
  updated_at timestamptz not null default now()
);

create index if not exists chronicle_books_user_idx on chronicle_books(owner_user_id);
create index if not exists chronicle_books_device_idx on chronicle_books(owner_device_id);

alter table chronicle_books enable row level security;
alter table chronicle_chapters enable row level security;
alter table chronicle_jobs enable row level security;

revoke all privileges on table chronicle_books from anon, authenticated;
revoke all privileges on table chronicle_chapters from anon, authenticated;
revoke all privileges on table chronicle_jobs from anon, authenticated;
